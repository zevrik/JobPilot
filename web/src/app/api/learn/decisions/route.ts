import { NextResponse } from "next/server";
import { z } from "zod";

import { parseBody } from "@/server/api-response";
import { requireUser } from "@/server/auth";
import { evidenceFor } from "@/server/learn/changes";
import { learnErrorResponse } from "@/server/learn/http";
import { applySuggestion, loadDecidedJobs, rejectSuggestion, toDecisionItem } from "@/server/learn/store";
import { LEARN_CHANGE_KINDS } from "@/server/llm/schemas";

const DecisionBodySchema = z
  .object({
    kind: z.enum(LEARN_CHANGE_KINDS),
    value: z
      .string()
      .transform((v) => v.replace(/\s+/g, " ").trim())
      .pipe(z.string().min(1, "value is required").max(80, "value must be at most 80 characters")),
    decision: z.enum(["applied", "rejected"]),
  })
  .refine((b) => b.kind !== "set_work_mode" || b.value === "remote" || b.value === "onsite", {
    message: "work mode must be remote or onsite",
    path: ["value"],
  });

/**
 * Apply a suggested change (the preferences are updated and the decision recorded, in one transaction) or turn it
 * down ("Not for me": recorded so it is not suggested again). The counts stored with the decision are recomputed
 * here from the user's own jobs, never taken from the request.
 */
export async function POST(request: Request): Promise<NextResponse> {
  try {
    const user = await requireUser(request);
    const body = await parseBody(request, DecisionBodySchema);
    const change = { kind: body.kind, value: body.value };
    const evidence = evidenceFor(await loadDecidedJobs(user.id), change);
    if (body.decision === "applied") {
      const { preferences, decision } = await applySuggestion(user.id, change, evidence);
      return NextResponse.json({ data: { preferences, decision: toDecisionItem(decision) } });
    }
    const decision = await rejectSuggestion(user.id, change, evidence);
    return NextResponse.json({ data: { preferences: null, decision: toDecisionItem(decision) } });
  } catch (err) {
    return learnErrorResponse(err, "Failed to save your decision");
  }
}
