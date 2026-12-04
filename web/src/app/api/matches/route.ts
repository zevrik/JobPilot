import { NextResponse } from "next/server";
import { z } from "zod";

import { parseFilters, searchPatterns } from "@/lib/match-filters";
import { BadRequestError, handleApiError } from "@/server/api-response";
import { requireUser } from "@/server/auth";
import { query } from "@/server/db";
import { MATCH_LIST_SELECT, MatchListRowSchema, toMatchListItem } from "@/server/matches/list";

const StatusSchema = z.enum(["new", "saved", "dismissed", "applied"]);

/**
 * List the signed-in user's matches, best score first (no job descriptions; see GET /api/matches/:id).
 * Query: filtered=0|1 (default 0), status=new,saved,... (default all), limit (1-500, default 250).
 * Search and filters (see lib/match-filters.ts): q (every word in the title, company, location or skills),
 * remote=1, salary=1 (a salary is published), min (lowest score: 50, 60, 70 or 80), sort=score|newest.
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

    const filters = parseFilters(searchParams);

    const limitParsed = z.coerce.number().int().min(1).max(500).safeParse(searchParams.get("limit") ?? 250);
    if (!limitParsed.success) throw new BadRequestError("limit must be an integer between 1 and 500");

    const rows = await query(
      `
      ${MATCH_LIST_SELECT}
      WHERE m.user_id = $1::uuid
        AND ($2::boolean IS NULL OR m.filtered_out = $2)
        AND ($3::text[] IS NULL OR m.status = ANY($3::text[]))
        -- Every search word must appear somewhere (LIKE wildcards in the input are escaped).
        AND NOT EXISTS (
          SELECT 1 FROM unnest($5::text[]) AS p(pattern)
          WHERE NOT (
            j.title ILIKE p.pattern
            OR c.name ILIKE p.pattern
            OR COALESCE(j.location, '') ILIKE p.pattern
            OR array_to_string(j.skills, ' ') ILIKE p.pattern
          )
        )
        AND (NOT $6::boolean OR j.is_remote)
        AND (NOT $7::boolean OR j.salary_min IS NOT NULL OR j.salary_max IS NOT NULL)
        AND m.score >= $8::numeric
      GROUP BY m.id, j.id, c.name
      ORDER BY
        CASE WHEN $9::text = 'newest' THEN COALESCE(j.posted_at, j.first_seen_at) END DESC NULLS LAST,
        m.score DESC,
        m.id ASC
      LIMIT $4;
      `,
      // A status filter (Saved board) spans visible and filtered-out matches alike.
      [
        user.id,
        statuses ? null : wantFiltered,
        statuses,
        limitParsed.data,
        searchPatterns(filters.q),
        filters.remote,
        filters.salary,
        filters.minScore,
        filters.sort,
      ],
      MatchListRowSchema,
    );

    return NextResponse.json({ data: rows.map(toMatchListItem) });
  } catch (err) {
    return handleApiError(err, "Failed to load matches");
  }
}
