import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { queryMock, inputsMock, candidatesMock, planMock } = vi.hoisted(() => ({
  queryMock: vi.fn(),
  inputsMock: vi.fn(),
  candidatesMock: vi.fn(),
  planMock: vi.fn(),
}));
vi.mock("@/server/db", () => ({ query: queryMock }));
vi.mock("@/server/llm/tasks", () => ({ roadmapPlan: planMock }));
vi.mock("@/server/matches/refresh", () => ({
  loadRankingInputs: inputsMock,
  loadCandidateJobs: candidatesMock,
  toRankableJob: (r: { id: number; title: string; skills: string[] }) => ({
    id: r.id,
    title: r.title,
    companyName: "Example",
    location: null,
    isRemote: true,
    employmentType: null,
    seniority: null,
    salaryMin: null,
    salaryMax: null,
    descriptionTermMentions: {},
    skills: r.skills,
    postedAt: new Date(),
    firstSeenAt: new Date(),
    status: "active",
    qualityScore: 100,
    flags: [],
  }),
}));

import { LlmBudgetError } from "@/server/llm/budget";
import { ParsedPreferencesSchema } from "@/server/llm/schemas";

import { loadRoadmap, makeRoadmapPlan } from "./run";

const USER = "11111111-1111-4111-8111-111111111111";
const prefs = ParsedPreferencesSchema.parse({ roles: ["Backend Engineer"], work_mode: "remote" });
const rows = [
  { id: 1, title: "Backend Engineer", skills: ["Python", "Kubernetes"] },
  { id: 2, title: "Senior Backend Engineer", skills: ["Python", "Kubernetes"] },
  { id: 3, title: "Backend Engineer, Platform", skills: ["Kubernetes"] },
  { id: 4, title: "Backend Engineer", skills: ["Python", "AWS"] },
  { id: 9, title: "Dismissed Backend Engineer", skills: ["Kubernetes"] },
];

beforeEach(() => {
  vi.resetAllMocks();
  inputsMock.mockResolvedValue({ preferences: prefs, userSkills: ["Python"], rawText: "" });
  candidatesMock.mockResolvedValue(rows);
  queryMock.mockImplementation(async (_sql: string, _p: unknown[], schema: { parse: (r: unknown) => unknown }) =>
    [{ job_id: 9 }].map((r) => schema.parse(r)),
  );
});

describe("loadRoadmap", () => {
  it("counts the user's candidate jobs without the dismissed ones and calls no AI", async () => {
    const roadmap = await loadRoadmap(USER, { includeStale: true });
    expect(roadmap.hasProfile).toBe(true);
    expect(roadmap.jobsConsidered).toBe(4);
    expect(roadmap.skills.map((s) => s.skill)).toContain("Kubernetes");
    expect(roadmap.skills.find((s) => s.skill === "Kubernetes")?.jobsAsking).toBe(3);
    expect(candidatesMock).toHaveBeenCalledWith(prefs, ["Python"], { includeStale: true });
    expect(planMock).not.toHaveBeenCalled();
  });

  it("says when there is no profile to compare with", async () => {
    inputsMock.mockResolvedValue({ preferences: ParsedPreferencesSchema.parse({}), userSkills: [], rawText: "" });
    expect((await loadRoadmap(USER, {})).hasProfile).toBe(false);
  });
});

describe("makeRoadmapPlan", () => {
  it("sends the top skills with code's counts and example titles, and shows code's counts with the checked plan", async () => {
    planMock.mockResolvedValue({
      model: "gemini-test",
      data: {
        plans: [
          { skill: "kubernetes", why: "It runs the services these teams own.", steps: ["Learn pods."], project: "Deploy an API." },
          { skill: "Rust", why: "Not asked for.", steps: ["x"], project: "y" },
        ],
      },
    });
    const plan = await makeRoadmapPlan(USER, {}, 70);
    const [input, userId] = planMock.mock.calls[0];
    expect(userId).toBe(USER);
    expect(input.threshold).toBe(70);
    const k8s = input.skills.find((s: { skill: string }) => s.skill === "Kubernetes");
    expect(k8s.exampleTitles).not.toContain("Dismissed Backend Engineer");
    expect(k8s.exampleTitles.length).toBeGreaterThan(0);
    expect(plan.plans).toHaveLength(1);
    expect(plan.plans[0]).toMatchObject({ skill: "Kubernetes", up: k8s.up, down: k8s.down, jobsAsking: 3, steps: ["Learn pods."] });
    expect(plan.simulated).toBe(false);
  });

  it("makes no AI request when no skill adds jobs, and explains a missing plan otherwise", async () => {
    candidatesMock.mockResolvedValue([{ id: 1, title: "Backend Engineer", skills: ["Python"] }]);
    expect((await makeRoadmapPlan(USER, {}, 70)).plans).toEqual([]);
    expect(planMock).not.toHaveBeenCalled();

    candidatesMock.mockResolvedValue(rows);
    planMock.mockRejectedValue(new LlmBudgetError({ message: "limit", globalToday: 1, globalBudget: 1, userToday: 0, userLimit: 20 }));
    expect((await makeRoadmapPlan(USER, {}, 70)).notice).toMatch(/budget is used up/);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    planMock.mockRejectedValue(new Error("down"));
    expect((await makeRoadmapPlan(USER, {}, 70)).notice).toMatch(/AI is unavailable/);
    warn.mockRestore();
  });
});
