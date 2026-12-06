import { NextResponse } from "next/server";
import { z } from "zod";

import { parseBody } from "@/server/api-response";
import { requireUser } from "@/server/auth";
import { interviewError, matchIdFrom } from "@/server/interview/http";
import { scoreAnswer } from "@/server/interview/run";
import { MAX_ANSWER_CHARS, MIN_ANSWER_CHARS } from "@/server/llm/prompts/interview";

export const maxDuration = 60;

const AnswerBodySchema = z.object({
  questionId: z.string().regex(/^q\d{1,2}$/, "Unknown question"),
  turn: z.union([z.literal(0), z.literal(1)]),
  answer: z
    .string()
    .trim()
    .min(MIN_ANSWER_CHARS, `Write at least ${MIN_ANSWER_CHARS} characters.`)
    .max(MAX_ANSWER_CHARS, `Keep it under ${MAX_ANSWER_CHARS.toLocaleString("en-US")} characters.`),
});

/** Scores one practice answer (one AI request) and saves it with the prep. */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  try {
    const user = await requireUser(request);
    const matchId = await matchIdFrom(context);
    const body = await parseBody(request, AnswerBodySchema);
    return NextResponse.json({ data: { prep: await scoreAnswer(user.id, matchId, body) } });
  } catch (err) {
    return interviewError(err, "Failed to score the answer");
  }
}
