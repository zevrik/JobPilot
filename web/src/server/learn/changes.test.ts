import { describe, expect, it } from "vitest";

import { ParsedPreferencesSchema } from "@/server/llm/schemas";

import {
  applyChange,
  changeKey,
  changeMatchesJob,
  conflictOf,
  evidenceFor,
  isAlreadySet,
  revertChange,
  strongEnough,
  type DecidedJob,
  type Evidence,
} from "./changes";

let nextId = 1;
function job(over: Partial<DecidedJob> = {}): DecidedJob {
  return {
    matchId: nextId++,
    liked: false,
    title: "Backend Engineer",
    company: "Acme",
    location: null,
    isRemote: true,
    skills: [],
    description: "Build APIs with a friendly team.",
    ...over,
  };
}

const PREFS = ParsedPreferencesSchema.parse({
  roles: ["Backend Engineer"],
  must_have_skills: ["Python"],
  excluded_terms: ["Relocation"],
});

describe("applyChange / revertChange", () => {
  it("adds a value to the right list once and takes it back case-insensitively", () => {
    const added = applyChange(PREFS, { kind: "avoid_term", value: " on-call " });
    expect(added.excluded_terms).toEqual(["Relocation", "on-call"]);
    expect(applyChange(added, { kind: "avoid_term", value: "ON-CALL" })).toBe(added);
    expect(revertChange(added, { kind: "avoid_term", value: "On-Call" }, null).excluded_terms).toEqual(["Relocation"]);

    expect(applyChange(PREFS, { kind: "exclude_industry", value: "crypto" }).excluded_industries).toEqual(["crypto"]);
    expect(applyChange(PREFS, { kind: "exclude_company", value: "Shady" }).excluded_companies).toEqual(["Shady"]);
    expect(applyChange(PREFS, { kind: "add_role", value: "Platform Engineer" }).roles).toEqual([
      "Backend Engineer",
      "Platform Engineer",
    ]);
    expect(applyChange(PREFS, { kind: "add_skill", value: "Kafka" }).nice_to_have_skills).toEqual(["Kafka"]);
  });

  it("never mutates the preferences it is given", () => {
    const before = JSON.stringify(PREFS);
    applyChange(PREFS, { kind: "avoid_term", value: "travel" });
    revertChange(PREFS, { kind: "avoid_term", value: "relocation" }, null);
    expect(JSON.stringify(PREFS)).toBe(before);
  });

  it("restores the previous work mode, but only while the mode is still the one the change set", () => {
    const remote = applyChange(PREFS, { kind: "set_work_mode", value: "remote" });
    expect(remote.work_mode).toBe("remote");
    expect(revertChange(remote, { kind: "set_work_mode", value: "remote" }, "any").work_mode).toBe("any");
    const changedSince = { ...remote, work_mode: "hybrid" as const };
    expect(revertChange(changedSince, { kind: "set_work_mode", value: "remote" }, "any").work_mode).toBe("hybrid");
    expect(revertChange(remote, { kind: "set_work_mode", value: "remote" }, "bogus").work_mode).toBe("any");
  });

  it("rejects a work mode that is not one of the known modes", () => {
    expect(() => applyChange(PREFS, { kind: "set_work_mode", value: "office" })).toThrow();
  });
});

describe("isAlreadySet / changeKey / conflictOf", () => {
  it("compares values like the filters do", () => {
    expect(isAlreadySet(PREFS, { kind: "avoid_term", value: "  RELOCATION " })).toBe(true);
    expect(isAlreadySet(PREFS, { kind: "exclude_industry", value: "relocation" })).toBe(false);
    expect(isAlreadySet(PREFS, { kind: "set_work_mode", value: "any" })).toBe(true);
    expect(changeKey({ kind: "add_skill", value: " Kafka  Streams" })).toBe("add_skill|kafka streams");
  });

  it("refuses to avoid the user's own skills or role words, or to add an avoided word", () => {
    expect(conflictOf(PREFS, [], { kind: "avoid_term", value: "python" })).toMatch(/skills/);
    expect(conflictOf(PREFS, ["Go"], { kind: "exclude_industry", value: "go" })).toMatch(/skills/);
    expect(conflictOf(PREFS, [], { kind: "avoid_term", value: "backend" })).toMatch(/role/);
    expect(conflictOf(PREFS, [], { kind: "add_skill", value: "relocation" })).toMatch(/avoid/);
    expect(conflictOf(PREFS, [], { kind: "add_role", value: "Relocation Specialist" })).toMatch(/avoid/);
    expect(conflictOf(PREFS, [], { kind: "avoid_term", value: "on-call" })).toBeNull();
  });
});

describe("changeMatchesJob (the ranker's own rules)", () => {
  it("a word to avoid hides a job mentioning it once in the title or description, not in the company name", () => {
    const change = { kind: "avoid_term" as const, value: "on-call" };
    expect(changeMatchesJob(job({ description: "Join the on-call rotation." }), change)).toBe(true);
    expect(changeMatchesJob(job({ title: "SRE (On-Call)" }), change)).toBe(true);
    expect(changeMatchesJob(job({ company: "On-Call Inc" }), change)).toBe(false);
    expect(changeMatchesJob(job({ description: "We call on-callers." }), change)).toBe(false);
  });

  it("an industry needs the company or title, or two description mentions", () => {
    const change = { kind: "exclude_industry" as const, value: "crypto" };
    expect(changeMatchesJob(job({ company: "Crypto Labs" }), change)).toBe(true);
    expect(changeMatchesJob(job({ description: "Some crypto." }), change)).toBe(false);
    expect(changeMatchesJob(job({ description: "Crypto wallets and crypto exchanges." }), change)).toBe(true);
  });

  it("company, work mode, role and skill changes", () => {
    expect(changeMatchesJob(job({ company: "Shady Corp" }), { kind: "exclude_company", value: "shady" })).toBe(true);
    expect(changeMatchesJob(job({ isRemote: false }), { kind: "set_work_mode", value: "remote" })).toBe(true);
    expect(changeMatchesJob(job({ isRemote: true }), { kind: "set_work_mode", value: "remote" })).toBe(false);
    expect(changeMatchesJob(job({ isRemote: true }), { kind: "set_work_mode", value: "onsite" })).toBe(true);
    expect(changeMatchesJob(job({ isRemote: true, location: "Hybrid - Berlin" }), { kind: "set_work_mode", value: "onsite" })).toBe(false);
    expect(changeMatchesJob(job({ title: "Senior Platform Engineer" }), { kind: "add_role", value: "Platform Engineer" })).toBe(true);
    expect(changeMatchesJob(job({ title: "Platform Lead" }), { kind: "add_role", value: "Platform Engineer" })).toBe(false);
    expect(changeMatchesJob(job({ skills: ["Kafka "] }), { kind: "add_skill", value: "kafka" })).toBe(true);
  });
});

describe("evidenceFor / strongEnough", () => {
  const side = (hits: number, total: number) => ({ hits, total, matchIds: [] });
  const ev = (liked: [number, number], passed: [number, number]): Evidence => ({
    liked: side(...liked),
    passed: side(...passed),
  });

  it("counts both groups and lists matching ids", () => {
    const jobs = [
      job({ liked: false, description: "on-call" }),
      job({ liked: false, description: "on-call" }),
      job({ liked: false }),
      job({ liked: true, description: "on-call" }),
      job({ liked: true }),
    ];
    const e = evidenceFor(jobs, { kind: "avoid_term", value: "on-call" });
    expect(e.passed).toEqual({ hits: 2, total: 3, matchIds: [jobs[0].matchId, jobs[1].matchId] });
    expect(e.liked).toEqual({ hits: 1, total: 2, matchIds: [jobs[3].matchId] });
  });

  it("an exclusion needs 3+ dismissed jobs, 20% of them, and at most 10% (rounded down) of saved jobs", () => {
    const change = { kind: "avoid_term" as const, value: "x" };
    expect(strongEnough(change, ev([0, 10], [3, 15]))).toBe(true);
    expect(strongEnough(change, ev([0, 10], [2, 5]))).toBe(false);
    expect(strongEnough(change, ev([0, 10], [3, 16]))).toBe(false);
    expect(strongEnough(change, ev([1, 10], [3, 10]))).toBe(true);
    expect(strongEnough(change, ev([1, 9], [3, 10]))).toBe(false);
  });

  it("excluding a company tolerates no saved job at that company", () => {
    const change = { kind: "exclude_company" as const, value: "x" };
    expect(strongEnough(change, ev([0, 20], [3, 40]))).toBe(true);
    expect(strongEnough(change, ev([1, 20], [5, 40]))).toBe(false);
  });

  it("an addition needs 3+ saved jobs, 30% of them, and few dismissed ones", () => {
    const change = { kind: "add_skill" as const, value: "x" };
    expect(strongEnough(change, ev([3, 10], [1, 10]))).toBe(true);
    expect(strongEnough(change, ev([3, 11], [0, 10]))).toBe(false);
    expect(strongEnough(change, ev([5, 10], [2, 10]))).toBe(false);
  });
});
