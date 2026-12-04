import { beforeEach, describe, expect, it, vi } from "vitest";
import type { z } from "zod";

const { mockQuery, mockResume, mockTailor, mockVerify } = vi.hoisted(() => ({
  mockQuery: vi.fn(),
  mockResume: vi.fn(),
  mockTailor: vi.fn(),
  mockVerify: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/server/db", () => ({ query: mockQuery }));
vi.mock("@/server/resumes", () => ({ getResumeForScoring: mockResume }));
vi.mock("@/server/llm/tasks", () => ({ tailorBullets: mockTailor, verifyTailoring: mockVerify }));

import { LlmBudgetError } from "@/server/llm/budget";

import { getTailoring, tailorResume, TailorError } from "./run";

const USER = "11111111-1111-4111-8111-111111111111";
const RESUME = `Alex Example
SUMMARY
Backend engineer with 5 years of experience building APIs and data pipelines in Python.
EXPERIENCE
Senior Backend Engineer, Sample Corp (2022 – present)
Built a FastAPI service on PostgreSQL that handles 1,200 requests per second.
Cut p95 latency by 38% by adding Redis caching and query indexes.
Moved 14 services to Docker and Kubernetes on AWS.
Software Engineer, Demo Labs (2019 – 2022)
Wrote ETL jobs in Python and SQL that load 2 million rows a day.
Added CI with GitHub Actions; test coverage rose from 40% to 85%.
PROJECTS
Open-source job tracker in TypeScript and React.
SKILLS
Python, FastAPI, PostgreSQL, SQL, Redis, Docker, Kubernetes, AWS, TypeScript, React, Git`;

const MATCH_ROW = {
  title: "Senior Backend Engineer",
  company_name: "Acme",
  skills: ["Python", "Redis", "Kafka", "PostgreSQL"],
  description_text: "Python services on PostgreSQL with Redis and Kafka.",
};
const META = { cacheHit: false, hitCount: 0, model: "gemini-test", fallbackUsed: false };
const CREATED = new Date("2026-12-05T10:00:00Z");

const REWRITES = [
  { id: "b1", rewritten: "Backend engineer with 5 years of experience building APIs and data pipelines in Python.", job_keywords: [] },
  { id: "b2", rewritten: "Developed a FastAPI service on PostgreSQL handling 1,200 requests per second.", job_keywords: ["PostgreSQL", "FastAPI service", "x"] },
  { id: "b3", rewritten: "Reduced p95 latency by 38% with Redis caching and query indexes, using Kafka.", job_keywords: ["Kafka"] },
  { id: "b4", rewritten: "Migrated 14 services to Docker and Kubernetes on AWS with Python tooling.", job_keywords: [] },
  { id: "b6", rewritten: "Introduced CI with GitHub Actions, raising test coverage from 40% to 85% and speeding up releases.", job_keywords: [] },
  { id: "b7", rewritten: "Open-source job tracker in TypeScript and  React", job_keywords: [] },
  { id: "b2", rewritten: "A duplicate id is ignored.", job_keywords: [] },
  { id: "b99", rewritten: "An unknown id is ignored.", job_keywords: [] },
];

function dbReturns(matchRows: unknown[]) {
  mockQuery.mockImplementation(async (sql: string, _params: unknown[], schema: z.ZodType) => {
    const rows = sql.includes("INSERT INTO resume_tailorings") ? [{ created_at: CREATED }] : matchRows;
    return rows.map((r) => schema.parse(r));
  });
}

beforeEach(() => {
  mockQuery.mockReset();
  mockResume.mockReset().mockResolvedValue({ name: "Backend resume", text: RESUME, skills: ["Python", "Redis"] });
  mockTailor.mockReset().mockResolvedValue({ data: { bullets: REWRITES }, ...META });
  mockVerify.mockReset().mockResolvedValue({
    data: {
      checks: [
        { id: "b3", unsupported: ["Kafka"], elsewhere: [] },
        { id: "b6", unsupported: ["speeding up releases"], elsewhere: [] },
      ],
    },
    ...META,
  });
  dbReturns([MATCH_ROW]);
});

describe("tailorResume", () => {
  it("rewrites, fact-checks with rules and AI, and saves the counts", async () => {
    const result = await tailorResume(USER, 42, 7);

    const tailorInput = mockTailor.mock.calls[0][0];
    expect(tailorInput.missingSkills).toEqual(["Kafka"]);
    expect(tailorInput.bullets).toHaveLength(7);
    expect(tailorInput.job).toMatchObject({ title: "Senior Backend Engineer", company: "Acme" });
    // Only changed bullets go to the AI fact-check.
    expect(mockVerify.mock.calls[0][0].pairs.map((p: { id: string }) => p.id)).toEqual(["b2", "b3", "b4", "b6"]);
    expect(mockVerify.mock.calls[0][0].resumeText).toBe(RESUME);

    const byId = Object.fromEntries(result.bullets.map((b) => [b.id, b]));
    expect(byId.b1).toMatchObject({ changed: false, status: "verified", issues: [] });
    expect(byId.b2).toMatchObject({ changed: true, status: "verified", jobKeywords: ["PostgreSQL", "FastAPI service"] });
    expect(byId.b3.status).toBe("unsupported");
    expect(byId.b3.issues).toEqual([{ phrase: "Kafka", kind: "skill", where: "nowhere", source: "rules" }]);
    expect(byId.b3.jobKeywords).toEqual(["Redis"]);
    expect(byId.b4).toMatchObject({ status: "check", issues: [{ phrase: "Python", kind: "skill", where: "elsewhere", source: "rules" }] });
    expect(byId.b5).toMatchObject({ changed: false, rewritten: byId.b5.original });
    expect(byId.b6.issues).toEqual([{ phrase: "speeding up releases", kind: "ai", where: "nowhere", source: "ai" }]);
    expect(byId.b7.changed).toBe(false);

    expect(result.stats).toEqual({ verified: 1, check: 1, unsupported: 2, unchanged: 3 });
    expect(result).toMatchObject({
      version: 1,
      matchId: 42,
      resumeId: 7,
      resumeName: "Backend resume",
      bulletsFound: 7,
      models: { tailor: "gemini-test", verify: "gemini-test" },
      verifySkipped: false,
      notice: null,
      createdAt: CREATED.toISOString(),
    });

    const insert = mockQuery.mock.calls.find((c) => String(c[0]).includes("INSERT INTO resume_tailorings"));
    expect(insert?.[1]).toEqual([USER, 42, 7, expect.any(String), 7, 1, 1, 2]);
    expect(JSON.parse(insert?.[1][3]).bullets).toHaveLength(7);
  });

  it("returns 404 for a match that is not the user's", async () => {
    dbReturns([]);
    await expect(tailorResume(USER, 42, 7)).rejects.toMatchObject({ status: 404, code: "NOT_FOUND" });
    expect(mockTailor).not.toHaveBeenCalled();
  });

  it("returns 422 when the resume has no bullets", async () => {
    mockResume.mockResolvedValue({ name: "Empty", text: "Alex Example", skills: [] });
    await expect(tailorResume(USER, 42, 7)).rejects.toMatchObject({ status: 422, code: "NO_BULLETS" });
  });

  it("maps a used-up AI budget to 429 and other AI failures to 502", async () => {
    const budget = new LlmBudgetError({ message: "Daily user Gemini limit exhausted (20/20)", globalToday: 1, globalBudget: 100, userToday: 20, userLimit: 20 });
    mockTailor.mockRejectedValueOnce(budget);
    const err = await tailorResume(USER, 42, 7).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(TailorError);
    expect(err).toMatchObject({ status: 429, code: "LLM_BUDGET_EXCEEDED" });

    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    mockTailor.mockRejectedValueOnce(new Error("Gemini 503"));
    await expect(tailorResume(USER, 42, 7)).rejects.toMatchObject({ status: 502, code: "AI_UNAVAILABLE" });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("Gemini 503"));
    warn.mockRestore();
  });

  it("falls back to the rule checks when the AI fact-check fails, and says so", async () => {
    mockVerify.mockRejectedValueOnce(new Error("timeout"));
    const result = await tailorResume(USER, 42, 7);
    expect(result.verifySkipped).toBe(true);
    expect(result.notice).toMatch(/only the rule-based checks ran/);
    expect(result.models.verify).toBeNull();
    expect(result.bullets.find((b) => b.id === "b6")?.status).toBe("verified");

    mockVerify.mockRejectedValueOnce(
      new LlmBudgetError({ message: "limit", globalToday: 1, globalBudget: 100, userToday: 20, userLimit: 20 }),
    );
    expect((await tailorResume(USER, 42, 7)).notice).toMatch(/AI limit ran out/);
  });

  it("skips the AI fact-check when nothing changed", async () => {
    mockTailor.mockResolvedValueOnce({ data: { bullets: [] }, ...META });
    const result = await tailorResume(USER, 42, 7);
    expect(mockVerify).not.toHaveBeenCalled();
    expect(result.bullets.every((b) => !b.changed && b.status === "verified")).toBe(true);
    expect(result).toMatchObject({ verifySkipped: false, models: { verify: null }, stats: { unchanged: 7 } });
  });
});

describe("getTailoring", () => {
  it("returns the saved result with the current resume name, or null", async () => {
    const saved = await tailorResume(USER, 42, 7);
    // What the database holds: everything except the two fields the API adds.
    const stored: Record<string, unknown> = { ...saved };
    delete stored.resumeName;
    delete stored.createdAt;
    mockQuery.mockReset().mockResolvedValueOnce([]);
    expect(await getTailoring(USER, 42, 7)).toBeNull();

    mockQuery.mockResolvedValueOnce([{ result: { version: 0 }, created_at: CREATED, resume_name: "x" }]);
    expect(await getTailoring(USER, 42, 7)).toBeNull();

    mockQuery.mockResolvedValueOnce([{ result: stored, created_at: CREATED, resume_name: "Renamed resume" }]);
    expect(await getTailoring(USER, 42, 7)).toEqual({ ...saved, resumeName: "Renamed resume" });
    expect(mockQuery.mock.calls.at(-1)?.[1]).toEqual([USER, 42, 7]);
  });
});
