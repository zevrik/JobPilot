import "server-only";

import { z } from "zod";

import { query } from "@/server/db";
import { LlmBudgetError } from "@/server/llm/budget";
import { findSkillMatches, findSkillsInText } from "@/server/llm/skills-taxonomy";
import { tailorBullets, verifyTailoring } from "@/server/llm/tasks";
import { getResumeForScoring } from "@/server/resumes";
import { extractBullets, selectBullets } from "@/server/tailor/bullets";
import { bulletStatus, mergeAiFindings, ruleCheck } from "@/server/tailor/fact-check";

/**
 * Resume tailoring: pick the resume bullets most relevant to a job, have the AI rewrite them for the job, then
 * fact-check every rewrite twice (rules + an independent AI check) against the original resume. Results are saved
 * per (match, resume) so the page shows them again without spending AI requests.
 */

export class TailorError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const IssueSchema = z.object({
  phrase: z.string(),
  kind: z.enum(["number", "name", "skill", "leadership", "ai"]),
  where: z.enum(["elsewhere", "nowhere"]),
  source: z.enum(["rules", "ai"]),
});

const TailoredBulletSchema = z.object({
  id: z.string(),
  section: z.enum(["summary", "experience", "projects", "other"]),
  context: z.string().nullable(),
  original: z.string(),
  rewritten: z.string(),
  changed: z.boolean(),
  jobKeywords: z.array(z.string()),
  status: z.enum(["verified", "check", "unsupported"]),
  issues: z.array(IssueSchema),
});

/** What is stored in resume_tailorings.result (the API adds resumeName and createdAt). */
const StoredResultSchema = z.object({
  version: z.literal(1),
  matchId: z.number().int(),
  resumeId: z.number().int(),
  job: z.object({ title: z.string(), company: z.string() }),
  bullets: z.array(TailoredBulletSchema),
  bulletsFound: z.number().int(),
  stats: z.object({
    verified: z.number().int(),
    check: z.number().int(),
    unsupported: z.number().int(),
    unchanged: z.number().int(),
  }),
  models: z.object({ tailor: z.string(), verify: z.string().nullable() }),
  verifySkipped: z.boolean(),
  notice: z.string().nullable(),
});

type StoredResult = z.infer<typeof StoredResultSchema>;
export type TailoredBullet = z.infer<typeof TailoredBulletSchema>;
export type TailorResult = StoredResult & { resumeName: string; createdAt: string };

const MatchRowSchema = z.object({
  title: z.string(),
  company_name: z.string(),
  skills: z.array(z.string()),
  description_text: z.string(),
});

const normalize = (text: string) => text.replace(/\s+/g, " ").trim();
const sameText = (a: string, b: string) => normalize(a).replace(/[.!]$/, "") === normalize(b).replace(/[.!]$/, "");

/** Job words to highlight in a bullet: the job's skills as written there, plus AI keywords found word for word. */
function jobKeywords(text: string, jobSkills: string[], aiKeywords: string[], flagged: string[]): string[] {
  const skills = new Set(jobSkills.map((s) => s.toLowerCase()));
  const lower = text.toLowerCase();
  const candidates = [
    ...findSkillMatches(text).filter((m) => skills.has(m.skill.toLowerCase())).map((m) => m.text),
    ...aiKeywords.map((k) => k.trim()).filter((k) => k.length >= 2 && lower.includes(k.toLowerCase())),
  ];
  const out: string[] = [];
  for (const keyword of candidates) {
    const k = keyword.toLowerCase();
    const clashes = flagged.some((f) => f.toLowerCase().includes(k) || k.includes(f.toLowerCase()));
    if (!clashes && !out.some((o) => o.toLowerCase() === k)) out.push(keyword);
  }
  return out.slice(0, 6);
}

/** The saved tailoring of one resume for one match, or null if there is none. */
export async function getTailoring(userId: string, matchId: number, resumeId: number): Promise<TailorResult | null> {
  const rows = await query(
    `
    SELECT t.result, t.created_at, r.name AS resume_name
    FROM resume_tailorings t
    JOIN resumes r ON r.id = t.resume_id
    WHERE t.user_id = $1::uuid AND t.match_id = $2::bigint AND t.resume_id = $3::bigint;
    `,
    [userId, matchId, resumeId],
    z.object({ result: z.unknown(), created_at: z.coerce.date(), resume_name: z.string() }),
  );
  const row = rows[0];
  if (!row) return null;
  const parsed = StoredResultSchema.safeParse(row.result);
  if (!parsed.success) return null;
  return { ...parsed.data, resumeName: row.resume_name, createdAt: row.created_at.toISOString() };
}

/** Tailors one resume to one match (2 AI requests at most; repeats are served from the AI cache) and saves it. */
export async function tailorResume(userId: string, matchId: number, resumeId: number): Promise<TailorResult> {
  const matches = await query(
    `
    SELECT j.title, c.name AS company_name, j.skills, j.description_text
    FROM matches m
    JOIN jobs j ON j.id = m.job_id
    JOIN companies c ON c.id = j.company_id
    WHERE m.id = $1::bigint AND m.user_id = $2::uuid;
    `,
    [matchId, userId],
    MatchRowSchema,
  );
  const match = matches[0];
  if (!match) throw new TailorError(404, "NOT_FOUND", "Match not found");
  const resume = await getResumeForScoring(userId, resumeId);

  const found = extractBullets(resume.text);
  if (found.length === 0) {
    throw new TailorError(
      422,
      "NO_BULLETS",
      "No bullet points were found in this resume. Tailoring works on Summary, Experience and Projects sections.",
    );
  }
  const job = { title: match.title, skills: match.skills, description: match.description_text };
  const selected = selectBullets(found, job);
  const resumeSkills = new Set([...resume.skills, ...findSkillsInText(resume.text)].map((s) => s.toLowerCase()));
  const missingSkills = match.skills.filter((s) => !resumeSkills.has(s.toLowerCase()));

  let tailored;
  try {
    tailored = await tailorBullets(
      { job: { ...job, company: match.company_name }, missingSkills, bullets: selected },
      userId,
    );
  } catch (err) {
    if (err instanceof LlmBudgetError) {
      throw new TailorError(429, "LLM_BUDGET_EXCEEDED", "Today's AI limit is used up, so tailoring is paused until tomorrow.");
    }
    console.warn(`[tailor] tailorBullets failed: ${err instanceof Error ? err.message.slice(0, 120) : "unknown error"}`);
    throw new TailorError(502, "AI_UNAVAILABLE", "The AI could not tailor this resume right now. Try again in a minute.");
  }

  const rewrites = new Map<string, { rewritten: string; keywords: string[] }>();
  for (const b of tailored.data.bullets) {
    if (!rewrites.has(b.id)) rewrites.set(b.id, { rewritten: normalize(b.rewritten), keywords: b.job_keywords });
  }
  const drafts = selected.map((b) => {
    const r = rewrites.get(b.id);
    const rewritten = r && r.rewritten && !sameText(r.rewritten, b.text) ? r.rewritten : b.text;
    return { bullet: b, rewritten, changed: rewritten !== b.text, keywords: r?.keywords ?? [] };
  });

  // The second AI request: an independent fact-check of the changed bullets only.
  const pairs = drafts.filter((d) => d.changed).map((d) => ({ id: d.bullet.id, original: d.bullet.text, rewritten: d.rewritten }));
  let verify: Awaited<ReturnType<typeof verifyTailoring>> | null = null;
  let notice: string | null = null;
  if (pairs.length > 0) {
    try {
      verify = await verifyTailoring({ resumeText: resume.text, pairs }, userId);
    } catch (err) {
      notice =
        err instanceof LlmBudgetError
          ? "Today's AI limit ran out before the AI fact-check, so only the rule-based checks ran."
          : "The AI fact-check was unavailable, so only the rule-based checks ran.";
    }
  }
  const aiChecks = new Map(verify?.data.checks.map((c) => [c.id, c] as const) ?? []);

  const bullets: TailoredBullet[] = drafts.map((d) => {
    const ai = verify ? (aiChecks.get(d.bullet.id) ?? { unsupported: [], elsewhere: [] }) : null;
    const issues = d.changed ? mergeAiFindings(ruleCheck(d.bullet.text, d.rewritten, resume.text), ai, d.bullet.text) : [];
    return {
      id: d.bullet.id,
      section: d.bullet.section,
      context: d.bullet.context,
      original: d.bullet.text,
      rewritten: d.rewritten,
      changed: d.changed,
      jobKeywords: jobKeywords(d.rewritten, match.skills, d.keywords, issues.map((i) => i.phrase)),
      status: bulletStatus(issues),
      issues,
    };
  });

  const changed = bullets.filter((b) => b.changed);
  const result: StoredResult = {
    version: 1,
    matchId,
    resumeId,
    job: { title: match.title, company: match.company_name },
    bullets,
    bulletsFound: found.length,
    stats: {
      verified: changed.filter((b) => b.status === "verified").length,
      check: changed.filter((b) => b.status === "check").length,
      unsupported: changed.filter((b) => b.status === "unsupported").length,
      unchanged: bullets.length - changed.length,
    },
    models: { tailor: tailored.model, verify: verify?.model ?? null },
    verifySkipped: pairs.length > 0 && verify === null,
    notice,
  };

  const saved = await query(
    `
    INSERT INTO resume_tailorings
      (user_id, match_id, resume_id, result, bullets_total, bullets_verified, bullets_check, bullets_unsupported)
    VALUES ($1::uuid, $2::bigint, $3::bigint, $4::jsonb, $5, $6, $7, $8)
    ON CONFLICT (match_id, resume_id) DO UPDATE SET
      result = EXCLUDED.result,
      bullets_total = EXCLUDED.bullets_total,
      bullets_verified = EXCLUDED.bullets_verified,
      bullets_check = EXCLUDED.bullets_check,
      bullets_unsupported = EXCLUDED.bullets_unsupported,
      created_at = now()
    RETURNING created_at;
    `,
    [
      userId,
      matchId,
      resumeId,
      JSON.stringify(result),
      bullets.length,
      result.stats.verified,
      result.stats.check,
      result.stats.unsupported,
    ],
    z.object({ created_at: z.coerce.date() }),
  );
  return { ...result, resumeName: resume.name, createdAt: saved[0].created_at.toISOString() };
}
