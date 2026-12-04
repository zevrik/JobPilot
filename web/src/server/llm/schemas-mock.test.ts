import { describe, expect, it } from "vitest";

import { buildMockResponse } from "@/server/llm/mock";
import {
  ExplainMatchOutputSchema,
  ExtractSkillsOutputSchema,
  ParsedPreferencesSchema,
  ResumeTipsOutputSchema,
} from "@/server/llm/schemas";

describe("ParsedPreferencesSchema", () => {
  it("fills every field with a safe default", () => {
    expect(ParsedPreferencesSchema.parse({})).toEqual({
      roles: [],
      seniority: [],
      work_mode: "any",
      locations: [],
      must_have_skills: [],
      nice_to_have_skills: [],
      excluded_industries: [],
      excluded_companies: [],
      min_salary: null,
      employment_types: [],
    });
  });

  it.each([
    [{ work_mode: "office" }],
    [{ min_salary: -1 }],
    [{ min_salary: 120000.5 }],
    [{ roles: "Backend Engineer" }],
  ])("rejects invalid input %j", (input) => {
    expect(ParsedPreferencesSchema.safeParse(input).success).toBe(false);
  });
});

describe("ExplainMatchOutputSchema", () => {
  const valid = { summary: "s", why_fit: ["a"], gaps: [{ skill: "Go", importance: "low", suggestion: "x" }] };

  it("accepts a valid explanation", () => {
    expect(ExplainMatchOutputSchema.parse(valid)).toEqual(valid);
  });

  it("enforces summary <= 200 chars, why_fit <= 3, and known importance levels", () => {
    expect(ExplainMatchOutputSchema.safeParse({ ...valid, summary: "x".repeat(201) }).success).toBe(false);
    expect(ExplainMatchOutputSchema.safeParse({ ...valid, summary: "x".repeat(200) }).success).toBe(true);
    expect(ExplainMatchOutputSchema.safeParse({ ...valid, why_fit: ["1", "2", "3", "4"] }).success).toBe(false);
    expect(
      ExplainMatchOutputSchema.safeParse({ ...valid, gaps: [{ skill: "Go", importance: "urgent", suggestion: "x" }] })
        .success,
    ).toBe(false);
  });

  it("requires skills to be an array for extractSkills", () => {
    expect(ExtractSkillsOutputSchema.safeParse({ skills: "Python" }).success).toBe(false);
  });
});

describe("mock responses (LLM_MODE=mock) are schema-valid and deterministic", () => {
  it("parses preferences text", () => {
    const out = ParsedPreferencesSchema.parse(
      buildMockResponse("parsePreferences", { rawText: "Remote senior backend role, Python and Docker, $140k" }),
    );
    expect(out.work_mode).toBe("remote");
    expect(out.roles).toEqual(["Backend Engineer"]);
    expect(out.seniority).toEqual(["senior"]);
    expect(out.must_have_skills).toEqual(["Python", "Docker"]);
    expect(out.min_salary).toBe(140000);
    expect(buildMockResponse("parsePreferences", { rawText: "x" })).toEqual(
      buildMockResponse("parsePreferences", { rawText: "x" }),
    );
  });

  it.each([
    ["hybrid data role", "hybrid", ["Data Engineer"]],
    ["on-site frontend", "onsite", ["Frontend Engineer"]],
    ["anything", "any", ["Software Engineer"]],
  ])("work mode and role from %j", (rawText, mode, roles) => {
    const out = ParsedPreferencesSchema.parse(buildMockResponse("parsePreferences", { rawText }));
    expect(out.work_mode).toBe(mode);
    expect(out.roles).toEqual(roles);
  });

  it("handles missing input fields", () => {
    expect(ParsedPreferencesSchema.safeParse(buildMockResponse("parsePreferences", null)).success).toBe(true);
    expect(ExtractSkillsOutputSchema.parse(buildMockResponse("extractSkills", {}))).toEqual({ skills: [] });
    expect(ExplainMatchOutputSchema.safeParse(buildMockResponse("explainMatch", undefined)).success).toBe(true);
  });

  it("extracts known skills from resume text (simple substring stub, so PostgreSQL also yields SQL)", () => {
    expect(buildMockResponse("extractSkills", { resumeText: "Built React apps on AWS with PostgreSQL" })).toEqual({
      skills: ["React", "PostgreSQL", "AWS", "SQL"],
    });
  });

  it("explains matched and missing skills", () => {
    const out = ExplainMatchOutputSchema.parse(
      buildMockResponse("explainMatch", {
        userSkills: ["python"],
        job: { title: "Dev", company: "Acme", skills: ["Python", "Go", "Rust"] },
      }),
    );
    expect(out.summary).toBe("Matches Python for Dev at Acme.");
    expect(out.gaps.map((g) => g.importance)).toEqual(["high", "medium"]);
  });
});

describe("resumeTips mock and schema", () => {
  it("returns schema-valid, deterministic tips", () => {
    const input = { role: "Backend Engineer", missingSkills: [{ skill: "Kafka", sharePct: 40 }, { skill: "Go", sharePct: 30 }, { skill: "Rust", sharePct: 10 }] };
    const a = ResumeTipsOutputSchema.parse(buildMockResponse("resumeTips", input));
    expect(a).toEqual(buildMockResponse("resumeTips", input));
    expect(a.tips).toHaveLength(3);
    expect(ResumeTipsOutputSchema.parse(buildMockResponse("resumeTips", undefined)).tips).toHaveLength(1);
  });

  it("rejects empty or oversized tip lists", () => {
    expect(ResumeTipsOutputSchema.safeParse({ tips: [] }).success).toBe(false);
    const tip = { title: "t", detail: "d" };
    expect(ResumeTipsOutputSchema.safeParse({ tips: Array(6).fill(tip) }).success).toBe(false);
    expect(ResumeTipsOutputSchema.safeParse({ tips: [{ title: "x".repeat(81), detail: "d" }] }).success).toBe(false);
  });
});
