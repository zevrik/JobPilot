import type { NextResponse } from "next/server";
import { z } from "zod";

import { BadRequestError, handleApiError, jsonError } from "@/server/api-response";

import { InterviewError } from "./run";

const IdSchema = z.coerce.number().int().positive();

/** The match id from the route, or a 400. */
export async function matchIdFrom(context: { params: Promise<{ id: string }> }): Promise<number> {
  const parsed = IdSchema.safeParse((await context.params).id);
  if (!parsed.success) throw new BadRequestError("Match id must be a positive integer");
  return parsed.data;
}

/** Interview errors keep their status and code; anything else goes through the shared handler. */
export function interviewError(err: unknown, fallback: string): NextResponse {
  if (err instanceof InterviewError) return jsonError(err.code, err.message, err.status);
  return handleApiError(err, fallback);
}
