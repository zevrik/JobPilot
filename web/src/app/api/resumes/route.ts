import { NextResponse } from "next/server";

import { BadRequestError, handleApiError, jsonError } from "@/server/api-response";
import { requireUser } from "@/server/auth";
import { LlmBudgetError } from "@/server/llm/budget";
import { findSkillsInText } from "@/server/llm/skills-taxonomy";
import { extractSkills } from "@/server/llm/tasks";
import { extractResumePdf, MAX_PDF_BYTES, ResumeFileError } from "@/server/resume/pdf";
import { createResume, listResumes, RESUME_LIMIT, ResumeLimitError } from "@/server/resumes";

/** The user's saved resumes (up to 4), with skills and the last saved score of each. */
export async function GET(request: Request): Promise<NextResponse> {
  try {
    const user = await requireUser(request);
    return NextResponse.json({ data: { resumes: await listResumes(user.id), limit: RESUME_LIMIT } });
  } catch (err) {
    return handleApiError(err, "Failed to load resumes");
  }
}

/**
 * Upload a resume PDF (multipart field "file") as a new saved resume. The text is extracted on the server and
 * skills are found with Gemini (cached; rule-based if the AI budget is used up). The PDF itself is not stored.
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

    const name = file.name.replace(/\.pdf$/i, "").trim() || "Resume";
    const resume = await createResume(user.id, { name, text, skills });
    return NextResponse.json({ data: { resume, pages, other, notice } }, { status: 201 });
  } catch (err) {
    if (err instanceof ResumeFileError || err instanceof ResumeLimitError) {
      return jsonError(err.code, err.message, err.status);
    }
    return handleApiError(err, "Failed to read the resume");
  }
}
