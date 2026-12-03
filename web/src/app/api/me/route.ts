import { NextResponse } from "next/server";

import { jsonError } from "@/server/api-response";
import { AuthError, requireUser } from "@/server/auth";

/** Return the authenticated user's PostgreSQL profile record. */
export async function GET(request: Request): Promise<NextResponse> {
  try {
    const user = await requireUser(request);
    return NextResponse.json({
      id: user.id,
      email: user.email,
      displayName: user.displayName,
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return jsonError(err.code, err.message, err.status);
    }
    return jsonError("INTERNAL_ERROR", "Failed to load user profile", 500);
  }
}
