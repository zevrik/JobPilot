import type {
  AgentExplainResult,
  AgentModelJob,
  AgentSearchResult,
  AgentStepInput,
  AgentStepRecord,
} from "@/server/llm/prompts/ask-agent";
import { CHANGES_FOR_SIGNAL, type LearnPatternsInput, type LearnSignal } from "@/server/llm/prompts/learn-patterns";
import type { ResumeTipsInput } from "@/server/llm/prompts/resume-tips";
import type { RoadmapPlanInput } from "@/server/llm/prompts/roadmap-plan";
import type { TailorBulletsInput } from "@/server/llm/prompts/tailor-resume";
import type { VerifyTailoringInput } from "@/server/llm/prompts/verify-tailoring";
import type {
  AgentSearchArgsInput,
  AgentStepOutput,
  ExplainMatchOutput,
  ExtractSkillsOutput,
  LearnPatternsOutput,
  LlmTaskName,
  ParsePreferencesOutput,
  ResumeTipsOutput,
  RoadmapPlanOutput,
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

function mockParsePreferences(rawText: string): ParsePreferencesOutput {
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

/** Search filters read from the question with simple patterns (skills, "remote", "$120k", "haven't applied"). */
function mockSearchArgs(question: string): AgentSearchArgsInput {
  const search: AgentSearchArgsInput = {};
  // "Go" only in its own capitalisation, so "go remote" is not read as the language.
  const skills = COMMON_SKILL_KEYWORDS.filter((s) => (s === "Go" ? /(?<![A-Za-z])Go(?![A-Za-z])/.test(question) : mentions(question, s)));
  if (skills.length > 0) search.keywords = skills.slice(0, 2).join(" ").toLowerCase();
  if (/\bremote\b/i.test(question)) search.remote_only = true;
  const salary = /([$£€])?\s?(\d{2,3})\s?k\b/i.exec(question) ?? /([$£€])\s?(\d{2,3}(?:,\d{3})+)/.exec(question);
  if (salary?.[2]) {
    search.min_salary = salary[2].includes(",") ? Number(salary[2].replace(/,/g, "")) : Number(salary[2]) * 1000;
    search.currency = ({ "£": "GBP", "€": "EUR" } as Record<string, string>)[salary[1] ?? ""] ?? "USD";
  }
  if (/\b(?:haven'?t|have not|not yet|didn'?t|did not|never)\s+(?:yet\s+)?appl/i.test(question)) {
    search.statuses = ["new", "saved"];
  } else if (/\bsaved\b/i.test(question)) {
    search.statuses = ["saved"];
  }
  if (/\b(?:newest|latest|recent)\b/i.test(question)) search.sort = "newest";
  return search;
}

/** Conditions the mock drops, in order, when a search finds nothing. */
const RELAX_ORDER = [
  ["min_salary", "the salary condition"],
  ["remote_only", "the remote-only condition"],
  ["keywords", "the keywords"],
] as const;

const isSet = (value: unknown) => value !== undefined && value !== null && value !== false && value !== "";

function relaxSearch(args: Record<string, unknown>): { search: AgentSearchArgsInput; dropped: string } | null {
  for (const [key, label] of RELAX_ORDER) {
    if (!isSet(args[key])) continue;
    const search = { ...args } as AgentSearchArgsInput & Record<string, unknown>;
    delete search[key];
    if (key === "min_salary") delete search.currency;
    return { search, dropped: label };
  }
  return null;
}

function jobsOf(result: unknown): AgentModelJob[] {
  const r = (result ?? {}) as Partial<AgentSearchResult & AgentExplainResult>;
  if (Array.isArray(r.jobs)) return r.jobs;
  return r.job ? [r.job] : [];
}

/** Answers from the last step that found jobs, best fit score first, citing only ids the tools returned. */
function mockAgentAnswer(steps: AgentStepRecord[], thought: string): AgentStepOutput {
  const withJobs = [...steps].reverse().find((s) => jobsOf(s.result).length > 0);
  const jobs = withJobs ? [...jobsOf(withJobs.result)].sort((a, b) => b.fit_score - a.fit_score).slice(0, 3) : [];
  const searches = steps.filter((s) => s.tool === "search_jobs");
  const first = searches[0]?.args ?? {};
  const last = searches.at(-1)?.args ?? {};
  const dropped = RELAX_ORDER.filter(([key]) => isSet(first[key]) && !isSet(last[key])).map(([, label]) => label);
  const relaxed = dropped.length > 0 ? ` No job met every condition, so I dropped ${dropped.join(" and ")}.` : "";
  const [best, ...rest] = jobs;
  const summary = best
    ? `[#${best.id}] ${best.title} at ${best.company} fits you best, with a fit score of ${best.fit_score}.${relaxed}` +
      (rest.length > 0 ? ` Also worth a look: ${rest.map((j) => `[#${j.id}]`).join(" and ")}.` : "")
    : `None of your matches fit this question.${relaxed} Try fewer conditions, or refresh your matches.`;
  return {
    thought,
    tool: "answer",
    answer: {
      summary: summary.slice(0, 800),
      picks: jobs.map((j) => ({
        match_id: j.id,
        reason: `Fit score ${j.fit_score}; ${
          j.your_skills.length > 0 ? `uses your ${j.your_skills.slice(0, 3).join(", ")}` : "uses none of your listed skills"
        }; salary ${j.salary}.`.slice(0, 240),
      })),
    },
  };
}

/**
 * A scripted agent: search with filters read from the question, relax one condition when nothing matches, look at
 * one job or compare the top three, then answer. It reads only the tool results it was given.
 */
function mockAgentStep(input: Partial<AgentStepInput>): AgentStepOutput {
  const steps = input.steps ?? [];
  const last = steps.at(-1);
  if (input.mustAnswer) return mockAgentAnswer(steps, "This is the last step, so I answer with what I found.");
  if (!last) {
    return { thought: "Search your matches for what the question asks.", tool: "search_jobs", search: mockSearchArgs(input.question ?? "") };
  }
  if (last.tool !== "search_jobs") return mockAgentAnswer(steps, "I have enough to answer.");
  const jobs = jobsOf(last.result);
  if (jobs.length === 0) {
    const relaxed = steps.length < 3 ? relaxSearch(last.args) : null;
    return relaxed
      ? { thought: `Nothing matched, so search again without ${relaxed.dropped}.`, tool: "search_jobs", search: relaxed.search }
      : mockAgentAnswer(steps, "Nothing matched, so I say so.");
  }
  if (jobs.length === 1) {
    return { thought: "Only one job matched, so look at it in depth.", tool: "explain_match", match_id: jobs[0]?.id };
  }
  return {
    thought: "Compare the top matches against your skills.",
    tool: "compare_jobs",
    match_ids: jobs.slice(0, 3).map((j) => j.id),
  };
}

const capitalize = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

/** The sentence a mock pick shows: what the user tends to do, in plain words. */
function mockInsight(signal: LearnSignal): string {
  switch (signal.kind) {
    case "term":
      return `You tend to dismiss jobs that mention ${signal.value}.`;
    case "company":
      return `You tend to dismiss jobs at ${signal.value}.`;
    case "work_mode":
      return signal.value === "remote" ? "You tend to dismiss jobs that are not remote." : "You tend to dismiss remote jobs.";
    case "title_word":
      return `You tend to save ${signal.value} roles.`;
    default:
      return signal.side === "liked" ? `You tend to save jobs that use ${signal.value}.` : `You tend to dismiss jobs that use ${signal.value}.`;
  }
}

/** Scripted pattern picks: the first 4 signals in the order code ranked them, each with its first allowed change. */
/** One fixed-shape plan per given skill (mock mode never calls Gemini). */
function mockRoadmapPlan(input: Partial<RoadmapPlanInput>): RoadmapPlanOutput {
  return {
    plans: (input.skills ?? []).slice(0, 3).map((s) => ({
      skill: s.skill,
      why: `${s.skill} shows up in the kind of jobs you are aiming for, and it builds on what you already know.`,
      steps: [
        `Read the official getting-started guide for ${s.skill}.`,
        `Follow a hands-on tutorial and rebuild it from memory.`,
        `Add ${s.skill} to a small project you already have.`,
      ],
      project: `Build a small app that uses ${s.skill} the way these jobs describe, and write up what you learned.`,
    })),
  };
}

function mockLearnPatterns(input: Partial<LearnPatternsInput>): LearnPatternsOutput {
  const signals = Array.isArray(input.signals) ? input.signals : [];
  const suggestions: LearnPatternsOutput["suggestions"] = [];
  for (const signal of signals) {
    const kind = CHANGES_FOR_SIGNAL[signal.kind]?.[signal.side]?.[0];
    if (!kind) continue;
    const value = kind === "add_role" ? capitalize(signal.value) : signal.value;
    suggestions.push({ signal: signal.id, insight: mockInsight(signal), change: { kind, value } });
    if (suggestions.length === 4) break;
  }
  return { suggestions };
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
  if (task === "agentStep") {
    return mockAgentStep((input ?? {}) as Partial<AgentStepInput>);
  }
  if (task === "learnPatterns") {
    return mockLearnPatterns((input ?? {}) as Partial<LearnPatternsInput>);
  }
  if (task === "roadmapPlan") {
    return mockRoadmapPlan((input ?? {}) as Partial<RoadmapPlanInput>);
  }
  return mockExplainMatch((input ?? {}) as Parameters<typeof mockExplainMatch>[0]);
}
