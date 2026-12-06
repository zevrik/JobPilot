import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/server/db", () => ({ query: vi.fn() }));
vi.mock("@/server/llm/embed", () => ({ embedTexts: vi.fn() }));

import type { QueryFn } from "@/server/db";
import { EMBEDDING, MEANING_COSINE_HIGH } from "@/server/embeddings/config";
import { LlmBudgetError } from "@/server/llm/budget";
import { ParsedPreferencesSchema } from "@/server/llm/schemas";

import { loadMeaningScores } from "./meaning";

const USER = "11111111-1111-4111-8111-111111111111";
const unit = Array.from({ length: EMBEDDING.dimensions }, (_, i) => (i === 0 ? 1 : 0));
const inputs = {
  preferences: ParsedPreferencesSchema.parse({ roles: ["Backend Engineer"] }),
  userSkills: ["Python"],
  rawText: "APIs with FastAPI",
};

describe("loadMeaningScores", () => {
  it("embeds the profile once and scores the jobs that have a vector from the same model", async () => {
    const embed = vi.fn().mockResolvedValue({ vectors: [unit], model: "gemini-embedding-001", cacheHits: 0, liveRequests: 1 });
    const run = vi.fn(async (_sql: string, _params: unknown[], schema: { parse: (r: unknown) => unknown }) =>
      [
        { job_id: "7", cos: String(MEANING_COSINE_HIGH) },
        { job_id: "9", cos: "0.1" },
      ].map((r) => schema.parse(r)),
    ) as unknown as QueryFn;

    const res = await loadMeaningScores(USER, inputs, [7, 8, 9], { embed, run });
    expect(res.status).toBe("ok");
    expect([...res.scores]).toEqual([
      [7, 100],
      [9, 0],
    ]);
    expect(embed).toHaveBeenCalledWith({
      task: "embedProfile",
      kind: "query",
      texts: ["Looking for: Backend Engineer\nSkills: Python\nIn their words: APIs with FastAPI"],
      userId: USER,
    });
    const [sql, params] = (run as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(sql).toContain("embedding <=> $1::vector");
    expect(sql).toContain("model = $2");
    expect(params.slice(1)).toEqual(["gemini-embedding-001", [7, 8, 9]]);
    expect(String(params[0]).startsWith("[1,0,0")).toBe(true);
  });

  it("starts the profile embedding while the job ids are still loading", async () => {
    const embed = vi.fn().mockResolvedValue({ vectors: [unit], model: "m", cacheHits: 1, liveRequests: 0 });
    const run = vi.fn(async () => []) as unknown as QueryFn;
    let resolveIds: (ids: number[]) => void = () => {};
    const ids = new Promise<number[]>((r) => (resolveIds = r));
    const pending = loadMeaningScores(USER, inputs, ids, { embed, run });
    await Promise.resolve();
    expect(embed).toHaveBeenCalledTimes(1);
    expect(run).not.toHaveBeenCalled();
    resolveIds([4]);
    expect((await pending).status).toBe("ok");
    expect((run as unknown as ReturnType<typeof vi.fn>).mock.calls[0][1][2]).toEqual([4]);
    // Ids that turn out empty: nothing to score.
    expect((await loadMeaningScores(USER, inputs, Promise.resolve([]), { embed, run })).status).toBe("no_profile");
  });

  it("skips the request when there is no profile or no job", async () => {
    const embed = vi.fn();
    const empty = { preferences: ParsedPreferencesSchema.parse({}), userSkills: [], rawText: " " };
    expect((await loadMeaningScores(USER, empty, [1], { embed })).status).toBe("no_profile");
    expect((await loadMeaningScores(USER, inputs, [], { embed })).status).toBe("no_profile");
    expect(embed).not.toHaveBeenCalled();
  });

  it("returns no scores, without throwing, when the budget is used up or anything fails", async () => {
    const budget = new LlmBudgetError({ message: "limit", globalToday: 150, globalBudget: 150, userToday: 0, userLimit: 20 });
    expect((await loadMeaningScores(USER, inputs, [1], { embed: vi.fn().mockRejectedValue(budget) })).status).toBe("budget");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const res = await loadMeaningScores(USER, inputs, [1], { embed: vi.fn().mockRejectedValue(new Error("network")) });
    expect(res).toEqual({ scores: new Map(), status: "error" });
    expect(warn).toHaveBeenCalledWith("[meaning] scores unavailable: network");
    warn.mockRestore();
  });
});
