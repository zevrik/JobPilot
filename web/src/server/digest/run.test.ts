import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockQuery, mockInputs, mockCandidates } = vi.hoisted(() => ({
  mockQuery: vi.fn(),
  mockInputs: vi.fn(),
  mockCandidates: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/server/db", () => ({ query: mockQuery }));
vi.mock("@/server/matches/refresh", async () => {
  const actual = await vi.importActual<typeof import("@/server/matches/refresh")>("@/server/matches/refresh");
  return { toRankableJob: actual.toRankableJob, loadRankingInputs: mockInputs, loadCandidateJobs: mockCandidates };
});

import { ParsedPreferencesSchema } from "@/server/llm/schemas";

import { digestSince, runWeeklyDigest, selectDigestJobs, unsubscribeUrls } from "./run";

const NOW = new Date("2026-12-07T08:00:00Z");
const DAY = 86_400_000;

const prefs = ParsedPreferencesSchema.parse({ roles: ["backend engineer"], must_have_skills: ["python"], work_mode: "remote" });

function candidate(id: number, over: Record<string, unknown> = {}) {
  return {
    id,
    title: "Backend Engineer",
    company_name: `Company ${id}`,
    location: "Berlin",
    is_remote: true,
    employment_type: null,
    seniority: null,
    salary_min: null,
    salary_max: null,
    currency: null,
    industry_mentions: {},
    skills: ["python"],
    posted_at: new Date(NOW.getTime() - DAY),
    first_seen_at: new Date(NOW.getTime() - DAY),
    status: "active",
    quality_score: 100,
    flags: [],
    ...over,
  };
}

const USER = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "a@example.com",
  display_name: "Ada",
  digest_token: "22222222-2222-4222-8222-222222222222",
  digest_last_sent_at: null,
};

/** Routes the fake DB by SQL text. */
function fakeDb({ acted = [] as number[], users = [USER], claim = true } = {}) {
  mockQuery.mockImplementation(async (sql: string, params: unknown[]) => {
    if (sql.includes("FROM matches WHERE user_id")) return acted.map((job_id) => ({ job_id }));
    if (sql.includes("SELECT id, apply_url FROM jobs")) {
      return (params[0] as number[]).map((id) => ({ id, apply_url: `https://jobs.example/${id}` }));
    }
    if (sql.includes("JOIN preferences p")) return users;
    if (sql.includes("WITH prev AS")) return claim ? [{ prev: null }] : [];
    if (sql.includes("UPDATE users SET digest_last_sent_at")) return [{ id: params[0] }];
    throw new Error(`unexpected SQL: ${sql.slice(0, 60)}`);
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mockInputs.mockResolvedValue({ preferences: prefs, userSkills: ["python"] });
});

describe("digestSince", () => {
  it("uses 7 days for a first email, the last email otherwise, and never more than 14 days", () => {
    expect(digestSince(null, NOW).getTime()).toBe(NOW.getTime() - 7 * DAY);
    const last = new Date(NOW.getTime() - 8 * DAY);
    expect(digestSince(last, NOW)).toEqual(last);
    expect(digestSince(new Date(NOW.getTime() - 40 * DAY), NOW).getTime()).toBe(NOW.getTime() - 14 * DAY);
  });
});

describe("unsubscribeUrls", () => {
  it("builds the page and one-click URLs with an encoded token", () => {
    expect(unsubscribeUrls("https://x.test", "a b")).toEqual({
      page: "https://x.test/digest/unsubscribe?token=a%20b",
      oneClick: "https://x.test/api/digest/unsubscribe?token=a%20b",
    });
  });
});

describe("selectDigestJobs", () => {
  it("keeps good, visible, not-yet-acted-on jobs, best first, at most 5", async () => {
    fakeDb({ acted: [3] });
    mockCandidates.mockResolvedValue([
      candidate(1),
      candidate(2, { is_remote: false }), // filtered out: user wants remote
      candidate(3), // already saved/applied/dismissed
      candidate(4, { title: "Office Manager", skills: [] }), // low score
      ...[5, 6, 7, 8, 9, 10].map((id) => candidate(id)),
    ]);
    const jobs = await selectDigestJobs(USER.id, new Date(NOW.getTime() - 7 * DAY), NOW);
    expect(mockCandidates).toHaveBeenCalledWith(prefs, ["python"], { includeStale: false }, new Date(NOW.getTime() - 7 * DAY));
    expect(jobs).toHaveLength(5);
    const companies = jobs.map((j) => j.company);
    expect(companies).not.toContain("Company 2");
    expect(companies).not.toContain("Company 3");
    expect(companies).not.toContain("Company 4");
    expect(jobs[0].applyUrl).toMatch(/^https:\/\/jobs\.example\/\d+$/);
    expect(jobs.every((j) => j.score >= 50)).toBe(true);
  });

  it("takes at most 2 jobs from one company", async () => {
    fakeDb();
    mockCandidates.mockResolvedValue([
      ...[1, 2, 3, 4].map((id) => candidate(id, { company_name: "BigCo" })),
      candidate(5, { company_name: "bigco " }),
      candidate(6, { company_name: "SmallCo" }),
    ]);
    const jobs = await selectDigestJobs(USER.id, NOW, NOW);
    // Equal scores: newest job id first, and "bigco " counts as BigCo.
    expect(jobs.map((j) => j.company)).toEqual(["SmallCo", "bigco ", "BigCo"]);
  });

  it("returns nothing (and loads no links) when no job qualifies", async () => {
    fakeDb();
    mockCandidates.mockResolvedValue([candidate(4, { title: "Office Manager", skills: [] })]);
    expect(await selectDigestJobs(USER.id, NOW, NOW)).toEqual([]);
    expect(mockQuery.mock.calls.some(([sql]) => String(sql).includes("apply_url"))).toBe(false);
  });
});

describe("runWeeklyDigest", () => {
  it("dry run (no sender): counts what would be sent and changes nothing", async () => {
    fakeDb();
    mockCandidates.mockResolvedValue([candidate(1)]);
    const r = await runWeeklyDigest({ sender: null, appUrl: "https://x.test", now: NOW });
    expect(r).toMatchObject({ dryRun: true, eligible: 1, wouldSend: 1, sent: 0 });
    expect(mockQuery.mock.calls.some(([sql]) => String(sql).includes("WITH prev AS"))).toBe(false);
  });

  it("claims the user, then sends with unsubscribe headers and an idempotency key", async () => {
    fakeDb();
    mockCandidates.mockResolvedValue([candidate(1)]);
    const sender = vi.fn().mockResolvedValue({ id: "email-1" });
    const r = await runWeeklyDigest({ sender, appUrl: "https://x.test", now: NOW });
    expect(r).toMatchObject({ dryRun: false, sent: 1, failed: 0 });
    const msg = sender.mock.calls[0][0];
    expect(msg.to).toBe("a@example.com");
    expect(msg.subject).toBe("1 new job that fits you this week");
    expect(msg.unsubscribePostUrl).toBe(`https://x.test/api/digest/unsubscribe?token=${USER.digest_token}`);
    expect(msg.text).toContain(`https://x.test/digest/unsubscribe?token=${USER.digest_token}`);
    expect(msg.idempotencyKey).toBe(`digest-${USER.id}-2026-12-07`);
  });

  it("sends nothing when there are no new jobs", async () => {
    fakeDb();
    mockCandidates.mockResolvedValue([]);
    const sender = vi.fn();
    const r = await runWeeklyDigest({ sender, appUrl: "https://x.test", now: NOW });
    expect(r).toMatchObject({ noNewJobs: 1, sent: 0 });
    expect(sender).not.toHaveBeenCalled();
  });

  it("skips a user another run already claimed", async () => {
    fakeDb({ claim: false });
    mockCandidates.mockResolvedValue([candidate(1)]);
    const sender = vi.fn();
    const r = await runWeeklyDigest({ sender, appUrl: "https://x.test", now: NOW });
    expect(r).toMatchObject({ skipped: 1, sent: 0 });
    expect(sender).not.toHaveBeenCalled();
  });

  it("restores the previous stamp when sending fails, and carries on with the next user", async () => {
    const second = { ...USER, id: "33333333-3333-4333-8333-333333333333", email: "b@example.com" };
    fakeDb({ users: [USER, second] });
    mockCandidates.mockResolvedValue([candidate(1)]);
    const sender = vi.fn().mockRejectedValueOnce(new Error("Resend returned 500")).mockResolvedValueOnce({ id: "ok" });
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await runWeeklyDigest({ sender, appUrl: "https://x.test", now: NOW });
    expect(r).toMatchObject({ sent: 1, failed: 1 });
    const restore = mockQuery.mock.calls.find(([sql]) => String(sql).includes("UPDATE users SET digest_last_sent_at"));
    expect(restore?.[1]).toEqual([USER.id, null]);
    expect(errors.mock.calls[0][0]).toContain(USER.id);
    expect(errors.mock.calls[0][0]).not.toContain("a@example.com");
    errors.mockRestore();
  });

  it("stops starting new users after the deadline", async () => {
    fakeDb({ users: [USER, { ...USER, id: "x" }] });
    mockCandidates.mockResolvedValue([candidate(1)]);
    const r = await runWeeklyDigest({ sender: null, appUrl: "https://x.test", now: NOW, deadlineMs: -1 });
    expect(r).toMatchObject({ timeUp: true, wouldSend: 0 });
  });
});
