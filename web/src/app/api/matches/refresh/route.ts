import { NextResponse } from "next/server";
import { z } from "zod";

import { BadRequestError, handleApiError } from "@/server/api-response";
import { requireUser } from "@/server/auth";
import { refreshMatchesForUser } from "@/server/matches/refresh";

const RefreshBodySchema = z
  .object({
    includeStale: z.boolean().optional().default(false),
    hideRepost: z.boolean().optional().default(false),
  })
  .optional()
  .default({ includeStale: false, hideRepost: false });

/** Re-score recent jobs (seen in the last 7 days, the 2,000 most relevant) and explain the top 3 matches. */
export async function POST(request: Request): Promise<NextResponse> {
  try {
    const user = await requireUser(request);

    // The body is optional; an empty body means default options, malformed JSON is a 400.
    let rawBody: unknown = undefined;
    const text = await request.text();
    if (text.trim()) {
      try {
        rawBody = JSON.parse(text);
      } catch {
        throw new BadRequestError("Malformed JSON request body");
      }
    }
    const options = RefreshBodySchema.parse(rawBody);

    return NextResponse.json({ data: await refreshMatchesForUser(user.id, options) });
  } catch (err) {
    return handleApiError(err, "Failed to refresh matches");
  }
}
