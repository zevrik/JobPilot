/**
 * Manual live Gemini smoke test through the production code path (parsePreferences -> generateJson
 * -> llm_cache/llm_events). Run only via `LLM_MODE=live node scripts/smoke-gemini.mjs` with a human
 * present; the default Vitest config (`*.test.ts`) and CI never pick this file up.
 */
import { afterAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";

vi.mock("server-only", () => ({}));

import { getServerEnv } from "@/lib/env";
import { getPool, query } from "@/server/db";
import { buildCacheKey } from "@/server/llm/cache-key";
import { PARSE_PREFERENCES_PROMPT_VERSION } from "@/server/llm/prompts/parse-preferences";
import { parsePreferences } from "@/server/llm/tasks";

const SAMPLE =
  "Remote senior backend engineer using Python, PostgreSQL, and Docker; min $140k; smoke-check";

afterAll(async () => {
  await getPool().end();
});

describe("live Gemini smoke (manual only)", () => {
  it("parses once live, then serves the identical request from llm_cache", async () => {
    const env = getServerEnv();
    expect(env.LLM_MODE).toBe("live");
    const model = env.GEMINI_MODEL;
    if (!model) throw new Error("GEMINI_MODEL must be set for the live smoke test.");

    // Force a fresh miss for this fixed input so the run always proves one live call.
    const key = buildCacheKey({
      task: "parsePreferences",
      promptVersion: PARSE_PREFERENCES_PROMPT_VERSION,
      model,
      input: { rawText: SAMPLE },
    });
    await query("DELETE FROM llm_cache WHERE key = $1;", [key], z.looseObject({}));
    const before = await query(
      "SELECT COALESCE(max(id), 0) AS id FROM llm_events;",
      [],
      z.object({ id: z.coerce.number().int() }),
    );

    const startedAt = Date.now();
    const first = await parsePreferences(SAMPLE, null);
    const liveMs = Date.now() - startedAt;
    const second = await parsePreferences(SAMPLE, null);

    const events = await query(
      "SELECT cache_hit, status, model FROM llm_events WHERE id > $1 ORDER BY id;",
      [before[0]?.id ?? 0],
      z.object({ cache_hit: z.boolean(), status: z.string(), model: z.string() }),
    );
    const liveCalls = events.filter((e) => !e.cache_hit).length;

    console.info(
      `[smoke] parsePreferences live model=${first.model} ${liveMs}ms schema=valid` +
        ` roles=${JSON.stringify(first.data.roles)} work_mode=${first.data.work_mode}`,
    );
    console.info(`[smoke] parsePreferences cache=HIT hit_count=${second.hitCount}`);
    console.info(`[smoke] llm_events: live_calls=${liveCalls} total_events=${events.length}`);

    expect(first.cacheHit).toBe(false);
    expect(second.cacheHit).toBe(true);
    expect(second.data).toEqual(first.data);
    expect(liveCalls).toBe(1);
    expect(events.map((e) => e.status)).toEqual([first.fallbackUsed ? "fallback_used" : "ok", "ok"]);
  }, 90_000);
});
