import "server-only";

import { QUESTION_MAX } from "@/lib/limits";
import { generateJson, type GenerateJsonResult } from "@/server/llm/client";
import {
  ASK_AGENT_PROMPT_VERSION,
  ASK_AGENT_SYSTEM,
  buildAskAgentPrompt,
  type AgentStepInput,
} from "@/server/llm/prompts/ask-agent";
import {
  buildExplainMatchPrompt,
  EXPLAIN_MATCH_PROMPT_VERSION,
  EXPLAIN_MATCH_SYSTEM,
  MAX_JOB_DESCRIPTION_CHARS,
} from "@/server/llm/prompts/explain-match";
import {
  buildExtractSkillsPrompt,
  EXTRACT_SKILLS_PROMPT_VERSION,
  EXTRACT_SKILLS_SYSTEM,
} from "@/server/llm/prompts/extract-skills";
import {
  buildLearnPatternsPrompt,
  LEARN_PATTERNS_PROMPT_VERSION,
  LEARN_PATTERNS_SYSTEM,
  MAX_LEARN_SIGNALS,
  MAX_SIGNAL_EXAMPLE_CHARS,
  type LearnPatternsInput,
} from "@/server/llm/prompts/learn-patterns";
import {
  buildRoadmapPlanPrompt,
  MAX_EXAMPLE_TITLES,
  MAX_PLAN_SKILLS,
  ROADMAP_PLAN_PROMPT_VERSION,
  ROADMAP_PLAN_SYSTEM,
  type RoadmapPlanInput,
} from "@/server/llm/prompts/roadmap-plan";
import {
  buildInterviewQuestionsPrompt,
  buildInterviewScorePrompt,
  INTERVIEW_QUESTIONS_PROMPT_VERSION,
  INTERVIEW_QUESTIONS_SYSTEM,
  INTERVIEW_SCORE_PROMPT_VERSION,
  INTERVIEW_SCORE_SYSTEM,
  MAX_ANSWER_CHARS,
  MAX_POSTING_CHARS,
  MAX_TOPICS,
  type InterviewQuestionsInput,
  type InterviewScoreInput,
} from "@/server/llm/prompts/interview";
import {
  buildParsePreferencesPrompt,
  PARSE_PREFERENCES_PROMPT_VERSION,
  PARSE_PREFERENCES_SYSTEM,
} from "@/server/llm/prompts/parse-preferences";
import {
  buildResumeTipsPrompt,
  MAX_RESUME_EXCERPT_CHARS,
  RESUME_TIPS_PROMPT_VERSION,
  RESUME_TIPS_SYSTEM,
  type ResumeTipsInput,
} from "@/server/llm/prompts/resume-tips";
import {
  buildTailorResumePrompt,
  MAX_TAILOR_INPUT_BULLETS,
  MAX_TAILOR_JOB_CHARS,
  TAILOR_RESUME_PROMPT_VERSION,
  TAILOR_RESUME_SYSTEM,
  type TailorBulletsInput,
} from "@/server/llm/prompts/tailor-resume";
import {
  buildVerifyTailoringPrompt,
  MAX_VERIFY_RESUME_CHARS,
  VERIFY_TAILORING_PROMPT_VERSION,
  VERIFY_TAILORING_SYSTEM,
  type VerifyTailoringInput,
} from "@/server/llm/prompts/verify-tailoring";
import {
  AgentFinalStepOutputSchema,
  AgentStepOutputSchema,
  ExplainMatchOutputSchema,
  ExtractSkillsOutputSchema,
  InterviewQuestionsOutputSchema,
  InterviewScoreOutputSchema,
  LearnPatternsOutputSchema,
  ParsePreferencesOutputSchema,
  ResumeTipsOutputSchema,
  RoadmapPlanOutputSchema,
  TailorBulletsOutputSchema,
  VerifyTailoringOutputSchema,
  type AgentStepOutput,
  type ExplainMatchOutput,
  type InterviewQuestionsOutput,
  type InterviewScoreOutput,
  type LearnPatternsOutput,
  type ParsedPreferences,
  type ParsePreferencesOutput,
  type ResumeTipsOutput,
  type RoadmapPlanOutput,
  type TailorBulletsOutput,
  type VerifyTailoringOutput,
} from "@/server/llm/schemas";
import { normalizeExtractedSkills } from "@/server/llm/skills-taxonomy";

/** Task A: Parse natural-language user preferences into structured filters. */
export async function parsePreferences(
  rawText: string,
  userId: string | null,
): Promise<GenerateJsonResult<ParsePreferencesOutput>> {
  const capped = rawText.trim().slice(0, 1000);
  return generateJson({
    task: "parsePreferences",
    promptVersion: PARSE_PREFERENCES_PROMPT_VERSION,
    input: { rawText: capped },
    schema: ParsePreferencesOutputSchema,
    userId,
    systemInstruction: PARSE_PREFERENCES_SYSTEM,
    userPrompt: buildParsePreferencesPrompt(capped),
  });
}

/** Task B: Extract skills from resume text and normalize against shared/skills.json. */
export async function extractSkills(
  resumeText: string,
  userId: string | null,
): Promise<{
  skills: string[];
  other: string[];
  meta: Omit<GenerateJsonResult<unknown>, "data">;
}> {
  const capped = resumeText.trim().slice(0, 20_000);
  const res = await generateJson({
    task: "extractSkills",
    promptVersion: EXTRACT_SKILLS_PROMPT_VERSION,
    input: { resumeText: capped },
    schema: ExtractSkillsOutputSchema,
    userId,
    systemInstruction: EXTRACT_SKILLS_SYSTEM,
    userPrompt: buildExtractSkillsPrompt(capped),
  });

  const normalized = normalizeExtractedSkills(res.data.skills);
  return {
    skills: normalized.skills,
    other: normalized.other,
    meta: {
      cacheHit: res.cacheHit,
      hitCount: res.hitCount,
      model: res.model,
      fallbackUsed: res.fallbackUsed,
    },
  };
}

/** Deterministic fallback explanation used when Gemini budget is exceeded or unavailable. */
export function buildFallbackExplanation(params: {
  preferences: ParsedPreferences;
  userSkills: string[];
  job: {
    title: string;
    company: string;
    skills: string[];
  };
}): ExplainMatchOutput {
  const userSkillSet = new Set(params.userSkills.map((s) => s.toLowerCase()));
  const targetSkillSet = new Set(
    [
      ...params.preferences.must_have_skills,
      ...params.preferences.nice_to_have_skills,
      ...params.userSkills,
    ].map((s) => s.toLowerCase()),
  );

  const matched = params.job.skills.filter((s) => targetSkillSet.has(s.toLowerCase()));
  const mustHaveMissing = params.preferences.must_have_skills.filter(
    (s) => !params.job.skills.some((js) => js.toLowerCase() === s.toLowerCase()),
  );
  const missingFromUser = params.job.skills.filter(
    (s) => !userSkillSet.has(s.toLowerCase()),
  );

  const summary =
    matched.length > 0
      ? `Rule-based match: ${matched.slice(0, 3).join(", ")} align with ${params.job.title} at ${params.job.company}.`.slice(
          0,
          200,
        )
      : `Rule-based match for ${params.job.title} at ${params.job.company}.`.slice(0, 200);

  const why_fit = [
    matched.length > 0
      ? `Overlapping skills: ${matched.slice(0, 4).join(", ")}`
      : `Listed under ${params.job.company}`,
  ];

  const gaps = missingFromUser.slice(0, 3).map((skill) => ({
    skill,
    importance: (mustHaveMissing.includes(skill) ? "high" : "medium") as
      | "high"
      | "medium",
    suggestion: `Add ${skill} experience to your profile if applicable.`,
  }));

  return { summary, why_fit, gaps };
}

/**
 * Preferences as the explanation sees them. Words to avoid came later; leaving out the list while it is empty keeps
 * the prompt and cache key of every earlier explanation unchanged, so those answers are not paid for again.
 */
export function preferencesForExplanation(preferences: ParsedPreferences): Record<string, unknown> {
  if (preferences.excluded_terms.length > 0) return preferences;
  return Object.fromEntries(Object.entries(preferences).filter(([key]) => key !== "excluded_terms"));
}

/** Task C: Generate match explanation and skill-gap analysis for one job. */
export async function explainMatch(params: {
  preferences: ParsedPreferences;
  userSkills: string[];
  job: {
    title: string;
    company: string;
    skills: string[];
    description: string;
  };
  userId: string | null;
}): Promise<GenerateJsonResult<ExplainMatchOutput>> {
  const trimmedJob = {
    title: params.job.title,
    company: params.job.company,
    skills: params.job.skills,
    description: params.job.description.slice(0, MAX_JOB_DESCRIPTION_CHARS),
  };

  const preferences = preferencesForExplanation(params.preferences);
  return generateJson({
    task: "explainMatch",
    promptVersion: EXPLAIN_MATCH_PROMPT_VERSION,
    input: {
      preferences,
      userSkills: params.userSkills,
      job: trimmedJob,
    },
    schema: ExplainMatchOutputSchema,
    userId: params.userId,
    systemInstruction: EXPLAIN_MATCH_SYSTEM,
    userPrompt: buildExplainMatchPrompt({
      preferences,
      userSkills: params.userSkills,
      job: trimmedJob,
    }),
  });
}

/** Task D: 3-5 resume improvement tips for a target role, grounded in the rule-based analysis. */
export async function resumeTips(
  input: ResumeTipsInput,
  userId: string | null,
): Promise<GenerateJsonResult<ResumeTipsOutput>> {
  const capped: ResumeTipsInput = {
    ...input,
    role: input.role.trim().slice(0, 80),
    missingSkills: input.missingSkills.slice(0, 8),
    presentSkills: input.presentSkills.slice(0, 15),
    resumeExcerpt: input.resumeExcerpt.trim().slice(0, MAX_RESUME_EXCERPT_CHARS),
  };
  return generateJson({
    task: "resumeTips",
    promptVersion: RESUME_TIPS_PROMPT_VERSION,
    input: capped,
    schema: ResumeTipsOutputSchema,
    userId,
    systemInstruction: RESUME_TIPS_SYSTEM,
    userPrompt: buildResumeTipsPrompt(capped),
  });
}

/** Deterministic tips used when Gemini is over budget or unavailable. */
export function buildFallbackResumeTips(input: ResumeTipsInput): ResumeTipsOutput {
  const tips: ResumeTipsOutput["tips"] = [];
  const topMissing = input.missingSkills.slice(0, 3);
  if (topMissing.length > 0) {
    tips.push({
      title: `Cover the most requested skills: ${topMissing.map((m) => m.skill).join(", ")}`.slice(0, 80),
      detail: `${topMissing.map((m) => `${m.skill} is in ${m.sharePct}%`).join(", ")} of ${input.role} postings. If you have used them, name them in a bullet; if not, a small project is the quickest proof.`.slice(0, 280),
    });
  }
  if (input.missingSections.length > 0) {
    tips.push({
      title: `Add a clear ${input.missingSections.join(" / ")} section`.slice(0, 80),
      detail: "Recruiters and applicant tracking systems look for standard headings such as Experience, Education and Skills.",
    });
  }
  if (input.quantifiedResults < 3) {
    tips.push({
      title: "Show results with numbers",
      detail: `Only ${input.quantifiedResults} measurable result(s) were found. Add figures such as latency cut by 30%, 1M rows a day, or a team of 5.`,
    });
  }
  if (input.missingRoleTerms.length > 0) {
    tips.push({
      title: `Use the role's words: ${input.missingRoleTerms.join(", ")}`.slice(0, 80),
      detail: `Your resume never says "${input.missingRoleTerms.join('", "')}". Use the target title in your summary and in matching job titles, where accurate.`.slice(0, 280),
    });
  }
  if (tips.length === 0) {
    tips.push({
      title: "Tailor the top third of your resume",
      detail: `Your resume already covers the basics for ${input.role}. Put the experience closest to the role in your summary and first bullets.`.slice(0, 280),
    });
  }
  return { tips: tips.slice(0, 5) };
}

/** Task E: rewrite resume bullets for one job without adding facts (the result is fact-checked separately). */
export async function tailorBullets(
  input: TailorBulletsInput,
  userId: string | null,
): Promise<GenerateJsonResult<TailorBulletsOutput>> {
  const capped: TailorBulletsInput = {
    job: {
      title: input.job.title.slice(0, 200),
      company: input.job.company.slice(0, 200),
      skills: input.job.skills.slice(0, 30),
      description: input.job.description.slice(0, MAX_TAILOR_JOB_CHARS),
    },
    missingSkills: input.missingSkills.slice(0, 30),
    bullets: input.bullets.slice(0, MAX_TAILOR_INPUT_BULLETS).map((b) => ({
      id: b.id,
      section: b.section,
      context: b.context ? b.context.slice(0, 120) : null,
      text: b.text.slice(0, 400),
    })),
  };
  return generateJson({
    task: "tailorBullets",
    promptVersion: TAILOR_RESUME_PROMPT_VERSION,
    input: capped,
    schema: TailorBulletsOutputSchema,
    userId,
    systemInstruction: TAILOR_RESUME_SYSTEM,
    userPrompt: buildTailorResumePrompt(capped),
  });
}

/** Task F: an independent fact-check of rewritten bullets against the original resume. */
export async function verifyTailoring(
  input: VerifyTailoringInput,
  userId: string | null,
): Promise<GenerateJsonResult<VerifyTailoringOutput>> {
  const capped: VerifyTailoringInput = {
    resumeText: input.resumeText.trim().slice(0, MAX_VERIFY_RESUME_CHARS),
    pairs: input.pairs.slice(0, MAX_TAILOR_INPUT_BULLETS).map((p) => ({
      id: p.id,
      original: p.original.slice(0, 400),
      rewritten: p.rewritten.slice(0, 400),
    })),
  };
  return generateJson({
    task: "verifyTailoring",
    promptVersion: VERIFY_TAILORING_PROMPT_VERSION,
    input: capped,
    schema: VerifyTailoringOutputSchema,
    userId,
    systemInstruction: VERIFY_TAILORING_SYSTEM,
    userPrompt: buildVerifyTailoringPrompt(capped),
  });
}

/**
 * Task G: one Ask JobPilot step: the next tool call, or the final answer. On the last step the schema allows only
 * the answer. Each step is one cached, budgeted call; the input holds every earlier tool result.
 */
export async function agentStep(
  input: AgentStepInput,
  userId: string | null,
): Promise<GenerateJsonResult<AgentStepOutput>> {
  const capped: AgentStepInput = { ...input, question: input.question.trim().slice(0, QUESTION_MAX) };
  return generateJson<AgentStepOutput>({
    task: "agentStep",
    promptVersion: ASK_AGENT_PROMPT_VERSION,
    input: capped,
    schema: capped.mustAnswer ? AgentFinalStepOutputSchema : AgentStepOutputSchema,
    userId,
    systemInstruction: ASK_AGENT_SYSTEM,
    userPrompt: buildAskAgentPrompt(capped),
  });
}

/** Task: turn signals from the jobs a user saved and dismissed into at most 4 suggested preference changes. */
export async function learnPatterns(
  input: LearnPatternsInput,
  userId: string | null,
): Promise<GenerateJsonResult<LearnPatternsOutput>> {
  const capped: LearnPatternsInput = {
    ...input,
    signals: input.signals.slice(0, MAX_LEARN_SIGNALS).map((s) => ({
      ...s,
      value: s.value.slice(0, 80),
      example: s.example ? s.example.slice(0, MAX_SIGNAL_EXAMPLE_CHARS) : null,
    })),
  };
  return generateJson<LearnPatternsOutput>({
    task: "learnPatterns",
    promptVersion: LEARN_PATTERNS_PROMPT_VERSION,
    input: capped,
    schema: LearnPatternsOutputSchema,
    userId,
    systemInstruction: LEARN_PATTERNS_SYSTEM,
    userPrompt: buildLearnPatternsPrompt(capped),
  });
}

/** Task: a learning plan for the skills that would lift the most matches over a fit-score line (counts from code). */
export async function roadmapPlan(
  input: RoadmapPlanInput,
  userId: string | null,
): Promise<GenerateJsonResult<RoadmapPlanOutput>> {
  const capped: RoadmapPlanInput = {
    roles: input.roles.slice(0, 5).map((r) => r.slice(0, 80)),
    userSkills: input.userSkills.slice(0, 40).map((s) => s.slice(0, 60)),
    threshold: input.threshold,
    skills: input.skills.slice(0, MAX_PLAN_SKILLS).map((s) => ({
      ...s,
      skill: s.skill.slice(0, 60),
      exampleTitles: s.exampleTitles.slice(0, MAX_EXAMPLE_TITLES).map((x) => x.slice(0, 120)),
    })),
  };
  return generateJson<RoadmapPlanOutput>({
    task: "roadmapPlan",
    promptVersion: ROADMAP_PLAN_PROMPT_VERSION,
    input: capped,
    schema: RoadmapPlanOutputSchema,
    userId,
    systemInstruction: ROADMAP_PLAN_SYSTEM,
    userPrompt: buildRoadmapPlanPrompt(capped),
  });
}

const clip = (s: string, n: number) => s.slice(0, n);

/** Interview prep: likely questions for one job, each tied to a topic id code listed. One request, cached. */
export async function interviewQuestions(
  input: InterviewQuestionsInput,
  userId: string | null,
): Promise<GenerateJsonResult<InterviewQuestionsOutput>> {
  const capped: InterviewQuestionsInput = {
    job: { title: clip(input.job.title, 160), company: clip(input.job.company, 120) },
    topics: input.topics.slice(0, MAX_TOPICS).map((t) => ({
      ...t,
      label: clip(t.label, 160),
      quote: t.quote === null ? null : clip(t.quote, 240),
    })),
    userSkills: input.userSkills.slice(0, 40).map((s) => clip(s, 60)),
    posting: clip(input.posting, MAX_POSTING_CHARS),
  };
  return generateJson<InterviewQuestionsOutput>({
    task: "interviewQuestions",
    promptVersion: INTERVIEW_QUESTIONS_PROMPT_VERSION,
    input: capped,
    schema: InterviewQuestionsOutputSchema,
    userId,
    systemInstruction: INTERVIEW_QUESTIONS_SYSTEM,
    userPrompt: buildInterviewQuestionsPrompt(capped),
  });
}

/** Interview prep: scores one practice answer on a 1-5 rubric with quoted feedback. One request, cached. */
export async function interviewScore(
  input: InterviewScoreInput,
  userId: string | null,
): Promise<GenerateJsonResult<InterviewScoreOutput>> {
  const capped: InterviewScoreInput = {
    job: { title: clip(input.job.title, 160), company: clip(input.job.company, 120) },
    topic: { kind: input.topic.kind, label: clip(input.topic.label, 160) },
    question: clip(input.question, 300),
    answer: clip(input.answer, MAX_ANSWER_CHARS),
  };
  return generateJson<InterviewScoreOutput>({
    task: "interviewScore",
    promptVersion: INTERVIEW_SCORE_PROMPT_VERSION,
    input: capped,
    schema: InterviewScoreOutputSchema,
    userId,
    systemInstruction: INTERVIEW_SCORE_SYSTEM,
    userPrompt: buildInterviewScorePrompt(capped),
  });
}
