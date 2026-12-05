import { describe, expect, it } from "vitest";

import type { ParsedPreferences } from "@/server/llm/schemas";
import {
  candidatePriorityTerms,
  countTermMentions,
  evaluateHardFilters,
  mentionsAvoidedTerm,
  mentionsExcludedIndustry,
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
  excluded_terms: [],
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
    descriptionTermMentions: {},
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
        makeJob({ companyName: "Lucky Gambling Co" }),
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
      evaluateHardFilters(makeJob({ status: "stale", flags: ["stale"] }), BASE_PREFS).filterReason,
    ).toContain("stale");
  });
});

const NOW = new Date("2026-12-03T00:00:00Z");

const OPEN_PREFS: ParsedPreferences = {
  roles: [],
  seniority: [],
  work_mode: "any",
  locations: [],
  must_have_skills: [],
  nice_to_have_skills: [],
  excluded_industries: [],
  excluded_companies: [],
  excluded_terms: [],
  min_salary: null,
  employment_types: [],
};

describe("role match (20 pts)", () => {
  it("scores the best role by share of role tokens found in the title", () => {
    const prefs = { ...BASE_PREFS, roles: ["Data Engineer", "Backend Engineer"] };
    expect(rankJob(makeJob(), prefs, [], {}, NOW).scoreBreakdown.role_match).toBe(20);

    const partial = rankJob(makeJob({ title: "Platform Engineer" }), prefs, [], {}, NOW);
    expect(partial.scoreBreakdown.role_match).toBe(10);

    const none = rankJob(makeJob({ title: "Sales Manager" }), prefs, [], {}, NOW);
    expect(none.scoreBreakdown.role_match).toBe(0);
  });

  it("awards 0 when no roles are given", () => {
    expect(rankJob(makeJob(), OPEN_PREFS, [], {}, NOW).scoreBreakdown.role_match).toBe(0);
  });
});

describe("skill overlap (40 pts)", () => {
  it("counts profile skills at nice-to-have weight and returns 0 with no target skills", () => {
    const fromProfile = rankJob(makeJob({ skills: ["Go"] }), OPEN_PREFS, ["Go", "Rust"], {}, NOW);
    expect(fromProfile.scoreBreakdown.skill_overlap).toBe(20);

    expect(rankJob(makeJob(), OPEN_PREFS, [], {}, NOW).scoreBreakdown.skill_overlap).toBe(0);
  });

  it("matches skills case-insensitively", () => {
    const prefs = { ...OPEN_PREFS, must_have_skills: ["postgresql"] };
    const job = makeJob({ skills: ["PostgreSQL"] });
    expect(rankJob(job, prefs, [], {}, NOW).scoreBreakdown.skill_overlap).toBe(40);
  });
});

describe("work mode + location (15 pts)", () => {
  it("splits 8 pts work mode and 7 pts location", () => {
    const remoteNoLoc = { ...OPEN_PREFS, work_mode: "remote" as const };
    expect(
      rankJob(makeJob(), remoteNoLoc, [], {}, NOW).scoreBreakdown.work_mode_location,
    ).toBe(15);

    const hybridPrefs = { ...OPEN_PREFS, work_mode: "hybrid" as const };
    const hybridJob = makeJob({ isRemote: false, location: "Berlin (Hybrid)" });
    expect(
      rankJob(hybridJob, hybridPrefs, [], {}, NOW).scoreBreakdown.work_mode_location,
    ).toBe(15);
    expect(
      rankJob(makeJob(), hybridPrefs, [], {}, NOW).scoreBreakdown.work_mode_location,
    ).toBe(12);

    const onsitePrefs = { ...OPEN_PREFS, work_mode: "onsite" as const };
    const officeJob = makeJob({ isRemote: false, location: "Austin, TX" });
    expect(
      rankJob(officeJob, onsitePrefs, [], {}, NOW).scoreBreakdown.work_mode_location,
    ).toBe(15);
  });

  it("gives 7 for a location match, 4 for a remote job elsewhere, 0 for a miss", () => {
    const prefs = { ...OPEN_PREFS, locations: ["London"] };
    const london = makeJob({ isRemote: false, location: "London, UK" });
    const remote = makeJob({ isRemote: true, location: "Remote, US" });
    const paris = makeJob({ isRemote: false, location: "Paris, FR" });
    expect(rankJob(london, prefs, [], {}, NOW).scoreBreakdown.work_mode_location).toBe(15);
    expect(rankJob(remote, prefs, [], {}, NOW).scoreBreakdown.work_mode_location).toBe(12);
    expect(rankJob(paris, prefs, [], {}, NOW).scoreBreakdown.work_mode_location).toBe(8);
  });
});

describe("freshness and quality edges", () => {
  it("falls back to first_seen_at when posted_at is missing and never goes negative", () => {
    const seen15DaysAgo = new Date(NOW.getTime() - 15 * 86_400_000);
    const job = makeJob({ postedAt: null, firstSeenAt: seen15DaysAgo });
    expect(rankJob(job, BASE_PREFS, [], {}, NOW).scoreBreakdown.freshness).toBe(7.5);

    const future = makeJob({ postedAt: new Date(NOW.getTime() + 86_400_000) });
    expect(rankJob(future, BASE_PREFS, [], {}, NOW).scoreBreakdown.freshness).toBe(10);
  });

  it("clamps out-of-range quality scores to 0..15", () => {
    expect(rankJob(makeJob({ qualityScore: 150 }), BASE_PREFS, [], {}, NOW).scoreBreakdown.quality).toBe(15);
    expect(rankJob(makeJob({ qualityScore: -20 }), BASE_PREFS, [], {}, NOW).scoreBreakdown.quality).toBe(0);
  });

  it("still scores filtered-out jobs so the Filtered-out page can rank them", () => {
    const result = rankJob(makeJob({ companyName: "BadCorp" }), BASE_PREFS, [], {}, NOW);
    expect(result.filteredOut).toBe(true);
    expect(result.score).toBeGreaterThan(0);
  });
});

describe("hard filters, one rule at a time", () => {
  it("passes a job that violates no rule", () => {
    expect(evaluateHardFilters(makeJob(), BASE_PREFS)).toEqual({
      filteredOut: false,
      filterReason: null,
    });
  });

  it("filters reposts only when the user chose to hide them", () => {
    const flagged = makeJob({ flags: ["repost"] });
    expect(evaluateHardFilters(flagged, BASE_PREFS).filteredOut).toBe(false);
    expect(evaluateHardFilters(flagged, BASE_PREFS, { hideRepost: true }).filterReason).toBe(
      "Flagged as repost",
    );
  });

  it("ranks stale jobs only when the user includes older postings", () => {
    const stale = makeJob({ status: "stale", flags: ["stale"] });
    expect(evaluateHardFilters(stale, BASE_PREFS)).toEqual({ filteredOut: true, filterReason: "Job is stale" });
    expect(evaluateHardFilters(stale, BASE_PREFS, { includeStale: true })).toEqual({
      filteredOut: false,
      filterReason: null,
    });
    // Including older postings never lets duplicates or closed jobs through.
    expect(evaluateHardFilters(makeJob({ status: "duplicate" }), BASE_PREFS, { includeStale: true }).filteredOut).toBe(true);
    expect(evaluateHardFilters(makeJob({ status: "closed" }), BASE_PREFS, { includeStale: true }).filteredOut).toBe(true);
  });

  it("builds candidate priority terms like the scorer tokenizes them", () => {
    const terms = candidatePriorityTerms(
      { ...BASE_PREFS, roles: ["Senior Backend Engineer", "backend  engineer"], must_have_skills: ["Python "], nice_to_have_skills: ["Node.js"] },
      ["PostgreSQL", "python"],
    );
    expect(terms.roleTokens).toEqual(["backend", "engineer", "senior"]);
    expect(terms.skills).toEqual(["node.js", "postgresql", "python"]);
    expect(candidatePriorityTerms({ ...BASE_PREFS, roles: ["C++ Developer"], must_have_skills: [], nice_to_have_skills: [] }, []).roleTokens).toEqual([
      "c++",
      "developer",
    ]);
  });

  it("filters every non-active status", () => {
    for (const status of ["duplicate", "stale", "closed"]) {
      expect(evaluateHardFilters(makeJob({ status }), BASE_PREFS).filterReason).toBe(
        `Job is ${status}`,
      );
    }
  });

  it("treats excluded industry as whole words; a single passing description mention is not enough", () => {
    const prefs = { ...OPEN_PREFS, excluded_industries: ["finance"] };
    const desc = (text: string) => ({ descriptionTermMentions: countTermMentions(text, ["finance"]) });
    const passing = makeJob(desc("You will partner with our finance team on budgets."));
    expect(evaluateHardFilters(passing, prefs).filteredOut).toBe(false);

    const substring = makeJob({ companyName: "Refinanceable Inc" });
    expect(evaluateHardFilters(substring, prefs).filteredOut).toBe(false);

    const inTitle = makeJob({ title: "Backend Engineer, Finance Platform" });
    expect(evaluateHardFilters(inTitle, prefs).filterReason).toBe("Excluded industry: finance");

    const repeated = makeJob(desc("We build finance software. Our finance customers are banks."));
    expect(evaluateHardFilters(repeated, prefs).filterReason).toBe("Excluded industry: finance");
  });

  it("hides a job that mentions a word to avoid once, in the title or description, but not in the company name", () => {
    const prefs = { ...OPEN_PREFS, excluded_terms: ["On-Call"] };
    const desc = (text: string) => ({ descriptionTermMentions: countTermMentions(text, ["on-call"]) });

    const once = makeJob(desc("You will join the on-call rotation for production systems."));
    expect(evaluateHardFilters(once, prefs).filterReason).toBe("Word to avoid: On-Call");
    expect(mentionsAvoidedTerm(once, "on-call")).toBe(true);

    const inTitle = makeJob({ title: "Site Reliability Engineer (On-Call)" });
    expect(evaluateHardFilters(inTitle, prefs).filteredOut).toBe(true);

    expect(evaluateHardFilters(makeJob(desc("No pager duty here.")), prefs).filteredOut).toBe(false);
    expect(evaluateHardFilters(makeJob({ companyName: "On-Call Health" }), prefs).filteredOut).toBe(false);
    // Whole words only, like industries.
    expect(evaluateHardFilters(makeJob(desc("Our oncall-free culture.")), prefs).filteredOut).toBe(false);
    expect(mentionsAvoidedTerm(once, "  ")).toBe(false);
  });

  it("checks industries before words to avoid, and both reuse the same description counts", () => {
    const prefs = { ...OPEN_PREFS, excluded_industries: ["crypto"], excluded_terms: ["crypto"] };
    const job = makeJob({ descriptionTermMentions: countTermMentions("We trade crypto.", ["crypto"]) });
    // One mention is not enough for the industry rule, but it is for a word to avoid.
    expect(mentionsExcludedIndustry(job, "crypto")).toBe(false);
    expect(evaluateHardFilters(job, prefs).filterReason).toBe("Word to avoid: crypto");
  });

  it("onsite preference rejects remote jobs unless the location mentions onsite or hybrid", () => {
    const prefs = { ...OPEN_PREFS, work_mode: "onsite" as const };
    expect(evaluateHardFilters(makeJob({ location: "Remote" }), prefs).filterReason).toBe(
      "Work-mode mismatch: requires onsite",
    );
    expect(
      evaluateHardFilters(makeJob({ location: "Remote or Hybrid - NYC" }), prefs).filteredOut,
    ).toBe(false);
    expect(evaluateHardFilters(makeJob({ isRemote: false }), prefs).filteredOut).toBe(false);
  });

  it("skips seniority, salary, and employment-type rules when the job does not state them", () => {
    const unknowns = makeJob({
      seniority: null,
      salaryMin: null,
      salaryMax: null,
      employmentType: null,
    });
    expect(evaluateHardFilters(unknowns, BASE_PREFS).filteredOut).toBe(false);
  });

  it("uses salary_min when salary_max is missing, and passes when either bound meets the minimum", () => {
    expect(
      evaluateHardFilters(makeJob({ salaryMin: 90000, salaryMax: null }), BASE_PREFS).filterReason,
    ).toBe("Below minimum salary (90000 < 140000)");
    expect(
      evaluateHardFilters(makeJob({ salaryMin: 120000, salaryMax: 145000 }), BASE_PREFS).filteredOut,
    ).toBe(false);
  });

  it("matches employment type loosely (full-time vs Full-Time)", () => {
    expect(
      evaluateHardFilters(makeJob({ employmentType: "Full-Time" }), BASE_PREFS).filteredOut,
    ).toBe(false);
  });
});

describe("countTermMentions", () => {
  it("counts adjacent, case-insensitive, whitespace-normalized whole-word mentions only", () => {
    expect(
      countTermMentions("Finance finance\n\nFINANCE. refinance financed", [
        "Finance",
        "real  estate",
        "",
      ]),
    ).toEqual({ finance: 3, "real estate": 0 });
    expect(countTermMentions("Real\testate and real estate", ["real estate"])).toEqual({
      "real estate": 2,
    });
  });

  it("escapes regex characters in terms", () => {
    expect(countTermMentions("c++ and c++ shops", ["C++"])).toEqual({ "c++": 2 });
    expect(countTermMentions("cxx", ["c.x"])).toEqual({ "c.x": 0 });
  });
});
