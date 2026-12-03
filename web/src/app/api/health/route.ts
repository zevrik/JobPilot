import { NextResponse } from "next/server";
import { z } from "zod";

import { query } from "@/server/db";

const HealthRowSchema = z.object({
  finished_at: z.coerce.date().nullable(),
});

/** Public health check endpoint verifying PostgreSQL connectivity and latest ok pipeline run. */
export async function GET(): Promise<NextResponse> {
  try {
    const rows = await query(
      `
      SELECT (
        SELECT finished_at
        FROM pipeline_runs
        WHERE status = 'ok'
        ORDER BY id DESC
        LIMIT 1
      ) AS finished_at;
      `,
      [],
      HealthRowSchema,
    );

    const lastRunAt = rows[0]?.finished_at ? rows[0].finished_at.toISOString() : null;
    return NextResponse.json({
      status: "ok",
      db: "ok",
      lastRunAt,
    });
  } catch {
    return NextResponse.json(
      {
        status: "error",
        db: "error",
        lastRunAt: null,
      },
      { status: 503 },
    );
  }
}
