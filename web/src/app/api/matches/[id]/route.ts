import { NextResponse } from "next/server";
import { z } from "zod";

import { BadRequestError, handleApiError, jsonError, parseBody } from "@/server/api-response";
import { requireUser } from "@/server/auth";
import { query } from "@/server/db";
import { MATCH_LIST_SELECT, MatchListRowSchema, toMatchListItem } from "@/server/matches/list";

const IdParamSchema = z.coerce.number().int().positive();

const PatchMatchBodySchema = z
  .object({
    status: z.enum(["new", "saved", "dismissed", "applied"]).optional(),
    filteredOut: z.boolean().optional(),
  })
  .refine((val) => val.status !== undefined || val.filteredOut !== undefined, {
    message: "Provide status or filteredOut",
  });

const UpdatedMatchSchema = z.object({
  id: z.coerce.number().int(),
  status: z.enum(["new", "saved", "dismissed", "applied"]),
  filtered_out: z.boolean(),
  filter_override: z.boolean(),
  updated_at: z.coerce.date(),
});

const MatchDetailRowSchema = MatchListRowSchema.extend({ description_text: z.string() });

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
      MATCH_LIST_SELECT.replace("j.apply_url,", "j.apply_url, j.description_text,") +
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
      data: { ...item, job: { ...item.job, descriptionText: row.description_text } },
    });
  } catch (err) {
    return handleApiError(err, "Failed to load match");
  }
}

/** Update a match's workflow status, or show a filtered-out job anyway (persists across refreshes). */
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

    const rows = await query(
      `
      UPDATE matches
      SET status = COALESCE($1, status),
          filtered_out = COALESCE($2, filtered_out),
          -- "Show anyway" (filteredOut=false) persists across refreshes; hiding again clears it.
          filter_override = COALESCE(NOT $2::boolean, filter_override),
          updated_at = now()
      WHERE id = $3::bigint AND user_id = $4::uuid
      RETURNING id, status, filtered_out, filter_override, updated_at;
      `,
      [
        body.status ?? null,
        body.filteredOut ?? null,
        matchIdParsed.data,
        user.id,
      ],
      UpdatedMatchSchema,
    );

    const updated = rows[0];
    if (!updated) {
      return jsonError("NOT_FOUND", "Match not found", 404);
    }

    return NextResponse.json({
      data: {
        id: updated.id,
        status: updated.status,
        filteredOut: updated.filtered_out,
        filterOverride: updated.filter_override,
        updatedAt: updated.updated_at.toISOString(),
      },
    });
  } catch (err) {
    return handleApiError(err, "Failed to update match");
  }
}
