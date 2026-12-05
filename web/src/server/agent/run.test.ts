import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/server/db", () => ({ query: vi.fn(), withTransaction: vi.fn() }));
vi.mock("@/server/matches/refresh", () => ({ loadRankingInputs: vi.fn() }));
vi.mock("@/server/llm/tasks", () => ({ agentStep: vi.fn() }));

import type { AgentJob, AgentStep } from "@/lib/api-types";
import { LlmBudgetError } from "@/server/llm/budget";
import type { GenerateJsonResult } from "@/server/llm/client";
import type { AgentStepOutput } from "@/server/llm/schemas";

import { AgentError, ANSWER_BY_MS, MAX_AGENT_STEPS, runAgent, type AgentDeps } from "./run";
import type { AgentContext, ToolOutcome } from "./tools";

const CTX: AgentContext = {
  userId: "u1",
  targets: new Set(["python"]),
  profile: {
    hasResume: true,
    skills: ["Python"],
    roles: [],
    workMode: "any",
    locations: [],
    mustHaveSkills: [],
    minSalary: null,
  },
};

function job(id: number, score: number, yourSkills: string[] = []): AgentJob {
  return {
    id,
    title: `Engineer ${id}`,
    company: "Acme",
    location: null,
    isRemote: true,
    salaryMin: null,
    salaryMax: null,
    currency: null,
    score,
    status: "new",
    postedAt: null,
    skills: ["Python"],
    yourSkills,
    hiddenReason: null,
  };
}

function outcome(jobs: AgentJob[], extra: Partial<ToolOutcome> = {}): ToolOutcome {
  return {
    search: null,
    matchIds: [],
    summary: `Found ${jobs.length}.`,
    jobs,
    error: null,
    modelArgs: { found: jobs.length },
    result: { jobs: jobs.map((j) => ({ id: j.id })) },
    ...extra,
  };
}

const decision = (
  data: AgentStepOutput,
  extra: Partial<GenerateJsonResult<AgentStepOutput>> = {},
): GenerateJsonResult<AgentStepOutput> => ({ data, cacheHit: false, hitCount: 0, model: "gemini-test", fallbackUsed: false, ...extra });

const SEARCH: AgentStepOutput = { thought: "Search first.", tool: "search_jobs", search: { keywords: "python" } };
const COMPARE: AgentStepOutput = { thought: "Compare them.", tool: "compare_jobs", match_ids: [1, 2] };
const answer = (summary: string, picks: { match_id: number; reason: string }[] = []): AgentStepOutput => ({
  thought: "Done.",
  tool: "answer",
  answer: { summary, picks },
});

function makeDeps(decisions: (GenerateJsonResult<AgentStepOutput> | Error)[], outcomes: ToolOutcome[]) {
  let clock = 0;
  const deps = {
    decide: vi.fn<AgentDeps["decide"]>(async () => {
      const next = decisions.shift();
      if (next instanceof Error) throw next;
      if (!next) throw new Error("test ran out of decisions");
      return next;
    }),
    loadContext: vi.fn(async () => CTX),
    runTool: vi.fn<AgentDeps["runTool"]>(async () => {
      const next = outcomes.shift();
      if (!next) throw new Error("test ran out of tool outcomes");
      return next;
    }),
    now: () => (clock += 100),
  } satisfies AgentDeps;
  return deps;
}

const PARAMS = { userId: "u1", question: "Remote python jobs?", today: "2026-12-05" };

const budgetError = () =>
  new LlmBudgetError({ message: "over", globalToday: 150, globalBudget: 150, userToday: 20, userLimit: 20 });

describe("runAgent", () => {
  it("runs tools step by step, reports each step, and grounds the answer", async () => {
    const deps = makeDeps(
      [
        decision(SEARCH),
        decision(COMPARE),
        decision(answer("[#2] fits best. [#9] pays more.", [
          { match_id: 2, reason: "Highest fit score." },
          { match_id: 9, reason: "Invented." },
        ])),
      ],
      [outcome([job(1, 70), job(2, 90)]), outcome([job(1, 70), job(2, 90)], { matchIds: [1, 2] })],
    );
    const steps: AgentStep[] = [];
    const run = await runAgent({ ...PARAMS, onStep: (s) => steps.push(s) }, deps);

    expect(steps.map((s) => [s.index, s.tool, s.thought])).toEqual([
      [1, "search_jobs", "Search first."],
      [2, "compare_jobs", "Compare them."],
    ]);
    expect(steps[0]?.raw).toBe('{"jobs":[{"id":1},{"id":2}]}');
    expect(steps[0]?.ms).toBeGreaterThan(0);
    expect(steps[1]?.matchIds).toEqual([1, 2]);

    // Each decision sees every earlier tool call and its result.
    const inputs = deps.decide.mock.calls.map(([input]) => input);
    expect(inputs.map((i) => [i.steps.length, i.stepsLeft, i.mustAnswer])).toEqual([
      [0, 5, false],
      [1, 4, false],
      [2, 3, false],
    ]);
    expect(inputs[2]?.steps[0]).toEqual({
      tool: "search_jobs",
      thought: "Search first.",
      args: { found: 2 },
      result: { jobs: [{ id: 1 }, { id: 2 }] },
    });
    expect(inputs[0]).toMatchObject({ question: PARAMS.question, today: PARAMS.today, profile: CTX.profile });
    // One set of finished calls for the whole run, so a repeated call can be refused.
    expect(deps.runTool.mock.calls[0]?.[2]).toBe(deps.runTool.mock.calls[1]?.[2]);

    expect(run.answer.summary).toBe("[#2] fits best.");
    expect(run.answer.picks.map((p) => p.job.id)).toEqual([2]);
    expect(run.grounding).toEqual({ cited: 2, verified: 1, removed: [9] });
    expect(run.stopReason).toBe("answered");
    expect(run.notice).toBeNull();
    expect(run.usage).toMatchObject({ aiSteps: 3, cacheHits: 0, simulated: false });
  });

  it("counts cached and simulated decisions", async () => {
    const deps = makeDeps(
      [decision(SEARCH, { cacheHit: true, model: "mock" }), decision(answer("Nothing to add."), { model: "mock" })],
      [outcome([])],
    );
    const run = await runAgent(PARAMS, deps);
    expect(run.usage).toMatchObject({ aiSteps: 2, cacheHits: 1, simulated: true });
    expect(run.grounding).toEqual({ cited: 0, verified: 0, removed: [] });
  });

  it("allows only an answer on the last step", async () => {
    const deps = makeDeps(
      [...Array.from({ length: MAX_AGENT_STEPS - 1 }, () => decision(SEARCH)), decision(answer("Final."))],
      Array.from({ length: MAX_AGENT_STEPS - 1 }, (_, i) => outcome([job(i + 1, 50)])),
    );
    await runAgent(PARAMS, deps);
    const flags = deps.decide.mock.calls.map(([input]) => [input.stepsLeft, input.mustAnswer]);
    expect(flags.at(-1)).toEqual([1, true]);
    expect(flags.slice(0, -1).every(([, must]) => must === false)).toBe(true);
  });

  it("asks for the answer early when time runs out, and says so", async () => {
    let clock = 0;
    const deps = makeDeps([decision(SEARCH), decision(answer("Quick answer."))], [outcome([job(1, 50)])]);
    deps.now = () => clock;
    deps.runTool.mockImplementationOnce(async () => {
      clock += ANSWER_BY_MS + 1;
      return outcome([job(1, 50)]);
    });
    const run = await runAgent(PARAMS, deps);
    expect(deps.decide.mock.calls[1]?.[0]).toMatchObject({ mustAnswer: true, stepsLeft: MAX_AGENT_STEPS - 1 });
    expect(run.notice).toContain("ran short of time");
  });

  it("fails with 429 when the AI budget is used up before anything was found", async () => {
    const deps = makeDeps([budgetError()], []);
    await expect(runAgent(PARAMS, deps)).rejects.toMatchObject({ status: 429, code: "LLM_BUDGET_EXCEEDED" });
  });

  it("fails with 502 when the AI is down before anything was found", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const deps = makeDeps([new Error("503 Service Unavailable")], []);
    const err = await runAgent(PARAMS, deps).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AgentError);
    expect(err).toMatchObject({ status: 502, code: "AI_UNAVAILABLE" });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("503 Service Unavailable"));
    warn.mockRestore();
  });

  it("gives a rule-based answer from the last results when the budget runs out partway", async () => {
    const deps = makeDeps(
      [decision(SEARCH), budgetError()],
      [outcome([job(1, 60, ["Python"]), job(2, 95), job(3, 80), job(4, 70)])],
    );
    const run = await runAgent(PARAMS, deps);
    expect(run.stopReason).toBe("ai_limit");
    expect(run.notice).toContain("AI limit ran out partway");
    expect(run.answer.picks.map((p) => [p.job.id, p.reason])).toEqual([
      [2, "Fit score 95; uses none of your listed skills; salary not published."],
      [3, "Fit score 80; uses none of your listed skills; salary not published."],
      [4, "Fit score 70; uses none of your listed skills; salary not published."],
    ]);
    expect(run.answer.summary).toContain("ranked by JobPilot's fit score rather than by the AI");
    expect(run.grounding).toEqual({ cited: 3, verified: 3, removed: [] });
    expect(run.usage.aiSteps).toBe(1);
  });

  it("keeps the last jobs found when a later tool finds none, then falls back on an AI error", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const deps = makeDeps(
      [decision(SEARCH), decision(COMPARE), new Error("timeout")],
      [outcome([job(7, 55, ["Python"])]), outcome([], { error: "Fewer than 2 of these ids are the user's matches." })],
    );
    const steps: AgentStep[] = [];
    const run = await runAgent({ ...PARAMS, onStep: (s) => steps.push(s) }, deps);
    expect(steps[1]?.error).toContain("Fewer than 2");
    expect(run.stopReason).toBe("ai_error");
    expect(run.answer.picks.map((p) => [p.job.id, p.reason])).toEqual([
      [7, "Fit score 55; uses your Python; salary not published."],
    ]);
    warn.mockRestore();
  });

  it("stops between steps once the client has gone", async () => {
    const before = new AbortController();
    before.abort();
    const idle = makeDeps([decision(SEARCH)], [outcome([])]);
    await expect(runAgent({ ...PARAMS, signal: before.signal }, idle)).rejects.toMatchObject({ code: "CANCELLED" });
    expect(idle.decide).not.toHaveBeenCalled();

    const during = new AbortController();
    const deps = makeDeps([decision(SEARCH), decision(answer("Never sent."))], [outcome([job(1, 50)])]);
    await expect(
      runAgent({ ...PARAMS, signal: during.signal, onStep: () => during.abort() }, deps),
    ).rejects.toMatchObject({ code: "CANCELLED" });
    expect(deps.decide).toHaveBeenCalledTimes(1);
  });

  it("falls back if a model never answers (the last step's schema normally prevents this)", async () => {
    const deps = makeDeps(
      Array.from({ length: MAX_AGENT_STEPS }, () => decision(SEARCH)),
      Array.from({ length: MAX_AGENT_STEPS }, (_, i) => outcome([job(i + 1, 40 + i)])),
    );
    const run = await runAgent(PARAMS, deps);
    expect(run.stopReason).toBe("ai_error");
    expect(run.notice).toContain("did not finish");
    expect(run.answer.picks.map((p) => p.job.id)).toEqual([5]);
  });
});
