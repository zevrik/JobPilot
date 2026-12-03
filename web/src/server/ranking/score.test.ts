import { describe, expect, it } from "vitest";

import type { ParsedPreferences } from "@/server/llm/schemas";
import {
  evaluateHardFilters,
  rankJob,
  type RankableJob,
} from "@/server/ranking/score";

const BASE_PREFS: ParsedPreferences = {
  roles: ["Backend Engineer"],
  seniority: ["senior"],
  work_mode: "remote",
  locations: ["Remote"],
  must_have_skills: ["Python", "PostgreSQL"],
  nice_to_have_skills: ["Docker"],
  excluded_industries: ["gambling"],
  excluded_companies: ["BadCorp"],
  min_salary: 140000,
  employment_types: ["full-time"],
};

function makeJob(overrides: Partial<RankableJob> = {}): RankableJob {
  const now = new Date("2026-12-03T00:00:00Z");
  return {
    id: 1,
    title: "Senior Backend Engineer",
    companyName: "Acme Cloud",
    location: "Remote, US",
    isRemote: true,
    employmentType: "full-time",
    seniority: "senior",
    salaryMin: 150000,
    salaryMax: 180000,
    descriptionText: "Build distributed Python and PostgreSQL services.",
    skills: ["Python", "PostgreSQL", "Docker"],
    postedAt: now,
    firstSeenAt: now,
    status: "active",
    qualityScore: 100,
    flags: [],
    ...overrides,
  };
}

describe("ranking score parts", () => {
  it("awards 100 for a perfect fresh match with all skills and quality 100", () => {
    const now = new Date("2026-12-03T00:00:00Z");
    const result = rankJob(makeJob(), BASE_PREFS, ["Python"], {}, now);
    expect(result.filteredOut).toBe(false);
    expect(result.scoreBreakdown).toEqual({
      skill_overlap: 40,
      role_match: 20,
      work_mode_location: 15,
      freshness: 10,
      quality: 15,
    });
    expect(result.score).toBe(100);
  });

  it("weights must-have skills 2x nice-to-have skills", () => {
    const now = new Date("2026-12-03T00:00:00Z");
    const prefs: ParsedPreferences = {
      ...BASE_PREFS,
      must_have_skills: ["Python"],
      nice_to_have_skills: ["Docker"],
    };
    const withMust = rankJob(makeJob({ skills: ["Python"] }), prefs, [], {}, now);
    const withNice = rankJob(makeJob({ skills: ["Docker"] }), prefs, [], {}, now);
    expect(withMust.scoreBreakdown.skill_overlap).toBeGreaterThan(
      withNice.scoreBreakdown.skill_overlap,
    );
    expect(withMust.scoreBreakdown.skill_overlap).toBeCloseTo((2 / 3) * 40, 1);
    expect(withNice.scoreBreakdown.skill_overlap).toBeCloseTo((1 / 3) * 40, 1);
  });

  it("decays freshness linearly over 60 days and scales quality score to 15", () => {
    const now = new Date("2026-12-03T00:00:00Z");
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 86_400_000);
    const seventyDaysAgo = new Date(now.getTime() - 70 * 86_400_000);

    const mid = rankJob(makeJob({ postedAt: thirtyDaysAgo, qualityScore: 60 }), BASE_PREFS, [], {}, now);
    expect(mid.scoreBreakdown.freshness).toBe(5);
    expect(mid.scoreBreakdown.quality).toBe(9);

    const old = rankJob(makeJob({ postedAt: seventyDaysAgo, qualityScore: 0 }), BASE_PREFS, [], {}, now);
    expect(old.scoreBreakdown.freshness).toBe(0);
    expect(old.scoreBreakdown.quality).toBe(0);
  });
});

describe("hard filters", () => {
  it("filters out excluded company and excluded industry", () => {
    expect(
      evaluateHardFilters(makeJob({ companyName: "BadCorp Inc" }), BASE_PREFS).filterReason,
    ).toContain("Excluded company");

    expect(
      evaluateHardFilters(
        makeJob({ descriptionText: "Online gambling platform backend" }),
        BASE_PREFS,
      ).filterReason,
    ).toContain("Excluded industry");
  });

  it("filters out work-mode, seniority, salary, employment-type, status, and user-hidden flags", () => {
    expect(
      evaluateHardFilters(makeJob({ isRemote: false }), BASE_PREFS).filterReason,
    ).toContain("Work-mode mismatch");

    expect(
      evaluateHardFilters(makeJob({ seniority: "junior" }), BASE_PREFS).filterReason,
    ).toContain("Seniority mismatch");

    expect(
      evaluateHardFilters(makeJob({ salaryMin: 100000, salaryMax: 120000 }), BASE_PREFS)
        .filterReason,
    ).toContain("Below minimum salary");

    expect(
      evaluateHardFilters(makeJob({ employmentType: "contract" }), BASE_PREFS).filterReason,
    ).toContain("Employment-type mismatch");

    expect(
      evaluateHardFilters(makeJob({ status: "closed" }), BASE_PREFS).filterReason,
    ).toContain("closed");

    expect(
      evaluateHardFilters(makeJob({ flags: ["repost"] }), BASE_PREFS, {
        hideRepost: true,
      }).filterReason,
    ).toContain("repost");

    expect(
      evaluateHardFilters(makeJob({ flags: ["stale"] }), BASE_PREFS, {
        hideStale: true,
      }).filterReason,
    ).toContain("stale");
  });
});
