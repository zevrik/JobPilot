import "server-only";

import { z } from "zod";

import { query } from "@/server/db";

export { buildCacheKey, canonicalizeJson } from "@/server/llm/cache-key";

const CacheRowSchema = z.object({
  response: z.unknown(),
  hit_count: z.coerce.number().int(),
});

export interface CacheHitResult<T> {
  data: T;
  hitCount: number;
}

/** Look up an LLM cache entry and increment its hit counter on hit. */
export async function lookupCache<T>(
  key: string,
  schema: z.ZodType<T>,
): Promise<CacheHitResult<T> | null> {
  const rows = await query(
    `
    UPDATE llm_cache
    SET hit_count = hit_count + 1,
        last_hit_at = now()
    WHERE key = $1
    RETURNING response, hit_count;
    `,
    [key],
    CacheRowSchema,
  );

  const row = rows[0];
  if (!row) {
    return null;
  }
  const parsed = schema.safeParse(row.response);
  if (!parsed.success) {
    // A row that no longer matches the schema (e.g. after a schema change) is not a usable hit:
    // purge it so the caller regenerates and re-stores a valid response.
    await query("DELETE FROM llm_cache WHERE key = $1;", [key], z.looseObject({}));
    return null;
  }
  return {
    data: parsed.data,
    hitCount: row.hit_count,
  };
}

/** Persist a validated LLM response in llm_cache. */
export async function storeCache(params: {
  key: string;
  task: string;
  model: string;
  promptVersion: string;
  response: unknown;
}): Promise<void> {
  await query(
    `
    INSERT INTO llm_cache (key, task, model, prompt_version, response, hit_count, created_at, last_hit_at)
    VALUES ($1, $2, $3, $4, $5::jsonb, 0, now(), now())
    ON CONFLICT (key) DO UPDATE SET
      response = EXCLUDED.response,
      last_hit_at = now();
    `,
    [
      params.key,
      params.task,
      params.model,
      params.promptVersion,
      JSON.stringify(params.response),
    ],
    z.looseObject({}),
  );
}
