import { describe, expect, it } from "vitest";

import type { LearnSignal } from "@/server/llm/prompts/learn-patterns";
import { ParsedPreferencesSchema, type LearnPatternsOutput } from "@/server/llm/schemas";

import { changeKey, type DecidedJob } from "./changes";
import { cleanInsight, changeForSignal, rulesOutput, templateInsight, verifySuggestions, type VerifyContext } from "./verify";

let nextId = 1;
function job(liked: boolean, over: Partial<DecidedJob> = {}): DecidedJob {
  return {
    matchId: nextId++,
    liked,
    title: "Engineer",
    company: `Co ${nextId}`,
    location: null,
    isRemote: true,
    skills: [],
    description: "Our team ships.",
    ...over,
  };
}

const JOBS: DecidedJob[] = [
  ...Array.from({ length: 4 }, () => job(false, { description: "Our team ships. Weekly on-call duty, on-call pay." })),
  ...Array.from({ length: 3 }, () => job(false, { company: "Shady Corp" })),
  ...Array.from({ length: 3 }, () => job(false)),
  ...Array.from({ length: 4 }, () => job(true, { title: "Platform Engineer", skills: ["Kafka"] })),
  ...Array.from({ length: 6 }, () => job(true)),
];

const SIGNALS: LearnSignal[] = [
  { id: "s1", kind: "company", side: "passed", value: "Shady Corp", liked: 0, passed: 3, example: null },
  { id: "s2", kind: "term", side: "passed", value: "on-call", liked: 0, passed: 4, example: "Weekly on-call duty." },
  { id: "s3", kind: "title_word", side: "liked", value: "platform", liked: 4, passed: 0, example: null },
  { id: "s4", kind: "skill", side: "liked", value: "Kafka", liked: 4, passed: 0, example: null },
  // A signal the counts do not support (code would never send it; checked anyway).
  { id: "s5", kind: "term", side: "passed", value: "team", liked: 10, passed: 10, example: null },
];

const ctx = (over: Partial<VerifyContext> = {}): VerifyContext => ({
  signals: SIGNALS,
  jobs: JOBS,
  prefs: ParsedPreferencesSchema.parse({}),
  userSkills: [],
  decided: new Set(),
  ...over,
});

type Proposal = LearnPatternsOutput["suggestions"][number];
const pick = (signal: string, kind: Proposal["change"]["kind"], value: string, insight = "You do this."): Proposal => ({
  signal,
  insight,
  change: { kind, value },
});

describe("changeForSignal", () => {
  it("allows only the changes listed for the signal, on the signal's own value", () => {
    expect(changeForSignal(SIGNALS[1], { kind: "avoid_term", value: "ON-CALL" })).toEqual({ kind: "avoid_term", value: "on-call" });
    expect(changeForSignal(SIGNALS[1], { kind: "exclude_industry", value: "on-call" })).not.toBeNull();
    expect(changeForSignal(SIGNALS[1], { kind: "exclude_company", value: "on-call" })).toBeNull();
    expect(changeForSignal(SIGNALS[1], { kind: "avoid_term", value: "travel" })).toBeNull();
    expect(changeForSignal(SIGNALS[3], { kind: "avoid_term", value: "Kafka" })).toBeNull();
  });

  it("accepts a short role that contains the title word", () => {
    expect(changeForSignal(SIGNALS[2], { kind: "add_role", value: " Platform   Engineer " })).toEqual({
      kind: "add_role",
      value: "Platform Engineer",
    });
    expect(changeForSignal(SIGNALS[2], { kind: "add_role", value: "Backend Engineer" })).toBeNull();
    expect(changeForSignal(SIGNALS[2], { kind: "add_role", value: "Senior Staff Platform Infrastructure Engineer" })).toBeNull();
  });
});

describe("cleanInsight / templateInsight", () => {
  it("keeps short plain sentences and refuses numbers, links and markup", () => {
    expect(cleanInsight("  You tend to dismiss   on-call jobs. ")).toBe("You tend to dismiss on-call jobs.");
    expect(cleanInsight("You dismissed 4 of 10.")).toBeNull();
    expect(cleanInsight("See https://x.y")).toBeNull();
    expect(cleanInsight("<b>hi</b>")).toBeNull();
    expect(cleanInsight("x".repeat(201))).toBeNull();
    expect(cleanInsight("   ")).toBeNull();
  });

  it("has a sentence for every kind of change", () => {
    expect(templateInsight({ kind: "set_work_mode", value: "remote" })).toMatch(/not remote/);
    expect(templateInsight({ kind: "set_work_mode", value: "onsite" })).toMatch(/remote jobs/);
    expect(templateInsight({ kind: "add_role", value: "Platform Engineer" })).toMatch(/Platform Engineer roles/);
  });
});

describe("verifySuggestions", () => {
  it("keeps valid picks with counts recomputed by code", () => {
    const out = verifySuggestions(
      { suggestions: [pick("s2", "avoid_term", "on-call", "You avoid on-call work."), pick("s3", "add_role", "Platform Engineer")] },
      ctx(),
    );
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({ signal: "s2", change: { kind: "avoid_term", value: "on-call" }, insight: "You avoid on-call work." });
    expect(out[0].evidence.passed).toMatchObject({ hits: 4, total: 10 });
    expect(out[0].evidence.liked).toMatchObject({ hits: 0, total: 10 });
    expect(out[1].evidence.liked.hits).toBe(4);
  });

  it("drops invented signals, wrong kinds, weak evidence and duplicates; replaces a bad sentence", () => {
    const out = verifySuggestions(
      {
        suggestions: [
          pick("s9", "avoid_term", "on-call"),
          pick("s1", "avoid_term", "Shady Corp"),
          pick("s5", "avoid_term", "team"),
          pick("s1", "exclude_company", "shady corp", "You dismissed 3 jobs there."),
          pick("s1", "exclude_company", "Shady Corp"),
        ],
      },
      ctx(),
    );
    expect(out).toHaveLength(1);
    expect(out[0].change).toEqual({ kind: "exclude_company", value: "Shady Corp" });
    expect(out[0].insight).toBe(templateInsight(out[0].change));
  });

  it("skips changes already decided, already set, or contradicting the user's skills", () => {
    const suggestions = [pick("s2", "avoid_term", "on-call"), pick("s4", "add_skill", "Kafka"), pick("s1", "exclude_company", "Shady Corp")];
    const out = verifySuggestions(
      { suggestions },
      ctx({
        decided: new Set([changeKey({ kind: "avoid_term", value: "On-Call" })]),
        prefs: ParsedPreferencesSchema.parse({ nice_to_have_skills: ["kafka"] }),
      }),
    );
    expect(out.map((s) => s.signal)).toEqual(["s1"]);
    expect(verifySuggestions({ suggestions }, ctx({ userSkills: ["On-call"] })).map((s) => s.signal)).toEqual(["s4", "s1"]);
  });

  it("returns at most four", () => {
    const many = { suggestions: [
      pick("s1", "exclude_company", "Shady Corp"),
      pick("s2", "avoid_term", "on-call"),
      pick("s2", "exclude_industry", "on-call"),
      pick("s3", "add_role", "Platform"),
      pick("s4", "add_skill", "Kafka"),
    ] };
    expect(verifySuggestions(many, ctx())).toHaveLength(4);
  });
});

describe("rulesOutput (no AI)", () => {
  it("uses only structured signals, with each one's first allowed change", () => {
    const out = rulesOutput(SIGNALS);
    expect(out.suggestions.map((s) => s.change)).toEqual([
      { kind: "exclude_company", value: "Shady Corp" },
      { kind: "add_role", value: "Platform" },
      { kind: "add_skill", value: "Kafka" },
    ]);
    expect(verifySuggestions(out, ctx()).map((s) => s.insight)).toEqual([
      "You keep dismissing jobs at Shady Corp.",
      "You tend to save Platform roles.",
      "You tend to save jobs that list Kafka.",
    ]);
  });
});
