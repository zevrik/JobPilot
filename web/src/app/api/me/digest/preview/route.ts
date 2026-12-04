import { NextResponse } from "next/server";

import { getAppUrl } from "@/server/app-url";
import { handleApiError } from "@/server/api-response";
import { requireUser } from "@/server/auth";
import { previewDigest } from "@/server/digest/run";

// Ranks the past week's new jobs for this user (a few seconds on a large week).
export const maxDuration = 60;

/** What this week's email would look like for the signed-in user. Never sends anything. */
export async function GET(request: Request): Promise<NextResponse> {
  try {
    const user = await requireUser(request);
    const preview = await previewDigest(user.id, getAppUrl(request));
    return NextResponse.json({ data: preview }, { headers: { "cache-control": "no-store" } });
  } catch (err) {
    return handleApiError(err, "Failed to build the email preview");
  }
}
