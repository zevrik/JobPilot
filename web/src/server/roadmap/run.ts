import "server-only";

import { z } from "zod";

import { query } from "@/server/db";
import { LlmBudgetError } from "@/server/llm/budget";
import { MAX_EXAMPLE_TITLES, MAX_PLAN_SKILLS } from "@/server/llm/prompts/roadmap-plan";
import { roadmapPlan } from "@/server/llm/tasks";
import { loadCandidateJobs, loadRankingInputs, toRankableJob } from "@/server/matches/refresh";
import { rankJob, type FilterOptions } from "@/server/ranking/score";

import { computeSkillImpact, sortSkills, type RoadmapCounts, type RoadmapThreshold } from "./impact";
import { verifyPlans, type CheckedPlan } from "./verify";

export interface Roadmap extends RoadmapCounts {
  /** False when the user has no skills or target roles yet, so there is nothing to compare with. */
  hasProfile: boolean;
}

export interface RoadmapPlan {
  threshold: RoadmapThreshold;
  plans: (CheckedPlan & { up: number; down: number; jobsAsking: number })[];
  /** Fields removed because they stated a job count. */
  removed: number;
  /** True when the answer came from mock mode (development), not Gemini. */
  simulated: boolean;
  notice: string | null;
}

const DismissedSchema = z.object({ job_id: z.coerce.number().int() });

async function loadInputs(userId: string, options: FilterOptions) {
  const inputs = await loadRankingInputs(userId);
  const [rows, dismissed] = await Promise.all([
    loadCandidateJobs(inputs.preferences, inputs.userSkills, { includeStale: options.includeStale ?? false }),
    query("SELECT job_id FROM matches WHERE user_id = $1::uuid AND status = 'dismissed';", [userId], DismissedSchema),
  ]);
  const skip = new Set(dismissed.map((d) => d.job_id));
  const jobs = rows.filter((r) => !skip.has(r.id)).map(toRankableJob);
  const now = new Date();
  const counts = computeSkillImpact(jobs, inputs.preferences, inputs.userSkills, options, now);
  return { inputs, jobs, counts, now };
}

/** The roadmap's numbers: plain code over the same candidate jobs and scoring as a refresh. No AI. */
export async function loadRoadmap(userId: string, options: FilterOptions): Promise<Roadmap> {
  const { inputs, counts } = await loadInputs(userId, options);
  const hasProfile =
    inputs.userSkills.length > 0 ||
    inputs.preferences.roles.length > 0 ||
    inputs.preferences.must_have_skills.length > 0 ||
    inputs.preferences.nice_to_have_skills.length > 0;
  return { ...counts, hasProfile };
}

/**
 * A learning plan for the top skills at a line (skills that lift any job, by net jobs gained). Counts are recomputed here, never taken from the
 * client; the AI writes only the plan text, which verifyPlans checks. One AI request, cached until the inputs change.
 */
export async function makeRoadmapPlan(
  userId: string,
  options: FilterOptions,
  threshold: RoadmapThreshold,
): Promise<RoadmapPlan> {
  const { inputs, jobs, counts, now } = await loadInputs(userId, options);
  // Same list as the page: skills that lift any job over the line, best net gain first (which can be negative when
  // the profile already has many skills; the page shows the drop next to the plan).
  const top = sortSkills(counts.skills, threshold)
    .filter((s) => s.impact[threshold].up > 0)
    .slice(0, MAX_PLAN_SKILLS);
  if (top.length === 0) return { threshold, plans: [], removed: 0, simulated: false, notice: null };

  // Example titles: the best-scoring counted jobs that list each skill (posting text, so fenced as untrusted).
  const scored = jobs
    .map((job) => ({ job, ranked: rankJob(job, inputs.preferences, inputs.userSkills, options, now) }))
    .filter((j) => !j.ranked.filteredOut)
    .sort((a, b) => b.ranked.score - a.ranked.score);
  const examples = (skill: string) => [
    ...new Set(
      scored.filter((j) => j.job.skills.some((s) => s.toLowerCase() === skill.toLowerCase())).map((j) => j.job.title),
    ),
  ].slice(0, MAX_EXAMPLE_TITLES);

  try {
    const res = await roadmapPlan(
      {
        roles: inputs.preferences.roles,
        userSkills: inputs.userSkills,
        threshold,
        skills: top.map((s) => ({
          skill: s.skill,
          up: s.impact[threshold].up,
          down: s.impact[threshold].down,
          jobsAsking: s.jobsAsking,
          exampleTitles: examples(s.skill),
        })),
      },
      userId,
    );
    const checked = verifyPlans(
      res.data,
      top.map((s) => s.skill),
    );
    const bySkill = new Map(top.map((s) => [s.skill, s]));
    return {
      threshold,
      plans: checked.plans.map((p) => {
        const s = bySkill.get(p.skill)!;
        return { ...p, up: s.impact[threshold].up, down: s.impact[threshold].down, jobsAsking: s.jobsAsking };
      }),
      removed: checked.removed,
      simulated: res.model === "mock",
      notice: null,
    };
  } catch (err) {
    if (err instanceof LlmBudgetError) {
      return {
        threshold,
        plans: [],
        removed: 0,
        simulated: false,
        notice: "Today's AI budget is used up, so the learning plan is not available. The counts above still are.",
      };
    }
    console.warn(`[roadmap] plan unavailable: ${err instanceof Error ? err.name : "error"}`);
    return {
      threshold,
      plans: [],
      removed: 0,
      simulated: false,
      notice: "The AI is unavailable right now, so there is no learning plan. The counts above do not need it.",
    };
  }
}
