import "server-only";

import { z } from "zod";

import { query } from "@/server/db";
import { composeDigest, DIGEST_MAX_JOBS, type DigestEmail, type DigestJob } from "@/server/digest/compose";
import type { EmailSender } from "@/server/digest/send";
import { loadCandidateJobs, loadRankingInputs, toRankableJob } from "@/server/matches/refresh";
import { rankJob } from "@/server/ranking/score";

/** Jobs below this fit score are not worth an email. */
export const DIGEST_MIN_SCORE = 50;
/** At most this many jobs from one company, so one big hirer does not fill the email. */
export const DIGEST_MAX_PER_COMPANY = 2;
/** Users handled per run (the rest go first next run: ordered by oldest email). */
export const DIGEST_MAX_USERS = 50;
/** Stop starting new users after this long, well inside the route's 300 s limit. */
export const DIGEST_DEADLINE_MS = 240_000;

const DAY_MS = 86_400_000;

/**
 * Jobs first seen after this time are "new" for the email: since the last email, but never more than 14 days
 * back (after a pause the email stays short), and 7 days for a first email.
 */
export function digestSince(lastSentAt: Date | null, now: Date): Date {
  const oldest = new Date(now.getTime() - 14 * DAY_MS);
  const since = lastSentAt ?? new Date(now.getTime() - 7 * DAY_MS);
  return since < oldest ? oldest : since;
}

export function unsubscribeUrls(appUrl: string, token: string) {
  const t = encodeURIComponent(token);
  return { page: `${appUrl}/digest/unsubscribe?token=${t}`, oneClick: `${appUrl}/api/digest/unsubscribe?token=${t}` };
}

/**
 * The best new jobs for one user: first seen after `since`, ranked with the same rules as Matches, not
 * filtered out, at least DIGEST_MIN_SCORE, not already saved, applied or dismissed, and at most 2 per company.
 * Read-only: the user's matches are not changed.
 */
export async function selectDigestJobs(userId: string, since: Date, now: Date = new Date()): Promise<DigestJob[]> {
  const { preferences, userSkills } = await loadRankingInputs(userId);
  const [candidates, acted] = await Promise.all([
    loadCandidateJobs(preferences, userSkills, { includeStale: false }, since),
    query(
      "SELECT job_id FROM matches WHERE user_id = $1::uuid AND status <> 'new';",
      [userId],
      z.object({ job_id: z.coerce.number().int() }),
    ),
  ]);
  const seen = new Set(acted.map((r) => r.job_id));
  const ranked = candidates
    .filter((row) => !seen.has(row.id))
    .map((row) => ({ row, ranked: rankJob(toRankableJob(row), preferences, userSkills, {}, now) }))
    .filter(({ ranked }) => !ranked.filteredOut && ranked.score >= DIGEST_MIN_SCORE)
    .sort((a, b) => b.ranked.score - a.ranked.score || b.row.id - a.row.id);
  const perCompany = new Map<string, number>();
  const best = ranked
    .filter(({ row }) => {
      const key = row.company_name.trim().toLowerCase();
      const n = perCompany.get(key) ?? 0;
      perCompany.set(key, n + 1);
      return n < DIGEST_MAX_PER_COMPANY;
    })
    .slice(0, DIGEST_MAX_JOBS);
  if (best.length === 0) return [];

  const links = await query(
    "SELECT id, apply_url FROM jobs WHERE id = ANY($1::bigint[]);",
    [best.map((b) => b.row.id)],
    z.object({ id: z.coerce.number().int(), apply_url: z.string() }),
  );
  const urlById = new Map(links.map((l) => [l.id, l.apply_url]));
  return best.map(({ row, ranked }) => ({
    title: row.title,
    company: row.company_name,
    location: row.location,
    isRemote: row.is_remote,
    score: ranked.score,
    salaryMin: row.salary_min,
    salaryMax: row.salary_max,
    currency: row.currency,
    applyUrl: urlById.get(row.id) ?? "",
  }));
}

const DigestUserSchema = z.object({
  id: z.string(),
  email: z.string().nullable(),
  display_name: z.string().nullable(),
  digest_token: z.string(),
  digest_last_sent_at: z.coerce.date().nullable(),
});

/** What this week's email would contain for one user (Settings preview). Never sends. */
export async function previewDigest(
  userId: string,
  appUrl: string,
  now: Date = new Date(),
): Promise<DigestEmail & { jobCount: number; since: string }> {
  const rows = await query(
    "SELECT id, email, display_name, digest_token, digest_last_sent_at FROM users WHERE id = $1::uuid;",
    [userId],
    DigestUserSchema,
  );
  const user = rows[0];
  if (!user) throw new Error("User not found");
  const since = digestSince(null, now);
  const jobs = await selectDigestJobs(userId, since, now);
  const email = composeDigest({ jobs, appUrl, unsubscribeUrl: unsubscribeUrls(appUrl, user.digest_token).page, name: user.display_name });
  return { ...email, jobCount: jobs.length, since: since.toISOString() };
}

export interface DigestRunResult {
  dryRun: boolean;
  eligible: number;
  sent: number;
  /** Dry run only: emails that would have been sent. */
  wouldSend: number;
  noNewJobs: number;
  /** Claimed by a concurrent run, or turned off meanwhile. */
  skipped: number;
  failed: number;
  timeUp: boolean;
}

/**
 * Send the weekly email to everyone who turned it on and has preferences (at most once every 6 days).
 * Each user is claimed by stamping digest_last_sent_at before sending, so two overlapping runs cannot both
 * send; a failed send restores the previous stamp so the next run retries. With no sender this is a dry run.
 */
export async function runWeeklyDigest({
  sender,
  appUrl,
  now = new Date(),
  maxUsers = DIGEST_MAX_USERS,
  deadlineMs = DIGEST_DEADLINE_MS,
}: {
  sender: EmailSender | null;
  appUrl: string;
  now?: Date;
  maxUsers?: number;
  deadlineMs?: number;
}): Promise<DigestRunResult> {
  const started = Date.now();
  const users = await query(
    `
    SELECT u.id, u.email, u.display_name, u.digest_token, u.digest_last_sent_at
    FROM users u
    JOIN preferences p ON p.user_id = u.id
    WHERE u.digest_enabled
      AND u.email IS NOT NULL
      AND (u.digest_last_sent_at IS NULL OR u.digest_last_sent_at < now() - interval '6 days')
    ORDER BY u.digest_last_sent_at NULLS FIRST, u.created_at
    LIMIT $1;
    `,
    [maxUsers],
    DigestUserSchema,
  );
  const result: DigestRunResult = {
    dryRun: sender === null,
    eligible: users.length,
    sent: 0,
    wouldSend: 0,
    noNewJobs: 0,
    skipped: 0,
    failed: 0,
    timeUp: false,
  };

  for (const user of users) {
    if (Date.now() - started > deadlineMs) {
      result.timeUp = true;
      break;
    }
    try {
      const jobs = await selectDigestJobs(user.id, digestSince(user.digest_last_sent_at, now), now);
      if (jobs.length === 0) {
        result.noNewJobs += 1;
        continue;
      }
      if (!sender) {
        result.wouldSend += 1;
        continue;
      }
      const claim = await query(
        `
        WITH prev AS (
          SELECT id, digest_last_sent_at AS prev FROM users
          WHERE id = $1::uuid
            AND digest_enabled
            AND (digest_last_sent_at IS NULL OR digest_last_sent_at < now() - interval '6 days')
          FOR UPDATE
        )
        UPDATE users u SET digest_last_sent_at = now() FROM prev WHERE u.id = prev.id
        RETURNING prev.prev;
        `,
        [user.id],
        z.object({ prev: z.coerce.date().nullable() }),
      );
      if (claim.length === 0) {
        result.skipped += 1;
        continue;
      }
      const urls = unsubscribeUrls(appUrl, user.digest_token);
      const email = composeDigest({ jobs, appUrl, unsubscribeUrl: urls.page, name: user.display_name });
      try {
        await sender({
          to: user.email as string,
          ...email,
          unsubscribePostUrl: urls.oneClick,
          idempotencyKey: `digest-${user.id}-${now.toISOString().slice(0, 10)}`,
        });
        result.sent += 1;
      } catch (err) {
        await query(
          "UPDATE users SET digest_last_sent_at = $2::timestamptz WHERE id = $1::uuid RETURNING id;",
          [user.id, claim[0].prev?.toISOString() ?? null],
          z.object({ id: z.string() }),
        );
        throw err;
      }
    } catch (err) {
      result.failed += 1;
      // The user id only: no email address in logs.
      console.error(`[digest] user ${user.id}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return result;
}
