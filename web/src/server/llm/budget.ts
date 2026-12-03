import "server-only";

import { z } from "zod";

import { getServerEnv } from "@/lib/env";
import { query } from "@/server/db";
import type { LlmTaskName } from "@/server/llm/schemas";

export type LlmEventStatus = "ok" | "error" | "budget_blocked" | "fallback_used";

const BudgetCountSchema = z.object({
  global_today: z.coerce.number().int(),
  user_today: z.coerce.number().int(),
});

/** Error thrown when global or per-user daily live Gemini quota is exhausted. */
export class LlmBudgetError extends Error {
  readonly status = 429;
  readonly code = "LLM_BUDGET_EXCEEDED";
  readonly globalToday: number;
  readonly globalBudget: number;
  readonly userToday: number;
  readonly userLimit: number;

  constructor(params: {
    message: string;
    globalToday: number;
    globalBudget: number;
    userToday: number;
    userLimit: number;
  }) {
    super(params.message);
    this.name = "LlmBudgetError";
    this.globalToday = params.globalToday;
    this.globalBudget = params.globalBudget;
    this.userToday = params.userToday;
    this.userLimit = params.userLimit;
  }
}

export interface BudgetSnapshot {
  globalToday: number;
  globalBudget: number;
  userToday: number;
  userLimit: number;
}

/** Check today's UTC live Gemini call counts against configured global & per-user limits. */
export async function checkBudget(userId: string | null): Promise<BudgetSnapshot> {
  const env = getServerEnv();
  const rows = await query(
    `
    SELECT
      COUNT(*) FILTER (
        WHERE created_at >= date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
          AND cache_hit = false
          AND status IN ('ok', 'error', 'fallback_used')
      ) AS global_today,
      COUNT(*) FILTER (
        WHERE created_at >= date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
          AND cache_hit = false
          AND status IN ('ok', 'error', 'fallback_used')
          AND ($1::uuid IS NOT NULL AND user_id = $1::uuid)
      ) AS user_today
    FROM llm_events;
    `,
    [userId],
    BudgetCountSchema,
  );

  const row = rows[0] ?? { global_today: 0, user_today: 0 };
  const snapshot: BudgetSnapshot = {
    globalToday: row.global_today,
    globalBudget: env.LLM_DAILY_BUDGET,
    userToday: row.user_today,
    userLimit: env.LLM_USER_DAILY_LIMIT,
  };

  if (snapshot.globalToday >= snapshot.globalBudget) {
    throw new LlmBudgetError({
      message: `Daily global Gemini budget exhausted (${snapshot.globalToday}/${snapshot.globalBudget})`,
      ...snapshot,
    });
  }
  if (userId && snapshot.userToday >= snapshot.userLimit) {
    throw new LlmBudgetError({
      message: `Daily user Gemini limit exhausted (${snapshot.userToday}/${snapshot.userLimit})`,
      ...snapshot,
    });
  }

  return snapshot;
}

/** Record an LLM invocation event in llm_events. */
export async function recordLlmEvent(params: {
  userId: string | null;
  task: LlmTaskName;
  model: string;
  promptVersion: string;
  cacheHit: boolean;
  status: LlmEventStatus;
  latencyMs: number | null;
  tokensIn: number | null;
  tokensOut: number | null;
}): Promise<void> {
  await query(
    `
    INSERT INTO llm_events (
      user_id, task, model, prompt_version, cache_hit, status, latency_ms, tokens_in, tokens_out
    )
    VALUES ($1::uuid, $2, $3, $4, $5, $6, $7, $8, $9);
    `,
    [
      params.userId,
      params.task,
      params.model,
      params.promptVersion,
      params.cacheHit,
      params.status,
      params.latencyMs,
      params.tokensIn,
      params.tokensOut,
    ],
    z.object({}).passthrough(),
  );
}
