import "server-only";

import { z } from "zod";

import { query, withTransaction } from "@/server/db";
import { LlmBudgetError } from "@/server/llm/budget";
import { ParsedPreferencesSchema, type ParsedPreferences } from "@/server/llm/schemas";
import { buildFallbackExplanation, explainMatch } from "@/server/llm/tasks";
import { loadMeaningScores } from "@/server/matches/meaning";
import {
  candidatePriorityTerms,
  filterTermPatternSource,
  normalizeFilterTerm,
  rankJob,
  TITLE_TOKEN_SPLIT,
  type RankableJob,
} from "@/server/ranking/score";

export interface RefreshOptions {
  includeStale: boolean;
  hideRepost: boolean;
}

/** Most jobs scored per refresh (each one becomes a matches row for the user). */
export const MAX_CANDIDATES = 2000;

export interface RefreshResult {
  candidates: number;
  matched: number;
  filteredOut: number;
  inserted: number;
  pruned: number;
  explainedTop: number;
  /** Candidates that got a meaning score (both the job and the profile have an embedding). */
  meaningScored: number;
  budgetNotice: string | null;
}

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
  currency: z.string().nullable(),
  term_mentions: z.record(z.string(), z.coerce.number().int()),
  skills: z.array(z.string()),
  posted_at: z.coerce.date().nullable(),
  first_seen_at: z.coerce.date(),
  status: z.string(),
  quality_score: z.coerce.number().int(),
  flags: z.array(z.string()),
});

const PrefRowSchema = z.object({
  parsed: ParsedPreferencesSchema,
  raw_text: z.string(),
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

/** The user's parsed preferences, their own words, and ranking skills (defaults when not set yet). */
export async function loadRankingInputs(
  userId: string,
): Promise<{ preferences: ParsedPreferences; userSkills: string[]; rawText: string }> {
  const [prefRows, profileRows] = await Promise.all([
    query("SELECT parsed, raw_text FROM preferences WHERE user_id = $1::uuid;", [userId], PrefRowSchema),
    query("SELECT skills FROM user_profiles WHERE user_id = $1::uuid;", [userId], ProfileSkillsSchema),
  ]);
  return {
    preferences: prefRows[0]?.parsed ?? ParsedPreferencesSchema.parse({}),
    userSkills: profileRows[0]?.skills ?? [],
    rawText: prefRows[0]?.raw_text ?? "",
  };
}

export type CandidateJobRow = z.infer<typeof CandidateJobRowSchema>;

/**
 * Jobs to score for one user: listed in the last 7 days (max 2,000). When more qualify than the cap, the most
 * relevant are kept: jobs matching the work mode first, then most target-role words in the title, then most of
 * the user's skills, then newest. (Ordering by last_seen_at alone was arbitrary: the nightly run stamps every
 * listed job at once, so most new and on-target postings were never scored.) `firstSeenAfter` limits it to jobs
 * first seen after that time (the weekly email).
 */
export async function loadCandidateJobs(
  preferences: ParsedPreferences,
  userSkills: string[],
  options: Pick<RefreshOptions, "includeStale">,
  firstSeenAfter?: Date,
): Promise<CandidateJobRow[]> {
  // Ranking reads the description only to count mentions of excluded industries and words to avoid. Counting in
  // SQL (same pattern as the TS ranker) avoids shipping ~5 MB of descriptions per refresh, which took 4-20s over
  // the network versus well under a second for the counts.
  const mentionTerms = [
    ...new Set(
      [...preferences.excluded_industries, ...preferences.excluded_terms].map(normalizeFilterTerm).filter(Boolean),
    ),
  ];
  const mentionPatterns = mentionTerms.map(filterTermPatternSource);
  const priority = candidatePriorityTerms(preferences, userSkills);
  const statuses = options.includeStale ? ["active", "stale"] : ["active"];

  return query(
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
      j.currency,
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
      ) AS term_mentions,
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
    WHERE j.status = ANY($5::text[])
      AND j.last_seen_at >= now() - interval '7 days'
      AND ($8::timestamptz IS NULL OR j.first_seen_at > $8::timestamptz)
    GROUP BY j.id, c.name
    ORDER BY
      -- Jobs that pass the work-mode hard filter first, so the cap is not spent on jobs that would be filtered out.
      CASE $7::text
        WHEN 'remote' THEN j.is_remote
        WHEN 'onsite' THEN NOT j.is_remote
        ELSE true
      END DESC,
      cardinality(ARRAY(
        SELECT unnest($3::text[])
        INTERSECT
        SELECT unnest(regexp_split_to_array(lower(j.title), $6::text))
      )) DESC,
      cardinality(ARRAY(
        SELECT unnest($4::text[])
        INTERSECT
        SELECT lower(btrim(s)) FROM unnest(j.skills) AS s
      )) DESC,
      COALESCE(j.posted_at, j.first_seen_at) DESC,
      j.id DESC
    LIMIT ${MAX_CANDIDATES};
    `,
    [
      mentionTerms,
      mentionPatterns,
      priority.roleTokens,
      priority.skills,
      statuses,
      TITLE_TOKEN_SPLIT,
      preferences.work_mode ?? "any",
      firstSeenAfter?.toISOString() ?? null,
    ],
    CandidateJobRowSchema,
  );
}

/** Map a candidate row to the ranker's input. */
export function toRankableJob(row: CandidateJobRow): RankableJob {
  return {
    id: row.id,
    title: row.title,
    companyName: row.company_name,
    location: row.location,
    isRemote: row.is_remote,
    employmentType: row.employment_type,
    seniority: row.seniority,
    salaryMin: row.salary_min,
    salaryMax: row.salary_max,
    descriptionTermMentions: row.term_mentions,
    skills: row.skills,
    postedAt: row.posted_at,
    firstSeenAt: row.first_seen_at,
    status: row.status,
    qualityScore: row.quality_score,
    flags: row.flags,
  };
}

/**
 * Re-score candidate jobs (see loadCandidateJobs) for one user and explain the top 3 matches.
 * Shared by POST /api/matches/refresh and the demo seed script.
 */
export async function refreshMatchesForUser(userId: string, options: RefreshOptions): Promise<RefreshResult> {
  const inputs = await loadRankingInputs(userId);
  const { preferences, userSkills } = inputs;
  const candidatesLoading = loadCandidateJobs(preferences, userSkills, options);
  // Shown next to the rule-based score; it does not change the ranking. The profile embedding starts now, alongside
  // the candidate query (it never throws: if the candidates fail, the error surfaces from the await below).
  const meaningLoading = loadMeaningScores(
    userId,
    inputs,
    candidatesLoading.then((rows) => rows.map((c) => c.id)),
  );
  const candidates = await candidatesLoading;
  const meaning = await meaningLoading;
  const now = new Date();

  const jobIds: number[] = [];
  const scores: number[] = [];
  const breakdowns: string[] = [];
  const filteredFlags: boolean[] = [];
  const filterReasons: Array<string | null> = [];
  const meaningScores: Array<number | null> = [];

  for (const row of candidates) {
    const ranked = rankJob(toRankableJob(row), preferences, userSkills, options, now);

    jobIds.push(row.id);
    scores.push(ranked.score);
    breakdowns.push(JSON.stringify(ranked.scoreBreakdown));
    filteredFlags.push(ranked.filteredOut);
    filterReasons.push(ranked.filterReason);
    meaningScores.push(meaning.scores.get(row.id) ?? null);
  }

  // Write scores in one transaction: update rows that exist, insert only new ones (an upsert
  // would burn a bigserial id per candidate on every refresh), then drop stale untouched rows.
  const written = await withTransaction(async (tx) => {
    const rowSchema = z.object({ filtered_out: z.boolean() });
    const updated = await tx(
      `
      UPDATE matches m
      SET score = t.score,
          score_breakdown = t.score_breakdown,
          -- A user's "Show anyway" keeps the job visible; the reason is kept for the UI.
          filtered_out = t.filtered_out AND NOT m.filter_override,
          filter_reason = t.filter_reason,
          meaning_score = t.meaning_score,
          -- Inputs (preferences, skills, job) may have changed; identical inputs re-explain from llm_cache.
          explanation = NULL,
          updated_at = now()
      FROM unnest($2::bigint[], $3::numeric[], $4::jsonb[], $5::boolean[], $6::text[], $7::numeric[])
        AS t(job_id, score, score_breakdown, filtered_out, filter_reason, meaning_score)
      WHERE m.user_id = $1::uuid AND m.job_id = t.job_id
      RETURNING m.filtered_out;
      `,
      [userId, jobIds, scores, breakdowns, filteredFlags, filterReasons, meaningScores],
      rowSchema,
    );
    const inserted = await tx(
      `
      INSERT INTO matches (user_id, job_id, score, score_breakdown, status, filtered_out, filter_reason, meaning_score)
      SELECT $1::uuid, t.job_id, t.score, t.score_breakdown, 'new', t.filtered_out, t.filter_reason, t.meaning_score
      FROM unnest($2::bigint[], $3::numeric[], $4::jsonb[], $5::boolean[], $6::text[], $7::numeric[])
        AS t(job_id, score, score_breakdown, filtered_out, filter_reason, meaning_score)
      WHERE NOT EXISTS (
        SELECT 1 FROM matches m WHERE m.user_id = $1::uuid AND m.job_id = t.job_id
      )
      ON CONFLICT (user_id, job_id) DO NOTHING
      RETURNING filtered_out;
      `,
      [userId, jobIds, scores, breakdowns, filteredFlags, filterReasons, meaningScores],
      rowSchema,
    );
    // Drop untouched matches whose job is no longer a candidate; keep anything the user acted on (wrote notes on,
    // tailored a resume for, or prepared an interview for).
    const pruned = await tx(
      `
      DELETE FROM matches
      WHERE user_id = $1::uuid
        AND status = 'new'
        AND NOT filter_override
        AND notes IS NULL
        AND NOT EXISTS (SELECT 1 FROM resume_tailorings t WHERE t.match_id = matches.id)
        AND NOT EXISTS (SELECT 1 FROM interview_preps ip WHERE ip.match_id = matches.id)
        AND NOT (job_id = ANY($2::bigint[]))
      RETURNING id;
      `,
      [userId, jobIds],
      z.object({ id: z.coerce.number().int() }),
    );
    return { rows: [...updated, ...inserted], inserted: inserted.length, pruned: pruned.length };
  });

  const matchedCount = written.rows.filter((r) => !r.filtered_out).length;
  const filteredOutCount = written.rows.length - matchedCount;

  // Explain the top 3 visible (not filtered, not dismissed) matches. Calls run in parallel; each reserves its own budget slot.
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
      -- Dismissed jobs are hidden from the ranked list, so they must not use up the top-3 slots.
      AND m.status <> 'dismissed'
    ORDER BY m.score DESC, m.id ASC
    LIMIT 3;
    `,
    [userId],
    TopMatchRowSchema,
  );

  const explained = await Promise.all(
    topMatches
      .filter((top) => top.explanation === null)
      .map(async (top) => {
        let budgetBlocked = false;
        let explanation;
        try {
          explanation = (
            await explainMatch({
              preferences,
              userSkills,
              job: {
                title: top.title,
                company: top.company_name,
                skills: top.skills,
                description: top.description_text,
              },
              userId: userId,
            })
          ).data;
        } catch (err) {
          budgetBlocked = err instanceof LlmBudgetError;
          explanation = buildFallbackExplanation({
            preferences,
            userSkills,
            job: { title: top.title, company: top.company_name, skills: top.skills },
          });
        }
        await query(
          "UPDATE matches SET explanation = $1::jsonb, updated_at = now() WHERE id = $2::bigint AND user_id = $3::uuid;",
          [JSON.stringify(explanation), top.match_id, userId],
          z.looseObject({}),
        );
        return { budgetBlocked };
      }),
  );
  const budgetExceeded = explained.some((e) => e.budgetBlocked);
  const explainedCount = explained.length;

  return {
    candidates: candidates.length,
    matched: matchedCount,
    filteredOut: filteredOutCount,
    inserted: written.inserted,
    pruned: written.pruned,
    explainedTop: explainedCount,
    meaningScored: meaning.scores.size,
    budgetNotice: budgetExceeded
      ? "Daily Gemini quota reached; deterministic fallback explanations were used."
      : null,
  };
}
