import { NextResponse } from "next/server";

import { LEARN_MIN_CHOICES } from "@/lib/limits";
import { requireUser } from "@/server/auth";
import { learnErrorResponse } from "@/server/learn/http";
import { analyzeChoices } from "@/server/learn/run";
import { countChoices, listDecisions, toDecisionItem } from "@/server/learn/store";

// One AI request (up to ~20 s on a bad day) plus a few queries.
export const maxDuration = 60;

/** How many choices the user has made so far, and the suggestions they already applied or turned down. */
export async function GET(request: Request): Promise<NextResponse> {
  try {
    const user = await requireUser(request);
    const [choices, history] = await Promise.all([countChoices(user.id), listDecisions(user.id)]);
    return NextResponse.json({
      data: { choices, minChoices: LEARN_MIN_CHOICES, history: history.map(toDecisionItem) },
    });
  } catch (err) {
    return learnErrorResponse(err, "Failed to load your choices");
  }
}

/** Look for patterns in the user's saves and dismissals and suggest preference changes. Changes nothing. */
export async function POST(request: Request): Promise<NextResponse> {
  try {
    const user = await requireUser(request);
    const analysis = await analyzeChoices(user.id);
    return NextResponse.json({ data: analysis });
  } catch (err) {
    return learnErrorResponse(err, "Failed to look for patterns");
  }
}
