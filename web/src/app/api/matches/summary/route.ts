import { NextResponse } from "next/server";
import { z } from "zod";

import { handleApiError } from "@/server/api-response";
import { requireUser } from "@/server/auth";
import { query } from "@/server/db";

const CountsRowSchema = z.object({
  visible: z.coerce.number().int(),
  filtered: z.coerce.number().int(),
  saved: z.coerce.number().int(),
  applied: z.coerce.number().int(),
  dismissed: z.coerce.number().int(),
  last_refreshed_at: z.coerce.date().nullable(),
});

const ReasonRowSchema = z.object({
  reason: z.string(),
  count: z.coerce.number().int(),
});

/** Match counts for the signed-in user, plus filtered-out counts grouped by reason category. */
export async function GET(request: Request): Promise<NextResponse> {
  try {
    const user = await requireUser(request);
    const [counts, reasons] = await Promise.all([
      query(
        `
        SELECT
          COUNT(*) FILTER (WHERE NOT filtered_out) AS visible,
          COUNT(*) FILTER (WHERE filtered_out) AS filtered,
          COUNT(*) FILTER (WHERE status = 'saved') AS saved,
          COUNT(*) FILTER (WHERE status = 'applied') AS applied,
          COUNT(*) FILTER (WHERE status = 'dismissed') AS dismissed,
          MAX(updated_at) AS last_refreshed_at
        FROM matches
        WHERE user_id = $1::uuid;
        `,
        [user.id],
        CountsRowSchema,
      ),
      query(
        `
        -- "Excluded industry: crypto" -> "Excluded industry"
        SELECT split_part(filter_reason, ':', 1) AS reason, COUNT(*) AS count
        FROM matches
        WHERE user_id = $1::uuid AND filtered_out AND filter_reason IS NOT NULL
        GROUP BY 1
        ORDER BY 2 DESC, 1 ASC;
        `,
        [user.id],
        ReasonRowSchema,
      ),
    ]);
    const c = counts[0];
    return NextResponse.json({
      data: {
        visible: c?.visible ?? 0,
        filtered: c?.filtered ?? 0,
        saved: c?.saved ?? 0,
        applied: c?.applied ?? 0,
        dismissed: c?.dismissed ?? 0,
        lastRefreshedAt: c?.last_refreshed_at?.toISOString() ?? null,
        filteredByReason: reasons,
      },
    });
  } catch (err) {
    return handleApiError(err, "Failed to load match summary");
  }
}
