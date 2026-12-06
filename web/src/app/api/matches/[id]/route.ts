import { NextResponse } from "next/server";
import { z } from "zod";

import { NOTES_MAX } from "@/lib/limits";
import { BadRequestError, handleApiError, jsonError, parseBody } from "@/server/api-response";
import { requireUser } from "@/server/auth";
import { query } from "@/server/db";
import { DECODING_DETAIL_SQL, toJobDecoding } from "@/server/decoder/result";
import { MATCH_LIST_SELECT, MatchListRowSchema, toMatchListItem } from "@/server/matches/list";

const IdParamSchema = z.coerce.number().int().positive();

/** A calendar date (YYYY-MM-DD) from 2000-01-01 to tomorrow (the client's "today" may be ahead of UTC). */
const AppliedDateSchema = z.iso.date().refine(
  (d) => d >= "2000-01-01" && new Date(`${d}T00:00:00Z`).getTime() <= Date.now() + 86_400_000,
  { message: "appliedAt must be a date from 2000-01-01 to today" },
);

const PatchMatchBodySchema = z
  .object({
    status: z.enum(["new", "saved", "dismissed", "applied"]).optional(),
    filteredOut: z.boolean().optional(),
    /** Private notes; empty or null clears them. */
    notes: z.string().max(NOTES_MAX, `notes must be at most ${NOTES_MAX} characters`).nullable().optional(),
    /** When the user applied (only for applied jobs); null clears it. */
    appliedAt: AppliedDateSchema.nullable().optional(),
  })
  .refine(
    (val) =>
      val.status !== undefined || val.filteredOut !== undefined || val.notes !== undefined || val.appliedAt !== undefined,
    { message: "Provide status, filteredOut, notes or appliedAt" },
  );

const UpdatedMatchSchema = z.object({
  id: z.coerce.number().int(),
  status: z.enum(["new", "saved", "dismissed", "applied"]),
  filtered_out: z.boolean(),
  filter_override: z.boolean(),
  applied_at: z.coerce.date().nullable(),
  notes: z.string().nullable(),
  updated_at: z.coerce.date(),
});

const MatchDetailRowSchema = MatchListRowSchema.extend({ description_text: z.string(), decoding: z.unknown() });

/** Load one match with its full job description (for the job drawer). */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const user = await requireUser(request);
    const { id } = await context.params;
    const matchIdParsed = IdParamSchema.safeParse(id);
    if (!matchIdParsed.success) {
      throw new BadRequestError("Match id must be a positive integer");
    }
    const rows = await query(
      MATCH_LIST_SELECT.replace("j.apply_url,", `j.apply_url, j.description_text, ${DECODING_DETAIL_SQL},`) +
        `
        WHERE m.id = $1::bigint AND m.user_id = $2::uuid
        GROUP BY m.id, j.id, c.name;
        `,
      [matchIdParsed.data, user.id],
      MatchDetailRowSchema,
    );
    const row = rows[0];
    if (!row) {
      return jsonError("NOT_FOUND", "Match not found", 404);
    }
    const item = toMatchListItem(row);
    return NextResponse.json({
      data: { ...item, job: { ...item.job, descriptionText: row.description_text, decoding: toJobDecoding(row.decoding) } },
    });
  } catch (err) {
    return handleApiError(err, "Failed to load match");
  }
}

/**
 * Update a match: workflow status, "Show anyway" for a filtered-out job (persists across refreshes), private
 * notes, or the applied date. Moving to Applied stamps today's date unless one is set; moving out clears it.
 */
export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const user = await requireUser(request);
    const { id } = await context.params;
    const matchIdParsed = IdParamSchema.safeParse(id);
    if (!matchIdParsed.success) {
      throw new BadRequestError("Match id must be a positive integer");
    }
    const body = await parseBody(request, PatchMatchBodySchema);
    const notes = body.notes === undefined ? undefined : body.notes?.trim() || null;
    // Noon UTC shows as the same calendar date in every time zone from UTC-11 to UTC+11.
    const appliedAt = body.appliedAt === undefined ? undefined : body.appliedAt && `${body.appliedAt}T12:00:00Z`;

    const rows = await query(
      `
      UPDATE matches
      SET status = COALESCE($1, status),
          filtered_out = COALESCE($2, filtered_out),
          -- "Show anyway" (filteredOut=false) persists across refreshes; hiding again clears it.
          filter_override = COALESCE(NOT $2::boolean, filter_override),
          notes = CASE WHEN $5::boolean THEN $6::text ELSE notes END,
          applied_at = CASE
            WHEN $7::boolean THEN $8::timestamptz
            WHEN $1::text = 'applied' THEN COALESCE(applied_at, now())
            WHEN $1::text IS NOT NULL THEN NULL
            ELSE applied_at
          END,
          updated_at = now()
      WHERE id = $3::bigint AND user_id = $4::uuid
        -- An applied date only makes sense on a job that is (or is becoming) applied.
        AND (NOT $7::boolean OR COALESCE($1, status) = 'applied')
      RETURNING id, status, filtered_out, filter_override, applied_at, notes, updated_at;
      `,
      [
        body.status ?? null,
        body.filteredOut ?? null,
        matchIdParsed.data,
        user.id,
        notes !== undefined,
        notes ?? null,
        appliedAt !== undefined,
        appliedAt ?? null,
      ],
      UpdatedMatchSchema,
    );

    const updated = rows[0];
    if (!updated) {
      if (appliedAt !== undefined) {
        const exists = await query(
          "SELECT id FROM matches WHERE id = $1::bigint AND user_id = $2::uuid;",
          [matchIdParsed.data, user.id],
          z.object({ id: z.coerce.number() }),
        );
        if (exists.length > 0) {
          return jsonError("CONFLICT", "An applied date can only be set on a job marked as applied", 409);
        }
      }
      return jsonError("NOT_FOUND", "Match not found", 404);
    }

    return NextResponse.json({
      data: {
        id: updated.id,
        status: updated.status,
        filteredOut: updated.filtered_out,
        filterOverride: updated.filter_override,
        appliedAt: updated.applied_at?.toISOString() ?? null,
        notes: updated.notes,
        updatedAt: updated.updated_at.toISOString(),
      },
    });
  } catch (err) {
    return handleApiError(err, "Failed to update match");
  }
}
