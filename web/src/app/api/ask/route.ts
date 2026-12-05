import { z } from "zod";

import type { AskEvent } from "@/lib/api-types";
import { QUESTION_MAX, QUESTION_MIN } from "@/lib/limits";
import { AgentError, runAgent } from "@/server/agent/run";
import { countMatches } from "@/server/agent/tools";
import { handleApiError, jsonError, parseBody } from "@/server/api-response";
import { requireUser } from "@/server/auth";

// Several model calls in a row (each up to 20 s on a bad day); the run itself answers by ~30 s.
export const maxDuration = 60;

const AskBodySchema = z.object({
  question: z
    .string()
    .trim()
    .min(QUESTION_MIN, `question must be at least ${QUESTION_MIN} characters`)
    .max(QUESTION_MAX, `question must be at most ${QUESTION_MAX} characters`),
});

/**
 * Ask JobPilot: answer one question about the signed-in user's matches with an agent that calls tools step by step.
 * The response is NDJSON (one AskEvent per line): a "step" after each tool call, then "done" with the grounded
 * answer, or "error". Problems found before the run starts (auth, input, no matches) are normal JSON errors.
 */
export async function POST(request: Request): Promise<Response> {
  let userId: string;
  let question: string;
  try {
    const user = await requireUser(request);
    ({ question } = await parseBody(request, AskBodySchema));
    if ((await countMatches(user.id)) === 0) {
      return jsonError("NO_MATCHES", "You have no matches yet. Set your preferences and refresh your matches first.", 422);
    }
    userId = user.id;
  } catch (err) {
    return handleApiError(err, "Failed to start Ask JobPilot");
  }

  const encoder = new TextEncoder();
  // Stop between steps (and spend no more AI budget) once the client goes away.
  const abort = new AbortController();
  request.signal.addEventListener("abort", () => abort.abort(), { once: true });
  let open = true;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: AskEvent) => {
        if (!open) return;
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        } catch {
          open = false;
        }
      };
      try {
        const run = await runAgent({
          userId,
          question,
          today: new Date().toISOString().slice(0, 10),
          onStep: (step) => send({ type: "step", step }),
          signal: abort.signal,
        });
        send({ type: "done", run });
      } catch (err) {
        if (err instanceof AgentError) {
          send({ type: "error", code: err.code, message: err.message });
        } else {
          console.error(`[ask] run failed: ${err instanceof Error ? err.message.slice(0, 160) : "unknown error"}`);
          send({ type: "error", code: "INTERNAL_ERROR", message: "Something went wrong while answering. Try again." });
        }
      } finally {
        if (open) {
          open = false;
          controller.close();
        }
      }
    },
    cancel() {
      open = false;
      abort.abort();
    },
  });

  return new Response(stream, {
    headers: {
      "content-type": "application/x-ndjson; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
