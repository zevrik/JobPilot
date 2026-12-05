import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { EMBEDDING, MEANING_COSINE_HIGH, MEANING_COSINE_LOW } from "./config";
import { buildJobText, buildProfileText, jobTextHash } from "./text";
import { cosine, meaningScore, mockEmbedding, normalizeVector, vectorLiteral } from "./vector";

const shared = (name: string) => JSON.parse(readFileSync(path.join(process.cwd(), "..", "shared", name), "utf8"));

describe("embedding config", () => {
  it("matches shared/embedding.json, which the pipeline reads", () => {
    expect(EMBEDDING).toEqual(shared("embedding.json"));
  });
});

describe("buildJobText", () => {
  const fixtures: { name: string; title: string; skills: string[]; description: string; expectedText: string; expectedHash: string }[] =
    shared("embedding-text-fixtures.json");

  it.each(fixtures.map((f) => [f.name, f] as const))("matches the pipeline: %s", (_name, f) => {
    const text = buildJobText(f.title, f.skills, f.description);
    expect(text).toBe(f.expectedText);
    expect(jobTextHash(text)).toBe(f.expectedHash);
  });
});

describe("buildProfileText", () => {
  it("lists roles, seniority, every skill once, and the person's own words", () => {
    const text = buildProfileText(
      { roles: ["Backend Engineer", "backend engineer"], seniority: ["senior"], must_have_skills: ["Python"], nice_to_have_skills: ["Docker"] },
      ["python", "PostgreSQL"],
      "  Remote backend work with FastAPI\nand async Python.  ",
    );
    expect(text).toBe(
      "Looking for: Backend Engineer (senior)\nSkills: Python, PostgreSQL, Docker\nIn their words: Remote backend work with FastAPI and async Python.",
    );
  });

  it("is empty when there is nothing to match on, and caps the free text", () => {
    expect(buildProfileText({ roles: [], seniority: [], must_have_skills: [], nice_to_have_skills: [] }, [], "  ")).toBe("");
    const long = buildProfileText({ roles: [], seniority: [], must_have_skills: [], nice_to_have_skills: [] }, [], "x".repeat(5000));
    expect(long).toBe(`In their words: ${"x".repeat(1000)}`);
  });
});

describe("vectors", () => {
  it("normalizes, compares and formats", () => {
    expect(normalizeVector([3, 4])).toEqual([0.6, 0.8]);
    expect(() => normalizeVector([0, 0])).toThrow();
    expect(cosine([0.6, 0.8], [0.6, 0.8])).toBeCloseTo(1, 10);
    expect(() => cosine([1], [1, 0])).toThrow();
    expect(vectorLiteral([0.5, -0.123456789, 1e-9])).toBe("[0.5,-0.1234568,1e-9]");
  });

  it("maps cosine similarity to 0-100", () => {
    expect(meaningScore(MEANING_COSINE_LOW - 0.1)).toBe(0);
    expect(meaningScore(MEANING_COSINE_HIGH + 0.1)).toBe(100);
    expect(meaningScore((MEANING_COSINE_LOW + MEANING_COSINE_HIGH) / 2)).toBe(50);
  });

  it("mock vectors are unit length, deterministic, and similar only when words are shared", () => {
    const a = mockEmbedding("Python backend engineer");
    expect(Math.hypot(...a)).toBeCloseTo(1, 10);
    expect(mockEmbedding("python BACKEND engineer")).toEqual(a);
    expect(cosine(a, mockEmbedding("backend engineer, python"))).toBeCloseTo(1, 10);
    expect(cosine(a, mockEmbedding("pastry chef"))).toBeLessThan(0.3);
    expect(mockEmbedding("!!!")[0]).toBe(1);
  });
});
