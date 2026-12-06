import type { ParsedPreferences } from "@/server/llm/schemas";
import {
  rankJob,
  scoreSkillOverlap,
  totalScore,
  type FilterOptions,
  type RankableJob,
  type ScoreBreakdown,
} from "@/server/ranking/score";

/** Fit-score lines the roadmap counts against (the page switches between them). */
export const ROADMAP_THRESHOLDS = [60, 70, 80] as const;
export type RoadmapThreshold = (typeof ROADMAP_THRESHOLDS)[number];
export const DEFAULT_THRESHOLD: RoadmapThreshold = 70;

export interface ThresholdImpact {
  /** Jobs below the line now that would reach it with the skill. */
  up: number;
  /** Jobs at or above the line now that would fall below it (they do not list the skill, so it lowers their share). */
  down: number;
}

export interface SkillImpact {
  skill: string;
  /** Jobs among those counted that list the skill. */
  jobsAsking: number;
  impact: Record<RoadmapThreshold, ThresholdImpact>;
}

export interface RoadmapCounts {
  /** Jobs counted: the user's candidate jobs that pass their hard filters and are not dismissed. */
  jobsConsidered: number;
  aboveNow: Record<RoadmapThreshold, number>;
  /** Skills that would lift at least one job over some line, best first at the default line. */
  skills: SkillImpact[];
  /** Distinct skills on the profile (user skills, must-haves, nice-to-haves): the skill score is a share of these. */
  userSkillCount: number;
}

const norm = (s: string) => s.trim().toLowerCase();

const byThreshold = <T>(make: () => T) =>
  Object.fromEntries(ROADMAP_THRESHOLDS.map((t) => [t, make()])) as Record<RoadmapThreshold, T>;

/** Net jobs gained at a line: the order the page lists skills in. */
export function netGain(s: SkillImpact, t: RoadmapThreshold): number {
  return s.impact[t].up - s.impact[t].down;
}

export function sortSkills(skills: SkillImpact[], t: RoadmapThreshold): SkillImpact[] {
  return [...skills].sort(
    (a, b) =>
      netGain(b, t) - netGain(a, t) ||
      b.impact[t].up - a.impact[t].up ||
      b.jobsAsking - a.jobsAsking ||
      a.skill.localeCompare(b.skill),
  );
}

/**
 * For each skill the user does not have yet, re-score every counted job as if it were on their profile and count the
 * jobs that cross each fit-score line, in both directions. Plain code: the same scoring as a refresh (only the skill
 * part changes, and the total uses rankJob's own sum), so a refresh after adding the skill gives these numbers.
 */
export function computeSkillImpact(
  jobs: RankableJob[],
  preferences: ParsedPreferences,
  userSkills: string[],
  options: FilterOptions = {},
  now: Date = new Date(),
): RoadmapCounts {
  const counted: { job: RankableJob; breakdown: ScoreBreakdown; score: number }[] = [];
  for (const job of jobs) {
    const ranked = rankJob(job, preferences, userSkills, options, now);
    if (!ranked.filteredOut) counted.push({ job, breakdown: ranked.scoreBreakdown, score: ranked.score });
  }

  const aboveNow = byThreshold(() => 0);
  for (const c of counted) for (const t of ROADMAP_THRESHOLDS) if (c.score >= t) aboveNow[t]++;

  // Skills already weighted (profile, must-have, nice-to-have) would change nothing.
  const held = new Set([...userSkills, ...preferences.must_have_skills, ...preferences.nice_to_have_skills].map(norm));
  const asking = new Map<string, { name: string; jobs: number }>();
  for (const c of counted) {
    for (const skill of new Set(c.job.skills)) {
      const key = norm(skill);
      if (!key || held.has(key)) continue;
      const entry = asking.get(key) ?? { name: skill, jobs: 0 };
      entry.jobs++;
      asking.set(key, entry);
    }
  }

  const skills: SkillImpact[] = [];
  for (const { name, jobs: jobsAsking } of asking.values()) {
    const withSkill = [...userSkills, name];
    const impact = byThreshold<ThresholdImpact>(() => ({ up: 0, down: 0 }));
    for (const c of counted) {
      const after = totalScore({ ...c.breakdown, skill_overlap: scoreSkillOverlap(c.job.skills, preferences, withSkill) });
      for (const t of ROADMAP_THRESHOLDS) {
        if (c.score < t && after >= t) impact[t].up++;
        else if (c.score >= t && after < t) impact[t].down++;
      }
    }
    if (ROADMAP_THRESHOLDS.some((t) => impact[t].up > 0)) skills.push({ skill: name, jobsAsking, impact });
  }

  return {
    jobsConsidered: counted.length,
    aboveNow,
    skills: sortSkills(skills, DEFAULT_THRESHOLD),
    userSkillCount: [...held].filter(Boolean).length,
  };
}
