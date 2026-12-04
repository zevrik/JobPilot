import { NextResponse } from "next/server";
import { z } from "zod";

import { BadRequestError, handleApiError, jsonError, parseBody } from "@/server/api-response";
import { requireUser } from "@/server/auth";
import { deleteResume, ResumeNotFoundError, updateResume } from "@/server/resumes";

const IdSchema = z.coerce.number().int().positive();

const PatchSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    selectedSkills: z.array(z.string().trim().min(1).max(64)).max(100).optional(),
    activate: z.literal(true).optional(),
  })
  .refine((b) => b.name !== undefined || b.selectedSkills !== undefined || b.activate, "Nothing to update");

async function parseId(context: { params: Promise<{ id: string }> }): Promise<number> {
  const parsed = IdSchema.safeParse((await context.params).id);
  if (!parsed.success) throw new BadRequestError("Resume id must be a positive integer");
  return parsed.data;
}

/** Rename a resume, choose which of its skills to rank with, or make it the active resume. */
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  try {
    const user = await requireUser(request);
    const id = await parseId(context);
    const body = await parseBody(request, PatchSchema);
    const selectedSkills = body.selectedSkills ? [...new Set(body.selectedSkills)] : undefined;
    return NextResponse.json({ data: await updateResume(user.id, id, { ...body, selectedSkills }) });
  } catch (err) {
    if (err instanceof ResumeNotFoundError) return jsonError(err.code, err.message, err.status);
    return handleApiError(err, "Failed to update the resume");
  }
}

/** Delete a saved resume (and its saved score). */
export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  try {
    const user = await requireUser(request);
    await deleteResume(user.id, await parseId(context));
    return NextResponse.json({ data: { deleted: true } });
  } catch (err) {
    if (err instanceof ResumeNotFoundError) return jsonError(err.code, err.message, err.status);
    return handleApiError(err, "Failed to delete the resume");
  }
}
