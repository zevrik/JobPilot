import "server-only";

import type { AgentGrounding, AgentJob, AgentPick, AgentRun, AgentStep, AgentStopReason } from "@/lib/api-types";
import { groundAnswer } from "@/server/agent/grounding";
import { loadAgentContext, runTool, salaryText, type AgentContext } from "@/server/agent/tools";
import { LlmBudgetError } from "@/server/llm/budget";
import type { GenerateJsonResult } from "@/server/llm/client";
import { fencedJson, type AgentStepInput, type AgentStepRecord } from "@/server/llm/prompts/ask-agent";
import type { AgentStepOutput } from "@/server/llm/schemas";
import { agentStep } from "@/server/llm/tasks";

/** Most model calls in one run (tool calls plus the answer); each live call counts against the daily AI budget. */
export const MAX_AGENT_STEPS = 5;
/** After this long the next call must be the answer, so a run ends well inside the route's 60 s limit. */
export const ANSWER_BY_MS = 30_000;

export class AgentError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "AgentError";
  }
}

export interface AgentDeps {
  decide: (input: AgentStepInput, userId: string) => Promise<GenerateJsonResult<AgentStepOutput>>;
  loadContext: (userId: string) => Promise<AgentContext>;
  runTool: typeof runTool;
  now: () => number;
}

const DEFAULT_DEPS: AgentDeps = { decide: agentStep, loadContext: loadAgentContext, runTool, now: () => Date.now() };

const LIMIT_MESSAGE = "Today's AI limit is used up, so Ask JobPilot is paused until tomorrow.";
const UNAVAILABLE_MESSAGE = "The AI could not be reached. Try again in a minute.";

/** Rule-based picks from what the tools found, used when the AI stops partway: the best fit scores, no AI wording. */
function fallbackAnswer(jobs: AgentJob[]): { summary: string; picks: AgentPick[] } {
  const top = [...jobs].sort((a, b) => b.score - a.score).slice(0, 3);
  return {
    summary:
      "These are the highest-scoring jobs the steps above found, ranked by JobPilot's fit score rather than by the AI.",
    picks: top.map((job) => ({
      job,
      reason:
        `Fit score ${Math.round(job.score)}; ` +
        (job.yourSkills.length > 0 ? `uses your ${job.yourSkills.slice(0, 3).join(", ")}` : "uses none of your listed skills") +
        `; salary ${salaryText(job)}.`,
    })),
  };
}

/**
 * Answer one question about the user's matches. Each step the model picks a tool (or answers); the server runs the
 * tool on the user's own data and feeds the result into the next step. Every finished step goes to `onStep`, so the
 * page can show it while the run goes on. At most MAX_AGENT_STEPS model calls; the last one may only answer.
 */
export async function runAgent(
  params: {
    userId: string;
    question: string;
    /** YYYY-MM-DD. */
    today: string;
    onStep?: (step: AgentStep) => void;
    signal?: AbortSignal;
  },
  deps: AgentDeps = DEFAULT_DEPS,
): Promise<AgentRun> {
  const started = deps.now();
  const ctx = await deps.loadContext(params.userId);
  const history: AgentStepRecord[] = [];
  const done = new Set<string>();
  const seen = new Map<number, AgentJob>();
  let lastJobs: AgentJob[] = [];
  const usage = { aiSteps: 0, cacheHits: 0, simulated: false };

  const finish = (
    answer: AgentRun["answer"],
    grounding: AgentGrounding,
    stopReason: AgentStopReason,
    notice: string | null,
  ): AgentRun => ({ answer, grounding, stopReason, notice, usage: { ...usage, ms: deps.now() - started } });

  const fallback = (stopReason: AgentStopReason, notice: string) => {
    const answer = fallbackAnswer(lastJobs);
    const n = answer.picks.length;
    return finish(answer, { cited: n, verified: n, removed: [] }, stopReason, notice);
  };

  for (let index = 1; index <= MAX_AGENT_STEPS; index++) {
    if (params.signal?.aborted) throw new AgentError(499, "CANCELLED", "The question was cancelled.");
    const timeUp = deps.now() - started > ANSWER_BY_MS;
    const stepStarted = deps.now();

    let decision: GenerateJsonResult<AgentStepOutput>;
    try {
      decision = await deps.decide(
        {
          question: params.question,
          today: params.today,
          profile: ctx.profile,
          steps: [...history],
          stepsLeft: MAX_AGENT_STEPS - index + 1,
          mustAnswer: index === MAX_AGENT_STEPS || timeUp,
        },
        params.userId,
      );
    } catch (err) {
      const overBudget = err instanceof LlmBudgetError;
      if (!overBudget) {
        console.warn(`[ask] step ${index} failed: ${err instanceof Error ? err.message.slice(0, 120) : "unknown error"}`);
      }
      // Nothing found yet: there is no honest partial answer to give.
      if (lastJobs.length === 0) {
        throw overBudget
          ? new AgentError(429, "LLM_BUDGET_EXCEEDED", LIMIT_MESSAGE)
          : new AgentError(502, "AI_UNAVAILABLE", UNAVAILABLE_MESSAGE);
      }
      return overBudget
        ? fallback("ai_limit", "Today's AI limit ran out partway, so this answer is rule-based.")
        : fallback("ai_error", "The AI stopped responding partway, so this answer is rule-based.");
    }

    usage.aiSteps += 1;
    if (decision.cacheHit) usage.cacheHits += 1;
    if (decision.model === "mock") usage.simulated = true;
    const step = decision.data;

    if (step.tool === "answer") {
      const grounded = groundAnswer(step.answer ?? { summary: "", picks: [] }, seen);
      const notice = timeUp ? "The agent ran short of time, so it answered with what it had found." : null;
      return finish(grounded.answer, grounded.grounding, "answered", notice);
    }

    const outcome = await deps.runTool(ctx, step, done);
    for (const job of outcome.jobs) seen.set(job.id, job);
    if (outcome.jobs.length > 0) lastJobs = outcome.jobs;
    history.push({ tool: step.tool, thought: step.thought, args: outcome.modelArgs, result: outcome.result });
    params.onStep?.({
      index,
      tool: step.tool,
      thought: step.thought,
      search: outcome.search,
      matchIds: outcome.matchIds,
      summary: outcome.summary,
      jobs: outcome.jobs,
      error: outcome.error,
      raw: fencedJson(outcome.result),
      ms: deps.now() - stepStarted,
      cacheHit: decision.cacheHit,
    });
  }

  // The last step's schema allows only an answer, so this is a safety net, not a normal path.
  return fallback("ai_error", "The agent did not finish, so this answer is rule-based.");
}
