import { NextResponse } from "next/server";
import { z } from "zod";

import { handleApiError, parseBody } from "@/server/api-response";
import { requireUser } from "@/server/auth";
import { query } from "@/server/db";
import { extractSkills } from "@/server/llm/tasks";
import { syncActiveResumeFromProfile } from "@/server/resumes";

const PutProfileBodySchema = z.object({
  resumeText: z.string().max(20_000).optional(),
  skills: z.array(z.string().trim().min(1).max(64)).max(100).optional(),
  extract: z.boolean().optional().default(true),
});

const ProfileRowSchema = z.object({
  user_id: z.string().uuid(),
  resume_text: z.string().nullable(),
  skills: z.array(z.string()),
  updated_at: z.coerce.date(),
});

/** Load the authenticated user's profile and extracted skills. */
export async function GET(request: Request): Promise<NextResponse> {
  try {
    const user = await requireUser(request);
    const rows = await query(
      "SELECT user_id, resume_text, skills, updated_at FROM user_profiles WHERE user_id = $1::uuid;",
      [user.id],
      ProfileRowSchema,
    );
    const row = rows[0];
    return NextResponse.json({
      data: {
        resumeText: row?.resume_text ?? "",
        skills: row?.skills ?? [],
        updatedAt: row?.updated_at.toISOString() ?? null,
      },
    });
  } catch (err) {
    return handleApiError(err, "Failed to load profile");
  }
}

/** Save resume text and extract/normalize canonical skills against shared/skills.json. */
export async function PUT(request: Request): Promise<NextResponse> {
  try {
    const user = await requireUser(request);
    const body = await parseBody(request, PutProfileBodySchema);

    let skills = body.skills;
    let other: string[] = [];

    if (!skills && body.resumeText && body.resumeText.trim().length > 0 && body.extract) {
      const extracted = await extractSkills(body.resumeText, user.id);
      skills = extracted.skills;
      other = extracted.other;
    }

    const rows = await query(
      `
      INSERT INTO user_profiles (user_id, resume_text, skills, updated_at)
      VALUES ($1::uuid, $2, $3::text[], now())
      ON CONFLICT (user_id) DO UPDATE SET
        resume_text = COALESCE($2, user_profiles.resume_text),
        skills = COALESCE($4::text[], user_profiles.skills),
        updated_at = now()
      RETURNING user_id, resume_text, skills, updated_at;
      `,
      [
        user.id,
        body.resumeText ?? null,
        skills ?? [],
        skills ?? null,
      ],
      ProfileRowSchema,
    );

    // Keep the active saved resume in step with edits made here.
    await syncActiveResumeFromProfile(query, user.id, {
      resumeText: body.resumeText,
      skills: body.skills ?? (body.resumeText && body.extract ? skills : undefined),
      extracted: !body.skills && Boolean(body.resumeText && body.extract),
    });

    const saved = rows[0];
    return NextResponse.json({
      data: {
        resumeText: saved?.resume_text ?? "",
        skills: saved?.skills ?? [],
        other,
        updatedAt: saved?.updated_at.toISOString() ?? null,
      },
    });
  } catch (err) {
    return handleApiError(err, "Failed to update profile");
  }
}
