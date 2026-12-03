import { NextResponse } from "next/server";
import { z } from "zod";

import { getServerEnv } from "@/lib/env";
import { query } from "@/server/db";

const PipelineRunSchema = z.object({
  id: z.coerce.number().int(),
  started_at: z.coerce.date(),
  finished_at: z.coerce.date().nullable(),
  status: z.string(),
  trigger: z.string(),
  stats: z.record(z.string(), z.unknown()),
});

const JobSummarySchema = z.object({
  active_jobs: z.coerce.number().int(),
  distinct_companies: z.coerce.number().int(),
  distinct_sources: z.coerce.number().int(),
});

const LlmSummarySchema = z.object({
  total_events: z.coerce.number().int(),
  cache_hits: z.coerce.number().int(),
  live_calls_today: z.coerce.number().int(),
});

/** Public pipeline and LLM telemetry summary endpoint (never exposes secrets or user data). */
export async function GET(): Promise<NextResponse> {
  try {
    const env = getServerEnv();
    const [runs, jobStats, llmStats] = await Promise.all([
      query(
        `
        SELECT id, started_at, finished_at, status, trigger, stats
        FROM pipeline_runs
        ORDER BY id DESC
        LIMIT 14;
        `,
        [],
        PipelineRunSchema,
      ),
      query(
        `
        SELECT
          COUNT(*) FILTER (WHERE status = 'active') AS active_jobs,
          COUNT(DISTINCT company_id) FILTER (WHERE status = 'active') AS distinct_companies,
          COUNT(DISTINCT source_id) FILTER (WHERE status = 'active') AS distinct_sources
        FROM jobs;
        `,
        [],
        JobSummarySchema,
      ),
      query(
        `
        SELECT
          COUNT(*) FILTER (WHERE status <> 'budget_blocked') AS total_events,
          COUNT(*) FILTER (WHERE status <> 'budget_blocked' AND cache_hit = true) AS cache_hits,
          COUNT(*) FILTER (
            WHERE created_at >= date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
              AND cache_hit = false
              AND model NOT LIKE 'mock%'
              AND status IN ('ok', 'error', 'fallback_used')
          ) AS live_calls_today
        FROM llm_events;
        `,
        [],
        LlmSummarySchema,
      ),
    ]);

    const latestRun = runs[0] ?? null;
    const js = jobStats[0] ?? { active_jobs: 0, distinct_companies: 0, distinct_sources: 0 };
    const ls = llmStats[0] ?? { total_events: 0, cache_hits: 0, live_calls_today: 0 };
    const cacheHitRate =
      ls.total_events > 0 ? Number((ls.cache_hits / ls.total_events).toFixed(3)) : 0;

    return NextResponse.json({
      data: {
        latestRun: latestRun
          ? {
              id: latestRun.id,
              startedAt: latestRun.started_at.toISOString(),
              finishedAt: latestRun.finished_at?.toISOString() ?? null,
              status: latestRun.status,
              trigger: latestRun.trigger,
              stats: latestRun.stats,
            }
          : null,
        recentRuns: runs.map((r) => ({
          id: r.id,
          startedAt: r.started_at.toISOString(),
          finishedAt: r.finished_at?.toISOString() ?? null,
          status: r.status,
          trigger: r.trigger,
          stats: r.stats,
        })),
        counts: {
          activeJobs: js.active_jobs,
          distinctCompanies: js.distinct_companies,
          distinctSources: js.distinct_sources,
        },
        llm: {
          cacheHitRate,
          totalEvents: ls.total_events,
          liveCallsToday: ls.live_calls_today,
          dailyBudget: env.LLM_DAILY_BUDGET,
        },
      },
    });
  } catch {
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: "Failed to load pipeline status" } },
      { status: 500 },
    );
  }
}
