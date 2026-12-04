import type { ResumeTipsInput } from "@/server/llm/prompts/resume-tips";
import type {
  ExplainMatchOutput,
  ExtractSkillsOutput,
  LlmTaskName,
  ParsedPreferences,
  ResumeTipsOutput,
} from "@/server/llm/schemas";

const COMMON_SKILL_KEYWORDS = [
  "Python",
  "TypeScript",
  "JavaScript",
  "React",
  "Next.js",
  "Node.js",
  "PostgreSQL",
  "Docker",
  "Kubernetes",
  "AWS",
  "Go",
  "FastAPI",
  "SQL",
  "GraphQL",
];

function mockParsePreferences(rawText: string): ParsedPreferences {
  const lower = rawText.toLowerCase();
  const work_mode = lower.includes("remote")
    ? "remote"
    : lower.includes("hybrid")
      ? "hybrid"
      : lower.includes("onsite") || lower.includes("on-site")
        ? "onsite"
        : "any";

  const roles: string[] = [];
  if (lower.includes("backend")) roles.push("Backend Engineer");
  if (lower.includes("full stack") || lower.includes("fullstack")) {
    roles.push("Full Stack Engineer");
  }
  if (lower.includes("frontend")) roles.push("Frontend Engineer");
  if (lower.includes("data")) roles.push("Data Engineer");
  if (roles.length === 0) roles.push("Software Engineer");

  const seniority: string[] = [];
  if (lower.includes("senior") || lower.includes("sr")) seniority.push("senior");
  if (lower.includes("staff")) seniority.push("staff");
  if (lower.includes("junior") || lower.includes("entry")) seniority.push("junior");

  const must_have_skills = COMMON_SKILL_KEYWORDS.filter((skill) =>
    lower.includes(skill.toLowerCase()),
  );

  const salaryMatch = rawText.match(/\$?\s*(\d{2,3})\s*k/i);
  const min_salary = salaryMatch ? Number(salaryMatch[1]) * 1000 : null;

  return {
    roles,
    seniority,
    work_mode,
    locations: lower.includes("remote") ? ["Remote"] : [],
    must_have_skills,
    nice_to_have_skills: [],
    excluded_industries: [],
    excluded_companies: [],
    min_salary,
    employment_types: ["full-time"],
  };
}

function mockExtractSkills(resumeText: string): ExtractSkillsOutput {
  const lower = resumeText.toLowerCase();
  const skills = COMMON_SKILL_KEYWORDS.filter((skill) =>
    lower.includes(skill.toLowerCase()),
  );
  return { skills };
}

function mockExplainMatch(input: {
  userSkills?: string[];
  job?: { title?: string; company?: string; skills?: string[] };
}): ExplainMatchOutput {
  const title = input.job?.title ?? "this role";
  const company = input.job?.company ?? "the company";
  const jobSkills = input.job?.skills ?? [];
  const userSet = new Set((input.userSkills ?? []).map((s) => s.toLowerCase()));
  const matched = jobSkills.filter((s) => userSet.has(s.toLowerCase())).slice(0, 3);
  const missing = jobSkills.filter((s) => !userSet.has(s.toLowerCase())).slice(0, 3);

  const summary =
    matched.length > 0
      ? `Matches ${matched.join(", ")} for ${title} at ${company}.`.slice(0, 200)
      : `Deterministic match summary for ${title} at ${company}.`.slice(0, 200);

  const why_fit =
    matched.length > 0
      ? [`Matched skills: ${matched.join(", ")}`]
      : [`Role aligns with target preferences for ${title}`];

  const gaps = missing.map((skill, idx) => ({
    skill,
    importance: (idx === 0 ? "high" : "medium") as "high" | "medium",
    suggestion: `Highlight or review ${skill} examples before applying.`,
  }));

  return { summary, why_fit, gaps };
}

function mockResumeTips(input: Partial<ResumeTipsInput>): ResumeTipsOutput {
  const role = input.role ?? "the target role";
  const tips: ResumeTipsOutput["tips"] = [];
  for (const m of (input.missingSkills ?? []).slice(0, 2)) {
    tips.push({
      title: `Show ${m.skill} if you have used it`.slice(0, 80),
      detail: `${m.skill} appears in ${m.sharePct}% of ${role} postings. Mock tip: add a line where you used it, or build a small project.`.slice(0, 280),
    });
  }
  tips.push({
    title: "Lead bullets with measurable results",
    detail: `Mock tip for ${role}: start each experience bullet with what changed and by how much.`.slice(0, 280),
  });
  return { tips };
}

/** Generate deterministic schema-valid JSON for LLM_MODE=mock without calling Gemini. */
export function buildMockResponse(task: LlmTaskName, input: unknown): unknown {
  if (task === "parsePreferences") {
    const rawText =
      typeof (input as { rawText?: unknown })?.rawText === "string"
        ? (input as { rawText: string }).rawText
        : "";
    return mockParsePreferences(rawText);
  }
  if (task === "extractSkills") {
    const resumeText =
      typeof (input as { resumeText?: unknown })?.resumeText === "string"
        ? (input as { resumeText: string }).resumeText
        : "";
    return mockExtractSkills(resumeText);
  }
  if (task === "resumeTips") {
    return mockResumeTips((input ?? {}) as Partial<ResumeTipsInput>);
  }
  return mockExplainMatch((input ?? {}) as Parameters<typeof mockExplainMatch>[0]);
}
