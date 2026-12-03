import "server-only";

import { GoogleGenAI } from "@google/genai";
import { z } from "zod";

import { getServerEnv, type ServerEnv } from "@/lib/env";
import {
  finalizeLlmEvent,
  LlmBudgetError,
  recordLlmEvent,
  reserveLiveCall,
} from "@/server/llm/budget";
import { buildCacheKey, lookupCache, storeCache } from "@/server/llm/cache";
import { buildMockResponse } from "@/server/llm/mock";
import type { LlmTaskName } from "@/server/llm/schemas";

const GEMINI_TIMEOUT_MS = 20_000;
const MAX_5XX_RETRIES = 2;
const MOCK_MODEL_ID = "mock";

interface LiveConfig {
  apiKey: string;
  model: string;
  fallbackModel: string | null;
}

function requireLiveConfig(env: ServerEnv): LiveConfig {
  if (!env.GEMINI_API_KEY || !env.GEMINI_MODEL) {
    throw new Error("GEMINI_API_KEY and GEMINI_MODEL must be set when LLM_MODE=live.");
  }
  return {
    apiKey: env.GEMINI_API_KEY,
    model: env.GEMINI_MODEL,
    fallbackModel: env.GEMINI_FALLBACK_MODEL ?? null,
  };
}

export interface GenerateJsonParams<T> {
  task: LlmTaskName;
  promptVersion: string;
  input: unknown;
  schema: z.ZodType<T>;
  userId: string | null;
  systemInstruction: string;
  userPrompt: string;
  sdkFactory?: (apiKey: string) => GoogleGenAI;
}

export interface GenerateJsonResult<T> {
  data: T;
  cacheHit: boolean;
  hitCount: number;
  model: string;
  fallbackUsed: boolean;
}

function getHttpStatus(err: unknown): number | null {
  if (typeof err === "object" && err !== null && "status" in err) {
    const status = (err as { status?: unknown }).status;
    if (typeof status === "number") return status;
  }
  const msg = err instanceof Error ? err.message : String(err);
  const match = msg.match(/\b(429|500|502|503|504)\b/);
  return match ? Number(match[1]) : null;
}

function isRateLimitError(err: unknown): boolean {
  const status = getHttpStatus(err);
  if (status === 429) return true;
  const msg = err instanceof Error ? err.message : String(err);
  return /RESOURCE_EXHAUSTED|rate limit|quota/i.test(msg);
}

function isRetryableServerError(err: unknown): boolean {
  const status = getHttpStatus(err);
  if (status !== null && status >= 500 && status < 600) return true;
  const msg = err instanceof Error ? err.message : String(err);
  return /ECONNRESET|ETIMEDOUT|fetch failed|network/i.test(msg);
}

/** One log line per outcome; only a key prefix is printed, never inputs, outputs, or secrets. */
function logLlm(task: string, mode: string, key: string, cache: string, detail: string): void {
  console.info(
    `[llm] task=${task} mode=${mode} cache=${cache.padEnd(5)} key=${key.slice(0, 4)}.. ${detail}`,
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseJsonText(rawText: string | undefined): unknown {
  if (!rawText || !rawText.trim()) {
    throw new Error("Empty model response");
  }
  const trimmed = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "");
  return JSON.parse(trimmed);
}

async function callModelWithRetries<T>(params: {
  ai: GoogleGenAI;
  model: string;
  systemInstruction: string;
  userPrompt: string;
  schema: z.ZodType<T>;
}): Promise<{
  text: string | undefined;
  tokensIn: number | null;
  tokensOut: number | null;
}> {
  const jsonSchema = z.toJSONSchema(params.schema);
  let lastError: unknown;

  for (let attempt = 0; attempt <= MAX_5XX_RETRIES; attempt++) {
    try {
      const response = await params.ai.models.generateContent({
        model: params.model,
        contents: params.userPrompt,
        config: {
          systemInstruction: params.systemInstruction,
          responseMimeType: "application/json",
          responseJsonSchema: jsonSchema,
          abortSignal: AbortSignal.timeout(GEMINI_TIMEOUT_MS),
        },
      });
      return {
        text: response.text,
        tokensIn: response.usageMetadata?.promptTokenCount ?? null,
        tokensOut: response.usageMetadata?.candidatesTokenCount ?? null,
      };
    } catch (err) {
      lastError = err;
      if (attempt < MAX_5XX_RETRIES && isRetryableServerError(err)) {
        await sleep(500 * 2 ** attempt);
        continue;
      }
      throw err;
    }
  }
  throw lastError;
}

/**
 * Execute an LLM JSON generation task with SHA-256 caching, mock mode,
 * daily global/user budget guards, 5xx retries, single 429 fallback,
 * and Zod schema validation + single repair attempt.
 */
export async function generateJson<T>(
  params: GenerateJsonParams<T>,
): Promise<GenerateJsonResult<T>> {
  const env = getServerEnv();
  const isMock = env.LLM_MODE === "mock";
  // Mock responses live in their own cache namespace so they can never be served as live output.
  const effectiveModel = isMock ? MOCK_MODEL_ID : requireLiveConfig(env).model;

  const key = buildCacheKey({
    task: params.task,
    promptVersion: params.promptVersion,
    model: effectiveModel,
    input: params.input,
  });

  // 1-2. Look up llm_cache first
  const cached = await lookupCache(key, params.schema);
  if (cached) {
    await recordLlmEvent({
      userId: params.userId,
      task: params.task,
      model: effectiveModel,
      promptVersion: params.promptVersion,
      cacheHit: true,
      status: "ok",
      latencyMs: 0,
      tokensIn: 0,
      tokensOut: 0,
    });
    logLlm(params.task, isMock ? "mock" : "live", key, "HIT", `hit_count=${cached.hitCount}`);
    return {
      data: cached.data,
      cacheHit: true,
      hitCount: cached.hitCount,
      model: effectiveModel,
      fallbackUsed: false,
    };
  }

  // 3. Mock mode returns deterministic fake JSON and stores in cache
  if (isMock) {
    const startMs = Date.now();
    const mockData = params.schema.parse(buildMockResponse(params.task, params.input));
    await storeCache({
      key,
      task: params.task,
      model: effectiveModel,
      promptVersion: params.promptVersion,
      response: mockData,
    });
    await recordLlmEvent({
      userId: params.userId,
      task: params.task,
      model: effectiveModel,
      promptVersion: params.promptVersion,
      cacheHit: false,
      status: "ok",
      latencyMs: Date.now() - startMs,
      tokensIn: 0,
      tokensOut: 0,
    });
    logLlm(params.task, "mock", key, "MISS", "-> stored");
    return {
      data: mockData,
      cacheHit: false,
      hitCount: 0,
      model: effectiveModel,
      fallbackUsed: false,
    };
  }

  // 4. Reserve one call against the global and per-user daily budget (throws LlmBudgetError).
  let eventId: number;
  try {
    ({ eventId } = await reserveLiveCall({
      userId: params.userId,
      task: params.task,
      model: effectiveModel,
      promptVersion: params.promptVersion,
    }));
  } catch (err) {
    if (err instanceof LlmBudgetError) logLlm(params.task, "live", key, "BLOCKED", err.message);
    throw err;
  }

  const live = requireLiveConfig(env);
  const ai = params.sdkFactory
    ? params.sdkFactory(live.apiKey)
    : new GoogleGenAI({ apiKey: live.apiKey });

  const startedAt = Date.now();
  let usedModel = live.model;
  let fallbackUsed = false;

  try {
    let rawResp: {
      text: string | undefined;
      tokensIn: number | null;
      tokensOut: number | null;
    };

    try {
      rawResp = await callModelWithRetries({
        ai,
        model: live.model,
        systemInstruction: params.systemInstruction,
        userPrompt: params.userPrompt,
        schema: params.schema,
      });
    } catch (err) {
      if (isRateLimitError(err) && live.fallbackModel && live.fallbackModel !== live.model) {
        fallbackUsed = true;
        usedModel = live.fallbackModel;
        rawResp = await callModelWithRetries({
          ai,
          model: live.fallbackModel,
          systemInstruction: params.systemInstruction,
          userPrompt: params.userPrompt,
          schema: params.schema,
        });
      } else {
        throw err;
      }
    }

    let tokensIn = rawResp.tokensIn ?? 0;
    let tokensOut = rawResp.tokensOut ?? 0;

    let validated: T;
    try {
      const parsedJson = parseJsonText(rawResp.text);
      validated = params.schema.parse(parsedJson);
    } catch (validationErr) {
      // Single repair attempt
      const repairPrompt = [
        "Your previous JSON output failed schema validation.",
        `Validation error: ${validationErr instanceof Error ? validationErr.message : String(validationErr)}`,
        `Previous output: ${rawResp.text ?? "(empty)"}`,
        "Return ONLY corrected valid JSON conforming strictly to the schema.",
      ].join("\n");

      const repairResp = await callModelWithRetries({
        ai,
        model: usedModel,
        systemInstruction: params.systemInstruction,
        userPrompt: repairPrompt,
        schema: params.schema,
      });
      tokensIn += repairResp.tokensIn ?? 0;
      tokensOut += repairResp.tokensOut ?? 0;
      const repairedJson = parseJsonText(repairResp.text);
      validated = params.schema.parse(repairedJson);
    }

    // 7. Store validated result in llm_cache and record event
    await storeCache({
      key,
      task: params.task,
      model: effectiveModel,
      promptVersion: params.promptVersion,
      response: validated,
    });

    const latencyMs = Date.now() - startedAt;
    await finalizeLlmEvent(eventId, {
      model: usedModel,
      status: fallbackUsed ? "fallback_used" : "ok",
      latencyMs,
      tokensIn,
      tokensOut,
    });
    logLlm(
      params.task,
      "live",
      key,
      "MISS",
      `model=${usedModel}${fallbackUsed ? " (fallback)" : ""} ${latencyMs}ms -> stored`,
    );

    return {
      data: validated,
      cacheHit: false,
      hitCount: 0,
      model: usedModel,
      fallbackUsed,
    };
  } catch (err) {
    await finalizeLlmEvent(eventId, {
      model: usedModel,
      status: "error",
      latencyMs: Date.now() - startedAt,
      tokensIn: null,
      tokensOut: null,
    });
    logLlm(params.task, "live", key, "ERROR", `model=${usedModel}`);
    throw err;
  }
}
