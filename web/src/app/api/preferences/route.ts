import { NextResponse } from "next/server";
import { z } from "zod";

import { handleApiError, parseBody } from "@/server/api-response";
import { requireUser } from "@/server/auth";
import { query } from "@/server/db";
import { ParsedPreferencesSchema } from "@/server/llm/schemas";

const PutPreferencesBodySchema = z.object({
  rawText: z.string().max(1000).optional(),
  parsed: ParsedPreferencesSchema,
});

const PrefRowSchema = z.object({
  raw_text: z.string(),
  parsed: ParsedPreferencesSchema,
  version: z.coerce.number().int(),
  updated_at: z.coerce.date(),
});

/** Fetch current user preferences. */
export async function GET(request: Request): Promise<NextResponse> {
  try {
    const user = await requireUser(request);
    const rows = await query(
      "SELECT raw_text, parsed, version, updated_at FROM preferences WHERE user_id = $1::uuid;",
      [user.id],
      PrefRowSchema,
    );
    const row = rows[0];
    return NextResponse.json({
      data: row
        ? {
            rawText: row.raw_text,
            parsed: row.parsed,
            version: row.version,
            updatedAt: row.updated_at.toISOString(),
          }
        : {
            rawText: "",
            parsed: ParsedPreferencesSchema.parse({}),
            version: 0,
            updatedAt: null,
          },
    });
  } catch (err) {
    return handleApiError(err, "Failed to load preferences");
  }
}

/** Save edited structured preferences directly without making an AI call. */
export async function PUT(request: Request): Promise<NextResponse> {
  try {
    const user = await requireUser(request);
    const body = await parseBody(request, PutPreferencesBodySchema);

    const rows = await query(
      `
      INSERT INTO preferences (user_id, raw_text, parsed, version, updated_at)
      VALUES ($1::uuid, $2, $3::jsonb, 1, now())
      ON CONFLICT (user_id) DO UPDATE SET
        raw_text = COALESCE($4, preferences.raw_text),
        parsed = EXCLUDED.parsed,
        version = preferences.version + 1,
        updated_at = now()
      RETURNING raw_text, parsed, version, updated_at;
      `,
      [
        user.id,
        body.rawText ?? "",
        JSON.stringify(body.parsed),
        body.rawText ?? null,
      ],
      PrefRowSchema,
    );

    const saved = rows[0];
    return NextResponse.json({
      data: {
        rawText: saved.raw_text,
        parsed: saved.parsed,
        version: saved.version,
        updatedAt: saved.updated_at.toISOString(),
      },
    });
  } catch (err) {
    return handleApiError(err, "Failed to save preferences");
  }
}
