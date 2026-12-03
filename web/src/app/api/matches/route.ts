import { NextResponse } from "next/server";
import { z } from "zod";

import { handleApiError } from "@/server/api-response";
import { requireUser } from "@/server/auth";
import { query } from "@/server/db";

const MatchQueryRowSchema = z.object({
  id: z.coerce.number().int(),
  job_id: z.coerce.number().int(),
  score: z.coerce.number(),
  score_breakdown: z.record(z.string(), z.number()),
  explanation: z.unknown().nullable(),
  status: z.enum(["new", "saved", "dismissed", "applied"]),
  filtered_out: z.boolean(),
  filter_reason: z.string().nullable(),
  filter_override: z.boolean(),
  title: z.string(),
  company_name: z.string(),
  location: z.string().nullable(),
  is_remote: z.boolean(),
  employment_type: z.string().nullable(),
  seniority: z.string().nullable(),
  salary_min: z.coerce.number().int().nullable(),
  salary_max: z.coerce.number().int().nullable(),
  currency: z.string().nullable(),
  description_text: z.string(),
  skills: z.array(z.string()),
  apply_url: z.string(),
  posted_at: z.coerce.date().nullable(),
  quality_score: z.coerce.number().int(),
  flags: z.array(
    z.object({
      flag_type: z.string(),
      reason: z.string(),
    }),
  ),
});

/** List ranked matches (or filtered-out matches when filtered=1) for the signed-in user. */
export async function GET(request: Request): Promise<NextResponse> {
  try {
    const user = await requireUser(request);
    const { searchParams } = new URL(request.url);
    const filteredParam = searchParams.get("filtered");
    const wantFiltered = filteredParam === "1" || filteredParam === "true";

    const rows = await query(
      `
      SELECT
        m.id,
        m.job_id,
        m.score,
        m.score_breakdown,
        m.explanation,
        m.status,
        m.filtered_out,
        m.filter_reason,
        m.filter_override,
        j.title,
        c.name AS company_name,
        j.location,
        j.is_remote,
        j.employment_type,
        j.seniority,
        j.salary_min,
        j.salary_max,
        j.currency,
        j.description_text,
        j.skills,
        j.apply_url,
        j.posted_at,
        j.quality_score,
        COALESCE(
          JSON_AGG(
            JSON_BUILD_OBJECT('flag_type', jf.flag_type, 'reason', jf.reason)
          ) FILTER (WHERE jf.id IS NOT NULL),
          '[]'::json
        ) AS flags
      FROM matches m
      JOIN jobs j ON j.id = m.job_id
      JOIN companies c ON c.id = j.company_id
      LEFT JOIN job_flags jf ON jf.job_id = j.id
      WHERE m.user_id = $1::uuid
        AND m.filtered_out = $2
      GROUP BY m.id, j.id, c.name
      ORDER BY m.score DESC, m.id ASC
      LIMIT 250;
      `,
      [user.id, wantFiltered],
      MatchQueryRowSchema,
    );

    return NextResponse.json({
      data: rows.map((r) => ({
        id: r.id,
        jobId: r.job_id,
        score: r.score,
        scoreBreakdown: r.score_breakdown,
        explanation: r.explanation,
        status: r.status,
        filteredOut: r.filtered_out,
        filterReason: r.filter_reason,
        filterOverride: r.filter_override,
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
          descriptionText: r.description_text,
          skills: r.skills,
          applyUrl: r.apply_url,
          postedAt: r.posted_at?.toISOString() ?? null,
          qualityScore: r.quality_score,
          flags: r.flags,
        },
      })),
    });
  } catch (err) {
    return handleApiError(err, "Failed to load matches");
  }
}
