import { describe, expect, it, vi } from "vitest";

const { mockQuery } = vi.hoisted(() => ({ mockQuery: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("@/server/db", () => ({ query: mockQuery, withTransaction: vi.fn() }));
vi.mock("@/server/llm/budget", () => ({ LlmBudgetError: class LlmBudgetError extends Error {} }));
vi.mock("@/server/llm/tasks", () => ({ explainMatch: vi.fn(), buildFallbackExplanation: vi.fn() }));

import { ParsedPreferencesSchema } from "@/server/llm/schemas";
import { filterTermPatternSource } from "@/server/ranking/score";

import { loadCandidateJobs, toRankableJob, type CandidateJobRow } from "./refresh";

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
