import "server-only";

import { NextResponse } from "next/server";

/** Return a typed JSON error response matching JobPilot API conventions. */
export function jsonError(code: string, message: string, status: number): NextResponse {
  return NextResponse.json({ error: { code, message } }, { status });
}
