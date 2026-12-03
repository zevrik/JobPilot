import "server-only";

import { NextResponse } from "next/server";
import { ZodError } from "zod";

import { AuthError } from "@/server/auth";

/** Return a typed JSON error response matching JobPilot API conventions. */
export function jsonError(code: string, message: string, status: number): NextResponse {
  return NextResponse.json({ error: { code, message } }, { status });
}

/** Parse and validate JSON body with a Zod schema, throwing ZodError on invalid input. */
export async function parseBody<T>(
  request: Request,
  schema: { parse: (val: unknown) => T },
): Promise<T> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    throw new BadRequestError("Malformed JSON request body");
  }
  return schema.parse(raw);
}

/** Explicit 400 error for invalid route parameters or malformed bodies. */
export class BadRequestError extends Error {
  readonly status = 400;
  readonly code = "BAD_REQUEST";
}

/** Map known auth/validation errors to typed HTTP error responses. */
export function handleApiError(err: unknown, fallbackMessage: string): NextResponse {
  if (err instanceof AuthError) {
    return jsonError(err.code, err.message, err.status);
  }
  if (err instanceof BadRequestError) {
    return jsonError(err.code, err.message, err.status);
  }
  if (err instanceof ZodError) {
    const first = err.issues[0];
    const msg = first ? `${first.path.join(".") || "input"}: ${first.message}` : "Invalid input";
    return jsonError("VALIDATION_ERROR", msg, 400);
  }
  return jsonError("INTERNAL_ERROR", fallbackMessage, 500);
}
