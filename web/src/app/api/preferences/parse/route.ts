import { NextResponse } from "next/server";
import { z } from "zod";

import { handleApiError, parseBody } from "@/server/api-response";
import { requireUser } from "@/server/auth";
import { query } from "@/server/db";
import { LlmBudgetError } from "@/server/llm/budget";
import { ParsedPreferencesSchema } from "@/server/llm/schemas";
import { parsePreferences } from "@/server/llm/tasks";

const ParseBodySchema = z.object({
  rawText: z.string().trim().min(1, "Preference text cannot be empty").max(1000),
});

const PrefRowSchema = z.object({
  raw_text: z.string(),
  parsed: ParsedPreferencesSchema,
  version: z.coerce.number().int(),
  updated_at: z.coerce.date(),
});

/** Parse natural-language preferences with Gemini (cached) and save to preferences. */
export async function POST(request: Request): Promise<NextResponse> {
  try {
    const user = await requireUser(request);
    const body = await parseBody(request, ParseBodySchema);

    let parsedResult;
    try {
      parsedResult = await parsePreferences(body.rawText, user.id);
    } catch (err) {
      if (err instanceof LlmBudgetError) {
        return NextResponse.json(
          {
            error: {
              code: err.code,
              message: err.message,
            },
          },
          { status: 429 },
        );
      }
      throw err;
    }

    const rows = await query(
      `
      INSERT INTO preferences (user_id, raw_text, parsed, version, updated_at)
      VALUES ($1::uuid, $2, $3::jsonb, 1, now())
      ON CONFLICT (user_id) DO UPDATE SET
        raw_text = EXCLUDED.raw_text,
        -- The text parser never fills words to avoid, so a new parse keeps the user's list instead of wiping it.
        parsed = EXCLUDED.parsed
          || jsonb_build_object('excluded_terms', COALESCE(preferences.parsed -> 'excluded_terms', '[]'::jsonb)),
        version = preferences.version + 1,
        updated_at = now()
      RETURNING raw_text, parsed, version, updated_at;
      `,
      [user.id, body.rawText, JSON.stringify({ ...parsedResult.data, excluded_terms: [] })],
      PrefRowSchema,
    );

    const saved = rows[0];
    return NextResponse.json({
      data: {
        rawText: saved.raw_text,
        parsed: saved.parsed,
        version: saved.version,
        updatedAt: saved.updated_at.toISOString(),
        cacheHit: parsedResult.cacheHit,
        model: parsedResult.model,
      },
    });
  } catch (err) {
    return handleApiError(err, "Failed to parse preferences");
  }
}
