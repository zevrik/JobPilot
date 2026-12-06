import { z } from "zod";

export const WorkModeSchema = z.enum(["remote", "hybrid", "onsite", "any"]);

export const ParsedPreferencesSchema = z.object({
  roles: z.array(z.string()).default([]),
  seniority: z.array(z.string()).default([]),
  work_mode: WorkModeSchema.default("any"),
  locations: z.array(z.string()).default([]),
  must_have_skills: z.array(z.string()).default([]),
  nice_to_have_skills: z.array(z.string()).default([]),
  excluded_industries: z.array(z.string()).default([]),
  excluded_companies: z.array(z.string()).default([]),
  /** Words that hide a job when its title or description mentions them; added by the user, never by the text parser. */
  excluded_terms: z.array(z.string()).default([]),
  min_salary: z.number().int().nonnegative().nullable().default(null),
  employment_types: z.array(z.string()).default([]),
});

export type ParsedPreferences = z.infer<typeof ParsedPreferencesSchema>;

/** What Gemini fills when it parses preference text: everything except words to avoid, so the parse contract is unchanged. */
export const ParsePreferencesOutputSchema = ParsedPreferencesSchema.omit({ excluded_terms: true });
export type ParsePreferencesOutput = z.infer<typeof ParsePreferencesOutputSchema>;

export const ExtractSkillsOutputSchema = z.object({
  skills: z.array(z.string()),
});

export type ExtractSkillsOutput = z.infer<typeof ExtractSkillsOutputSchema>;

export const GapImportanceSchema = z.enum(["high", "medium", "low"]);

export const SkillGapItemSchema = z.object({
  skill: z.string(),
  importance: GapImportanceSchema,
  suggestion: z.string(),
});

export const ExplainMatchOutputSchema = z.object({
  summary: z.string().max(200),
  why_fit: z.array(z.string()).max(3),
  gaps: z.array(SkillGapItemSchema),
});

export type ExplainMatchOutput = z.infer<typeof ExplainMatchOutputSchema>;

export const ResumeTipSchema = z.object({
  title: z.string().min(1).max(80),
  detail: z.string().min(1).max(280),
});

export const ResumeTipsOutputSchema = z.object({
  tips: z.array(ResumeTipSchema).min(1).max(5),
});

export type ResumeTipsOutput = z.infer<typeof ResumeTipsOutputSchema>;

export const TailorBulletsOutputSchema = z.object({
  bullets: z
    .array(
      z.object({
        id: z.string().max(10),
        rewritten: z.string().min(1).max(400),
        job_keywords: z.array(z.string().max(60)).max(8),
      }),
    )
    .max(12),
});

export type TailorBulletsOutput = z.infer<typeof TailorBulletsOutputSchema>;

export const VerifyTailoringOutputSchema = z.object({
  checks: z
    .array(
      z.object({
        id: z.string().max(10),
        unsupported: z.array(z.string().max(120)).max(8),
        elsewhere: z.array(z.string().max(120)).max(8),
      }),
    )
    .max(12),
});

export type VerifyTailoringOutput = z.infer<typeof VerifyTailoringOutputSchema>;

/** Tools the Ask JobPilot agent can call; "answer" ends the run. */
export const AGENT_TOOL_NAMES = ["search_jobs", "explain_match", "compare_jobs"] as const;
export type AgentToolName = (typeof AGENT_TOOL_NAMES)[number];

const MatchStatusSchema = z.enum(["new", "saved", "applied", "dismissed"]);

export const AgentSearchArgsSchema = z.object({
  keywords: z.string().max(100).optional(),
  remote_only: z.boolean().optional(),
  min_salary: z.number().int().min(0).max(10_000_000).optional(),
  currency: z.string().max(3).optional(),
  statuses: z.array(MatchStatusSchema).max(4).optional(),
  min_score: z.number().min(0).max(100).optional(),
  sort: z.enum(["score", "newest", "salary"]).optional(),
  include_filtered_out: z.boolean().optional(),
  limit: z.number().int().min(1).max(8).optional(),
});

export type AgentSearchArgsInput = z.infer<typeof AgentSearchArgsSchema>;

const AgentAnswerSchema = z.object({
  summary: z.string().min(1).max(800),
  picks: z
    .array(z.object({ match_id: z.number().int().min(1), reason: z.string().min(1).max(240) }))
    .max(5),
});

const AgentThoughtSchema = z.string().min(1).max(240);

/** Field each tool needs; the arguments' meaning is checked when the tool runs (errors go back to the model). */
const TOOL_FIELD = {
  search_jobs: "search",
  explain_match: "match_id",
  compare_jobs: "match_ids",
  answer: "answer",
} as const;

/** One agent step: a tool call with its arguments, or the final answer. */
export const AgentStepOutputSchema = z
  .object({
    thought: AgentThoughtSchema,
    tool: z.enum([...AGENT_TOOL_NAMES, "answer"]),
    search: AgentSearchArgsSchema.optional(),
    match_id: z.number().int().min(1).optional(),
    match_ids: z.array(z.number().int().min(1)).max(5).optional(),
    answer: AgentAnswerSchema.optional(),
  })
  // A missing field fails validation, so generateJson asks the model to repair the step.
  .superRefine((step, ctx) => {
    const field = TOOL_FIELD[step.tool];
    if (step[field] === undefined) {
      ctx.addIssue({ code: "custom", path: [field], message: `${step.tool} needs "${field}"` });
    }
  });

export type AgentStepOutput = z.infer<typeof AgentStepOutputSchema>;

/** The last step allows only the answer, so a run always ends with one. */
export const AgentFinalStepOutputSchema = z.object({
  thought: AgentThoughtSchema,
  tool: z.enum(["answer"]),
  answer: AgentAnswerSchema,
});

export type LlmTaskName =
  | "parsePreferences"
  | "extractSkills"
  | "explainMatch"
  | "resumeTips"
  | "tailorBullets"
  | "verifyTailoring"
  | "agentStep"
  | "learnPatterns"
  | "roadmapPlan"
  | "interviewQuestions"
  | "interviewScore";

/** Embedding requests (web/src/server/llm/embed.ts): logged and cached like the tasks above, never schema JSON. */
export type EmbedTaskName = "embedProfile" | "embedJob";

/** Every task name the AI log records. */
export type LlmEventTask = LlmTaskName | EmbedTaskName;

/** Preference changes JobPilot may suggest from the jobs a user saved and dismissed (see web/src/server/learn/). */
export const LEARN_CHANGE_KINDS = [
  "avoid_term",
  "exclude_industry",
  "exclude_company",
  "add_role",
  "add_skill",
  "set_work_mode",
] as const;
export type LearnChangeKind = (typeof LEARN_CHANGE_KINDS)[number];

export const LearnPatternsOutputSchema = z.object({
  suggestions: z
    .array(
      z.object({
        signal: z.string().min(1).max(8),
        insight: z.string().min(1).max(240),
        change: z.object({ kind: z.enum(LEARN_CHANGE_KINDS), value: z.string().min(1).max(80) }),
      }),
    )
    .max(4),
});
export type LearnPatternsOutput = z.infer<typeof LearnPatternsOutputSchema>;

/** A learning plan for the skills that would lift the most matches (the counts come from code, not from here). */
export const RoadmapPlanOutputSchema = z.object({
  plans: z
    .array(
      z.object({
        skill: z.string().min(1).max(60),
        why: z.string().min(1).max(320),
        steps: z.array(z.string().min(1).max(200)).min(1).max(5),
        project: z.string().min(1).max(260),
      }),
    )
    .max(3),
});
export type RoadmapPlanOutput = z.infer<typeof RoadmapPlanOutputSchema>;

/** Likely interview questions, each tied to a topic id that code listed (see web/src/server/interview/). */
export const InterviewQuestionsOutputSchema = z.object({
  questions: z
    .array(
      z.object({
        topic: z.string().min(1).max(12),
        question: z.string().min(1).max(300),
        why: z.string().min(1).max(240),
        tip: z.string().min(1).max(300),
      }),
    )
    .max(10),
});
export type InterviewQuestionsOutput = z.infer<typeof InterviewQuestionsOutputSchema>;

const RubricScore = z.number().int().min(1).max(5);

/** One practice answer scored on a 1-5 rubric, with feedback that quotes the answer (checked by code). */
export const InterviewScoreOutputSchema = z.object({
  relevance: RubricScore,
  specifics: RubricScore,
  structure: RubricScore,
  feedback: z
    .array(
      z.object({
        kind: z.enum(["strength", "improve"]),
        quote: z.string().min(1).max(300),
        comment: z.string().min(1).max(300),
      }),
    )
    .max(5),
  follow_up: z.string().max(300).nullable(),
});
export type InterviewScoreOutput = z.infer<typeof InterviewScoreOutputSchema>;
