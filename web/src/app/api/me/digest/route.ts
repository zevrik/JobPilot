import { NextResponse } from "next/server";
import { z } from "zod";

import { handleApiError, jsonError, parseBody } from "@/server/api-response";
import { requireUser } from "@/server/auth";
import { query } from "@/server/db";
import { emailConfigured } from "@/server/digest/send";

const SettingsRowSchema = z.object({
  digest_enabled: z.boolean(),
  digest_last_sent_at: z.coerce.date().nullable(),
  email: z.string().nullable(),
});

const PutBodySchema = z.object({ enabled: z.boolean() });

function toSettings(row: z.infer<typeof SettingsRowSchema>) {
  return {
    enabled: row.digest_enabled,
    email: row.email,
    lastSentAt: row.digest_last_sent_at?.toISOString() ?? null,
    // False until RESEND_API_KEY is set on the server: the switch still saves, emails start once it is.
    emailConfigured: emailConfigured(),
  };
}

/** The signed-in user's weekly email setting. */
export async function GET(request: Request): Promise<NextResponse> {
  try {
    const user = await requireUser(request);
    const rows = await query(
      "SELECT digest_enabled, digest_last_sent_at, email FROM users WHERE id = $1::uuid;",
      [user.id],
      SettingsRowSchema,
    );
    return NextResponse.json({ data: toSettings(rows[0]) });
  } catch (err) {
    return handleApiError(err, "Failed to load the email setting");
  }
}

/** Turn the weekly email on or off. Body: {"enabled": boolean}. Needs an email address on the account. */
export async function PUT(request: Request): Promise<NextResponse> {
  try {
    const user = await requireUser(request);
    const body = await parseBody(request, PutBodySchema);
    if (body.enabled && !user.email) {
      return jsonError("NO_EMAIL", "Your account has no email address to send to", 409);
    }
    const rows = await query(
      `UPDATE users SET digest_enabled = $2 WHERE id = $1::uuid
       RETURNING digest_enabled, digest_last_sent_at, email;`,
      [user.id, body.enabled],
      SettingsRowSchema,
    );
    return NextResponse.json({ data: toSettings(rows[0]) });
  } catch (err) {
    return handleApiError(err, "Failed to save the email setting");
  }
}
