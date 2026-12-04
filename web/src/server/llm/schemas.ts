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
  min_salary: z.number().int().nonnegative().nullable().default(null),
  employment_types: z.array(z.string()).default([]),
});

export type ParsedPreferences = z.infer<typeof ParsedPreferencesSchema>;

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

export type LlmTaskName =
  | "parsePreferences"
  | "extractSkills"
  | "explainMatch"
  | "resumeTips"
  | "tailorBullets"
  | "verifyTailoring";
