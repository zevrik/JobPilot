import { describe, expect, it } from "vitest";

import { ParsedPreferencesSchema, type RoadmapPlanOutput } from "@/server/llm/schemas";
import { rankJob, type RankableJob } from "@/server/ranking/score";

import { computeSkillImpact, netGain, ROADMAP_THRESHOLDS, sortSkills } from "./impact";
import { verifyPlans } from "./verify";

const NOW = new Date("2026-12-06T00:00:00Z");

function job(id: number, skills: string[], overrides: Partial<RankableJob> = {}): RankableJob {
  return {
    id,
    title: "Backend Engineer",
    companyName: "Example",
    location: null,
    isRemote: true,
    employmentType: null,
    seniority: null,
    salaryMin: null,
    salaryMax: null,
    descriptionTermMentions: {},
    skills,
    postedAt: NOW,
    firstSeenAt: NOW,
    status: "active",
    qualityScore: 100,
    flags: [],
    ...overrides,
  };
}

const prefs = ParsedPreferencesSchema.parse({ roles: ["Backend Engineer"], work_mode: "remote" });

// A mixed set: different skill lists, one job hidden by an excluded company.
const JOBS: RankableJob[] = [
  job(1, ["Python", "Kubernetes"]),
  job(2, ["Python", "Kubernetes", "AWS"]),
  job(3, ["Python"]),
  job(4, ["Kubernetes"]),
  job(5, ["Go", "Kubernetes"]),
  job(6, ["Python", "AWS"], { title: "Data Analyst" }),
  job(7, ["Kubernetes"], { companyName: "Hidden Co" }),
  job(8, []),
];

describe("computeSkillImpact", () => {
  const hiding = ParsedPreferencesSchema.parse({ ...prefs, excluded_companies: ["Hidden Co"] });
  const counts = computeSkillImpact(JOBS, hiding, ["Python"], {}, NOW);

  it("counts the same crossings as re-scoring every job with the real ranker", () => {
    const visible = JOBS.filter((j) => !rankJob(j, hiding, ["Python"], {}, NOW).filteredOut);
    expect(counts.jobsConsidered).toBe(visible.length);
    for (const s of counts.skills) {
      for (const t of ROADMAP_THRESHOLDS) {
        let up = 0;
        let down = 0;
        for (const j of visible) {
          const before = rankJob(j, hiding, ["Python"], {}, NOW).score;
          const after = rankJob(j, hiding, ["Python", s.skill], {}, NOW).score;
          if (before < t && after >= t) up++;
          if (before >= t && after < t) down++;
        }
        expect(s.impact[t]).toEqual({ up, down });
      }
    }
    for (const t of ROADMAP_THRESHOLDS) {
      expect(counts.aboveNow[t]).toBe(visible.filter((j) => rankJob(j, hiding, ["Python"], {}, NOW).score >= t).length);
    }
  });

  it("finds jobs lifted by a skill and jobs it lowers, leaving out hidden jobs and skills already held", () => {
    const k8s = counts.skills.find((s) => s.skill === "Kubernetes")!;
    // Jobs 1, 2, 4, 5 list it (7 is hidden by the excluded company).
    expect(k8s.jobsAsking).toBe(4);
    expect(k8s.impact[70].up).toBeGreaterThan(0);
    // Job 3 lists only Python: with two skills on the profile it covers half instead of all of them.
    expect(k8s.impact[70].down).toBeGreaterThan(0);
    expect(counts.skills.map((s) => s.skill)).not.toContain("Python");
    expect(counts.skills[0].skill).toBe("Kubernetes");
  });

  it("ignores skills that are already must-haves and handles an empty profile", () => {
    const withMust = ParsedPreferencesSchema.parse({ ...prefs, must_have_skills: ["Kubernetes"] });
    expect(computeSkillImpact(JOBS, withMust, ["Python", "kubernetes"], {}, NOW).userSkillCount).toBe(2);
    expect(computeSkillImpact(JOBS, withMust, ["Python"], {}, NOW).skills.map((s) => s.skill)).not.toContain("Kubernetes");
    const empty = computeSkillImpact(JOBS, ParsedPreferencesSchema.parse({}), [], {}, NOW);
    // No skills at all: a first skill can only add points, so nothing drops.
    for (const s of empty.skills) for (const t of ROADMAP_THRESHOLDS) expect(s.impact[t].down).toBe(0);
  });

  it("sorts by net gain at a line, then by jobs lifted", () => {
    const a = { skill: "A", jobsAsking: 1, impact: { 60: { up: 5, down: 4 }, 70: { up: 3, down: 0 }, 80: { up: 0, down: 0 } } };
    const b = { skill: "B", jobsAsking: 9, impact: { 60: { up: 2, down: 0 }, 70: { up: 4, down: 2 }, 80: { up: 0, down: 0 } } };
    expect(netGain(a, 60)).toBe(1);
    expect(sortSkills([a, b], 60).map((s) => s.skill)).toEqual(["B", "A"]);
    expect(sortSkills([a, b], 70).map((s) => s.skill)).toEqual(["A", "B"]);
  });
});

describe("verifyPlans", () => {
  const plan = (skill: string, extra: Partial<RoadmapPlanOutput["plans"][number]> = {}) => ({
    skill,
    why: `${skill} is common in the jobs you want.`,
    steps: ["Read the official guide.", "Build a small demo."],
    project: "Deploy a small API.",
    ...extra,
  });

  it("keeps plans for the chosen skills in code's order, one per skill", () => {
    const out = verifyPlans({ plans: [plan("aws"), plan("Kubernetes"), plan("Rust"), plan("kubernetes")] }, ["Kubernetes", "AWS"]);
    expect(out.plans.map((p) => p.skill)).toEqual(["Kubernetes", "AWS"]);
    expect(out.removed).toBe(0);
  });

  it("removes any field that states a job count and drops a plan with no steps left", () => {
    const out = verifyPlans(
      {
        plans: [
          plan("Kubernetes", { why: "It would unlock 23 more jobs for you.", steps: ["Learn pods.", "That adds 5 roles."] }),
          plan("AWS", { steps: ["Apply to 40 positions."], project: "Fine." }),
          plan("Go", { project: "Build a CLI with Go 1.22 and test 3 commands." }),
        ],
      },
      ["Kubernetes", "AWS", "Go"],
    );
    expect(out.plans).toEqual([
      { skill: "Kubernetes", why: null, steps: ["Learn pods."], project: "Deploy a small API." },
      // Version numbers and other counts are fine; only counts of jobs are removed.
      { skill: "Go", why: "Go is common in the jobs you want.", steps: ["Read the official guide.", "Build a small demo."], project: "Build a CLI with Go 1.22 and test 3 commands." },
    ]);
    expect(out.removed).toBe(3);
  });
});
