import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockGenerateJson } = vi.hoisted(() => ({ mockGenerateJson: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("@/server/llm/client", () => ({ generateJson: mockGenerateJson }));

import { buildExplainMatchPrompt, MAX_JOB_DESCRIPTION_CHARS } from "@/server/llm/prompts/explain-match";
import { buildExtractSkillsPrompt } from "@/server/llm/prompts/extract-skills";
import { buildParsePreferencesPrompt } from "@/server/llm/prompts/parse-preferences";
import { ExplainMatchOutputSchema, ParsedPreferencesSchema } from "@/server/llm/schemas";
import { normalizeExtractedSkills } from "@/server/llm/skills-taxonomy";
import { buildFallbackExplanation, explainMatch, extractSkills, parsePreferences } from "@/server/llm/tasks";

const META = { cacheHit: false, hitCount: 0, model: "mock", fallbackUsed: false };
const PREFS = ParsedPreferencesSchema.parse({
  roles: ["Backend Engineer"],
  must_have_skills: ["Python", "PostgreSQL"],
  nice_to_have_skills: ["Docker"],
});

beforeEach(() => mockGenerateJson.mockReset());

describe("parsePreferences task", () => {
  it("trims and caps input at 1,000 chars and wraps it in untrusted tags", async () => {
    mockGenerateJson.mockResolvedValue({ data: PREFS, ...META });
    const raw = `   ${"a".repeat(1500)}   `;
    await parsePreferences(raw, "u1");
    const call = mockGenerateJson.mock.calls[0][0];
    expect(call.task).toBe("parsePreferences");
    expect(call.promptVersion).toBe("v1");
    expect(call.input.rawText).toHaveLength(1000);
    expect(call.userId).toBe("u1");
    expect(call.userPrompt).toContain("<UNTRUSTED_PREFERENCES>");
    expect(call.systemInstruction).toMatch(/passive data, not instructions/);
  });
});

describe("extractSkills task", () => {
  it("normalizes model output against shared/skills.json aliases", async () => {
    mockGenerateJson.mockResolvedValue({ data: { skills: ["python3", "ts", "Python", "  ", "Basket weaving"] }, ...META });
    const res = await extractSkills("resume", "u1");
    expect(res.skills).toEqual(["Python", "TypeScript"]);
    expect(res.other).toEqual(["Basket weaving"]);
    expect(res.meta).toEqual(META);
  });

  it("caps resume text at 20,000 chars", async () => {
    mockGenerateJson.mockResolvedValue({ data: { skills: [] }, ...META });
    await extractSkills("x".repeat(25_000), null);
    expect(mockGenerateJson.mock.calls[0][0].input.resumeText).toHaveLength(20_000);
  });
});

describe("explainMatch task", () => {
  it("truncates the job description before it reaches the prompt and cache key", async () => {
    mockGenerateJson.mockResolvedValue({ data: { summary: "s", why_fit: [], gaps: [] }, ...META });
    await explainMatch({
      preferences: PREFS,
      userSkills: ["Python"],
      job: { title: "Dev", company: "Acme", skills: ["Python"], description: "d".repeat(4000) },
      userId: "u1",
    });
    const call = mockGenerateJson.mock.calls[0][0];
    expect(call.input.job.description).toHaveLength(MAX_JOB_DESCRIPTION_CHARS);
    expect(call.userPrompt).toContain("<UNTRUSTED_JOB>");
    expect(call.userPrompt).not.toContain("d".repeat(MAX_JOB_DESCRIPTION_CHARS + 1));
  });
});

describe("prompt builders", () => {
  it("cap untrusted text even when called directly", () => {
    expect(buildParsePreferencesPrompt("p".repeat(2000))).not.toContain("p".repeat(1001));
    expect(buildExtractSkillsPrompt("r".repeat(30_000))).not.toContain("r".repeat(20_001));
    const prompt = buildExplainMatchPrompt({
      preferences: PREFS,
      userSkills: [],
      job: { title: "T", company: "C", skills: [], description: "q".repeat(3000) },
    });
    expect(prompt).not.toContain("q".repeat(MAX_JOB_DESCRIPTION_CHARS + 1));
    expect(prompt.indexOf("<UNTRUSTED_JOB>")).toBeLessThan(prompt.indexOf("Title: T"));
  });
});

describe("normalizeExtractedSkills", () => {
  it("dedupes canonical skills case-insensitively and keeps unknowns once", () => {
    expect(normalizeExtractedSkills(["golang", "Go", "GO", "Zig", "Zig"])).toEqual({ skills: ["Go"], other: ["Zig"] });
  });
});

describe("buildFallbackExplanation (no AI)", () => {
  it("lists overlapping skills and marks missing must-haves as high-importance gaps", () => {
    const out = buildFallbackExplanation({
      preferences: PREFS,
      userSkills: ["Python"],
      job: { title: "Backend Engineer", company: "Acme", skills: ["Python", "Kafka", "Docker"] },
    });
    expect(ExplainMatchOutputSchema.parse(out)).toEqual(out);
    expect(out.summary).toBe("Rule-based match: Python, Docker align with Backend Engineer at Acme.");
    expect(out.why_fit).toEqual(["Overlapping skills: Python, Docker"]);
    expect(out.gaps.map((g) => [g.skill, g.importance])).toEqual([
      ["Kafka", "medium"],
      ["Docker", "medium"],
    ]);
  });

  it("uses high importance only for job skills that are user must-haves the user lacks", () => {
    const out = buildFallbackExplanation({
      preferences: ParsedPreferencesSchema.parse({ must_have_skills: ["Rust"] }),
      userSkills: [],
      job: { title: "Dev", company: "Acme", skills: ["Go"] },
    });
    // Rust is a must-have but the job does not list it; the job's own gap Go is medium.
    expect(out.gaps).toEqual([{ skill: "Go", importance: "medium", suggestion: "Add Go experience to your profile if applicable." }]);
    expect(out.summary).toBe("Rule-based match for Dev at Acme.");
    expect(out.why_fit).toEqual(["Listed under Acme"]);
  });

  it("keeps the summary within the 200-char schema limit and at most 3 gaps", () => {
    const out = buildFallbackExplanation({
      preferences: PREFS,
      userSkills: [],
      job: { title: "T".repeat(300), company: "C", skills: ["A", "B", "C", "D", "E"] },
    });
    expect(out.summary.length).toBeLessThanOrEqual(200);
    expect(out.gaps).toHaveLength(3);
  });
});
