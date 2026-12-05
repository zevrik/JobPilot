import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockQuery, mockEmbedContent } = vi.hoisted(() => ({ mockQuery: vi.fn(), mockEmbedContent: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("@/server/db", () => ({
  query: mockQuery,
  withTransaction: (fn: (tx: typeof mockQuery) => Promise<unknown>) => fn(mockQuery),
}));
vi.mock("@google/genai", () => ({
  GoogleGenAI: class {
    models = { embedContent: mockEmbedContent };
  },
}));

import { EMBEDDING, MOCK_EMBEDDING_MODEL } from "@/server/embeddings/config";
import { cosine } from "@/server/embeddings/vector";
import { LlmBudgetError } from "@/server/llm/budget";
import { EMBED_BATCH, embedTexts } from "@/server/llm/embed";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const raw = (seed: number) => Array.from({ length: EMBEDDING.dimensions }, (_, i) => (i === seed % EMBEDDING.dimensions ? 2 : 0));

describe("embedTexts", () => {
  const cache = new Map<string, unknown>();
  const events: Array<{ id: number; task: string; model: string; cacheHit: boolean; status: string; latency?: unknown }> = [];
  let budget = { global_today: 0, user_today: 0 };

  beforeEach(() => {
    cache.clear();
    events.length = 0;
    budget = { global_today: 0, user_today: 0 };
    mockQuery.mockReset();
    mockEmbedContent.mockReset();
    process.env.DATABASE_URL = "postgresql://user:pass@localhost:5432/db";
    process.env.FIREBASE_AUTH_EMULATOR_HOST = "localhost:9099";
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID = "demo-jobpilot";
    process.env.GEMINI_API_KEY = "test-key";
    process.env.GEMINI_MODEL = "gemini-3.5-flash-lite";
    process.env.LLM_MODE = "live";
    process.env.LLM_DAILY_BUDGET = "150";
    process.env.LLM_USER_DAILY_LIMIT = "20";

    mockQuery.mockImplementation(async (sql: string, params: unknown[]) => {
      if (sql.includes("UPDATE llm_cache")) {
        return cache.has(String(params[0])) ? [{ response: cache.get(String(params[0])), hit_count: 1 }] : [];
      }
      if (sql.includes("INSERT INTO llm_cache")) {
        cache.set(String(params[0]), JSON.parse(String(params[4])));
        return [];
      }
      if (sql.includes("INSERT INTO llm_events") && sql.includes("RETURNING id")) {
        events.push({ id: events.length + 1, task: String(params[1]), model: String(params[2]), cacheHit: false, status: String(params[4]) });
        return [{ id: events.length }];
      }
      if (sql.includes("INSERT INTO llm_events")) {
        events.push({ id: events.length + 1, task: String(params[1]), model: String(params[2]), cacheHit: Boolean(params[4]), status: String(params[5]) });
        return [];
      }
      if (sql.includes("UPDATE llm_events")) {
        const ev = events.find((e) => e.id === Number(params[0]));
        if (ev) Object.assign(ev, { model: String(params[1]), status: String(params[2]), latency: params[3] });
        return [];
      }
      if (sql.includes("FROM llm_events")) return [budget];
      return [];
    });
  });

  it("embeds misses in one live request, normalizes, caches, and logs one event", async () => {
    mockEmbedContent.mockResolvedValue({ embeddings: [{ values: raw(1) }, { values: raw(2) }] });
    const res = await embedTexts({ task: "embedJob", kind: "document", texts: ["a", "b"], userId: null });
    expect(res).toMatchObject({ model: EMBEDDING.model, cacheHits: 0, liveRequests: 1 });
    expect(res.vectors[0][1]).toBe(1);
    expect(res.vectors[1][2]).toBe(1);
    const call = mockEmbedContent.mock.calls[0][0];
    expect(call).toMatchObject({
      model: "gemini-embedding-001",
      contents: ["a", "b"],
      config: { taskType: "RETRIEVAL_DOCUMENT", outputDimensionality: 768 },
    });
    expect(events).toEqual([expect.objectContaining({ task: "embedJob", status: "ok", cacheHit: false })]);

    // The same texts again come from the cache: no request, one hit event each.
    const again = await embedTexts({ task: "embedJob", kind: "document", texts: ["b", "a"], userId: null });
    expect(again).toMatchObject({ cacheHits: 2, liveRequests: 0 });
    expect(again.vectors[0]).toEqual(res.vectors[1]);
    expect(mockEmbedContent).toHaveBeenCalledTimes(1);
    expect(events.filter((e) => e.cacheHit)).toHaveLength(2);
  });

  it("uses the query task type for profiles and keys queries apart from documents", async () => {
    mockEmbedContent.mockResolvedValue({ embeddings: [{ values: raw(3) }] });
    await embedTexts({ task: "embedProfile", kind: "query", texts: ["x"], userId: USER_ID });
    await embedTexts({ task: "embedProfile", kind: "document", texts: ["x"], userId: USER_ID });
    expect(mockEmbedContent.mock.calls.map((c) => c[0].config.taskType)).toEqual(["RETRIEVAL_QUERY", "RETRIEVAL_DOCUMENT"]);
  });

  it("splits more than 100 misses into batches, each a budgeted request", async () => {
    mockEmbedContent.mockImplementation(async ({ contents }: { contents: string[] }) => ({
      embeddings: contents.map((_, i) => ({ values: raw(i) })),
    }));
    const texts = Array.from({ length: EMBED_BATCH + 5 }, (_, i) => `t${i}`);
    const res = await embedTexts({ task: "embedJob", kind: "document", texts, userId: null });
    expect(res.liveRequests).toBe(2);
    expect(mockEmbedContent.mock.calls.map((c) => c[0].contents.length)).toEqual([EMBED_BATCH, 5]);
    expect(events.filter((e) => !e.cacheHit && e.status === "ok")).toHaveLength(2);
  });

  it("throws LlmBudgetError without calling Gemini when the budget is used up", async () => {
    budget = { global_today: 150, user_today: 0 };
    await expect(embedTexts({ task: "embedProfile", kind: "query", texts: ["x"], userId: USER_ID })).rejects.toBeInstanceOf(LlmBudgetError);
    expect(mockEmbedContent).not.toHaveBeenCalled();
    expect(events[0]?.status).toBe("budget_blocked");
  });

  it("records an error event and caches nothing when the answer is wrong", async () => {
    mockEmbedContent.mockResolvedValue({ embeddings: [{ values: [1, 2, 3] }] });
    await expect(embedTexts({ task: "embedProfile", kind: "query", texts: ["x"], userId: USER_ID })).rejects.toThrow();
    mockEmbedContent.mockResolvedValue({ embeddings: [] });
    await expect(embedTexts({ task: "embedProfile", kind: "query", texts: ["x"], userId: USER_ID })).rejects.toThrow(/Expected 1/);
    expect(events.map((e) => e.status)).toEqual(["error", "error"]);
    expect(cache.size).toBe(0);
  });

  it("needs an API key in live mode, and can use an injected SDK", async () => {
    delete process.env.GEMINI_API_KEY;
    await expect(embedTexts({ task: "embedJob", kind: "document", texts: ["k"], userId: null })).rejects.toThrow(/GEMINI_API_KEY/);
    process.env.GEMINI_API_KEY = "test-key";
    const injected = vi.fn().mockResolvedValue({ embeddings: [{ values: raw(5) }] });
    const sdkFactory = vi.fn(() => ({ models: { embedContent: injected } }) as never);
    const res = await embedTexts({ task: "embedJob", kind: "document", texts: ["k"], userId: null, sdkFactory });
    expect(sdkFactory).toHaveBeenCalledWith("test-key");
    expect(res.vectors[0][5]).toBe(1);
    expect(mockEmbedContent).not.toHaveBeenCalled();
  });

  it("returns deterministic mock vectors in mock mode, under their own model id", async () => {
    process.env.LLM_MODE = "mock";
    const res = await embedTexts({ task: "embedJob", kind: "document", texts: ["python backend", "python backend", "pastry chef"], userId: null });
    expect(res).toMatchObject({ model: MOCK_EMBEDDING_MODEL, liveRequests: 0 });
    expect(cosine(res.vectors[0], res.vectors[1])).toBeCloseTo(1, 10);
    expect(cosine(res.vectors[0], res.vectors[2])).toBeLessThan(0.5);
    expect(mockEmbedContent).not.toHaveBeenCalled();
    expect(events.every((e) => e.model === MOCK_EMBEDDING_MODEL)).toBe(true);
  });
});
