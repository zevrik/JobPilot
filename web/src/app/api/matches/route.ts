import { NextResponse } from "next/server";
import { z } from "zod";

import { BadRequestError, handleApiError } from "@/server/api-response";
import { requireUser } from "@/server/auth";
import { query } from "@/server/db";
import { MATCH_LIST_SELECT, MatchListRowSchema, toMatchListItem } from "@/server/matches/list";

const StatusSchema = z.enum(["new", "saved", "dismissed", "applied"]);

/**
 * List the signed-in user's matches, best score first (no job descriptions; see GET /api/matches/:id).
 * Query: filtered=0|1 (default 0), status=new,saved,... (default all), limit (1-500, default 250).
 */
export async function GET(request: Request): Promise<NextResponse> {
  try {
    const user = await requireUser(request);
    const { searchParams } = new URL(request.url);

    const filteredParam = searchParams.get("filtered");
    const wantFiltered = filteredParam === "1" || filteredParam === "true";

    const statusParam = searchParams.get("status");
    let statuses: string[] | null = null;
    if (statusParam) {
      const parsed = z.array(StatusSchema).safeParse(statusParam.split(",").map((s) => s.trim()));
      if (!parsed.success) throw new BadRequestError("status must be a comma list of new,saved,dismissed,applied");
      statuses = parsed.data;
    }

    const limitParsed = z.coerce.number().int().min(1).max(500).safeParse(searchParams.get("limit") ?? 250);
    if (!limitParsed.success) throw new BadRequestError("limit must be an integer between 1 and 500");

    const rows = await query(
      `
      ${MATCH_LIST_SELECT}
      WHERE m.user_id = $1::uuid
        AND ($2::boolean IS NULL OR m.filtered_out = $2)
        AND ($3::text[] IS NULL OR m.status = ANY($3::text[]))
      GROUP BY m.id, j.id, c.name
      ORDER BY m.score DESC, m.id ASC
      LIMIT $4;
      `,
      // A status filter (Saved board) spans visible and filtered-out matches alike.
      [user.id, statuses ? null : wantFiltered, statuses, limitParsed.data],
      MatchListRowSchema,
    );

    return NextResponse.json({ data: rows.map(toMatchListItem) });
  } catch (err) {
    return handleApiError(err, "Failed to load matches");
  }
}
