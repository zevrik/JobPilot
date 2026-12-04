import { NextResponse } from "next/server";
import { z } from "zod";

import { BadRequestError, handleApiError, jsonError, parseBody } from "@/server/api-response";
import { requireUser } from "@/server/auth";
import { ResumeNotFoundError } from "@/server/resumes";
import { getTailoring, tailorResume, TailorError } from "@/server/tailor/run";

// Two AI requests (rewrite, then fact-check) run one after the other.
export const maxDuration = 60;

const IdSchema = z.coerce.number().int().positive();
const TailorBodySchema = z.object({ resumeId: z.number().int().positive() });

async function matchIdFrom(context: { params: Promise<{ id: string }> }): Promise<number> {
  const parsed = IdSchema.safeParse((await context.params).id);
  if (!parsed.success) throw new BadRequestError("Match id must be a positive integer");
  return parsed.data;
}

function tailorError(err: unknown, fallback: string): NextResponse {
  if (err instanceof TailorError || err instanceof ResumeNotFoundError) {
    return jsonError(err.code, err.message, err.status);
  }
  return handleApiError(err, fallback);
}

/** The saved tailoring of one resume for this match (?resumeId=), or null. Never calls the AI. */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  try {
    const user = await requireUser(request);
    const matchId = await matchIdFrom(context);
    const resumeId = IdSchema.safeParse(new URL(request.url).searchParams.get("resumeId"));
    if (!resumeId.success) throw new BadRequestError("resumeId must be a positive integer");
    return NextResponse.json({ data: { tailoring: await getTailoring(user.id, matchId, resumeId.data) } });
  } catch (err) {
    return tailorError(err, "Failed to load the tailored resume");
  }
}

/** Tailor one resume to this match: AI rewrite, rule and AI fact-checks, then save. */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  try {
    const user = await requireUser(request);
    const matchId = await matchIdFrom(context);
    const body = await parseBody(request, TailorBodySchema);
    return NextResponse.json({ data: { tailoring: await tailorResume(user.id, matchId, body.resumeId) } });
  } catch (err) {
    return tailorError(err, "Failed to tailor the resume");
  }
}
