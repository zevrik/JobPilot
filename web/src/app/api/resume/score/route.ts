import { NextResponse } from "next/server";
import { z } from "zod";

import { handleApiError, jsonError, parseBody } from "@/server/api-response";
import { requireUser } from "@/server/auth";
import { query } from "@/server/db";
import { LlmBudgetError } from "@/server/llm/budget";
import type { ResumeTipsInput } from "@/server/llm/prompts/resume-tips";
import { buildFallbackResumeTips, resumeTips } from "@/server/llm/tasks";
import { roleTerms, scoreResume, type RolePosting } from "@/server/ranking/resume-score";

const BodySchema = z.object({
  role: z
    .string()
    .trim()
    .min(2, "Enter a role, for example Backend Engineer")
    .max(80)
    .refine((r) => roleTerms(r).all.length > 0, "Enter a role, for example Backend Engineer"),
});

const ProfileRowSchema = z.object({
  resume_text: z.string().nullable(),
  skills: z.array(z.string()),
});

const PostingRowSchema = z.object({
  id: z.coerce.number().int(),
  title: z.string(),
  company_name: z.string(),
  location: z.string().nullable(),
  is_remote: z.boolean(),
  apply_url: z.string(),
  posted_at: z.coerce.date().nullable(),
  skills: z.array(z.string()),
  quality_score: z.coerce.number(),
});

const SECTION_LABELS = {
  experience: "Experience",
  education: "Education",
  skills: "Skills",
  projectsOrSummary: "Projects or Summary",
} as const;

function likePattern(term: string): string {
  return `%${term.replace(/[\\%_]/g, "\\$&")}%`;
}

/**
 * Score the saved resume for a role (rules, against today's active postings for that role), list the best
 * jobs to apply for, and add improvement tips (Gemini, cached; rule-based if over budget).
 */
export async function POST(request: Request): Promise<NextResponse> {
  try {
    const user = await requireUser(request);
    const { role } = await parseBody(request, BodySchema);

    const profileRows = await query(
      "SELECT resume_text, skills FROM user_profiles WHERE user_id = $1::uuid;",
      [user.id],
      ProfileRowSchema,
    );
    const resumeText = profileRows[0]?.resume_text?.trim() ?? "";
    const resumeSkills = profileRows[0]?.skills ?? [];
    if (!resumeText) {
      return jsonError("NO_RESUME", "Upload a resume PDF (or paste your resume on the Profile page) first.", 400);
    }

    // Narrow in SQL by the role's core words (seniority words dropped); exact word matching happens in scoreResume.
    const rows = await query(
      `
      SELECT j.id, j.title, c.name AS company_name, j.location, j.is_remote, j.apply_url,
             j.posted_at, j.skills, j.quality_score
      FROM jobs j
      JOIN companies c ON c.id = j.company_id
      WHERE j.status = 'active' AND j.title ILIKE ALL($1::text[]);
      `,
      [roleTerms(role).core.map(likePattern)],
      PostingRowSchema,
    );
    const postings: RolePosting[] = rows.map((r) => ({
      id: r.id,
      title: r.title,
      company: r.company_name,
      location: r.location,
      isRemote: r.is_remote,
      applyUrl: r.apply_url,
      postedAt: r.posted_at,
      skills: r.skills,
      qualityScore: r.quality_score,
    }));

    const result = scoreResume({ role, resumeText, resumeSkills, postings });

    const tipsInput: ResumeTipsInput = {
      role: result.role,
      score: result.score,
      postingsAnalyzed: result.postingsAnalyzed,
      missingSkills: result.demand
        .filter((d) => !d.hasSkill)
        .map((d) => ({ skill: d.skill, sharePct: Math.round(d.share * 100) })),
      presentSkills: result.demand.filter((d) => d.hasSkill).map((d) => d.skill),
      missingSections: (Object.keys(SECTION_LABELS) as (keyof typeof SECTION_LABELS)[])
        .filter((k) => !result.sections[k])
        .map((k) => SECTION_LABELS[k]),
      quantifiedResults: result.quantifiedResults,
      missingRoleTerms: result.roleTermsMissing,
      resumeExcerpt: resumeText,
    };

    let tips;
    let tipsSource: "ai" | "rules" = "ai";
    let cacheHit = false;
    let notice: string | null = null;
    try {
      const res = await resumeTips(tipsInput, user.id);
      if (res.model === "mock") {
        // LLM_MODE=mock (previews, e2e): placeholder text is not useful advice, so show the rule-based tips.
        tipsSource = "rules";
        tips = buildFallbackResumeTips(tipsInput).tips;
      } else {
        tips = res.data.tips;
        cacheHit = res.cacheHit;
      }
    } catch (err) {
      tipsSource = "rules";
      notice = err instanceof LlmBudgetError ? err.message : "AI tips are unavailable right now; showing rule-based tips.";
      tips = buildFallbackResumeTips(tipsInput).tips;
    }

    return NextResponse.json({
      data: { ...result, tips, tipsSource, cacheHit, notice },
    });
  } catch (err) {
    return handleApiError(err, "Failed to score the resume");
  }
}
