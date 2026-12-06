import type { RoadmapPlanOutput } from "@/server/llm/schemas";

/** "23 more jobs", "5 roles", "120 matches": a count the model was told not to write (the page shows code's counts). */
const COUNT_CLAIM = /\b\d[\d,.]*\s*(?:more\s+|additional\s+|extra\s+|new\s+)?(?:jobs?|roles?|matches|postings?|positions?|openings?|listings?)\b/i;

export interface CheckedPlan {
  skill: string;
  why: string | null;
  steps: string[];
  project: string | null;
}

/**
 * Keep the model's plans only for the skills code picked, in code's order, one per skill. Any field or step that states
 * a job count is removed (the only numbers about jobs on the page come from the ranking code), and a plan left with no
 * steps is dropped. Returns the kept plans and how many fields were removed.
 */
export function verifyPlans(output: RoadmapPlanOutput, skills: string[]): { plans: CheckedPlan[]; removed: number } {
  let removed = 0;
  const clean = (text: string): string | null => {
    const t = text.trim();
    if (!t || COUNT_CLAIM.test(t)) {
      removed++;
      return null;
    }
    return t;
  };
  const byKey = new Map<string, RoadmapPlanOutput["plans"][number]>();
  for (const plan of output.plans) {
    const key = plan.skill.trim().toLowerCase();
    if (!byKey.has(key)) byKey.set(key, plan);
  }
  const plans: CheckedPlan[] = [];
  for (const skill of skills) {
    const plan = byKey.get(skill.toLowerCase());
    if (!plan) continue;
    const steps = plan.steps.map(clean).filter((s): s is string => s !== null);
    const why = clean(plan.why);
    const project = clean(plan.project);
    if (steps.length === 0) {
      continue;
    }
    plans.push({ skill, why, steps, project });
  }
  return { plans, removed };
}
