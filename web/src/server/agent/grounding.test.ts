import { describe, expect, it } from "vitest";

import type { AgentJob } from "@/lib/api-types";

import { groundAnswer } from "./grounding";

function job(id: number): AgentJob {
  return {
    id,
    title: `Engineer ${id}`,
    company: "Acme",
    location: null,
    isRemote: true,
    salaryMin: null,
    salaryMax: null,
    currency: null,
    score: 80,
    status: "new",
    postedAt: null,
    skills: [],
    yourSkills: [],
    hiddenReason: null,
  };
}

const seen = new Map([101, 202, 303].map((id) => [id, job(id)]));

describe("groundAnswer", () => {
  it("keeps an answer whose every citation came from a tool", () => {
    const out = groundAnswer(
      {
        summary: "[#101] fits best. Also look at [#202].",
        picks: [
          { match_id: 101, reason: "Highest fit score." },
          { match_id: 202, reason: "Close second, like [#101]." },
        ],
      },
      seen,
    );
    expect(out.answer.summary).toBe("[#101] fits best. Also look at [#202].");
    expect(out.answer.picks.map((p) => p.job)).toEqual([job(101), job(202)]);
    expect(out.grounding).toEqual({ cited: 2, verified: 2, removed: [] });
  });

  it("drops a sentence or pick about a job no tool returned, and counts it", () => {
    const out = groundAnswer(
      {
        summary: "[#101] fits best. [#999] pays the most at $300k! Both are remote.",
        picks: [
          { match_id: 999, reason: "Invented." },
          { match_id: 101, reason: "Real." },
          { match_id: 101, reason: "Duplicate pick." },
        ],
      },
      seen,
    );
    expect(out.answer.summary).toBe("[#101] fits best. Both are remote.");
    expect(out.answer.picks.map((p) => [p.job.id, p.reason])).toEqual([[101, "Real."]]);
    expect(out.grounding).toEqual({ cited: 2, verified: 1, removed: [999] });
  });

  it("treats a bare #id as a citation, and counts every bad id in one sentence", () => {
    const out = groundAnswer(
      { summary: "Pick #303 today. Skip #404 and [#505]. Rank #1 overall.", picks: [] },
      seen,
    );
    expect(out.answer.summary).toBe("Pick [#303] today. Rank #1 overall.");
    expect(out.grounding).toEqual({ cited: 3, verified: 1, removed: [404, 505] });
  });

  it("says so when nothing checkable is left", () => {
    const out = groundAnswer(
      { summary: "[#777] is perfect.", picks: [{ match_id: 202, reason: "Better than [#888]." }] },
      seen,
    );
    expect(out.answer.summary).toContain("never looked up, so it was removed");
    expect(out.answer.picks[0]?.reason).toContain("cited a job the agent never looked up");
    expect(out.grounding).toEqual({ cited: 3, verified: 1, removed: [777, 888] });
  });
});
