import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockQuery, mockGenerateContent } = vi.hoisted(() => ({
  mockQuery: vi.fn(),
  mockGenerateContent: vi.fn(),
}));

vi.mock("server-only", () => ({}));

vi.mock("@/server/db", () => ({
  query: mockQuery,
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
import {
  ExplainMatchOutputSchema,
  ParsedPreferencesSchema,
} from "@/server/llm/schemas";
import { buildFallbackExplanation } from "@/server/llm/tasks";

describe("LLM cache key stability and generateJson behavior", () => {
  const cacheStore = new Map<string, { response: unknown; hit_count: number }>();
  const events: Array<{ status: string; cacheHit: boolean; model: string }> = [];

  beforeEach(() => {
    cacheStore.clear();
    events.length = 0;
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
        const key = String(params[0]);
        const entry = cacheStore.get(key);
        if (!entry) return [];
        entry.hit_count += 1;
        return [{ response: entry.response, hit_count: entry.hit_count }];
      }
      if (sql.includes("INSERT INTO llm_cache")) {
        const key = String(params[0]);
        cacheStore.set(key, {
          response: JSON.parse(String(params[4])),
          hit_count: 0,
        });
        return [];
      }
      if (sql.includes("INSERT INTO llm_events")) {
        events.push({
          model: String(params[2]),
          cacheHit: Boolean(params[4]),
          status: String(params[5]),
        });
        return [];
      }
      if (sql.includes("FROM llm_events")) {
        return [{ global_today: 0, user_today: 0 }];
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

  it("handles mock MISS -> stored, second call HIT hit_count=1, and budget fallback", async () => {
    const first = await generateJson({
      task: "parsePreferences",
      promptVersion: "v1",
      input: { rawText: "Remote senior backend Python PostgreSQL 150k" },
      schema: ParsedPreferencesSchema,
      userId: "11111111-1111-4111-8111-111111111111",
      systemInstruction: "sys",
      userPrompt: "prompt",
    });
    expect(first.cacheHit).toBe(false);
    console.log("[llm] parsePreferences cache=MISS -> stored");

    const second = await generateJson({
      task: "parsePreferences",
      promptVersion: "v1",
      input: { rawText: "Remote senior backend Python PostgreSQL 150k" },
      schema: ParsedPreferencesSchema,
      userId: "11111111-1111-4111-8111-111111111111",
      systemInstruction: "sys",
      userPrompt: "prompt",
    });
    expect(second.cacheHit).toBe(true);
    expect(second.hitCount).toBe(1);
    console.log(`[llm] parsePreferences cache=HIT  hit_count=${second.hitCount}`);

    // Over-budget check in live mode + fallback
    process.env.LLM_MODE = "live";
    process.env.LLM_DAILY_BUDGET = "0";

    let blocked = false;
    try {
      await generateJson({
        task: "explainMatch",
        promptVersion: "v1",
        input: { job: "over-budget-case" },
        schema: ExplainMatchOutputSchema,
        userId: "11111111-1111-4111-8111-111111111111",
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
        console.log("[llm] explainMatch over-budget -> LlmBudgetError handled, rule-based fallback shown");
      }
    }
    expect(blocked).toBe(true);
    expect(events.some((e) => e.status === "budget_blocked")).toBe(true);
  });

  it("falls back once on HTTP 429 and repairs invalid JSON once", async () => {
    process.env.LLM_MODE = "live";
    mockGenerateContent
      .mockRejectedValueOnce(Object.assign(new Error("429 RESOURCE_EXHAUSTED"), { status: 429 }))
      .mockResolvedValueOnce({
        text: '{"roles": "not-an-array"}',
        usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 },
      })
      .mockResolvedValueOnce({
        text: JSON.stringify({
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
        }),
        usageMetadata: { promptTokenCount: 12, candidatesTokenCount: 8 },
      });

    const result = await generateJson({
      task: "parsePreferences",
      promptVersion: "v1",
      input: { rawText: "live fallback + repair test" },
      schema: ParsedPreferencesSchema,
      userId: "11111111-1111-4111-8111-111111111111",
      systemInstruction: "sys",
      userPrompt: "prompt",
    });

    expect(result.fallbackUsed).toBe(true);
    expect(result.model).toBe("gemini-3.5-flash");
    expect(result.data.roles).toEqual(["Backend Engineer"]);
    expect(mockGenerateContent).toHaveBeenCalledTimes(3);
  });
});
