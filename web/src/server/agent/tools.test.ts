import { beforeEach, describe, expect, it, vi } from "vitest";
import type { z } from "zod";

const { mockQuery, mockRankingInputs } = vi.hoisted(() => ({ mockQuery: vi.fn(), mockRankingInputs: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("@/server/db", () => ({ query: mockQuery }));
vi.mock("@/server/matches/refresh", () => ({ loadRankingInputs: mockRankingInputs }));

import { ParsedPreferencesSchema } from "@/server/llm/schemas";

import { countMatches, loadAgentContext, normalizeSearch, runTool, salaryText, type AgentContext } from "./tools";

const USER = "11111111-1111-4111-8111-111111111111";
const CTX: AgentContext = {
  userId: USER,
  targets: new Set(["python", "postgresql"]),
  profile: { hasResume: false, skills: [], roles: [], workMode: "any", locations: [], mustHaveSkills: [], minSalary: null },
};

function row(id: number, extra: Record<string, unknown> = {}) {
  return {
    id,
    score: "81.27",
    score_breakdown: { skill_overlap: 30, role_match: 20, work_mode_location: 15, freshness: 6.27, quality: 10 },
    status: "new",
    filtered_out: false,
    filter_reason: null,
    title: `Backend Engineer ${id}`,
    company_name: "Acme",
    location: "Remote - EU",
    is_remote: true,
    salary_min: null,
    salary_max: null,
    currency: null,
    skills: ["Python", "Kafka", "PostgreSQL"],
    posted_at: "2026-12-01T00:00:00Z",
    ...extra,
  };
}

type Route = (sql: string, params: unknown[]) => unknown[] | undefined;

/** Answer each query by its SQL, parsing rows with the caller's schema like the real helper does. */
function db(route: Route) {
  mockQuery.mockImplementation(async (sql: string, params: unknown[], schema: z.ZodType) =>
    (route(sql, params) ?? []).map((r) => schema.parse(r)),
  );
}

const lastParams = (match: string) => mockQuery.mock.calls.find(([sql]) => (sql as string).includes(match))?.[1] as unknown[];

beforeEach(() => {
  mockQuery.mockReset();
  mockRankingInputs.mockReset();
});

describe("normalizeSearch", () => {
  it("fills in defaults", () => {
    expect(normalizeSearch(undefined)).toEqual({
      keywords: "",
      remoteOnly: false,
      minSalary: null,
      currency: null,
      statuses: ["new", "saved", "applied"],
      minScore: 0,
      sort: "score",
      includeFilteredOut: false,
      limit: 5,
    });
  });

  it("cleans what the model sent", () => {
    expect(
      normalizeSearch({ keywords: "  python  ", min_salary: 90_000, currency: "gbp", statuses: ["saved", "saved"], limit: 8 }),
    ).toMatchObject({ keywords: "python", minSalary: 90_000, currency: "GBP", statuses: ["saved"], limit: 8 });
    expect(normalizeSearch({ min_salary: 90_000, currency: "$" })).toMatchObject({ currency: "USD" });
    expect(normalizeSearch({ min_salary: 0, currency: "EUR" })).toMatchObject({ minSalary: null, currency: null });
  });
});

describe("salaryText", () => {
  it("formats ranges, single figures and missing salaries", () => {
    expect(salaryText({ salaryMin: 110_000, salaryMax: 135_000, currency: "USD" })).toBe("USD 110,000-135,000");
    expect(salaryText({ salaryMin: 64_000, salaryMax: 64_000, currency: "GBP" })).toBe("GBP 64,000");
    expect(salaryText({ salaryMin: null, salaryMax: 90_000, currency: null })).toBe("90,000");
    expect(salaryText({ salaryMin: null, salaryMax: null, currency: "USD" })).toBe("not published");
  });
});

describe("search_jobs tool", () => {
  it("searches only the user's visible matches and returns the top jobs with the total", async () => {
    db((sql) => (sql.includes("COUNT(*) OVER ()") ? [row(1, { total: 12 }), row(2, { total: 12, filtered_out: true, filter_reason: null })] : undefined));
    const out = await runTool(CTX, { thought: "t", tool: "search_jobs", search: { keywords: "python", remote_only: true, limit: 2 } }, new Set());

    expect(lastParams("COUNT(*) OVER ()")).toEqual([
      USER, false, ["new", "saved", "applied"], ["%python%"], true, null, null, 0, "score", 2,
    ]);
    expect(out.error).toBeNull();
    expect(out.summary).toBe("Found 12 matches; the top 2 by fit score are below.");
    expect(out.jobs[0]).toMatchObject({ id: 1, score: 81.3, yourSkills: ["Python", "PostgreSQL"], hiddenReason: null });
    expect(out.jobs[1]?.hiddenReason).toBe("Hidden by your filters");
    expect(out.modelArgs).toEqual({
      keywords: "python", remote_only: true, statuses: ["new", "saved", "applied"], min_score: 0, sort: "score",
      include_filtered_out: false, limit: 2,
    });
    expect(out.result).toEqual({
      total: 12,
      jobs: [
        expect.objectContaining({ id: 1, salary: "not published", fit_score: 81, posted: "2026-12-01", your_skills: ["Python", "PostgreSQL"] }),
        expect.objectContaining({ id: 2, hidden_by_your_filters: "Hidden by your filters" }),
      ],
    });
  });

  it("includes the user's own saved jobs even when filters hide them, and adds a salary note", async () => {
    db((sql) => {
      if (sql.includes("COUNT(*) OVER ()")) return [row(3, { total: 1, status: "saved", salary_min: 120_000, salary_max: 150_000, currency: "USD" })];
      if (sql.includes("with_salary")) return [{ with_salary: "6", visible: "929" }];
      return undefined;
    });
    const out = await runTool(
      CTX,
      { thought: "t", tool: "search_jobs", search: { statuses: ["saved"], min_salary: 120_000, sort: "salary" } },
      new Set(),
    );
    expect(lastParams("COUNT(*) OVER ()")?.slice(1, 3)).toEqual([true, ["saved"]]);
    expect(lastParams("COUNT(*) OVER ()")?.slice(5, 9)).toEqual([120_000, "USD", 0, "salary"]);
    expect(lastParams("with_salary")).toEqual([USER, "USD"]);
    expect(out.summary).toBe("Found 1 match. Only 6 of your 929 visible matches publish a salary in USD.");
    expect(out.result).toMatchObject({ total: 1, note: "Only 6 of the user's 929 visible matches publish a salary in USD." });
    expect(out.jobs[0]?.salaryMin).toBe(120_000);
  });

  it("says when nothing matches, and refuses an identical repeat without querying", async () => {
    db(() => []);
    const done = new Set<string>();
    const step = { thought: "t", tool: "search_jobs" as const, search: { keywords: "cobol" } };
    const first = await runTool(CTX, step, done);
    expect(first.summary).toBe("No matches meet all of these conditions.");
    expect(first.result).toEqual({ total: 0, jobs: [] });

    mockQuery.mockClear();
    const again = await runTool(CTX, step, done);
    expect(again.error).toContain("already made this exact call");
    expect(again.result).toEqual({ error: again.error });
    expect(mockQuery).not.toHaveBeenCalled();
  });
});

describe("explain_match tool", () => {
  it("returns the score breakdown, missing skills, saved summary and the start of the description", async () => {
    db((sql) =>
      sql.includes("m.explanation")
        ? [row(5, {
            explanation: { summary: "Strong Python fit.", why_fit: [], gaps: [] },
            description: `  Build   services.\n\n${"x".repeat(2000)}`,
          })]
        : undefined,
    );
    const out = await runTool(CTX, { thought: "t", tool: "explain_match", match_id: 5 }, new Set());
    expect(lastParams("m.explanation")).toEqual([USER, 5]);
    expect(out.summary).toBe("Backend Engineer 5 at Acme: fit score 81; 2 of its 3 listed skills are yours.");
    const result = out.result as { job: Record<string, unknown>; saved_ai_summary: string; description_start: string };
    expect(result.job.missing_skills).toEqual(["Kafka"]);
    expect(result.job.score_breakdown).toEqual({
      skills: "30 of 40", role: "20 of 20", work_mode_and_location: "15 of 15", freshness: "6.3 of 10", posting_quality: "10 of 15",
    });
    expect(result.saved_ai_summary).toBe("Strong Python fit.");
    expect(result.description_start.startsWith("Build services. xxx")).toBe(true);
    expect(result.description_start).toHaveLength(900);
  });

  it("tells the model when the id is not one of the user's matches", async () => {
    db(() => []);
    const out = await runTool(CTX, { thought: "t", tool: "explain_match", match_id: 999 }, new Set());
    expect(out.error).toContain("no match #999");
    expect(out.jobs).toEqual([]);
    expect(out.matchIds).toEqual([999]);
  });
});

describe("compare_jobs tool", () => {
  it("compares the user's jobs, best first, and names ids that are not theirs", async () => {
    db((sql) => (sql.includes("ANY($2::bigint[])") ? [row(8, { score: 89.6 }), row(7, { score: 70, explanation: null })] : undefined));
    const out = await runTool(CTX, { thought: "t", tool: "compare_jobs", match_ids: [7, 8, 8, 404] }, new Set());
    expect(lastParams("ANY($2::bigint[])")).toEqual([USER, [7, 8, 404]]);
    expect(out.summary).toBe("Compared 2 jobs side by side; the highest fit score is #8 (90). Not among your matches: #404.");
    expect(out.result).toMatchObject({ not_found: [404], jobs: [expect.objectContaining({ id: 8 }), expect.objectContaining({ id: 7 })] });
    expect(out.modelArgs).toEqual({ match_ids: [7, 8, 404] });
  });

  it("needs two ids, and two of them must be the user's", async () => {
    const one = await runTool(CTX, { thought: "t", tool: "compare_jobs", match_ids: [3, 3] }, new Set());
    expect(one.error).toContain("needs 2 to 5 different match ids");
    expect(mockQuery).not.toHaveBeenCalled();

    db(() => [row(3)]);
    const notMine = await runTool(CTX, { thought: "t", tool: "compare_jobs", match_ids: [3, 500] }, new Set());
    expect(notMine.error).toContain("not found: #500");
    expect(notMine.jobs).toEqual([]);
  });
});

describe("loadAgentContext / countMatches", () => {
  it("builds the profile and the skill set used for overlap", async () => {
    mockRankingInputs.mockResolvedValue({
      preferences: ParsedPreferencesSchema.parse({
        roles: ["Backend Engineer"],
        work_mode: "remote",
        must_have_skills: ["Go"],
        nice_to_have_skills: ["Kafka"],
        min_salary: 100_000,
      }),
      userSkills: ["Python"],
    });
    db((sql) => (sql.includes("active_resume_id") ? [{ has_resume: true }] : undefined));
    const ctx = await loadAgentContext(USER);
    expect([...ctx.targets].sort()).toEqual(["go", "kafka", "python"]);
    expect(ctx.profile).toEqual({
      hasResume: true,
      skills: ["Python"],
      roles: ["Backend Engineer"],
      workMode: "remote",
      locations: [],
      mustHaveSkills: ["Go"],
      minSalary: 100_000,
    });
    db(() => []);
    expect((await loadAgentContext(USER)).profile.hasResume).toBe(false);
  });

  it("counts the user's matches", async () => {
    db((sql, params) => (sql.includes("COUNT(*) AS n") && params[0] === USER ? [{ n: "2000" }] : undefined));
    expect(await countMatches(USER)).toBe(2000);
    db(() => []);
    expect(await countMatches(USER)).toBe(0);
  });
});
