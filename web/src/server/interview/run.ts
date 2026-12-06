import "server-only";

import { z } from "zod";

import { query } from "@/server/db";
import { DECODING_DETAIL_SQL, toJobDecoding } from "@/server/decoder/result";
import { LlmBudgetError } from "@/server/llm/budget";
import { MAX_POSTING_CHARS } from "@/server/llm/prompts/interview";
import { findSkillsInText } from "@/server/llm/skills-taxonomy";
import { interviewQuestions, interviewScore } from "@/server/llm/tasks";
import { loadRankingInputs } from "@/server/matches/refresh";

import { buildTopics } from "./topics";
import { verifyQuestions, verifyScore } from "./verify";

/**
 * Interview prep for one saved job. Code lists the topics (skill gaps, must-haves, strengths, the role); one AI
 * request writes questions tied to them. Each practice answer is scored by one AI request on a 1-5 rubric; code keeps
 * only feedback that quotes the answer and adds up the total. Questions and the last scored answers are saved per match.
 */

export class InterviewError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const TopicSchema = z.object({
  id: z.string(),
  kind: z.enum(["gap", "strength", "requirement", "role"]),
  label: z.string(),
  quote: z.string().nullable(),
});

const QuestionSchema = z.object({
  id: z.string(),
  topicId: z.string(),
  question: z.string(),
  why: z.string().nullable(),
  tip: z.string().nullable(),
});

const TurnSchema = z.object({
  question: z.string(),
  answer: z.string(),
  scores: z.object({ relevance: z.number().int(), specifics: z.number().int(), structure: z.number().int() }),
  total: z.number().int(),
  feedback: z.array(z.object({ kind: z.enum(["strength", "improve"]), quote: z.string(), comment: z.string() })),
  removed: z.number().int(),
  followUp: z.string().nullable(),
  simulated: z.boolean(),
  scoredAt: z.string(),
});

/** What is stored in interview_preps.result. */
const StoredResultSchema = z.object({
  version: z.literal(1),
  job: z.object({ title: z.string(), company: z.string() }),
  topics: z.array(TopicSchema),
  questions: z.array(QuestionSchema),
  /** AI questions dropped by the checks (unknown topic, repeats, links, too many). */
  removed: z.number().int(),
  simulated: z.boolean(),
});

const AnswersSchema = z.record(z.string(), z.array(TurnSchema));

export type InterviewTurn = z.infer<typeof TurnSchema>;
export type InterviewPrep = z.infer<typeof StoredResultSchema> & {
  matchId: number;
  answers: Record<string, InterviewTurn[]>;
  createdAt: string;
  updatedAt: string;
};

const PrepRowSchema = z.object({
  result: z.unknown(),
  answers: z.unknown(),
  created_at: z.coerce.date(),
  updated_at: z.coerce.date(),
});

function toPrep(matchId: number, row: z.infer<typeof PrepRowSchema>): InterviewPrep | null {
  const result = StoredResultSchema.safeParse(row.result);
  if (!result.success) return null;
  const answers = AnswersSchema.safeParse(row.answers);
  return {
    ...result.data,
    matchId,
    answers: answers.success ? answers.data : {},
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

const BUDGET_MESSAGE = "Today's AI limit is used up, so interview prep is paused until tomorrow.";

function aiError(err: unknown, what: string): InterviewError {
  if (err instanceof LlmBudgetError) return new InterviewError(429, "LLM_BUDGET_EXCEEDED", BUDGET_MESSAGE);
  console.warn(`[interview] ${what} failed: ${err instanceof Error ? err.name : "error"}`);
  return new InterviewError(502, "AI_UNAVAILABLE", "The AI is unavailable right now. Try again in a minute.");
}

/** The saved prep for one of the user's matches, or null. Never calls the AI. */
export async function getPrep(userId: string, matchId: number): Promise<InterviewPrep | null> {
  const rows = await query(
    `SELECT result, answers, created_at, updated_at FROM interview_preps
     WHERE user_id = $1::uuid AND match_id = $2::bigint;`,
    [userId, matchId],
    PrepRowSchema,
  );
  return rows[0] ? toPrep(matchId, rows[0]) : null;
}

const MatchRowSchema = z.object({
  status: z.string(),
  title: z.string(),
  company_name: z.string(),
  skills: z.array(z.string()),
  description_text: z.string(),
  decoding: z.unknown(),
  resume_text: z.string().nullable(),
});

/** Makes (or makes again) the questions for a saved or applied job: one AI request, then saved. Clears old answers. */
export async function createPrep(userId: string, matchId: number): Promise<InterviewPrep> {
  const rows = await query(
    `
    SELECT m.status, j.title, c.name AS company_name, j.skills, j.description_text, ${DECODING_DETAIL_SQL},
           (SELECT p.resume_text FROM user_profiles p WHERE p.user_id = m.user_id) AS resume_text
    FROM matches m
    JOIN jobs j ON j.id = m.job_id
    JOIN companies c ON c.id = j.company_id
    WHERE m.id = $1::bigint AND m.user_id = $2::uuid;
    `,
    [matchId, userId],
    MatchRowSchema,
  );
  const match = rows[0];
  if (!match) throw new InterviewError(404, "NOT_FOUND", "Match not found");
  if (match.status !== "saved" && match.status !== "applied") {
    throw new InterviewError(409, "NOT_SAVED", "Save this job first: interview prep is for saved and applied jobs.");
  }

  const inputs = await loadRankingInputs(userId);
  const heldSkills = [
    ...new Set([
      ...inputs.userSkills,
      ...inputs.preferences.must_have_skills,
      ...inputs.preferences.nice_to_have_skills,
      ...findSkillsInText(match.resume_text ?? ""),
    ]),
  ];
  const job = { title: match.title, company: match.company_name };
  const topics = buildTopics({
    job: { ...job, skills: match.skills },
    mustHave: toJobDecoding(match.decoding)?.mustHave ?? [],
    heldSkills,
  });

  let res;
  try {
    res = await interviewQuestions(
      { job, topics, userSkills: heldSkills, posting: match.description_text.slice(0, MAX_POSTING_CHARS) },
      userId,
    );
  } catch (err) {
    throw aiError(err, "interviewQuestions");
  }
  const checked = verifyQuestions(res.data, topics);
  if (checked.questions.length === 0) {
    throw new InterviewError(502, "NO_QUESTIONS", "The AI returned no usable questions. Try again in a minute.");
  }
  // Keep only the topics a question uses, so the page never lists a topic with nothing to practise.
  const used = new Set(checked.questions.map((q) => q.topicId));
  const result: z.infer<typeof StoredResultSchema> = {
    version: 1,
    job,
    topics: topics.filter((t) => used.has(t.id)),
    questions: checked.questions,
    removed: checked.removed,
    simulated: res.model === "mock",
  };
  const saved = await query(
    `
    INSERT INTO interview_preps (user_id, match_id, result)
    VALUES ($1::uuid, $2::bigint, $3::jsonb)
    ON CONFLICT (match_id) DO UPDATE SET result = EXCLUDED.result, answers = '{}'::jsonb, updated_at = now()
    RETURNING result, answers, created_at, updated_at;
    `,
    [userId, matchId, JSON.stringify(result)],
    PrepRowSchema,
  );
  return toPrep(matchId, saved[0])!;
}

/**
 * Scores one practice answer: turn 0 answers the question (and replaces any earlier answer and follow-up), turn 1
 * answers the follow-up the AI asked after turn 0. One AI request; feedback quotes are checked against the answer.
 */
export async function scoreAnswer(
  userId: string,
  matchId: number,
  params: { questionId: string; turn: 0 | 1; answer: string },
): Promise<InterviewPrep> {
  const prep = await getPrep(userId, matchId);
  if (!prep) throw new InterviewError(404, "NO_PREP", "Make the interview questions first.");
  const question = prep.questions.find((q) => q.id === params.questionId);
  if (!question) throw new InterviewError(404, "NO_QUESTION", "That question is not part of this interview prep.");
  const turns = prep.answers[question.id] ?? [];
  const asked = params.turn === 0 ? question.question : turns[0]?.followUp;
  if (!asked) throw new InterviewError(409, "NO_FOLLOW_UP", "Answer the main question first to get a follow-up.");
  const topic = prep.topics.find((t) => t.id === question.topicId) ?? { kind: "role" as const, label: prep.job.title };

  const answer = params.answer.trim();
  let res;
  try {
    res = await interviewScore({ job: prep.job, topic: { kind: topic.kind, label: topic.label }, question: asked, answer }, userId);
  } catch (err) {
    throw aiError(err, "interviewScore");
  }
  const checked = verifyScore(res.data, answer);
  const turn: InterviewTurn = {
    question: asked,
    answer,
    ...checked,
    // A follow-up to a follow-up is not offered: one extra turn per question keeps practice inside the daily limit.
    followUp: params.turn === 0 ? checked.followUp : null,
    simulated: res.model === "mock",
    scoredAt: new Date().toISOString(),
  };
  const next = params.turn === 0 ? [turn] : [turns[0], turn];

  const rows = await query(
    `
    UPDATE interview_preps
    SET answers = jsonb_set(answers, ARRAY[$3::text], $4::jsonb, true),
        answers_scored = answers_scored + 1,
        updated_at = now()
    WHERE user_id = $1::uuid AND match_id = $2::bigint
    RETURNING result, answers, created_at, updated_at;
    `,
    [userId, matchId, question.id, JSON.stringify(next)],
    PrepRowSchema,
  );
  if (!rows[0]) throw new InterviewError(404, "NO_PREP", "Make the interview questions first.");
  return toPrep(matchId, rows[0])!;
}
