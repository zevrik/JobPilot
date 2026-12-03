import { NextResponse } from "next/server";
import { z } from "zod";

import { handleApiError } from "@/server/api-response";
import { requireUser } from "@/server/auth";
import { query } from "@/server/db";
import { LlmBudgetError } from "@/server/llm/budget";
import { ParsedPreferencesSchema } from "@/server/llm/schemas";
import { buildFallbackExplanation, explainMatch } from "@/server/llm/tasks";
import { rankJob } from "@/server/ranking/score";

const RefreshBodySchema = z
  .object({
    hideStale: z.boolean().optional().default(false),
    hideRepost: z.boolean().optional().default(false),
  })
  .optional()
  .default({ hideStale: false, hideRepost: false });

const CandidateJobRowSchema = z.object({
  id: z.coerce.number().int(),
  title: z.string(),
  company_name: z.string(),
  location: z.string().nullable(),
  is_remote: z.boolean(),
  employment_type: z.string().nullable(),
  seniority: z.string().nullable(),
  salary_min: z.coerce.number().int().nullable(),
  salary_max: z.coerce.number().int().nullable(),
  description_text: z.string(),
  skills: z.array(z.string()),
  posted_at: z.coerce.date().nullable(),
  first_seen_at: z.coerce.date(),
  status: z.string(),
  quality_score: z.coerce.number().int(),
  flags: z.array(z.string()),
});

const PrefRowSchema = z.object({
  parsed: ParsedPreferencesSchema,
});

const ProfileSkillsSchema = z.object({
  skills: z.array(z.string()),
});

const TopMatchRowSchema = z.object({
  match_id: z.coerce.number().int(),
  title: z.string(),
  company_name: z.string(),
  skills: z.array(z.string()),
  description_text: z.string(),
  explanation: z.unknown().nullable(),
});

/** Re-score recent active jobs (last 7 days, max 2,000) and explain the top 3 matches. */
export async function POST(request: Request): Promise<NextResponse> {
  try {
    const user = await requireUser(request);

    let rawBody: unknown = {};
    const text = await request.text();
    if (text.trim()) {
      try {
        rawBody = JSON.parse(text);
      } catch {
        rawBody = {};
      }
    }
    const options = RefreshBodySchema.parse(rawBody);

    const [prefRows, profileRows, candidates] = await Promise.all([
      query(
        "SELECT parsed FROM preferences WHERE user_id = $1::uuid;",
        [user.id],
        PrefRowSchema,
      ),
      query(
        "SELECT skills FROM user_profiles WHERE user_id = $1::uuid;",
        [user.id],
        ProfileSkillsSchema,
      ),
      query(
        `
        SELECT
          j.id,
          j.title,
          c.name AS company_name,
          j.location,
          j.is_remote,
          j.employment_type,
          j.seniority,
          j.salary_min,
          j.salary_max,
          j.description_text,
          j.skills,
          j.posted_at,
          j.first_seen_at,
          j.status,
          j.quality_score,
          COALESCE(
            ARRAY_AGG(jf.flag_type) FILTER (WHERE jf.flag_type IS NOT NULL),
            '{}'::text[]
          ) AS flags
        FROM jobs j
        JOIN companies c ON c.id = j.company_id
        LEFT JOIN job_flags jf ON jf.job_id = j.id
        WHERE j.status = 'active'
          AND j.last_seen_at >= now() - interval '7 days'
        GROUP BY j.id, c.name
        ORDER BY j.last_seen_at DESC
        LIMIT 2000;
        `,
        [],
        CandidateJobRowSchema,
      ),
    ]);

    const preferences = prefRows[0]?.parsed ?? ParsedPreferencesSchema.parse({});
    const userSkills = profileRows[0]?.skills ?? [];
    const now = new Date();

    const jobIds: number[] = [];
    const scores: number[] = [];
    const breakdowns: string[] = [];
    const filteredFlags: boolean[] = [];
    const filterReasons: Array<string | null> = [];

    let matchedCount = 0;
    let filteredOutCount = 0;

    for (const row of candidates) {
      const ranked = rankJob(
        {
          id: row.id,
          title: row.title,
          companyName: row.company_name,
          location: row.location,
          isRemote: row.is_remote,
          employmentType: row.employment_type,
          seniority: row.seniority,
          salaryMin: row.salary_min,
          salaryMax: row.salary_max,
          descriptionText: row.description_text,
          skills: row.skills,
          postedAt: row.posted_at,
          firstSeenAt: row.first_seen_at,
          status: row.status,
          qualityScore: row.quality_score,
          flags: row.flags,
        },
        preferences,
        userSkills,
        options,
        now,
      );

      jobIds.push(row.id);
      scores.push(ranked.score);
      breakdowns.push(JSON.stringify(ranked.scoreBreakdown));
      filteredFlags.push(ranked.filteredOut);
      filterReasons.push(ranked.filterReason);

      if (ranked.filteredOut) {
        filteredOutCount += 1;
      } else {
        matchedCount += 1;
      }
    }

    if (jobIds.length > 0) {
      await query(
        `
        INSERT INTO matches (
          user_id, job_id, score, score_breakdown, status, filtered_out, filter_reason, created_at, updated_at
        )
        SELECT
          $1::uuid,
          t.job_id,
          t.score,
          t.score_breakdown,
          'new',
          t.filtered_out,
          t.filter_reason,
          now(),
          now()
        FROM unnest(
          $2::bigint[],
          $3::numeric[],
          $4::jsonb[],
          $5::boolean[],
          $6::text[]
        ) AS t(job_id, score, score_breakdown, filtered_out, filter_reason)
        ON CONFLICT (user_id, job_id) DO UPDATE SET
          score = EXCLUDED.score,
          score_breakdown = EXCLUDED.score_breakdown,
          filtered_out = EXCLUDED.filtered_out,
          filter_reason = EXCLUDED.filter_reason,
          updated_at = now();
        `,
        [user.id, jobIds, scores, breakdowns, filteredFlags, filterReasons],
        z.object({}).passthrough(),
      );
    }

    // Generate AI explanations for the top 3 non-filtered matches lacking one
    const topMatches = await query(
      `
      SELECT
        m.id AS match_id,
        j.title,
        c.name AS company_name,
        j.skills,
        j.description_text,
        m.explanation
      FROM matches m
      JOIN jobs j ON j.id = m.job_id
      JOIN companies c ON c.id = j.company_id
      WHERE m.user_id = $1::uuid
        AND m.filtered_out = false
      ORDER BY m.score DESC
      LIMIT 3;
      `,
      [user.id],
      TopMatchRowSchema,
    );

    let budgetExceeded = false;
    let explainedCount = 0;

    for (const top of topMatches) {
      if (top.explanation !== null) continue;
      let explanationData;
      try {
        const res = await explainMatch({
          preferences,
          userSkills,
          job: {
            title: top.title,
            company: top.company_name,
            skills: top.skills,
            description: top.description_text,
          },
          userId: user.id,
        });
        explanationData = res.data;
      } catch (err) {
        if (err instanceof LlmBudgetError) {
          budgetExceeded = true;
        }
        explanationData = buildFallbackExplanation({
          preferences,
          userSkills,
          job: {
            title: top.title,
            company: top.company_name,
            skills: top.skills,
          },
        });
      }

      await query(
        "UPDATE matches SET explanation = $1::jsonb, updated_at = now() WHERE id = $2::bigint AND user_id = $3::uuid;",
        [JSON.stringify(explanationData), top.match_id, user.id],
        z.object({}).passthrough(),
      );
      explainedCount += 1;
    }

    return NextResponse.json({
      data: {
        candidates: candidates.length,
        matched: matchedCount,
        filteredOut: filteredOutCount,
        explainedTop: explainedCount,
        budgetNotice: budgetExceeded
          ? "Daily Gemini quota reached; deterministic fallback explanations were used."
          : null,
      },
    });
  } catch (err) {
    return handleApiError(err, "Failed to refresh matches");
  }
}
