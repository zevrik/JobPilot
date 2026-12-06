import "server-only";

import { z } from "zod";

import { query, type QueryFn } from "@/server/db";
import { EMBEDDING } from "@/server/embeddings/config";

/**
 * Gemini list prices in US dollars per million tokens (standard tier, paid), checked on the date below. JobPilot runs
 * on the free tier, so what it actually pays is $0: these turn token counts into what the same traffic would cost on
 * the paid tier. Update the date and the numbers together.
 */
export const PRICING = {
  asOf: "2026-12-05",
  source: "https://ai.google.dev/gemini-api/docs/pricing",
  perMillionTokens: {
    "gemini-3.5-flash-lite": { input: 0.3, output: 2.5 },
  } as Record<string, { input: number; output: number }>,
};

/** Days of AI events the report card looks back over. */
export const USAGE_WINDOW_DAYS = 30;
const CACHE_MS = 10 * 60 * 1000;

const num = z.coerce.number();
const numOrNull = z.coerce.number().nullable();

const TotalsRow = z.object({
  requests: num,
  answered: num,
  cache_hits: num,
  errors: num,
  budget_blocked: num,
  fallbacks: num,
  active_users: num,
  timed: num,
  p50: numOrNull,
  p95: numOrNull,
});

const TaskRow = z.object({
  task: z.string(),
  requests: num,
  cache_hits: num,
  timed: num,
  p50: numOrNull,
  p95: numOrNull,
});

const JobsRow = z.object({
  active: num,
  embedded: num,
  without_listed_skills: num,
  decoded: num,
  listed_salary: num,
  stated_salary: num,
  estimated: num,
  lines_kept: num,
  lines_dropped: num,
});

const ModelRow = z.object({
  model: z.string(),
  user_in: num,
  user_out: num,
  other_in: num,
  other_out: num,
});

export interface AiUsage {
  windowDays: number;
  /** Every AI request in the window (mock answers excluded), including cache hits, errors and budget refusals. */
  requests: number;
  /** Requests that got a valid answer, from the model or the cache. */
  answered: number;
  cacheHits: number;
  errors: number;
  budgetBlocked: number;
  /** Answers that came from the backup model after the main one refused or failed. */
  fallbacks: number;
  /** Response times of answers the model gave (cache hits excluded). */
  latencyMs: { p50: number | null; p95: number | null; timed: number };
  byTask: {
    task: string;
    requests: number;
    cacheHits: number;
    timed: number;
    p50: number | null;
    p95: number | null;
  }[];
  /** Signed-in people who made at least one AI request in the window. */
  activeUsers: number;
  tokens: {
    /** Requests made for a signed-in person. */
    user: { input: number; output: number };
    /** Requests not tied to a person: the AI test set and other offline runs. */
    other: { input: number; output: number };
  };
  /** Average per active person, with the paid-tier estimate (null when a model used has no price on file). */
  perUser: { input: number; output: number; estUsd: number | null } | null;
  /** Paid-tier estimate for all requests in the window. */
  estUsdTotal: number | null;
  models: string[];
  unpricedModels: string[];
  pricing: { asOf: string; source: string };
  /** Jobs ranked today (active, listed in the last 7 days): how many have a meaning vector, and how many name none of the 42 listed skills. */
  jobs: { active: number; embedded: number; withoutListedSkills: number; model: string };
  /**
   * The posting decoder over the same jobs: how many are decoded, salaries in the board's fields vs stated in the text
   * vs estimated, and AI lines kept or removed by the quote check.
   */
  decoder: {
    decoded: number;
    listedSalary: number;
    statedSalary: number;
    estimated: number;
    linesKept: number;
    linesDropped: number;
  };
}

const WINDOW = `created_at > now() - make_interval(days => $1) AND model NOT LIKE 'mock%'`;
const TIMED = `NOT cache_hit AND status IN ('ok', 'fallback_used') AND latency_ms IS NOT NULL`;

function cost(model: string, input: number, output: number): number | null {
  if (input === 0 && output === 0) return 0;
  const price = PRICING.perMillionTokens[model];
  return price
    ? (input * price.input + output * price.output) / 1_000_000
    : null;
}

const sumOrNull = (values: (number | null)[]) =>
  values.some((v) => v === null)
    ? null
    : values.reduce<number>((a, v) => a + (v ?? 0), 0);

/** AI usage over the last 30 days from the request log (aggregates only: no per-person rows leave this function). */
export async function loadAiUsage(
  run: QueryFn = query,
  days = USAGE_WINDOW_DAYS,
): Promise<AiUsage> {
  // One after another: a cache miss on the public page uses one pooled connection, not three.
  const totalsRows = await run(
    `
      SELECT
        count(*) AS requests,
        count(*) FILTER (WHERE status IN ('ok', 'fallback_used')) AS answered,
        count(*) FILTER (WHERE cache_hit) AS cache_hits,
        count(*) FILTER (WHERE status = 'error') AS errors,
        count(*) FILTER (WHERE status = 'budget_blocked') AS budget_blocked,
        count(*) FILTER (WHERE status = 'fallback_used') AS fallbacks,
        count(DISTINCT user_id) AS active_users,
        count(*) FILTER (WHERE ${TIMED}) AS timed,
        percentile_disc(0.5) WITHIN GROUP (ORDER BY latency_ms) FILTER (WHERE ${TIMED}) AS p50,
        percentile_disc(0.95) WITHIN GROUP (ORDER BY latency_ms) FILTER (WHERE ${TIMED}) AS p95
      FROM llm_events
      WHERE ${WINDOW};
      `,
    [days],
    TotalsRow,
  );
  const taskRows = await run(
    `
      SELECT
        task,
        count(*) AS requests,
        count(*) FILTER (WHERE cache_hit) AS cache_hits,
        count(*) FILTER (WHERE ${TIMED}) AS timed,
        percentile_disc(0.5) WITHIN GROUP (ORDER BY latency_ms) FILTER (WHERE ${TIMED}) AS p50,
        percentile_disc(0.95) WITHIN GROUP (ORDER BY latency_ms) FILTER (WHERE ${TIMED}) AS p95
      FROM llm_events
      WHERE ${WINDOW}
      GROUP BY task
      ORDER BY count(*) DESC, task;
      `,
    [days],
    TaskRow,
  );
  const modelRows = await run(
    `
      SELECT
        model,
        coalesce(sum(tokens_in) FILTER (WHERE user_id IS NOT NULL), 0) AS user_in,
        coalesce(sum(tokens_out) FILTER (WHERE user_id IS NOT NULL), 0) AS user_out,
        coalesce(sum(tokens_in) FILTER (WHERE user_id IS NULL), 0) AS other_in,
        coalesce(sum(tokens_out) FILTER (WHERE user_id IS NULL), 0) AS other_out
      FROM llm_events
      WHERE ${WINDOW}
      GROUP BY model
      ORDER BY model;
      `,
    [days],
    ModelRow,
  );
  const jobRows = await run(
    `
      SELECT
        count(*) AS active,
        count(je.job_id) AS embedded,
        count(*) FILTER (WHERE cardinality(j.skills) = 0) AS without_listed_skills,
        count(jd.job_id) AS decoded,
        count(*) FILTER (WHERE j.salary_min IS NOT NULL OR j.salary_max IS NOT NULL) AS listed_salary,
        count(jd.salary_min) AS stated_salary,
        count(jd.estimate_low) AS estimated,
        COALESCE(sum(
          jsonb_array_length(jd.result->'mustHave') + jsonb_array_length(jd.result->'niceToHave')
          + jsonb_array_length(jd.result->'signals')
        ), 0) AS lines_kept,
        COALESCE(sum((jd.result->>'dropped')::int), 0) AS lines_dropped
      FROM jobs j
      LEFT JOIN job_embeddings je ON je.job_id = j.id AND je.model = $1
      LEFT JOIN job_decodings jd ON jd.job_id = j.id
      WHERE j.status = 'active' AND j.last_seen_at >= now() - interval '7 days';
      `,
    [EMBEDDING.model],
    JobsRow,
  );
  const jobs = jobRows[0] ?? JobsRow.parse({
    active: 0,
    embedded: 0,
    without_listed_skills: 0,
    decoded: 0,
    listed_salary: 0,
    stated_salary: 0,
    estimated: 0,
    lines_kept: 0,
    lines_dropped: 0,
  });

  const t =
    totalsRows[0] ??
    TotalsRow.parse({
      requests: 0,
      answered: 0,
      cache_hits: 0,
      errors: 0,
      budget_blocked: 0,
      fallbacks: 0,
      active_users: 0,
      timed: 0,
      p50: null,
      p95: null,
    });
  const sum = (pick: (r: z.infer<typeof ModelRow>) => number) =>
    modelRows.reduce((a, r) => a + pick(r), 0);
  const user = { input: sum((r) => r.user_in), output: sum((r) => r.user_out) };
  const other = {
    input: sum((r) => r.other_in),
    output: sum((r) => r.other_out),
  };
  const userUsd = sumOrNull(
    modelRows.map((r) => cost(r.model, r.user_in, r.user_out)),
  );
  const totalUsd = sumOrNull(
    modelRows.map((r) =>
      cost(r.model, r.user_in + r.other_in, r.user_out + r.other_out),
    ),
  );
  const unpricedModels = modelRows
    .filter(
      (r) =>
        r.user_in + r.user_out + r.other_in + r.other_out > 0 &&
        !PRICING.perMillionTokens[r.model],
    )
    .map((r) => r.model);

  return {
    windowDays: days,
    requests: t.requests,
    answered: t.answered,
    cacheHits: t.cache_hits,
    errors: t.errors,
    budgetBlocked: t.budget_blocked,
    fallbacks: t.fallbacks,
    latencyMs: { p50: t.p50, p95: t.p95, timed: t.timed },
    byTask: taskRows.map((r) => ({
      task: r.task,
      requests: r.requests,
      cacheHits: r.cache_hits,
      timed: r.timed,
      p50: r.p50,
      p95: r.p95,
    })),
    activeUsers: t.active_users,
    tokens: { user, other },
    perUser:
      t.active_users > 0
        ? {
            input: Math.round(user.input / t.active_users),
            output: Math.round(user.output / t.active_users),
            estUsd: userUsd === null ? null : userUsd / t.active_users,
          }
        : null,
    estUsdTotal: totalUsd,
    models: modelRows.map((r) => r.model),
    unpricedModels,
    pricing: { asOf: PRICING.asOf, source: PRICING.source },
    jobs: { active: jobs.active, embedded: jobs.embedded, withoutListedSkills: jobs.without_listed_skills, model: EMBEDDING.model },
    decoder: {
      decoded: jobs.decoded,
      listedSalary: jobs.listed_salary,
      statedSalary: jobs.stated_salary,
      estimated: jobs.estimated,
      linesKept: jobs.lines_kept,
      linesDropped: jobs.lines_dropped,
    },
  };
}

let cached: { at: number; value: AiUsage } | null = null;

/** loadAiUsage, reused for 10 minutes so a busy public page does not query the log on every visit. */
export async function getAiUsage(now = Date.now()): Promise<AiUsage> {
  if (cached && now - cached.at < CACHE_MS) return cached.value;
  const value = await loadAiUsage();
  cached = { at: now, value };
  return value;
}

/** For tests. */
export function clearAiUsageCache(): void {
  cached = null;
}
