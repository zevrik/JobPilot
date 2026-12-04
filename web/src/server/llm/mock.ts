import type { ResumeTipsInput } from "@/server/llm/prompts/resume-tips";
import type { TailorBulletsInput } from "@/server/llm/prompts/tailor-resume";
import type { VerifyTailoringInput } from "@/server/llm/prompts/verify-tailoring";
import type {
  ExplainMatchOutput,
  ExtractSkillsOutput,
  LlmTaskName,
  ParsedPreferences,
  ResumeTipsOutput,
  TailorBulletsOutput,
  VerifyTailoringOutput,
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

const MOCK_VERBS: Record<string, string> = {
  built: "Developed",
  wrote: "Developed",
  made: "Created",
  added: "Introduced",
  cut: "Reduced",
  moved: "Migrated",
  did: "Handled",
  helped: "Supported",
};

const mentions = (text: string, word: string) =>
  new RegExp(`(?<![A-Za-z0-9])${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![A-Za-z0-9])`, "i").test(text);

/**
 * Stronger first verbs, like a real rewrite. The mock also adds one job skill the resume shows elsewhere and one it
 * never shows, so every fact-check state (verified, check, not in your resume) can be seen and tested without Gemini.
 */
function mockTailorBullets(input: Partial<TailorBulletsInput>): TailorBulletsOutput {
  const bullets = (input.bullets ?? []).slice(0, 12);
  const jobSkills = input.job?.skills ?? [];
  const missing = new Set((input.missingSkills ?? []).map((s) => s.toLowerCase()));
  const shownElsewhere = jobSkills.find((s) => !missing.has(s.toLowerCase()) && !bullets.some((b) => mentions(b.text, s)));
  const neverShown = input.missingSkills?.[0];
  const out = bullets.map((b) => {
    const [first = "", ...rest] = b.text.split(" ");
    const verb = MOCK_VERBS[first.toLowerCase()];
    return { id: b.id, rewritten: verb ? [verb, ...rest].join(" ") : b.text };
  });
  const addTo = (index: number, words: string) => {
    const target = out[index];
    if (target) target.rewritten = `${target.rewritten.replace(/[.!]$/, "")}, ${words}.`.slice(0, 400);
  };
  if (shownElsewhere && out.length >= 2) addTo(out.length - 1, `using ${shownElsewhere}`);
  if (neverShown && out.length >= 3) addTo(out.length - 2, `working with ${neverShown}`);
  return {
    bullets: out.map((b) => ({
      ...b,
      job_keywords: jobSkills.filter((s) => mentions(b.rewritten, s)).slice(0, 5),
    })),
  };
}

/** Flags capitalised words in each rewrite that the original bullet does not have. */
function mockVerifyTailoring(input: Partial<VerifyTailoringInput>): VerifyTailoringOutput {
  const resume = input.resumeText ?? "";
  return {
    checks: (input.pairs ?? []).slice(0, 12).map((p) => {
      const words = p.rewritten.split(/[^A-Za-z0-9+#.]+/).map((w) => w.replace(/\.+$/, ""));
      const added = [...new Set(words.slice(1))].filter((w) => /^[A-Z]/.test(w) && !mentions(p.original, w));
      return {
        id: p.id,
        unsupported: added.filter((w) => !mentions(resume, w)).slice(0, 8),
        elsewhere: added.filter((w) => mentions(resume, w)).slice(0, 8),
      };
    }),
  };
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
  if (task === "tailorBullets") {
    return mockTailorBullets((input ?? {}) as Partial<TailorBulletsInput>);
  }
  if (task === "verifyTailoring") {
    return mockVerifyTailoring((input ?? {}) as Partial<VerifyTailoringInput>);
  }
  return mockExplainMatch((input ?? {}) as Parameters<typeof mockExplainMatch>[0]);
}
