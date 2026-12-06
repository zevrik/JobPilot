import "server-only";

import { z } from "zod";

import { DECODED_SUMMARY_SQL, toDecodedSummary } from "@/server/decoder/result";
import { ExplainMatchOutputSchema } from "@/server/llm/schemas";

/** Shared SELECT for match list/detail queries; callers append WHERE/GROUP BY/ORDER BY. */
export const MATCH_LIST_SELECT = `
  SELECT
    m.id,
    m.job_id,
    m.score,
    m.score_breakdown,
    m.meaning_score,
    m.explanation,
    m.status,
    m.filtered_out,
    m.filter_reason,
    m.filter_override,
    m.applied_at,
    m.notes,
    j.title,
    c.name AS company_name,
    j.location,
    j.is_remote,
    j.employment_type,
    j.seniority,
    j.salary_min,
    j.salary_max,
    j.currency,
    j.skills,
    j.apply_url,
    j.posted_at,
    j.quality_score,
    ${DECODED_SUMMARY_SQL},
    COALESCE(
      JSON_AGG(JSON_BUILD_OBJECT('flag_type', jf.flag_type, 'reason', jf.reason))
        FILTER (WHERE jf.id IS NOT NULL),
      '[]'::json
    ) AS flags
  FROM matches m
  JOIN jobs j ON j.id = m.job_id
  JOIN companies c ON c.id = j.company_id
  LEFT JOIN job_flags jf ON jf.job_id = j.id
`;

export const MatchListRowSchema = z.object({
  id: z.coerce.number().int(),
  job_id: z.coerce.number().int(),
  score: z.coerce.number(),
  score_breakdown: z.record(z.string(), z.number()),
  meaning_score: z.coerce.number().nullable(),
  explanation: z.unknown().nullable(),
  status: z.enum(["new", "saved", "dismissed", "applied"]),
  filtered_out: z.boolean(),
  filter_reason: z.string().nullable(),
  filter_override: z.boolean(),
  applied_at: z.coerce.date().nullable(),
  notes: z.string().nullable(),
  title: z.string(),
  company_name: z.string(),
  location: z.string().nullable(),
  is_remote: z.boolean(),
  employment_type: z.string().nullable(),
  seniority: z.string().nullable(),
  salary_min: z.coerce.number().int().nullable(),
  salary_max: z.coerce.number().int().nullable(),
  currency: z.string().nullable(),
  skills: z.array(z.string()),
  apply_url: z.string(),
  posted_at: z.coerce.date().nullable(),
  quality_score: z.coerce.number().int(),
  /** Parsed leniently by toDecodedSummary: a malformed decoding shows as none. */
  decoded: z.unknown().optional(),
  flags: z.array(z.object({ flag_type: z.string(), reason: z.string() })),
});

export type MatchListRow = z.infer<typeof MatchListRowSchema>;

/** Map a DB row to the camelCase API shape; malformed stored explanations become null. */
export function toMatchListItem(r: MatchListRow) {
  const explanation = ExplainMatchOutputSchema.safeParse(r.explanation);
  return {
    id: r.id,
    jobId: r.job_id,
    score: r.score,
    scoreBreakdown: r.score_breakdown,
    meaningScore: r.meaning_score,
    explanation: explanation.success ? explanation.data : null,
    status: r.status,
    filteredOut: r.filtered_out,
    filterReason: r.filter_reason,
    filterOverride: r.filter_override,
    appliedAt: r.applied_at?.toISOString() ?? null,
    notes: r.notes,
    job: {
      title: r.title,
      company: r.company_name,
      location: r.location,
      isRemote: r.is_remote,
      employmentType: r.employment_type,
      seniority: r.seniority,
      salaryMin: r.salary_min,
      salaryMax: r.salary_max,
      currency: r.currency,
      skills: r.skills,
      applyUrl: r.apply_url,
      postedAt: r.posted_at?.toISOString() ?? null,
      qualityScore: r.quality_score,
      flags: r.flags,
      decoded: toDecodedSummary(r.decoded ?? null),
    },
  };
}
