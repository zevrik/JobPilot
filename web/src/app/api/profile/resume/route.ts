import { NextResponse } from "next/server";
import { z } from "zod";

import { BadRequestError, handleApiError, jsonError } from "@/server/api-response";
import { requireUser } from "@/server/auth";
import { query } from "@/server/db";
import { LlmBudgetError } from "@/server/llm/budget";
import { findSkillsInText } from "@/server/llm/skills-taxonomy";
import { extractSkills } from "@/server/llm/tasks";
import { extractResumePdf, MAX_PDF_BYTES, ResumeFileError } from "@/server/resume/pdf";

const ProfileRowSchema = z.object({
  resume_text: z.string().nullable(),
  skills: z.array(z.string()),
  updated_at: z.coerce.date(),
});

/**
 * Upload a resume PDF (multipart field "file"). The text is extracted on the server, skills are found with
 * Gemini (cached; rule-based if the AI budget is used up), and both replace the saved resume text and skills.
 * The PDF itself is not stored.
 */
export async function POST(request: Request): Promise<NextResponse> {
  try {
    const user = await requireUser(request);

    const declared = Number(request.headers.get("content-length") ?? 0);
    if (declared > MAX_PDF_BYTES + 64 * 1024) {
      return jsonError("RESUME_FILE", "The PDF is larger than 4 MB.", 413);
    }

    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      throw new BadRequestError("Send the resume as multipart form data with a 'file' field");
    }
    const file = form.get("file");
    if (!(file instanceof File)) {
      throw new BadRequestError("Missing 'file' field");
    }
    if (file.type && file.type !== "application/pdf") {
      return jsonError("RESUME_FILE", "Only PDF files are supported.", 415);
    }

    const { text, pages } = await extractResumePdf(new Uint8Array(await file.arrayBuffer()));

    let skills: string[];
    let other: string[] = [];
    let notice: string | null = null;
    try {
      const extracted = await extractSkills(text, user.id);
      skills = extracted.skills;
      other = extracted.other;
    } catch (err) {
      skills = findSkillsInText(text);
      notice =
        err instanceof LlmBudgetError
          ? `${err.message} Skills were found with JobPilot's skill list instead.`
          : "AI skill extraction is unavailable; skills were found with JobPilot's skill list instead.";
    }

    const rows = await query(
      `
      INSERT INTO user_profiles (user_id, resume_text, skills, updated_at)
      VALUES ($1::uuid, $2, $3::text[], now())
      ON CONFLICT (user_id) DO UPDATE SET
        resume_text = EXCLUDED.resume_text,
        skills = EXCLUDED.skills,
        updated_at = now()
      RETURNING resume_text, skills, updated_at;
      `,
      [user.id, text, skills],
      ProfileRowSchema,
    );
    const saved = rows[0];

    return NextResponse.json({
      data: {
        resumeText: saved?.resume_text ?? text,
        skills: saved?.skills ?? skills,
        other,
        updatedAt: saved?.updated_at.toISOString() ?? null,
        pages,
        fileName: file.name.slice(0, 200),
        notice,
      },
    });
  } catch (err) {
    if (err instanceof ResumeFileError) {
      return jsonError(err.code, err.message, err.status);
    }
    return handleApiError(err, "Failed to read the resume");
  }
}
