import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { queryMock } = vi.hoisted(() => ({ queryMock: vi.fn() }));
vi.mock("@/server/db", () => ({ query: queryMock }));

import type { QueryFn } from "@/server/db";

import { clearAiUsageCache, getAiUsage, loadAiUsage, PRICING } from "./usage";

type Rows = { totals: unknown[]; tasks: unknown[]; models: unknown[]; jobs?: unknown[] };

/** A query function that answers each of the three report queries with the given rows, parsed by the real schemas. */
function fakeQuery(rows: Rows, seen: string[] = []): QueryFn {
  return (async (sql: string, params: unknown[], schema: { parse: (r: unknown) => unknown }) => {
    seen.push(sql);
    if (sql.includes("job_embeddings")) {
      expect(params).toEqual(["gemini-embedding-001"]);
      return (
        rows.jobs ?? [
          {
            active: "10",
            embedded: "4",
            without_listed_skills: "5",
            decoded: "6",
            listed_salary: "1",
            stated_salary: "3",
            estimated: "2",
            lines_kept: "40",
            lines_dropped: "2",
          },
        ]
      ).map((r) => schema.parse(r));
    }
    expect(params).toEqual([30]);
    const pick = sql.includes("GROUP BY task") ? rows.tasks : sql.includes("GROUP BY model") ? rows.models : rows.totals;
    return pick.map((r) => schema.parse(r));
  }) as QueryFn;
}

const totals = {
  requests: "40",
  answered: "36",
  cache_hits: "12",
  errors: "2",
  budget_blocked: "2",
  fallbacks: "1",
  active_users: "4",
  timed: "24",
  p50: "1800",
  p95: "4200",
};

describe("loadAiUsage", () => {
  it("turns the log into rates, per-person averages and a paid-tier estimate", async () => {
    const seen: string[] = [];
    const usage = await loadAiUsage(
      fakeQuery(
        {
          totals: [totals],
          tasks: [{ task: "explainMatch", requests: "30", cache_hits: "10", timed: "18", p50: "2000", p95: "4300" }],
          models: [
            { model: "gemini-3.5-flash", user_in: "0", user_out: "0", other_in: "0", other_out: "0" },
            { model: "gemini-3.5-flash-lite", user_in: "40000", user_out: "8000", other_in: "10000", other_out: "2000" },
          ],
        },
        seen,
      ),
    );
    expect(usage).toMatchObject({
      requests: 40,
      answered: 36,
      cacheHits: 12,
      errors: 2,
      budgetBlocked: 2,
      fallbacks: 1,
      activeUsers: 4,
      latencyMs: { p50: 1800, p95: 4200, timed: 24 },
      byTask: [{ task: "explainMatch", requests: 30, cacheHits: 10, timed: 18, p50: 2000, p95: 4300 }],
      tokens: { user: { input: 40000, output: 8000 }, other: { input: 10000, output: 2000 } },
      models: ["gemini-3.5-flash", "gemini-3.5-flash-lite"],
      // A model with no tokens needs no price.
      unpricedModels: [],
      jobs: { active: 10, embedded: 4, withoutListedSkills: 5, model: "gemini-embedding-001" },
      decoder: { decoded: 6, listedSalary: 1, statedSalary: 3, estimated: 2, linesKept: 40, linesDropped: 2 },
    });
    const price = PRICING.perMillionTokens["gemini-3.5-flash-lite"];
    const userUsd = (40000 * price.input + 8000 * price.output) / 1e6;
    expect(usage.perUser).toEqual({ input: 10000, output: 2000, estUsd: userUsd / 4 });
    expect(usage.estUsdTotal).toBeCloseTo((50000 * price.input + 10000 * price.output) / 1e6, 10);
    // Mock answers never count, and only aggregates are read.
    for (const sql of seen.filter((q) => !q.includes("job_embeddings"))) {
      expect(sql).toContain("model NOT LIKE 'mock%'");
      expect(sql).not.toMatch(/SELECT\s+\*/i);
    }
  });

  it("gives no estimate when a model with tokens has no price on file", async () => {
    const usage = await loadAiUsage(
      fakeQuery({
        totals: [totals],
        tasks: [],
        models: [{ model: "some-new-model", user_in: "100", user_out: "10", other_in: "0", other_out: "0" }],
      }),
    );
    expect(usage.unpricedModels).toEqual(["some-new-model"]);
    expect(usage.perUser).toEqual({ input: 25, output: 3, estUsd: null });
    expect(usage.estUsdTotal).toBeNull();
  });

  it("handles an empty log", async () => {
    const usage = await loadAiUsage(
      fakeQuery({
        totals: [{ ...totals, requests: 0, answered: 0, cache_hits: 0, errors: 0, budget_blocked: 0, fallbacks: 0, active_users: 0, timed: 0, p50: null, p95: null }],
        tasks: [],
        models: [],
      }),
    );
    expect(usage).toMatchObject({ requests: 0, perUser: null, estUsdTotal: 0, latencyMs: { p50: null, p95: null, timed: 0 } });
  });
});

describe("getAiUsage", () => {
  afterEach(() => {
    clearAiUsageCache();
    queryMock.mockReset();
  });

  it("reuses the result for 10 minutes", async () => {
    queryMock.mockImplementation(fakeQuery({ totals: [totals], tasks: [], models: [] }));
    await getAiUsage(0);
    await getAiUsage(9 * 60 * 1000);
    expect(queryMock).toHaveBeenCalledTimes(4);
    await getAiUsage(11 * 60 * 1000);
    expect(queryMock).toHaveBeenCalledTimes(8);
  });
});
