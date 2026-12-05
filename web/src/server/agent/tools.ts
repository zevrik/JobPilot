import "server-only";

import { z } from "zod";

import type { AgentJob, AgentSearchArgs, MatchStatus } from "@/lib/api-types";
import { SEARCH_MAX } from "@/lib/limits";
import { searchPatterns } from "@/lib/match-filters";
import { query } from "@/server/db";
import type {
  AgentCompareResult,
  AgentExplainResult,
  AgentModelJob,
  AgentProfile,
  AgentSearchResult,
} from "@/server/llm/prompts/ask-agent";
import { ExplainMatchOutputSchema, type AgentSearchArgsInput, type AgentStepOutput } from "@/server/llm/schemas";
import { loadRankingInputs } from "@/server/matches/refresh";

/**
 * The Ask JobPilot tools. Each one reads only the signed-in user's matches with parameterized SQL, and returns
 * the jobs it found (for links and the grounding check) plus a compact JSON result for the model.
 */

export interface AgentContext {
  userId: string;
  profile: AgentProfile;
  /** Lower-case skills the user has or wants: what "your skills" means on a job. */
  targets: Set<string>;
}

export interface ToolOutcome {
  search: AgentSearchArgs | null;
  matchIds: number[];
  summary: string;
  jobs: AgentJob[];
  /** Shown to the model and the user instead of a result (bad id, repeated call...). */
  error: string | null;
  /** The arguments the tool used, as the model sees them on later steps. */
  modelArgs: Record<string, unknown>;
  /** What the model sees: a result, or { error }. */
  result: unknown;
}

const DEFAULT_STATUSES: MatchStatus[] = ["new", "saved", "applied"];
const DEFAULT_LIMIT = 5;
const MAX_COMPARE = 5;
const DESCRIPTION_START_CHARS = 900;
const MAX_JOB_SKILLS = 12;

const JOB_COLUMNS = `
  m.id, m.score, m.score_breakdown, m.status, m.filtered_out, m.filter_reason,
  j.title, c.name AS company_name, j.location, j.is_remote, j.salary_min, j.salary_max, j.currency,
  j.skills, j.posted_at`;
const JOB_FROM = `
  FROM matches m
  JOIN jobs j ON j.id = m.job_id
  JOIN companies c ON c.id = j.company_id`;

const JobRowSchema = z.object({
  id: z.coerce.number().int(),
  score: z.coerce.number(),
  score_breakdown: z.record(z.string(), z.number()),
  status: z.enum(["new", "saved", "dismissed", "applied"]),
  filtered_out: z.boolean(),
  filter_reason: z.string().nullable(),
  title: z.string(),
  company_name: z.string(),
  location: z.string().nullable(),
  is_remote: z.boolean(),
  salary_min: z.coerce.number().int().nullable(),
  salary_max: z.coerce.number().int().nullable(),
  currency: z.string().nullable(),
  skills: z.array(z.string()),
  posted_at: z.coerce.date().nullable(),
});
type JobRow = z.infer<typeof JobRowSchema>;

const SearchRowSchema = JobRowSchema.extend({ total: z.coerce.number().int() });
const ExplainRowSchema = JobRowSchema.extend({ explanation: z.unknown().nullable(), description: z.string() });

const BREAKDOWN_PARTS = [
  ["skill_overlap", "skills", 40],
  ["role_match", "role", 20],
  ["work_mode_location", "work_mode_and_location", 15],
  ["freshness", "freshness", 10],
  ["quality", "posting_quality", 15],
] as const;

const round1 = (n: number) => Math.round(n * 10) / 10;

function toAgentJob(r: JobRow, targets: Set<string>): AgentJob {
  return {
    id: r.id,
    title: r.title,
    company: r.company_name,
    location: r.location,
    isRemote: r.is_remote,
    salaryMin: r.salary_min,
    salaryMax: r.salary_max,
    currency: r.currency,
    score: round1(r.score),
    status: r.status,
    postedAt: r.posted_at?.toISOString() ?? null,
    skills: r.skills.slice(0, MAX_JOB_SKILLS),
    yourSkills: r.skills.filter((s) => targets.has(s.toLowerCase())),
    hiddenReason: r.filtered_out ? (r.filter_reason ?? "Hidden by your filters") : null,
  };
}

/** "USD 110,000-135,000", "GBP 64,000", or "not published". */
export function salaryText(j: Pick<AgentJob, "salaryMin" | "salaryMax" | "currency">): string {
  const { salaryMin: lo, salaryMax: hi } = j;
  if (lo === null && hi === null) return "not published";
  const fmt = (n: number) => n.toLocaleString("en-US");
  const range = lo !== null && hi !== null && lo !== hi ? `${fmt(lo)}-${fmt(hi)}` : fmt((lo ?? hi) as number);
  return `${j.currency ?? ""} ${range}`.trim();
}

function forModel(j: AgentJob): AgentModelJob {
  return {
    id: j.id,
    title: j.title,
    company: j.company,
    location: j.location,
    remote: j.isRemote,
    salary: salaryText(j),
    // Whole points, as the page shows them, so the AI never quotes a different number.
    fit_score: Math.round(j.score),
    status: j.status,
    posted: j.postedAt?.slice(0, 10) ?? null,
    skills: j.skills.slice(0, 10),
    your_skills: j.yourSkills,
    ...(j.hiddenReason ? { hidden_by_your_filters: j.hiddenReason } : {}),
  };
}

/** A job with what a deeper look adds: the skills the user lacks and the score parts. */
function detailedForModel(j: AgentJob, breakdown: Record<string, number>): AgentModelJob {
  return {
    ...forModel(j),
    missing_skills: j.skills.filter((s) => !j.yourSkills.includes(s)),
    score_breakdown: Object.fromEntries(
      BREAKDOWN_PARTS.map(([key, label, max]) => [label, `${round1(breakdown[key] ?? 0)} of ${max}`]),
    ),
  };
}

/** Fill in defaults and clean the model's search arguments (the schema already bounds every field). */
export function normalizeSearch(raw: AgentSearchArgsInput | undefined): AgentSearchArgs {
  const r = raw ?? {};
  const minSalary = r.min_salary && r.min_salary > 0 ? r.min_salary : null;
  const currency = (r.currency ?? "").trim().toUpperCase();
  return {
    keywords: (r.keywords ?? "").trim().slice(0, SEARCH_MAX),
    remoteOnly: r.remote_only ?? false,
    minSalary,
    currency: minSalary === null ? null : /^[A-Z]{3}$/.test(currency) ? currency : "USD",
    statuses: r.statuses && r.statuses.length > 0 ? [...new Set(r.statuses)] : DEFAULT_STATUSES,
    minScore: r.min_score ?? 0,
    sort: r.sort ?? "score",
    includeFilteredOut: r.include_filtered_out ?? false,
    limit: r.limit ?? DEFAULT_LIMIT,
  };
}

function searchModelArgs(a: AgentSearchArgs): Record<string, unknown> {
  return {
    ...(a.keywords ? { keywords: a.keywords } : {}),
    remote_only: a.remoteOnly,
    ...(a.minSalary === null ? {} : { min_salary: a.minSalary, currency: a.currency }),
    statuses: a.statuses,
    min_score: a.minScore,
    sort: a.sort,
    include_filtered_out: a.includeFilteredOut,
    limit: a.limit,
  };
}

function failed(
  base: Pick<ToolOutcome, "search" | "matchIds" | "modelArgs">,
  message: string,
): ToolOutcome {
  return { ...base, summary: "", jobs: [], error: message, result: { error: message } };
}

const SORT_LABEL = { score: "fit score", newest: "date", salary: "salary" } as const;

async function searchJobs(ctx: AgentContext, args: AgentSearchArgs): Promise<ToolOutcome> {
  // Saved, applied or dismissed jobs were the user's own choice, so the user's filters do not hide them.
  const includeHidden = args.includeFilteredOut || !args.statuses.includes("new");
  const rows = await query(
    `
    SELECT ${JOB_COLUMNS}, COUNT(*) OVER () AS total
    ${JOB_FROM}
    WHERE m.user_id = $1::uuid
      AND ($2::boolean OR NOT m.filtered_out)
      AND m.status = ANY($3::text[])
      -- Every keyword must appear somewhere (LIKE wildcards in the input are escaped), as on the Matches page.
      AND NOT EXISTS (
        SELECT 1 FROM unnest($4::text[]) AS p(pattern)
        WHERE NOT (
          j.title ILIKE p.pattern
          OR c.name ILIKE p.pattern
          OR COALESCE(j.location, '') ILIKE p.pattern
          OR array_to_string(j.skills, ' ') ILIKE p.pattern
        )
      )
      AND (NOT $5::boolean OR j.is_remote)
      -- A salary range "reaches" the amount when its top (or its only figure) does, in the same currency.
      AND ($6::integer IS NULL OR (upper(j.currency) = $7::text AND COALESCE(j.salary_max, j.salary_min) >= $6::integer))
      AND m.score >= $8::numeric
    ORDER BY
      CASE WHEN $9::text = 'newest' THEN COALESCE(j.posted_at, j.first_seen_at) END DESC NULLS LAST,
      CASE WHEN $9::text = 'salary' THEN COALESCE(j.salary_max, j.salary_min) END DESC NULLS LAST,
      m.score DESC,
      m.id ASC
    LIMIT $10;
    `,
    [
      ctx.userId,
      includeHidden,
      args.statuses,
      searchPatterns(args.keywords),
      args.remoteOnly,
      args.minSalary,
      args.currency,
      args.minScore,
      args.sort,
      args.limit,
    ],
    SearchRowSchema,
  );
  const total = rows[0]?.total ?? 0;
  const jobs = rows.map((r) => toAgentJob(r, ctx.targets));

  let note: string | undefined;
  if (args.minSalary !== null) {
    const counts = await query(
      `
      SELECT
        COUNT(*) FILTER (WHERE upper(j.currency) = $2::text AND (j.salary_min IS NOT NULL OR j.salary_max IS NOT NULL)) AS with_salary,
        COUNT(*) AS visible
      FROM matches m JOIN jobs j ON j.id = m.job_id
      WHERE m.user_id = $1::uuid AND NOT m.filtered_out;
      `,
      [ctx.userId, args.currency],
      z.object({ with_salary: z.coerce.number().int(), visible: z.coerce.number().int() }),
    );
    const c = counts[0] ?? { with_salary: 0, visible: 0 };
    note = `Only ${c.with_salary} of the user's ${c.visible} visible matches publish a salary in ${args.currency}.`;
  }

  const result: AgentSearchResult = { total, jobs: jobs.map(forModel), ...(note ? { note } : {}) };
  let summary = "No matches meet all of these conditions.";
  if (total > jobs.length) {
    summary = `Found ${total} matches; the top ${jobs.length} by ${SORT_LABEL[args.sort]} are below.`;
  } else if (total > 0) {
    summary = `Found ${total} ${total === 1 ? "match" : "matches"}.`;
  }
  if (note) summary += ` ${note.replace("the user's", "your")}`;
  return { search: args, matchIds: [], summary, jobs, error: null, modelArgs: searchModelArgs(args), result };
}

async function explainJob(ctx: AgentContext, matchId: number): Promise<ToolOutcome> {
  const base = { search: null, matchIds: [matchId], modelArgs: { match_id: matchId } };
  const rows = await query(
    `
    SELECT ${JOB_COLUMNS}, m.explanation, left(j.description_text, 4000) AS description
    ${JOB_FROM}
    WHERE m.user_id = $1::uuid AND m.id = $2::bigint;
    `,
    [ctx.userId, matchId],
    ExplainRowSchema,
  );
  const row = rows[0];
  if (!row) return failed(base, `There is no match #${matchId} among the user's matches. Use an id from a search result.`);
  const job = toAgentJob(row, ctx.targets);
  const saved = ExplainMatchOutputSchema.safeParse(row.explanation);
  const result: AgentExplainResult = {
    job: detailedForModel(job, row.score_breakdown),
    saved_ai_summary: saved.success ? saved.data.summary : null,
    description_start: row.description.replace(/\s+/g, " ").trim().slice(0, DESCRIPTION_START_CHARS),
  };
  const summary =
    `${job.title} at ${job.company}: fit score ${Math.round(job.score)}; ` +
    `${job.yourSkills.length} of its ${job.skills.length} listed skills are yours.`;
  return { ...base, summary, jobs: [job], error: null, result };
}

async function compareJobs(ctx: AgentContext, ids: number[]): Promise<ToolOutcome> {
  const base = { search: null, matchIds: ids, modelArgs: { match_ids: ids } };
  if (ids.length < 2) {
    return failed(base, "compare_jobs needs 2 to 5 different match ids; use explain_match for one job.");
  }
  const rows = await query(
    `SELECT ${JOB_COLUMNS} ${JOB_FROM} WHERE m.user_id = $1::uuid AND m.id = ANY($2::bigint[]) ORDER BY m.score DESC, m.id;`,
    [ctx.userId, ids],
    JobRowSchema,
  );
  const jobs = rows.map((r) => toAgentJob(r, ctx.targets));
  const found = new Set(jobs.map((j) => j.id));
  const notFound = ids.filter((id) => !found.has(id));
  const missingText = notFound.map((id) => `#${id}`).join(", ");
  if (jobs.length < 2) {
    return failed(base, `Fewer than 2 of these ids are the user's matches (not found: ${missingText}). Use ids from a search result.`);
  }
  const result: AgentCompareResult = {
    jobs: rows.map((r, i) => detailedForModel(jobs[i] as AgentJob, r.score_breakdown)),
    not_found: notFound,
  };
  const best = jobs[0] as AgentJob;
  const summary =
    `Compared ${jobs.length} jobs side by side; the highest fit score is #${best.id} (${Math.round(best.score)}).` +
    (notFound.length > 0 ? ` Not among your matches: ${missingText}.` : "");
  return { ...base, summary, jobs, error: null, result };
}

const REPEATED = "You already made this exact call in an earlier step. Use that result, change the conditions, or answer.";

/** Same tool with the same arguments: the model would learn nothing new. */
function callKey(tool: string, args: Record<string, unknown>): string {
  return `${tool}:${JSON.stringify(args)}`;
}

/**
 * Run the tool a step asked for. `done` holds the calls already made in this run; repeating one is refused (as a
 * tool error the model sees), so a confused model cannot spend its steps on the same search.
 */
export async function runTool(ctx: AgentContext, step: AgentStepOutput, done: Set<string>): Promise<ToolOutcome> {
  let outcome: ToolOutcome;
  let key: string;
  if (step.tool === "search_jobs") {
    const args = normalizeSearch(step.search);
    key = callKey(step.tool, searchModelArgs(args));
    outcome = done.has(key)
      ? failed({ search: args, matchIds: [], modelArgs: searchModelArgs(args) }, REPEATED)
      : await searchJobs(ctx, args);
  } else if (step.tool === "explain_match") {
    const id = step.match_id ?? 0;
    key = callKey(step.tool, { match_id: id });
    outcome = done.has(key)
      ? failed({ search: null, matchIds: [id], modelArgs: { match_id: id } }, REPEATED)
      : await explainJob(ctx, id);
  } else {
    const ids = [...new Set(step.match_ids ?? [])].slice(0, MAX_COMPARE);
    key = callKey(step.tool, { match_ids: [...ids].sort((a, b) => a - b) });
    outcome = done.has(key)
      ? failed({ search: null, matchIds: ids, modelArgs: { match_ids: ids } }, REPEATED)
      : await compareJobs(ctx, ids);
  }
  done.add(key);
  return outcome;
}

/** What the agent knows about the user before any tool runs: resume skills and preferences. */
export async function loadAgentContext(userId: string): Promise<AgentContext> {
  const [{ preferences, userSkills }, resumeRows] = await Promise.all([
    loadRankingInputs(userId),
    query(
      "SELECT EXISTS (SELECT 1 FROM user_profiles p JOIN resumes r ON r.id = p.active_resume_id WHERE p.user_id = $1::uuid) AS has_resume;",
      [userId],
      z.object({ has_resume: z.boolean() }),
    ),
  ]);
  const targets = new Set(
    [...preferences.must_have_skills, ...preferences.nice_to_have_skills, ...userSkills].map((s) => s.toLowerCase()),
  );
  return {
    userId,
    targets,
    profile: {
      hasResume: resumeRows[0]?.has_resume ?? false,
      skills: userSkills.slice(0, 40),
      roles: preferences.roles.slice(0, 10),
      workMode: preferences.work_mode,
      locations: preferences.locations.slice(0, 10),
      mustHaveSkills: preferences.must_have_skills.slice(0, 20),
      minSalary: preferences.min_salary,
    },
  };
}

/** How many matches the user has (an agent run needs at least one). */
export async function countMatches(userId: string): Promise<number> {
  const rows = await query(
    "SELECT COUNT(*) AS n FROM matches WHERE user_id = $1::uuid;",
    [userId],
    z.object({ n: z.coerce.number().int() }),
  );
  return rows[0]?.n ?? 0;
}
