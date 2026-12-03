import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockQuery, mockGenerateContent } = vi.hoisted(() => ({
  mockQuery: vi.fn(),
  mockGenerateContent: vi.fn(),
}));

vi.mock("server-only", () => ({}));

vi.mock("@/server/db", () => ({
  query: mockQuery,
  withTransaction: (fn: (tx: typeof mockQuery) => Promise<unknown>) => fn(mockQuery),
}));

vi.mock("@google/genai", () => ({
  GoogleGenAI: class {
    models = {
      generateContent: mockGenerateContent,
    };
  },
}));

import { LlmBudgetError } from "@/server/llm/budget";
import { buildCacheKey, canonicalizeJson } from "@/server/llm/cache-key";
import { generateJson } from "@/server/llm/client";
import { ExplainMatchOutputSchema, ParsedPreferencesSchema } from "@/server/llm/schemas";
import { buildFallbackExplanation } from "@/server/llm/tasks";

const USER_ID = "11111111-1111-4111-8111-111111111111";

const VALID_PREFS = {
  roles: ["Backend Engineer"],
  seniority: ["senior"],
  work_mode: "remote",
  locations: ["Remote"],
  must_have_skills: ["Python"],
  nice_to_have_skills: [],
  excluded_industries: [],
  excluded_companies: [],
  min_salary: null,
  employment_types: ["full-time"],
};

function okResponse(payload: unknown) {
  return {
    text: JSON.stringify(payload),
    usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 },
  };
}

function httpError(status: number, message: string) {
  return Object.assign(new Error(message), { status });
}

function parsePrefs(rawText: string) {
  return generateJson({
    task: "parsePreferences",
    promptVersion: "v1",
    input: { rawText },
    schema: ParsedPreferencesSchema,
    userId: USER_ID,
    systemInstruction: "sys",
    userPrompt: "prompt",
  });
}

describe("LLM cache key stability and generateJson behavior", () => {
  const cacheStore = new Map<string, { response: unknown; hit_count: number }>();
  const events: Array<{ id: number; status: string; cacheHit: boolean; model: string }> = [];
  let budgetCounts = { global_today: 0, user_today: 0 };

  beforeEach(() => {
    cacheStore.clear();
    events.length = 0;
    budgetCounts = { global_today: 0, user_today: 0 };
    mockQuery.mockReset();
    mockGenerateContent.mockReset();

    process.env.DATABASE_URL = "postgresql://user:pass@localhost:5432/db";
    process.env.FIREBASE_AUTH_EMULATOR_HOST = "localhost:9099";
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID = "demo-jobpilot";
    process.env.GEMINI_API_KEY = "test-key";
    process.env.GEMINI_MODEL = "gemini-3.5-flash-lite";
    process.env.GEMINI_FALLBACK_MODEL = "gemini-3.5-flash";
    process.env.LLM_MODE = "mock";
    process.env.LLM_DAILY_BUDGET = "150";
    process.env.LLM_USER_DAILY_LIMIT = "20";

    mockQuery.mockImplementation(async (sql: string, params: unknown[]) => {
      if (sql.includes("UPDATE llm_cache")) {
        const entry = cacheStore.get(String(params[0]));
        if (!entry) return [];
        entry.hit_count += 1;
        return [{ response: entry.response, hit_count: entry.hit_count }];
      }
      if (sql.includes("DELETE FROM llm_cache")) {
        cacheStore.delete(String(params[0]));
        return [];
      }
      if (sql.includes("INSERT INTO llm_cache")) {
        cacheStore.set(String(params[0]), {
          response: JSON.parse(String(params[4])),
          hit_count: 0,
        });
        return [];
      }
      if (sql.includes("pg_advisory_xact_lock")) {
        return [];
      }
      if (sql.includes("INSERT INTO llm_events") && sql.includes("RETURNING id")) {
        // Live-call reservation: (user_id, task, model, prompt_version, status)
        const id = events.length + 1;
        events.push({ id, model: String(params[2]), cacheHit: false, status: String(params[4]) });
        return [{ id }];
      }
      if (sql.includes("INSERT INTO llm_events")) {
        events.push({
          id: events.length + 1,
          model: String(params[2]),
          cacheHit: Boolean(params[4]),
          status: String(params[5]),
        });
        return [];
      }
      if (sql.includes("UPDATE llm_events")) {
        const ev = events.find((e) => e.id === Number(params[0]));
        if (ev) {
          ev.model = String(params[1]);
          ev.status = String(params[2]);
        }
        return [];
      }
      if (sql.includes("FROM llm_events")) {
        return [budgetCounts];
      }
      return [];
    });
  });

  it("produces identical cache keys regardless of object key order", () => {
    const a = canonicalizeJson({ b: 2, a: { d: 4, c: 3 } });
    const b = canonicalizeJson({ a: { c: 3, d: 4 }, b: 2 });
    expect(a).toBe(b);
    const k1 = buildCacheKey({
      task: "parsePreferences",
      promptVersion: "v1",
      model: "gemini-3.5-flash-lite",
      input: { b: 2, a: 1 },
    });
    const k2 = buildCacheKey({
      task: "parsePreferences",
      promptVersion: "v1",
      model: "gemini-3.5-flash-lite",
      input: { a: 1, b: 2 },
    });
    expect(k1).toBe(k2);
  });

  it("changes the cache key when task, prompt version, model, or input changes", () => {
    const base = { task: "parsePreferences", promptVersion: "v1", model: "m", input: { x: 1 } };
    const k = buildCacheKey(base);
    expect(buildCacheKey({ ...base, task: "extractSkills" })).not.toBe(k);
    expect(buildCacheKey({ ...base, promptVersion: "v2" })).not.toBe(k);
    expect(buildCacheKey({ ...base, model: "other" })).not.toBe(k);
    expect(buildCacheKey({ ...base, input: { x: 2 } })).not.toBe(k);
  });

  it("handles mock MISS -> stored, second call HIT hit_count=1, and budget fallback", async () => {
    const first = await parsePrefs("Remote senior backend Python PostgreSQL 150k");
    expect(first.cacheHit).toBe(false);
    console.log("[llm] parsePreferences cache=MISS -> stored");

    const second = await parsePrefs("Remote senior backend Python PostgreSQL 150k");
    expect(second.cacheHit).toBe(true);
    expect(second.hitCount).toBe(1);
    console.log(`[llm] parsePreferences cache=HIT  hit_count=${second.hitCount}`);
    expect(mockGenerateContent).not.toHaveBeenCalled();

    process.env.LLM_MODE = "live";
    process.env.LLM_DAILY_BUDGET = "0";

    let blocked = false;
    try {
      await generateJson({
        task: "explainMatch",
        promptVersion: "v1",
        input: { job: "over-budget-case" },
        schema: ExplainMatchOutputSchema,
        userId: USER_ID,
        systemInstruction: "sys",
        userPrompt: "prompt",
      });
    } catch (err) {
      if (err instanceof LlmBudgetError) {
        blocked = true;
        const fallback = buildFallbackExplanation({
          preferences: first.data,
          userSkills: ["Python"],
          job: { title: "Backend Engineer", company: "Acme", skills: ["Python", "Go"] },
        });
        expect(fallback.summary).toContain("Rule-based match");
        console.log(
          "[llm] explainMatch over-budget -> LlmBudgetError handled, rule-based fallback shown",
        );
      }
    }
    expect(blocked).toBe(true);
    expect(mockGenerateContent).not.toHaveBeenCalled();
    expect(events.some((e) => e.status === "budget_blocked")).toBe(true);
  });

  it("blocks a user who reached the per-user daily limit even when global budget remains", async () => {
    process.env.LLM_MODE = "live";
    budgetCounts = { global_today: 3, user_today: 20 };
    await expect(parsePrefs("per-user limit case")).rejects.toBeInstanceOf(LlmBudgetError);
    expect(mockGenerateContent).not.toHaveBeenCalled();
    expect(events.at(-1)?.status).toBe("budget_blocked");
  });

  it("makes exactly one live call for the same input twice (second is a cache hit)", async () => {
    process.env.LLM_MODE = "live";
    mockGenerateContent.mockResolvedValueOnce(okResponse(VALID_PREFS));

    const first = await parsePrefs("same live input");
    const second = await parsePrefs("same live input");

    expect(first.cacheHit).toBe(false);
    expect(first.model).toBe("gemini-3.5-flash-lite");
    expect(second.cacheHit).toBe(true);
    expect(second.data).toEqual(first.data);
    expect(mockGenerateContent).toHaveBeenCalledTimes(1);
    expect(events.map((e) => [e.status, e.cacheHit])).toEqual([
      ["ok", false],
      ["ok", true],
    ]);
  });

  it("falls back once on HTTP 429 and repairs invalid JSON once", async () => {
    process.env.LLM_MODE = "live";
    mockGenerateContent
      .mockRejectedValueOnce(httpError(429, "429 RESOURCE_EXHAUSTED"))
      .mockResolvedValueOnce({
        text: '{"roles": "not-an-array"}',
        usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 },
      })
      .mockResolvedValueOnce(okResponse(VALID_PREFS));

    const result = await parsePrefs("live fallback + repair test");

    expect(result.fallbackUsed).toBe(true);
    expect(result.model).toBe("gemini-3.5-flash");
    expect(result.data.roles).toEqual(["Backend Engineer"]);
    expect(mockGenerateContent).toHaveBeenCalledTimes(3);
    expect(events.at(-1)?.status).toBe("fallback_used");
  });

  it("gives up after one fallback attempt when the fallback model also returns 429", async () => {
    process.env.LLM_MODE = "live";
    mockGenerateContent
      .mockRejectedValueOnce(httpError(429, "429 RESOURCE_EXHAUSTED"))
      .mockRejectedValueOnce(httpError(429, "429 RESOURCE_EXHAUSTED"));

    await expect(parsePrefs("double 429")).rejects.toThrow("429");
    expect(mockGenerateContent).toHaveBeenCalledTimes(2);
    expect(events.at(-1)?.status).toBe("error");
    expect(cacheStore.size).toBe(0);
  });

  it("retries 5xx errors with backoff and succeeds on the third attempt", async () => {
    process.env.LLM_MODE = "live";
    mockGenerateContent
      .mockRejectedValueOnce(httpError(503, "503 UNAVAILABLE"))
      .mockRejectedValueOnce(httpError(500, "500 INTERNAL"))
      .mockResolvedValueOnce(okResponse(VALID_PREFS));

    const result = await parsePrefs("5xx retry case");
    expect(result.cacheHit).toBe(false);
    expect(result.fallbackUsed).toBe(false);
    expect(mockGenerateContent).toHaveBeenCalledTimes(3);
    expect(events.at(-1)?.status).toBe("ok");
  });

  it("records an error event and caches nothing when the repair attempt is still invalid", async () => {
    process.env.LLM_MODE = "live";
    mockGenerateContent
      .mockResolvedValueOnce({ text: "not json at all" })
      .mockResolvedValueOnce({ text: '{"work_mode": "moon"}' });

    await expect(parsePrefs("unrepairable output")).rejects.toThrow();
    expect(mockGenerateContent).toHaveBeenCalledTimes(2);
    expect(events).toEqual([expect.objectContaining({ status: "error", cacheHit: false })]);
    expect(cacheStore.size).toBe(0);
  });

  it("does not retry non-retryable 4xx errors", async () => {
    process.env.LLM_MODE = "live";
    mockGenerateContent.mockRejectedValueOnce(httpError(400, "400 INVALID_ARGUMENT"));

    await expect(parsePrefs("bad request case")).rejects.toThrow("400");
    expect(mockGenerateContent).toHaveBeenCalledTimes(1);
    expect(events.at(-1)?.status).toBe("error");
  });

  it("purges a cached row that fails schema validation and regenerates it", async () => {
    const key = buildCacheKey({
      task: "parsePreferences",
      promptVersion: "v1",
      model: "mock",
      input: { rawText: "stale schema row" },
    });
    cacheStore.set(key, { response: { roles: "wrong-shape" }, hit_count: 4 });

    const result = await parsePrefs("stale schema row");
    expect(result.cacheHit).toBe(false);
    expect(ParsedPreferencesSchema.safeParse(cacheStore.get(key)?.response).success).toBe(true);
    expect(events).toEqual([expect.objectContaining({ status: "ok", cacheHit: false })]);
  });

  it("keeps mock and live responses in separate cache namespaces", async () => {
    await parsePrefs("namespace case");
    process.env.LLM_MODE = "live";
    mockGenerateContent.mockResolvedValueOnce(okResponse(VALID_PREFS));

    const live = await parsePrefs("namespace case");
    expect(live.cacheHit).toBe(false);
    expect(mockGenerateContent).toHaveBeenCalledTimes(1);
  });

  it("refuses live mode when GEMINI_MODEL is not configured", async () => {
    process.env.LLM_MODE = "live";
    delete process.env.GEMINI_MODEL;
    await expect(parsePrefs("no model configured")).rejects.toThrow("GEMINI_MODEL");
    expect(mockGenerateContent).not.toHaveBeenCalled();
  });

  it("accepts JSON wrapped in a markdown code fence without a repair call", async () => {
    process.env.LLM_MODE = "live";
    mockGenerateContent.mockResolvedValueOnce({ text: "```json\n" + JSON.stringify(VALID_PREFS) + "\n```" });
    const result = await parsePrefs("fenced json");
    expect(result.data.roles).toEqual(["Backend Engineer"]);
    expect(mockGenerateContent).toHaveBeenCalledTimes(1);
  });

  it("treats an empty model response as invalid and repairs it once", async () => {
    process.env.LLM_MODE = "live";
    mockGenerateContent.mockResolvedValueOnce({ text: "   " }).mockResolvedValueOnce(okResponse(VALID_PREFS));
    const result = await parsePrefs("empty then ok");
    expect(result.data.work_mode).toBe("remote");
    expect(mockGenerateContent).toHaveBeenCalledTimes(2);
  });

  it("detects a retryable 5xx from the error message when no status field is present", async () => {
    process.env.LLM_MODE = "live";
    mockGenerateContent
      .mockRejectedValueOnce(new Error("upstream returned 503 Service Unavailable"))
      .mockResolvedValueOnce(okResponse(VALID_PREFS));
    await expect(parsePrefs("message-only 503")).resolves.toMatchObject({ cacheHit: false });
    expect(mockGenerateContent).toHaveBeenCalledTimes(2);
  });

  it("does not fall back on 429 when no fallback model is configured", async () => {
    process.env.LLM_MODE = "live";
    delete process.env.GEMINI_FALLBACK_MODEL;
    mockGenerateContent.mockRejectedValueOnce(httpError(429, "429 RESOURCE_EXHAUSTED"));
    await expect(parsePrefs("429 without fallback")).rejects.toThrow("429");
    expect(mockGenerateContent).toHaveBeenCalledTimes(1);
    expect(events.at(-1)?.status).toBe("error");
  });

  it("canonicalizes nested arrays and drops undefined properties", () => {
    expect(canonicalizeJson({ b: [3, { y: 1, x: 2 }], a: undefined, c: null })).toBe('{"b":[3,{"x":2,"y":1}],"c":null}');
  });
});
