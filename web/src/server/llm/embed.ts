import "server-only";

import { GoogleGenAI } from "@google/genai";
import { z } from "zod";

import { getServerEnv } from "@/lib/env";
import { EMBEDDING, MOCK_EMBEDDING_MODEL } from "@/server/embeddings/config";
import { mockEmbedding, normalizeVector } from "@/server/embeddings/vector";
import { finalizeLlmEvent, LlmBudgetError, recordLlmEvent, reserveLiveCall } from "@/server/llm/budget";
import { buildCacheKey, lookupCache, storeCache } from "@/server/llm/cache";
import type { EmbedTaskName } from "@/server/llm/schemas";

/** Stored as llm_events.prompt_version / llm_cache.prompt_version for embedding requests. */
export const EMBED_VERSION = "v1";
const EMBED_TIMEOUT_MS = 20_000;
/** Most texts in one request (the API's batch limit). */
export const EMBED_BATCH = 100;

/** "query" for a person's profile, "document" for a job: Gemini embeds the two sides of a search differently. */
export type EmbedKind = "query" | "document";

const VectorSchema = z.array(z.number()).length(EMBEDDING.dimensions);

export interface EmbedResult {
  vectors: number[][];
  /** The model id the vectors belong to ("mock-embedding" in LLM_MODE=mock). */
  model: string;
  cacheHits: number;
  /** Requests sent to Gemini during this call. */
  liveRequests: number;
}

function logEmbed(task: string, detail: string): void {
  console.info(`[llm] task=${task} ${detail}`);
}

/**
 * Embed texts with the AI cache, mock mode, the daily budget and the request log, like generateJson. Each text is
 * cached on its own; the misses go to Gemini in batches of up to 100, and each batch counts as one request against
 * the daily budget. Throws LlmBudgetError when the budget is used up (callers treat the score as unavailable).
 */
export async function embedTexts(params: {
  task: EmbedTaskName;
  kind: EmbedKind;
  texts: string[];
  userId: string | null;
  sdkFactory?: (apiKey: string) => GoogleGenAI;
}): Promise<EmbedResult> {
  const env = getServerEnv();
  const isMock = env.LLM_MODE === "mock";
  const model = isMock ? MOCK_EMBEDDING_MODEL : EMBEDDING.model;
  const vectors: (number[] | null)[] = params.texts.map(() => null);
  const keys = params.texts.map((text) =>
    buildCacheKey({
      task: params.task,
      promptVersion: EMBED_VERSION,
      model,
      input: { kind: params.kind, dimensions: EMBEDDING.dimensions, text },
    }),
  );
  const event = { userId: params.userId, task: params.task, model, promptVersion: EMBED_VERSION };

  let cacheHits = 0;
  for (let i = 0; i < keys.length; i++) {
    const hit = await lookupCache(keys[i], VectorSchema);
    if (hit) {
      vectors[i] = hit.data;
      cacheHits++;
      await recordLlmEvent({ ...event, cacheHit: true, status: "ok", latencyMs: 0, tokensIn: 0, tokensOut: 0 });
    }
  }
  const misses = vectors.flatMap((v, i) => (v === null ? [i] : []));

  if (isMock) {
    for (const i of misses) {
      const started = Date.now();
      vectors[i] = mockEmbedding(params.texts[i]);
      await storeCache({ key: keys[i], task: params.task, model, promptVersion: EMBED_VERSION, response: vectors[i] });
      await recordLlmEvent({ ...event, cacheHit: false, status: "ok", latencyMs: Date.now() - started, tokensIn: 0, tokensOut: 0 });
    }
    logEmbed(params.task, `mode=mock texts=${params.texts.length} hits=${cacheHits}`);
    return { vectors: vectors as number[][], model, cacheHits, liveRequests: 0 };
  }

  let liveRequests = 0;
  if (misses.length > 0) {
    if (!env.GEMINI_API_KEY) throw new Error("GEMINI_API_KEY must be set when LLM_MODE=live.");
    const ai = params.sdkFactory ? params.sdkFactory(env.GEMINI_API_KEY) : new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
    for (let start = 0; start < misses.length; start += EMBED_BATCH) {
      const batch = misses.slice(start, start + EMBED_BATCH);
      let eventId: number;
      try {
        ({ eventId } = await reserveLiveCall(event));
      } catch (err) {
        if (err instanceof LlmBudgetError) logEmbed(params.task, `mode=live BLOCKED ${err.message}`);
        throw err;
      }
      const started = Date.now();
      try {
        const response = await ai.models.embedContent({
          model,
          contents: batch.map((i) => params.texts[i]),
          config: {
            taskType: params.kind === "query" ? "RETRIEVAL_QUERY" : "RETRIEVAL_DOCUMENT",
            outputDimensionality: EMBEDDING.dimensions,
            abortSignal: AbortSignal.timeout(EMBED_TIMEOUT_MS),
          },
        });
        const embeddings = response.embeddings ?? [];
        if (embeddings.length !== batch.length) throw new Error(`Expected ${batch.length} embeddings, got ${embeddings.length}.`);
        const batchVectors = embeddings.map((e) => VectorSchema.parse(normalizeVector(e.values ?? [])));
        for (let j = 0; j < batch.length; j++) {
          vectors[batch[j]] = batchVectors[j];
          await storeCache({ key: keys[batch[j]], task: params.task, model, promptVersion: EMBED_VERSION, response: batchVectors[j] });
        }
        // The embeddings API reports no token counts.
        await finalizeLlmEvent(eventId, { model, status: "ok", latencyMs: Date.now() - started, tokensIn: null, tokensOut: null });
        liveRequests++;
      } catch (err) {
        await finalizeLlmEvent(eventId, { model, status: "error", latencyMs: Date.now() - started, tokensIn: null, tokensOut: null });
        logEmbed(params.task, `mode=live ERROR model=${model}`);
        throw err;
      }
    }
  }
  logEmbed(params.task, `mode=live model=${model} texts=${params.texts.length} hits=${cacheHits} requests=${liveRequests}`);
  return { vectors: vectors as number[][], model, cacheHits, liveRequests };
}
