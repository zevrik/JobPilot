import { NextResponse } from "next/server";
import { z } from "zod";

import { BadRequestError } from "@/server/api-response";
import { requireUser } from "@/server/auth";
import { learnErrorResponse } from "@/server/learn/http";
import { toDecisionItem, undoDecision } from "@/server/learn/store";

const IdParamSchema = z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER);

/**
 * Take a decision back: an applied change is removed from the preferences (the decision stays as "undone", so it is
 * not suggested again); a turned-down one is forgotten, so it may be suggested again.
 */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  try {
    const user = await requireUser(request);
    const parsed = IdParamSchema.safeParse((await context.params).id);
    if (!parsed.success) throw new BadRequestError("Decision id must be a positive integer");
    const { preferences, decision } = await undoDecision(user.id, parsed.data);
    return NextResponse.json({ data: { preferences, decision: decision ? toDecisionItem(decision) : null } });
  } catch (err) {
    return learnErrorResponse(err, "Failed to undo the decision");
  }
}
