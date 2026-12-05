import { describe, expect, it } from "vitest";

import { EMPTY_PREFERENCES } from "@/lib/api-types";
import {
  changeLabel,
  choicesNeeded,
  evidenceText,
  impactText,
  isChangeSet,
  readLearnSeen,
  shouldShowLearnBanner,
  writeLearnSeen,
} from "@/lib/learn";

const E = { liked: { hits: 0, total: 10 }, passed: { hits: 5, total: 12 } };

describe("learn labels", () => {
  it("describes each change in the editor's words", () => {
    expect(changeLabel({ kind: "avoid_term", value: "on-call" })).toBe("Add “on-call” to words to avoid");
    expect(changeLabel({ kind: "set_work_mode", value: "remote" })).toBe("Show remote jobs only");
    expect(changeLabel({ kind: "add_skill", value: "Kafka" })).toBe("Add Kafka as a nice-to-have skill");
  });

  it("puts the group with the pattern first and words impact by direction", () => {
    expect(evidenceText("avoid_term", E)).toBe("Matches 5 of 12 jobs you dismissed, and 0 of 10 jobs you saved or applied to.");
    expect(evidenceText("add_role", E)).toMatch(/^Matches 0 of 10 jobs you saved/);
    expect(impactText("exclude_company", 1)).toBe("Would hide 1 of your current matches.");
    expect(impactText("add_skill", 3)).toBe("Would rank 3 of your current matches higher.");
  });

  it("knows when the preferences already hold a change", () => {
    const prefs = { ...EMPTY_PREFERENCES, excluded_terms: [" On-Call "], work_mode: "remote" as const };
    expect(isChangeSet(prefs, { kind: "avoid_term", value: "on-call" })).toBe(true);
    expect(isChangeSet(prefs, { kind: "set_work_mode", value: "remote" })).toBe(true);
    expect(isChangeSet(prefs, { kind: "add_skill", value: "on-call" })).toBe(false);
    expect(isChangeSet(undefined, { kind: "avoid_term", value: "on-call" })).toBe(false);
  });

  it("counts choices still needed", () => {
    expect(choicesNeeded(4, 9, 20)).toBe(7);
    expect(choicesNeeded(15, 9, 20)).toBe(0);
  });
});

describe("learn banner", () => {
  it("shows at the minimum, then again after each further batch", () => {
    expect(shouldShowLearnBanner(19, 0, 20)).toBe(false);
    expect(shouldShowLearnBanner(20, 0, 20)).toBe(true);
    expect(shouldShowLearnBanner(30, 20, 20)).toBe(false);
    expect(shouldShowLearnBanner(40, 20, 20)).toBe(true);
  });

  it("remembers the count per user and ignores junk", () => {
    const map = new Map<string, string>();
    const storage = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) } as Storage;
    writeLearnSeen("u1", 24, storage);
    expect(readLearnSeen("u1", storage)).toBe(24);
    expect(readLearnSeen("u2", storage)).toBe(0);
    expect(readLearnSeen(undefined, storage)).toBe(0);
    map.set("jobpilot.learn.seen:u3", "abc");
    expect(readLearnSeen("u3", storage)).toBe(0);
    expect(readLearnSeen("u1", null)).toBe(0);
    expect(readLearnSeen("u1")).toBe(0); // no window in tests
  });
});
