import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockQuery, mockTx } = vi.hoisted(() => ({ mockQuery: vi.fn(), mockTx: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("@/server/db", () => ({
  query: mockQuery,
  withTransaction: (fn: (tx: typeof mockTx) => Promise<unknown>) => fn(mockTx),
}));

import { ParsedPreferencesSchema } from "@/server/llm/schemas";
import { filterTermPatternSource } from "@/server/ranking/score";

import type { Evidence } from "./changes";
import { applySuggestion, countImpact, LearnConflictError, LearnNotFoundError, undoDecision } from "./store";

const EVIDENCE: Evidence = {
  liked: { hits: 0, total: 10, matchIds: [1, 2] },
  passed: { hits: 4, total: 12, matchIds: [3, 4, 5, 6] },
};

function prefsRow(over: Record<string, unknown> = {}) {
  return { raw_text: "", parsed: ParsedPreferencesSchema.parse(over), version: 3, updated_at: new Date("2026-12-01T00:00:00Z") };
}

function decisionRow(over: Record<string, unknown> = {}) {
  return {
    id: 9,
    kind: "avoid_term",
    value: "on-call",
    previous_value: null,
    evidence: {},
    decision: "applied",
    decided_at: new Date("2026-12-01T00:00:00Z"),
    ...over,
  };
}

/** Answer each transaction query by matching its SQL, and remember the calls. */
function scriptTx(answers: Array<[RegExp, unknown[]]>) {
  mockTx.mockImplementation(async (sql: string, _params: unknown[], schema: { parse: (v: unknown) => unknown }) => {
    const hit = answers.find(([re]) => re.test(sql));
    return (hit ? hit[1] : []).map((r) => schema.parse(r));
  });
}

beforeEach(() => vi.clearAllMocks());

describe("countImpact", () => {
  it("counts mentions in SQL for exclusion terms only, then decides with the ranker", async () => {
    mockQuery.mockResolvedValue([
      { title: "SRE", company_name: "Acme", location: null, is_remote: true, skills: ["Kafka"], term_mentions: { "on-call": 1 } },
      { title: "Platform Engineer", company_name: "Shady Corp", location: null, is_remote: false, skills: [], term_mentions: { "on-call": 0 } },
    ]);
    const counts = await countImpact("u1", [
      { kind: "avoid_term", value: "On-Call" },
      { kind: "exclude_company", value: "shady" },
      { kind: "set_work_mode", value: "remote" },
      { kind: "add_role", value: "Platform Engineer" },
      { kind: "add_skill", value: "kafka" },
    ]);
    expect(counts).toEqual([1, 1, 1, 1, 1]);
    const [sql, params] = mockQuery.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain("m.filtered_out = false AND m.status <> 'dismissed'");
    expect(params[1]).toEqual(["on-call"]);
    expect(params[2]).toEqual([filterTermPatternSource("on-call")]);
  });

  it("makes no query without changes", async () => {
    expect(await countImpact("u1", [])).toEqual([]);
    expect(mockQuery).not.toHaveBeenCalled();
  });
});

describe("applySuggestion", () => {
  it("locks the preferences, adds the value, bumps the version and records the decision without job ids", async () => {
    scriptTx([
      [/FOR UPDATE/, [prefsRow({ excluded_terms: ["relocation"] })]],
      [/^\s*UPDATE preferences/, [{ ...prefsRow({ excluded_terms: ["relocation", "on-call"] }), version: 4 }]],
      [/INSERT INTO preference_suggestions/, [decisionRow()]],
    ]);
    const res = await applySuggestion("u1", { kind: "avoid_term", value: "on-call" }, EVIDENCE);
    expect(res.preferences.version).toBe(4);

    const update = mockTx.mock.calls.find(([sql]) => /^\s*UPDATE preferences/.test(sql as string))!;
    expect(JSON.parse(update[1][1] as string).excluded_terms).toEqual(["relocation", "on-call"]);
    const insert = mockTx.mock.calls.find(([sql]) => /INSERT INTO preference_suggestions/.test(sql as string))!;
    expect(insert[1].slice(1, 4)).toEqual(["avoid_term", "on-call", null]);
    expect(JSON.parse(insert[1][4] as string)).toEqual({ liked: { hits: 0, total: 10 }, passed: { hits: 4, total: 12 } });
    expect(insert[1][5]).toBe("applied");
  });

  it("stores the previous work mode so undo can restore it", async () => {
    scriptTx([
      [/FOR UPDATE/, [prefsRow({ work_mode: "any" })]],
      [/^\s*UPDATE preferences/, [prefsRow({ work_mode: "remote" })]],
      [/INSERT INTO preference_suggestions/, [decisionRow({ kind: "set_work_mode", value: "remote", previous_value: "any" })]],
    ]);
    await applySuggestion("u1", { kind: "set_work_mode", value: "remote" }, EVIDENCE);
    const insert = mockTx.mock.calls.find(([sql]) => /INSERT INTO preference_suggestions/.test(sql as string))!;
    expect(insert[1][3]).toBe("any");
  });

  it("refuses a change the preferences already contain and writes nothing", async () => {
    scriptTx([[/FOR UPDATE/, [prefsRow({ excluded_terms: ["On-call"] })]]]);
    await expect(applySuggestion("u1", { kind: "avoid_term", value: "on-call" }, EVIDENCE)).rejects.toBeInstanceOf(LearnConflictError);
    expect(mockTx.mock.calls.some(([sql]) => /UPDATE preferences|preference_suggestions/.test(sql as string))).toBe(false);
  });
});

describe("undoDecision", () => {
  it("removes an applied change from the preferences and marks it undone", async () => {
    scriptTx([
      [/FROM preference_suggestions WHERE id/, [decisionRow()]],
      [/FROM preferences WHERE user_id = \$1::uuid FOR UPDATE/, [prefsRow({ excluded_terms: ["On-Call", "travel"] })]],
      [/^\s*UPDATE preferences/, [prefsRow({ excluded_terms: ["travel"] })]],
      [/UPDATE preference_suggestions SET decision = 'undone'/, [decisionRow({ decision: "undone" })]],
    ]);
    const res = await undoDecision("u1", 9);
    expect(res.decision?.decision).toBe("undone");
    const update = mockTx.mock.calls.find(([sql]) => /^\s*UPDATE preferences/.test(sql as string))!;
    expect(JSON.parse(update[1][1] as string).excluded_terms).toEqual(["travel"]);
  });

  it("forgets a turned-down suggestion without touching the preferences", async () => {
    scriptTx([[/FROM preference_suggestions WHERE id/, [decisionRow({ decision: "rejected" })]]]);
    expect(await undoDecision("u1", 9)).toEqual({ preferences: null, decision: null });
    expect(mockTx.mock.calls.some(([sql]) => /DELETE FROM preference_suggestions/.test(sql as string))).toBe(true);
    expect(mockTx.mock.calls.some(([sql]) => /preferences SET|FROM preferences/.test(sql as string))).toBe(false);
  });

  it("only finds the user's own decisions", async () => {
    scriptTx([]);
    await expect(undoDecision("u1", 9)).rejects.toBeInstanceOf(LearnNotFoundError);
    const [sql, params] = mockTx.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain("AND user_id = $2::uuid");
    expect(params).toEqual([9, "u1"]);
  });
});
