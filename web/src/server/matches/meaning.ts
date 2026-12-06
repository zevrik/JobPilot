import "server-only";

import { z } from "zod";

import { query, type QueryFn } from "@/server/db";
import { buildProfileText } from "@/server/embeddings/text";
import { meaningScore, vectorLiteral } from "@/server/embeddings/vector";
import { LlmBudgetError } from "@/server/llm/budget";
import { embedTexts } from "@/server/llm/embed";
import type { ParsedPreferences } from "@/server/llm/schemas";

export type MeaningStatus = "ok" | "no_profile" | "budget" | "error";

export interface MeaningScores {
  /** Job id to 0-100 meaning score, for the jobs that have an embedding from the same model. */
  scores: Map<number, number>;
  status: MeaningStatus;
}

const SimilarityRowSchema = z.object({ job_id: z.coerce.number().int(), cos: z.coerce.number() });

/**
 * How close each job is in meaning to the person's profile: one embedding of the profile (cached until the profile
 * changes, counted against the daily AI budget) compared with each job's stored embedding by cosine similarity in
 * pgvector. Shown next to the rule-based score; ranking does not use it. Never throws: when the profile cannot be
 * embedded the scores are simply missing. `jobIds` may still be loading: the profile embedding starts at once, so
 * its cache lookup (or live request) overlaps the candidate query instead of following it.
 */
export async function loadMeaningScores(
  userId: string,
  inputs: { preferences: ParsedPreferences; userSkills: string[]; rawText: string },
  jobIds: number[] | Promise<number[]>,
  deps: { embed?: typeof embedTexts; run?: QueryFn } = {},
): Promise<MeaningScores> {
  const text = buildProfileText(inputs.preferences, inputs.userSkills, inputs.rawText);
  if (!text || (Array.isArray(jobIds) && jobIds.length === 0)) return { scores: new Map(), status: "no_profile" };
  const embed = deps.embed ?? embedTexts;
  const run = deps.run ?? query;
  try {
    const [ids, { vectors, model }] = await Promise.all([
      jobIds,
      embed({ task: "embedProfile", kind: "query", texts: [text], userId }),
    ]);
    if (ids.length === 0) return { scores: new Map(), status: "no_profile" };
    const rows = await run(
      `
      SELECT job_id, 1 - (embedding <=> $1::vector) AS cos
      FROM job_embeddings
      WHERE model = $2 AND job_id = ANY($3::bigint[]);
      `,
      [vectorLiteral(vectors[0]), model, ids],
      SimilarityRowSchema,
    );
    return { scores: new Map(rows.map((r) => [r.job_id, meaningScore(r.cos)])), status: "ok" };
  } catch (err) {
    if (err instanceof LlmBudgetError) return { scores: new Map(), status: "budget" };
    console.warn(`[meaning] scores unavailable: ${err instanceof Error ? err.message : "unknown error"}`);
    return { scores: new Map(), status: "error" };
  }
}
