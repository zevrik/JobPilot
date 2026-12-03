import { NextResponse } from "next/server";
import { z } from "zod";

import { BadRequestError, handleApiError } from "@/server/api-response";
import { requireUser } from "@/server/auth";
import { query } from "@/server/db";
import { LlmBudgetError } from "@/server/llm/budget";
import { ParsedPreferencesSchema } from "@/server/llm/schemas";
import { buildFallbackExplanation, explainMatch } from "@/server/llm/tasks";
import {
  industryTermPatternSource,
  normalizeIndustryTerm,
  rankJob,
} from "@/server/ranking/score";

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
  industry_mentions: z.record(z.string(), z.coerce.number().int()),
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

    // The body is optional; an empty body means default options, malformed JSON is a 400.
    let rawBody: unknown = undefined;
    const text = await request.text();
    if (text.trim()) {
      try {
        rawBody = JSON.parse(text);
      } catch {
        throw new BadRequestError("Malformed JSON request body");
      }
    }
    const options = RefreshBodySchema.parse(rawBody);

    const [prefRows, profileRows] = await Promise.all([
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
    ]);
    const preferences = prefRows[0]?.parsed ?? ParsedPreferencesSchema.parse({});
    const userSkills = profileRows[0]?.skills ?? [];

    // Ranking reads the description only to count excluded-industry mentions. Counting in SQL
    // (same pattern as the TS ranker) avoids shipping ~5 MB of descriptions per refresh, which
    // took 4-20s over the network versus well under a second for the counts.
    const industryTerms = [
      ...new Set(preferences.excluded_industries.map(normalizeIndustryTerm).filter(Boolean)),
    ];
    const industryPatterns = industryTerms.map(industryTermPatternSource);

    const candidates = await query(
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
        COALESCE(
          (
            SELECT jsonb_object_agg(
              t.term,
              (
                SELECT count(*)
                FROM regexp_matches(lower(j.description_text), t.pattern, 'g')
              )
            )
            FROM unnest($1::text[], $2::text[]) AS t(term, pattern)
          ),
          '{}'::jsonb
        ) AS industry_mentions,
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
      [industryTerms, industryPatterns],
      CandidateJobRowSchema,
    );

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
          descriptionIndustryMentions: row.industry_mentions,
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
          -- Inputs (preferences, skills, job) may have changed; re-explaining identical inputs is an llm_cache hit.
          explanation = NULL,
          updated_at = now();
        `,
        [user.id, jobIds, scores, breakdowns, filteredFlags, filterReasons],
        z.looseObject({}),
      );
    }

    // Drop untouched matches whose job is no longer a candidate; keep anything the user acted on.
    const pruned = await query(
      `
      DELETE FROM matches
      WHERE user_id = $1::uuid
        AND status = 'new'
        AND NOT (job_id = ANY($2::bigint[]))
      RETURNING id;
      `,
      [user.id, jobIds],
      z.object({ id: z.coerce.number().int() }),
    );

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
        z.looseObject({}),
      );
      explainedCount += 1;
    }

    return NextResponse.json({
      data: {
        candidates: candidates.length,
        matched: matchedCount,
        filteredOut: filteredOutCount,
        pruned: pruned.length,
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
