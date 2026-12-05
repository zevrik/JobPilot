import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  countChoices: vi.fn(),
  loadDecidedJobs: vi.fn(),
  listDecisions: vi.fn(),
  countImpact: vi.fn(),
  loadRankingInputs: vi.fn(),
  learnPatterns: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("./store", () => ({
  countChoices: m.countChoices,
  loadDecidedJobs: m.loadDecidedJobs,
  listDecisions: m.listDecisions,
  countImpact: m.countImpact,
}));
vi.mock("@/server/matches/refresh", () => ({ loadRankingInputs: m.loadRankingInputs }));
vi.mock("@/server/llm/tasks", () => ({ learnPatterns: m.learnPatterns }));
vi.mock("@/server/llm/budget", () => ({
  LlmBudgetError: class LlmBudgetError extends Error {},
}));

import { LlmBudgetError } from "@/server/llm/budget";
import { buildMockResponse } from "@/server/llm/mock";
import { CHANGES_FOR_SIGNAL, type LearnPatternsInput, type LearnSignal } from "@/server/llm/prompts/learn-patterns";
import { ParsedPreferencesSchema } from "@/server/llm/schemas";

import type { DecidedJob } from "./changes";
import { analyzeChoices, NotEnoughChoicesError } from "./run";
import { findSignals } from "./signals";

/** The first change a signal allows (what the mock and the rules pick). */
const firstChange = (s: LearnSignal) => CHANGES_FOR_SIGNAL[s.kind][s.side]![0];

let nextId = 1;
function job(liked: boolean, over: Partial<DecidedJob> = {}): DecidedJob {
  return {
    matchId: nextId++,
    liked,
    title: "Engineer",
    company: `Co ${nextId}`,
    location: null,
    isRemote: true,
    skills: [],
    description: "Our team ships.",
    ...over,
  };
}

const JOBS: DecidedJob[] = [
  ...Array.from({ length: 5 }, () => job(false, { description: "Weekly on-call rotation." })),
  ...Array.from({ length: 3 }, () => job(false, { company: "Shady Corp" })),
  ...Array.from({ length: 4 }, () => job(false)),
  ...Array.from({ length: 5 }, () => job(true, { title: "Platform Engineer" })),
  ...Array.from({ length: 5 }, () => job(true)),
];

const META = { cacheHit: false, hitCount: 0, model: "mock", fallbackUsed: false };

beforeEach(() => {
  vi.clearAllMocks();
  m.countChoices.mockResolvedValue({ liked: 10, passed: 12 });
  m.loadDecidedJobs.mockResolvedValue(JOBS);
  m.listDecisions.mockResolvedValue([]);
  m.loadRankingInputs.mockResolvedValue({ preferences: ParsedPreferencesSchema.parse({}), userSkills: [] });
  m.countImpact.mockImplementation(async (_u: string, changes: unknown[]) => changes.map((_, i) => i + 7));
  m.learnPatterns.mockImplementation(async (input: LearnPatternsInput) => ({
    ...META,
    data: buildMockResponse("learnPatterns", input),
  }));
});

describe("analyzeChoices", () => {
  it("refuses before 20 choices without reading jobs or calling the AI", async () => {
    m.countChoices.mockResolvedValue({ liked: 9, passed: 10 });
    await expect(analyzeChoices("u1")).rejects.toBeInstanceOf(NotEnoughChoicesError);
    expect(m.loadDecidedJobs).not.toHaveBeenCalled();
    expect(m.learnPatterns).not.toHaveBeenCalled();
  });

  it("sends code-found signals to the AI and returns verified suggestions with impact and evidence jobs", async () => {
    const res = await analyzeChoices("u1");
    expect(m.learnPatterns).toHaveBeenCalledTimes(1);
    const [input, userId] = m.learnPatterns.mock.calls[0] as [LearnPatternsInput, string];
    expect(userId).toBe("u1");
    expect(input.choices).toEqual({ liked: 10, passed: 12 });
    expect(input.signals.length).toBe(res.signalsFound);

    expect(res.source).toBe("ai");
    expect(res.simulated).toBe(true);
    expect(res.notice).toBeNull();
    const company = res.suggestions.find((s) => s.change.kind === "exclude_company");
    expect(company).toMatchObject({
      change: { value: "Shady Corp" },
      evidence: { passed: { hits: 3, total: 12 }, liked: { hits: 0, total: 10 } },
    });
    expect(company?.jobs.map((j) => j.company)).toEqual(["Shady Corp", "Shady Corp", "Shady Corp"]);
    expect(res.suggestions.map((s) => s.impact)).toEqual(res.suggestions.map((_, i) => i + 7));
    const term = res.suggestions.find((s) => s.change.value === "on-call");
    expect(term?.jobs).toHaveLength(5);
    expect(term?.jobs.every((j) => !j.liked)).toBe(true);
  });

  it("does not show the AI patterns the user already decided, so its picks go to open ones", async () => {
    m.listDecisions.mockResolvedValue([
      { id: 1, kind: "exclude_company", value: "shady corp", decision: "rejected" },
      // Turning down on-call as a word to avoid also closes it as an industry.
      { id: 2, kind: "avoid_term", value: "On-Call", decision: "undone" },
    ]);
    const res = await analyzeChoices("u1");
    const [input] = m.learnPatterns.mock.calls[0] as [LearnPatternsInput];
    expect(input.signals.map((s) => s.value)).not.toContain("Shady Corp");
    expect(input.signals.map((s) => s.value)).not.toContain("on-call");
    expect(res.signalsFound).toBe(input.signals.length + 2);
    expect(res.suggestions.some((s) => s.change.kind === "exclude_company" || s.change.value === "on-call")).toBe(false);
  });

  it("makes no AI call when every pattern found is already decided", async () => {
    const jobs = JOBS.map((j) => (j.title === "Platform Engineer" ? { ...j, title: "Engineer" } : j));
    m.loadDecidedJobs.mockResolvedValue(jobs);
    const found = findSignals(jobs, ParsedPreferencesSchema.parse({}), []);
    expect(found.length).toBeGreaterThan(0);
    expect(found.some((s) => s.kind === "title_word")).toBe(false);
    m.listDecisions.mockResolvedValue(found.map((s, i) => ({ id: i, kind: firstChange(s), value: s.value, decision: "rejected" })));
    const res = await analyzeChoices("u1");
    expect(res).toMatchObject({ source: "none", suggestions: [], signalsFound: found.length });
    expect(m.learnPatterns).not.toHaveBeenCalled();
  });

  it("keeps title words open, since the AI names the role", async () => {
    const found = findSignals(JOBS, ParsedPreferencesSchema.parse({}), []);
    m.listDecisions.mockResolvedValue(found.map((s, i) => ({ id: i, kind: firstChange(s), value: s.value, decision: "rejected" })));
    await analyzeChoices("u1");
    const [input] = m.learnPatterns.mock.calls[0] as [LearnPatternsInput];
    expect(input.signals.map((s) => `${s.kind}:${s.value}`)).toEqual(["title_word:platform"]);
  });

  it("falls back to rules (no posting words) when the AI budget is spent", async () => {
    m.learnPatterns.mockRejectedValue(
      new LlmBudgetError({ message: "over", globalToday: 1, globalBudget: 1, userToday: 1, userLimit: 1 }),
    );
    const res = await analyzeChoices("u1");
    expect(res.source).toBe("rules");
    expect(res.notice).toMatch(/budget/);
    expect(res.suggestions.length).toBeGreaterThan(0);
    expect(res.suggestions.some((s) => s.change.kind === "avoid_term" || s.change.kind === "exclude_industry")).toBe(false);
  });

  it("falls back to rules when the AI fails", async () => {
    m.learnPatterns.mockRejectedValue(new Error("503"));
    const res = await analyzeChoices("u1");
    expect(res.source).toBe("rules");
    expect(res.notice).toMatch(/unavailable/);
  });

  it("makes no AI call when code finds no pattern", async () => {
    m.loadDecidedJobs.mockResolvedValue([...Array.from({ length: 10 }, () => job(false)), ...Array.from({ length: 10 }, () => job(true))]);
    const res = await analyzeChoices("u1");
    expect(res).toMatchObject({ source: "none", suggestions: [], signalsFound: 0 });
    expect(m.learnPatterns).not.toHaveBeenCalled();
    expect(m.countImpact).not.toHaveBeenCalled();
  });
});
