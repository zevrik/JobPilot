import { describe, expect, it, vi } from "vitest";

const { mockQuery, mockTx, mockMeaning } = vi.hoisted(() => ({ mockQuery: vi.fn(), mockTx: vi.fn(), mockMeaning: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("@/server/db", () => ({
  query: mockQuery,
  withTransaction: (fn: (tx: typeof mockTx) => Promise<unknown>) => fn(mockTx),
}));
vi.mock("@/server/matches/meaning", () => ({ loadMeaningScores: mockMeaning }));
vi.mock("@/server/llm/budget", () => ({ LlmBudgetError: class LlmBudgetError extends Error {} }));
vi.mock("@/server/llm/tasks", () => ({ explainMatch: vi.fn(), buildFallbackExplanation: vi.fn() }));

import { ParsedPreferencesSchema } from "@/server/llm/schemas";
import { filterTermPatternSource } from "@/server/ranking/score";

import { loadCandidateJobs, refreshMatchesForUser, toRankableJob, type CandidateJobRow } from "./refresh";

describe("loadCandidateJobs", () => {
  it("counts description mentions of excluded industries and words to avoid in one pass, each term once", async () => {
    mockQuery.mockResolvedValue([]);
    const prefs = ParsedPreferencesSchema.parse({
      excluded_industries: ["Crypto", "gambling"],
      excluded_terms: ["On-call", "crypto", "  "],
    });
    await loadCandidateJobs(prefs, [], { includeStale: false });

    const [sql, params] = mockQuery.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain("AS term_mentions");
    expect(params[0]).toEqual(["crypto", "gambling", "on-call"]);
    expect(params[1]).toEqual(["crypto", "gambling", "on-call"].map(filterTermPatternSource));
  });
});

describe("toRankableJob", () => {
  it("hands the SQL mention counts to the ranker", () => {
    const row = {
      id: 1,
      title: "SRE",
      company_name: "Acme",
      location: null,
      is_remote: true,
      employment_type: null,
      seniority: null,
      salary_min: null,
      salary_max: null,
      currency: null,
      term_mentions: { "on-call": 2 },
      skills: [],
      posted_at: null,
      first_seen_at: new Date("2026-12-01T00:00:00Z"),
      status: "active",
      quality_score: 90,
      flags: [],
    } satisfies CandidateJobRow;
    expect(toRankableJob(row).descriptionTermMentions).toEqual({ "on-call": 2 });
  });
});

describe("refreshMatchesForUser", () => {
  it("stores the meaning score next to the rule score without changing the rule score", async () => {
    const job = (id: number) => ({
      id,
      title: "Backend Engineer",
      company_name: "Acme",
      location: null,
      is_remote: true,
      employment_type: null,
      seniority: null,
      salary_min: null,
      salary_max: null,
      currency: null,
      term_mentions: {},
      skills: ["Python"],
      posted_at: null,
      first_seen_at: new Date(),
      status: "active",
      quality_score: 100,
      flags: [],
    });
    mockQuery.mockReset();
    mockTx.mockReset();
    mockQuery.mockImplementation(async (sql: string) => {
      if (sql.includes("FROM preferences")) return [{ parsed: ParsedPreferencesSchema.parse({ roles: ["Backend Engineer"] }), raw_text: "FastAPI please" }];
      if (sql.includes("FROM user_profiles")) return [{ skills: ["Python"] }];
      if (sql.includes("AS term_mentions")) return [job(1), job(2)];
      return [];
    });
    mockTx.mockImplementation(async (sql: string) => (sql.includes("INSERT INTO matches") ? [{ filtered_out: false }, { filtered_out: false }] : []));
    mockMeaning.mockResolvedValue({ scores: new Map([[1, 87.5]]), status: "ok" });

    const result = await refreshMatchesForUser("11111111-1111-4111-8111-111111111111", { includeStale: false, hideRepost: false });

    expect(result.meaningScored).toBe(1);
    const [, inputs, ids] = mockMeaning.mock.calls[0];
    expect(inputs).toMatchObject({ userSkills: ["Python"], rawText: "FastAPI please" });
    expect(await ids).toEqual([1, 2]);
    const update = mockTx.mock.calls.find(([sql]) => String(sql).includes("UPDATE matches"));
    const insert = mockTx.mock.calls.find(([sql]) => String(sql).includes("INSERT INTO matches"));
    for (const call of [update, insert]) {
      expect(call?.[0]).toContain("meaning_score");
      expect(call?.[1][6]).toEqual([87.5, null]);
      // Same rule score for both jobs: the meaning score does not affect ranking.
      expect(new Set(call?.[1][2]).size).toBe(1);
    }
  });
});
