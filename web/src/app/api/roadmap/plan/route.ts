import { NextResponse } from "next/server";
import { z } from "zod";

import { handleApiError, parseBody } from "@/server/api-response";
import { requireUser } from "@/server/auth";
import { ROADMAP_THRESHOLDS, type RoadmapThreshold } from "@/server/roadmap/impact";
import { makeRoadmapPlan } from "@/server/roadmap/run";

// One AI request (up to ~20 s on a bad day) plus the ranking queries.
export const maxDuration = 60;

const PlanBodySchema = z.object({
  threshold: z
    .number()
    .int()
    .refine((t): t is RoadmapThreshold => (ROADMAP_THRESHOLDS as readonly number[]).includes(t), {
      message: `threshold must be one of ${ROADMAP_THRESHOLDS.join(", ")}`,
    }),
  includeStale: z.boolean().optional().default(false),
  hideRepost: z.boolean().optional().default(false),
});

/** Write a learning plan (AI) for the top skills at a line; the counts are recomputed on the server. */
export async function POST(request: Request): Promise<NextResponse> {
  try {
    const user = await requireUser(request);
    const body = await parseBody(request, PlanBodySchema);
    const plan = await makeRoadmapPlan(
      user.id,
      { includeStale: body.includeStale, hideRepost: body.hideRepost },
      body.threshold as RoadmapThreshold,
    );
    return NextResponse.json({ data: plan });
  } catch (err) {
    return handleApiError(err, "Failed to make a learning plan");
  }
}
