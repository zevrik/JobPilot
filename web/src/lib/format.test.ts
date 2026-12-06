import { describe, expect, it } from "vitest";

import {
  compactNumber,
  formatDay,
  formatSalary,
  formatSalaryRange,
  matchedSkills,
  qualityLevel,
  targetSkillSet,
  timeAgo,
  toDateInputValue,
} from "@/lib/format";

describe("formatSalaryRange", () => {
  it.each([
    [{ min: 120000, max: 150000, currency: "USD", period: "year" as const }, "$120k–$150k"],
    [{ min: 55000, max: null, currency: "EUR" }, "€55k"],
    [{ min: 45, max: 60.5, currency: "USD", period: "hour" as const }, "$45–$60.50/hr"],
    [{ min: 540000, max: 600000, currency: "SEK", period: "year" as const }, "540k–600k SEK"],
    [{ min: 9000, max: 9000, currency: "GBP", period: "month" as const }, "£9k/mo"],
  ])("formats %o as %s", (range, expected) => {
    expect(formatSalaryRange(range)).toBe(expected);
  });
});

describe("formatSalary", () => {
  it.each([
    [{ salaryMin: 120000, salaryMax: 150000, currency: "USD" }, "$120k–$150k"],
    [{ salaryMin: 90000, salaryMax: null, currency: "EUR" }, "€90k+"],
    [{ salaryMin: null, salaryMax: 80000, currency: "GBP" }, "£80k"],
    [{ salaryMin: 100000, salaryMax: 100000, currency: null }, "$100k"],
    [{ salaryMin: 500, salaryMax: null, currency: "XYZ" }, "500+"],
    [{ salaryMin: null, salaryMax: null, currency: "USD" }, null],
  ])("%j -> %s", (job, expected) => {
    expect(formatSalary(job)).toBe(expected);
  });
});

describe("timeAgo", () => {
  const now = new Date("2026-12-03T12:00:00Z");
  it.each([
    [null, null],
    ["2026-12-03T08:00:00Z", "today"],
    ["2026-12-02T11:00:00Z", "1 day ago"],
    ["2026-11-25T12:00:00Z", "8 days ago"],
    ["2026-11-01T12:00:00Z", "4 weeks ago"],
    ["2026-08-01T12:00:00Z", "4 months ago"],
  ])("%s -> %s", (iso, expected) => {
    expect(timeAgo(iso, now)).toBe(expected);
  });
});

describe("qualityLevel", () => {
  it("stale flag wins, any flag or low score is Check, otherwise Good", () => {
    expect(qualityLevel([{ flag_type: "stale", reason: "r" }], 100)).toBe("stale");
    expect(qualityLevel([{ flag_type: "repost", reason: "r" }], 85)).toBe("check");
    expect(qualityLevel([], 79)).toBe("check");
    expect(qualityLevel([], 80)).toBe("good");
  });
});

describe("matched skills", () => {
  it("highlights up to 3 job skills the user targets, case-insensitively", () => {
    const targets = targetSkillSet(
      {
        roles: [],
        seniority: [],
        work_mode: "any",
        locations: [],
        must_have_skills: ["Python"],
        nice_to_have_skills: ["docker"],
        excluded_industries: [],
        excluded_companies: [],
        excluded_terms: [],
        min_salary: null,
        employment_types: [],
      },
      ["Go", "SQL"],
    );
    expect(matchedSkills(["Rust", "python", "Docker", "Go", "SQL"], targets)).toEqual(["python", "Docker", "Go"]);
    expect(targetSkillSet(undefined, undefined).size).toBe(0);
  });
});

it("compactNumber", () => {
  expect(compactNumber(1284)).toBe("1,284");
  expect(compactNumber(12_900)).toBe("12.9K");
  expect(compactNumber(20_000)).toBe("20K");
});

describe("toDateInputValue / formatDay", () => {
  it("formats a local calendar date with zero padding", () => {
    expect(toDateInputValue(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
  });

  it("shows a short day, or null when missing or invalid", () => {
    expect(formatDay("2026-12-03T12:00:00Z")).toBe("3 Dec 2026");
    expect(formatDay(null)).toBeNull();
    expect(formatDay("not a date")).toBeNull();
  });
});
