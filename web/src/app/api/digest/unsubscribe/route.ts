import { NextResponse } from "next/server";
import { z } from "zod";

import { handleApiError, jsonError } from "@/server/api-response";
import { query } from "@/server/db";

const TokenSchema = z.uuid();

/**
 * Turn off the weekly email without signing in: ?token= is the user's private digest token from the email.
 * Public by design (exception to requireUser). Also the RFC 8058 one-click target: mail apps POST here with a
 * form body, which is ignored.
 */
export async function POST(request: Request): Promise<NextResponse> {
  try {
    const parsed = TokenSchema.safeParse(new URL(request.url).searchParams.get("token"));
    if (!parsed.success) return jsonError("BAD_REQUEST", "This unsubscribe link is not valid", 400);
    const rows = await query(
      "UPDATE users SET digest_enabled = false WHERE digest_token = $1::uuid RETURNING id;",
      [parsed.data],
      z.object({ id: z.string() }),
    );
    if (rows.length === 0) return jsonError("NOT_FOUND", "This unsubscribe link is not valid", 404);
    return NextResponse.json({ data: { unsubscribed: true } });
  } catch (err) {
    return handleApiError(err, "Failed to unsubscribe");
  }
}
