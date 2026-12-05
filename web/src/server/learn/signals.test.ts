import { describe, expect, it } from "vitest";

import { ParsedPreferencesSchema } from "@/server/llm/schemas";

import type { DecidedJob } from "./changes";
import { exampleFor, findSignals, termsOf } from "./signals";

const BOILERPLATE = "We are a friendly team building great products. You will write code and work with people every day.";

let nextId = 1;
function job(liked: boolean, over: Partial<DecidedJob> = {}): DecidedJob {
  return {
    matchId: nextId++,
    liked,
    title: liked ? "Software Engineer" : "Backend Engineer",
    company: `Company ${nextId}`,
    location: null,
    isRemote: true,
    skills: ["Python"],
    description: BOILERPLATE,
    ...over,
  };
}

/** 12 dismissed jobs (5 mention an on-call rotation at 5 companies, 3 at one company), 10 saved (5 platform roles, 4 with Kafka). */
function scenario(): DecidedJob[] {
  const passed = [
    ...Array.from({ length: 5 }, () => job(false, { description: `${BOILERPLATE} You join the on-call rotation weekly.` })),
    ...Array.from({ length: 3 }, () => job(false, { company: "Shady Corp", description: `${BOILERPLATE} Shady perks.` })),
    ...Array.from({ length: 4 }, () => job(false)),
  ];
  const liked = [
    ...Array.from({ length: 5 }, (_, i) => job(true, { title: "Platform Engineer", skills: i < 4 ? ["Python", "Kafka"] : ["Python"] })),
    ...Array.from({ length: 5 }, () => job(true)),
  ];
  return [...passed, ...liked];
}

const PREFS = ParsedPreferencesSchema.parse({ roles: ["Software Engineer"] });

describe("termsOf / exampleFor", () => {
  it("keeps content words and two-word phrases, drops stopwords and numbers", () => {
    const terms = termsOf({ title: "SRE", description: "Join the on-call rotation in 2026 with our team." });
    expect(terms.has("on-call")).toBe(true);
    expect(terms.has("on-call rotation")).toBe(true);
    expect(terms.has("rotation")).toBe(true);
    expect(terms.has("the")).toBe(false);
    expect(terms.has("team")).toBe(false);
    expect(terms.has("2026")).toBe(false);
  });

  it("quotes about 60 characters either side of the first whole-word mention", () => {
    const long = `${"a".repeat(100)} you will be on-call twice a month ${"b".repeat(100)}`;
    const ex = exampleFor(long, "on-call");
    expect(ex).toContain("on-call twice a month");
    expect(ex?.startsWith("…")).toBe(true);
    expect(ex!.length).toBeLessThanOrEqual(160);
    expect(exampleFor("nothing here", "on-call")).toBeNull();
  });
});

describe("findSignals", () => {
  it("finds the features that separate saved from dismissed jobs, with exact counts", () => {
    const signals = findSignals(scenario(), PREFS, []);
    const by = (kind: string, value: string) => signals.find((s) => s.kind === kind && s.value === value);

    expect(by("company", "Shady Corp")).toMatchObject({ side: "passed", passed: 3, liked: 0 });
    expect(by("term", "on-call")).toMatchObject({ side: "passed", passed: 5, liked: 0 });
    expect(by("term", "on-call")?.example).toContain("on-call rotation");
    expect(by("title_word", "platform")).toMatchObject({ side: "liked", liked: 5, passed: 0 });
    expect(by("skill", "Kafka")).toMatchObject({ side: "liked", liked: 4, passed: 0 });
  });

  it("drops one company's boilerplate, words both groups use, and phrases that add nothing to their words", () => {
    const values = findSignals(scenario(), PREFS, []).map((s) => s.value);
    expect(values).not.toContain("shady");
    expect(values).not.toContain("team");
    expect(values).not.toContain("python");
    expect(values).not.toContain("engineer");
    expect(values).not.toContain("on-call rotation");
  });

  it("orders work mode, companies, terms, then title words and skills, with sequential ids", () => {
    const signals = findSignals(scenario(), PREFS, []);
    const kinds = signals.map((s) => `${s.kind}:${s.side}`);
    expect(kinds.indexOf("company:passed")).toBeLessThan(kinds.indexOf("term:passed"));
    expect(kinds.lastIndexOf("term:passed")).toBeLessThan(kinds.indexOf("title_word:liked"));
    expect(kinds.indexOf("title_word:liked")).toBeLessThan(kinds.indexOf("skill:liked"));
    expect(signals.map((s) => s.id)).toEqual(signals.map((_, i) => `s${i + 1}`));
  });

  it("skips what the preferences already hold or would contradict", () => {
    const prefs = ParsedPreferencesSchema.parse({
      roles: ["Platform Engineer"],
      excluded_terms: ["on-call"],
      excluded_companies: ["Shady Corp"],
      nice_to_have_skills: ["kafka"],
    });
    const values = findSignals(scenario(), prefs, []).map((s) => s.value);
    expect(values).not.toContain("on-call");
    expect(values).not.toContain("Shady Corp");
    expect(values).not.toContain("platform");
    expect(values).not.toContain("Kafka");
    // "rotation" is the same pattern by another word, so it still shows.
    expect(values).toContain("rotation");

    const withSkill = findSignals(scenario(), PREFS, ["Rotation"]).map((s) => s.value);
    expect(withSkill).not.toContain("rotation");
  });

  it("suggests remote only when dismissed jobs are mostly not remote and the mode is unset", () => {
    const jobs = scenario().map((j, i) => (!j.liked && i % 2 === 0 ? { ...j, isRemote: false } : j));
    expect(findSignals(jobs, PREFS, []).find((s) => s.kind === "work_mode")).toMatchObject({ value: "remote", passed: 6 });
    const hybrid = ParsedPreferencesSchema.parse({ work_mode: "hybrid" });
    expect(findSignals(jobs, hybrid, []).some((s) => s.kind === "work_mode")).toBe(false);
  });

  it("needs at least 5 jobs in a group before reading patterns from it", () => {
    const all = scenario();
    const jobs = [...all.filter((j) => !j.liked).slice(0, 4), ...all.filter((j) => j.liked)]; // 4 dismissed, all on-call
    const signals = findSignals(jobs, PREFS, []);
    expect(signals.length).toBeGreaterThan(0);
    expect(signals.every((s) => s.side === "liked")).toBe(true);
  });
});
