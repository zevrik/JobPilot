import { MAX_QUESTIONS, MAX_QUESTIONS_PER_TOPIC } from "@/server/llm/prompts/interview";
import type { InterviewQuestionsOutput, InterviewScoreOutput } from "@/server/llm/schemas";

import type { InterviewTopic } from "./topics";

export interface InterviewQuestion {
  id: string;
  topicId: string;
  question: string;
  why: string | null;
  tip: string | null;
}

export interface ScoreFeedback {
  kind: "strength" | "improve";
  quote: string;
  comment: string;
}

export interface CheckedScore {
  scores: { relevance: number; specifics: number; structure: number };
  /** Sum of the three rubric scores (3-15), computed here, not by the AI. */
  total: number;
  feedback: ScoreFeedback[];
  /** Feedback items removed because their quote is not in the answer (or they held links or markup). */
  removed: number;
  followUp: string | null;
}

/** Links and markup have no place in a question or a comment. */
const MARKUP = /https?:\/\/|www\.|<\/?[a-z]/i;
const MIN_QUOTE_CHARS = 8;
const MAX_FEEDBACK = 4;

const clean = (s: string | null | undefined): string | null => {
  const t = (s ?? "").replace(/\s+/g, " ").trim();
  return t && !MARKUP.test(t) ? t : null;
};

/** For the quote check: case, curly quotes, spacing and leading or trailing punctuation do not matter. */
export function normalizeForQuote(s: string): string {
  return s
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[\s"'.,;:!?\u2026-]+|[\s"'.,;:!?\u2026-]+$/g, "");
}

/**
 * Keeps questions tied to a topic code listed, without links or markup, without repeats, at most two per topic and
 * eight in all, in the AI's order. Ids are assigned here.
 */
export function verifyQuestions(
  output: InterviewQuestionsOutput,
  topics: InterviewTopic[],
): { questions: InterviewQuestion[]; removed: number } {
  const known = new Set(topics.map((t) => t.id));
  const perTopic = new Map<string, number>();
  const seen = new Set<string>();
  const questions: InterviewQuestion[] = [];
  for (const q of output.questions) {
    const topicId = q.topic.trim();
    const question = clean(q.question);
    if (!known.has(topicId) || !question) continue;
    const key = normalizeForQuote(question);
    if (seen.has(key) || (perTopic.get(topicId) ?? 0) >= MAX_QUESTIONS_PER_TOPIC) continue;
    if (questions.length >= MAX_QUESTIONS) break;
    seen.add(key);
    perTopic.set(topicId, (perTopic.get(topicId) ?? 0) + 1);
    questions.push({ id: `q${questions.length + 1}`, topicId, question, why: clean(q.why), tip: clean(q.tip) });
  }
  return { questions, removed: output.questions.length - questions.length };
}

/** Keeps feedback whose quote is really in the answer, and adds up the rubric in code. */
export function verifyScore(output: InterviewScoreOutput, answer: string): CheckedScore {
  const haystack = normalizeForQuote(answer);
  const feedback: ScoreFeedback[] = [];
  for (const f of output.feedback) {
    const quote = (f.quote ?? "").replace(/\s+/g, " ").trim();
    const comment = clean(f.comment);
    const needle = normalizeForQuote(quote);
    if (needle.length < MIN_QUOTE_CHARS || !haystack.includes(needle) || !comment) continue;
    if (feedback.length >= MAX_FEEDBACK) break;
    feedback.push({ kind: f.kind, quote, comment });
  }
  const scores = { relevance: output.relevance, specifics: output.specifics, structure: output.structure };
  return {
    scores,
    total: scores.relevance + scores.specifics + scores.structure,
    feedback,
    removed: output.feedback.length - feedback.length,
    followUp: clean(output.follow_up),
  };
}
