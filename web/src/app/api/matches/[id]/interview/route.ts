import { NextResponse } from "next/server";

import { requireUser } from "@/server/auth";
import { interviewError, matchIdFrom } from "@/server/interview/http";
import { createPrep, getPrep } from "@/server/interview/run";

export const maxDuration = 60;

/** The saved interview prep for this match, or null. Never calls the AI. */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  try {
    const user = await requireUser(request);
    const matchId = await matchIdFrom(context);
    return NextResponse.json({ data: { prep: await getPrep(user.id, matchId) } });
  } catch (err) {
    return interviewError(err, "Failed to load interview prep");
  }
}

/** Makes the likely questions for a saved or applied job (one AI request) and saves them. */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  try {
    const user = await requireUser(request);
    const matchId = await matchIdFrom(context);
    return NextResponse.json({ data: { prep: await createPrep(user.id, matchId) } });
  } catch (err) {
    return interviewError(err, "Failed to make interview questions");
  }
}
