import "server-only";

import type { NextResponse } from "next/server";

import { handleApiError, jsonError } from "@/server/api-response";

import { NotEnoughChoicesError } from "./run";
import { LearnConflictError, LearnNotFoundError } from "./store";

/** Map the learn feature's own errors to their status codes; everything else goes to the shared handler. */
export function learnErrorResponse(err: unknown, fallbackMessage: string): NextResponse {
  if (err instanceof NotEnoughChoicesError || err instanceof LearnConflictError || err instanceof LearnNotFoundError) {
    return jsonError(err.code, err.message, err.status);
  }
  return handleApiError(err, fallbackMessage);
}
