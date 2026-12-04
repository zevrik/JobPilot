import { createHash, timingSafeEqual } from "node:crypto";

import { NextResponse } from "next/server";

import { getAppUrl } from "@/server/app-url";
import { handleApiError, jsonError } from "@/server/api-response";
import { runWeeklyDigest } from "@/server/digest/run";
import { getEmailSender } from "@/server/digest/send";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

function sameSecret(given: string, expected: string): boolean {
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

/**
 * Weekly email run, called by Vercel Cron (web/vercel.json) with "Authorization: Bearer $CRON_SECRET".
 * Not user-facing (exception to requireUser). ?dryRun=1 counts what would be sent without sending or
 * changing anything; without RESEND_API_KEY every run is a dry run.
 */
export async function GET(request: Request): Promise<NextResponse> {
  try {
    const secret = process.env.CRON_SECRET?.trim();
    if (!secret) return jsonError("NOT_CONFIGURED", "CRON_SECRET is not set", 503);
    const auth = request.headers.get("authorization") ?? "";
    if (!sameSecret(auth, `Bearer ${secret}`)) return jsonError("UNAUTHORIZED", "Unauthorized", 401);

    const dryRun = new URL(request.url).searchParams.get("dryRun") === "1";
    const result = await runWeeklyDigest({
      sender: dryRun ? null : getEmailSender(),
      appUrl: getAppUrl(request),
    });
    console.info(`[digest] ${JSON.stringify(result)}`);
    return NextResponse.json({ data: result });
  } catch (err) {
    return handleApiError(err, "Weekly email run failed");
  }
}
