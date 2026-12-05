import "server-only";

import { z } from "zod";

import { getServerEnv } from "@/lib/env";
import { query, withTransaction } from "@/server/db";
import type { LlmEventTask } from "@/server/llm/schemas";

export type LlmEventStatus = "ok" | "error" | "budget_blocked" | "fallback_used";

/** Arbitrary constant key for the transaction-scoped advisory lock that serializes reservations. */
const BUDGET_LOCK_KEY = 5_150_001;

const BudgetCountSchema = z.object({
  global_today: z.coerce.number().int(),
  user_today: z.coerce.number().int(),
});

const EventIdSchema = z.object({ id: z.coerce.number().int() });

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

export interface LlmEventFields {
  userId: string | null;
  task: LlmEventTask;
  model: string;
  promptVersion: string;
}

/**
 * Counts live Gemini calls today in UTC: not cache hits, not mock generations (model 'mock...'),
 * and including `error` rows because those still spent quota.
 */
const COUNT_TODAY_SQL = `
  SELECT
    COUNT(*) FILTER (
      WHERE created_at >= date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
        AND cache_hit = false
        AND model NOT LIKE 'mock%'
        AND status IN ('ok', 'error', 'fallback_used')
    ) AS global_today,
    COUNT(*) FILTER (
      WHERE created_at >= date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
        AND cache_hit = false
        AND model NOT LIKE 'mock%'
        AND status IN ('ok', 'error', 'fallback_used')
        AND ($1::uuid IS NOT NULL AND user_id = $1::uuid)
    ) AS user_today
  FROM llm_events;
`;

function budgetMessage(snapshot: BudgetSnapshot, userId: string | null): string | null {
  if (snapshot.globalToday >= snapshot.globalBudget) {
    return `Daily global Gemini budget exhausted (${snapshot.globalToday}/${snapshot.globalBudget})`;
  }
  if (userId && snapshot.userToday >= snapshot.userLimit) {
    return `Daily user Gemini limit exhausted (${snapshot.userToday}/${snapshot.userLimit})`;
  }
  return null;
}

/**
 * Atomically check today's global and per-user live-call budget and, if allowed, reserve one
 * call by inserting its llm_events row (status 'error' until finalized, so a crashed call still
 * counts). An advisory lock serializes reservations so concurrent requests cannot overshoot.
 * Over budget: records a 'budget_blocked' event and throws LlmBudgetError.
 */
export async function reserveLiveCall(
  fields: LlmEventFields,
): Promise<{ eventId: number; snapshot: BudgetSnapshot }> {
  const env = getServerEnv();
  const outcome = await withTransaction(async (tx) => {
    await tx("SELECT pg_advisory_xact_lock($1);", [BUDGET_LOCK_KEY], z.looseObject({}));
    const row = (await tx(COUNT_TODAY_SQL, [fields.userId], BudgetCountSchema))[0] ?? {
      global_today: 0,
      user_today: 0,
    };
    const snapshot: BudgetSnapshot = {
      globalToday: row.global_today,
      globalBudget: env.LLM_DAILY_BUDGET,
      userToday: row.user_today,
      userLimit: env.LLM_USER_DAILY_LIMIT,
    };
    const blocked = budgetMessage(snapshot, fields.userId);
    const inserted = await tx(
      `
      INSERT INTO llm_events (user_id, task, model, prompt_version, cache_hit, status)
      VALUES ($1::uuid, $2, $3, $4, false, $5)
      RETURNING id;
      `,
      [fields.userId, fields.task, fields.model, fields.promptVersion, blocked ? "budget_blocked" : "error"],
      EventIdSchema,
    );
    return { snapshot, blocked, eventId: inserted[0]?.id ?? 0 };
  });

  console.info(
    `[budget] live_calls_today=${outcome.snapshot.globalToday}/${outcome.snapshot.globalBudget}` +
      `  user_calls_today=${outcome.snapshot.userToday}/${outcome.snapshot.userLimit}` +
      (outcome.blocked ? "  -> blocked" : "  -> reserved"),
  );

  if (outcome.blocked) {
    throw new LlmBudgetError({ message: outcome.blocked, ...outcome.snapshot });
  }
  return { eventId: outcome.eventId, snapshot: outcome.snapshot };
}

/** Finalize a reserved live-call event with its real outcome. */
export async function finalizeLlmEvent(
  eventId: number,
  params: {
    model: string;
    status: Exclude<LlmEventStatus, "budget_blocked">;
    latencyMs: number;
    tokensIn: number | null;
    tokensOut: number | null;
  },
): Promise<void> {
  await query(
    `
    UPDATE llm_events
    SET model = $2, status = $3, latency_ms = $4, tokens_in = $5, tokens_out = $6
    WHERE id = $1;
    `,
    [eventId, params.model, params.status, params.latencyMs, params.tokensIn, params.tokensOut],
    z.looseObject({}),
  );
}

/** Record a non-live LLM event (cache hit or mock generation) in llm_events. */
export async function recordLlmEvent(
  params: LlmEventFields & {
    cacheHit: boolean;
    status: LlmEventStatus;
    latencyMs: number | null;
    tokensIn: number | null;
    tokensOut: number | null;
  },
): Promise<void> {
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
    z.looseObject({}),
  );
}
