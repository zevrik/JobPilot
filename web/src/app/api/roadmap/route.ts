import { NextResponse } from "next/server";

import { handleApiError } from "@/server/api-response";
import { requireUser } from "@/server/auth";
import { loadRoadmap } from "@/server/roadmap/run";

/**
 * The skill roadmap's numbers: for each skill the user does not have, how many of their jobs would cross each
 * fit-score line if it were on their profile. Plain code, no AI. `stale=1` / `repost=1` mirror the refresh options.
 */
export async function GET(request: Request): Promise<NextResponse> {
  try {
    const user = await requireUser(request);
    const params = new URL(request.url).searchParams;
    const roadmap = await loadRoadmap(user.id, {
      includeStale: params.get("stale") === "1",
      hideRepost: params.get("repost") === "1",
    });
    return NextResponse.json({ data: roadmap });
  } catch (err) {
    return handleApiError(err, "Failed to load your skill roadmap");
  }
}
