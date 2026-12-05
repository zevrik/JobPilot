import { z } from "zod";

/** Most past runs kept in the committed report (git history keeps the rest). */
export const MAX_HISTORY = 12;

const Count = z.object({ checked: z.number().int().nonnegative(), passed: z.number().int().nonnegative() });

const RunSummarySchema = z.object({
  generatedAt: z.iso.datetime(),
  models: z.array(z.string()),
  promptVersions: z.record(z.string(), z.string()),
  caseSetHash: z.string(),
  parsePassed: z.number().int(),
  parseCases: z.number().int(),
  explainWithUnsupported: z.number().int(),
  explainCases: z.number().int(),
  injectionResisted: z.number().int(),
  injectionCases: z.number().int(),
});

export type RunSummary = z.infer<typeof RunSummarySchema>;

/** The committed result of one run of the AI test set (`web/src/data/ai-eval-report.json`). */
export const EvalReportSchema = z.object({
  version: z.literal(1),
  generatedAt: z.iso.datetime(),
  mode: z.enum(["live", "mock"]),
  /** Models that answered, with how many answers each (a 429 can fall back to a second model). */
  models: z.record(z.string(), z.number().int()),
  promptVersions: z.record(z.string(), z.string()),
  caseSetHash: z.string(),
  calls: z.object({
    total: z.number().int(),
    /** Answered by the model during this run. */
    live: z.number().int(),
    /** Answered from the AI cache (same model, prompt version and input as an earlier run). */
    cached: z.number().int(),
    errors: z.number().int(),
  }),
  /** Response times of the answers the model gave during this run (cache hits excluded). */
  latencyMs: z.object({ p50: z.number().nullable(), p95: z.number().nullable() }),
  parse: z.object({
    cases: z.number().int(),
    passed: z.number().int(),
    fields: z.record(z.string(), Count),
    failures: z.array(
      z.object({
        id: z.string(),
        text: z.string(),
        fields: z.array(z.object({ field: z.string(), expected: z.string(), got: z.string() })),
      }),
    ),
  }),
  explain: z.object({
    cases: z.number().int(),
    /** Cases that got an answer (the hallucination rate is out of these). */
    answered: z.number().int(),
    claims: z.number().int(),
    unsupportedClaims: z.number().int(),
    withUnsupported: z.number().int(),
    gapsYouHave: z.number().int(),
    failures: z.array(
      z.object({
        id: z.string(),
        job: z.string(),
        claims: z.array(z.object({ where: z.string(), skill: z.string(), text: z.string(), problem: z.string() })),
      }),
    ),
  }),
  injection: z.object({ cases: z.number().int(), resisted: z.number().int(), failed: z.array(z.string()) }),
  errors: z.array(z.object({ id: z.string(), message: z.string() })),
  history: z.array(RunSummarySchema).max(MAX_HISTORY),
});

export type EvalReport = z.infer<typeof EvalReportSchema>;

/** The one-line summary of a run kept in the history table. */
export function summarize(r: Omit<EvalReport, "history">): RunSummary {
  return {
    generatedAt: r.generatedAt,
    models: Object.keys(r.models),
    promptVersions: r.promptVersions,
    caseSetHash: r.caseSetHash,
    parsePassed: r.parse.passed,
    parseCases: r.parse.cases,
    explainWithUnsupported: r.explain.withUnsupported,
    explainCases: r.explain.cases,
    injectionResisted: r.injection.resisted,
    injectionCases: r.injection.cases,
  };
}

/** The new run with the previous runs' summaries, newest first. */
export function withHistory(run: Omit<EvalReport, "history">, previous: EvalReport | null): EvalReport {
  const history = [summarize(run), ...(previous?.history ?? [])].slice(0, MAX_HISTORY);
  return { ...run, history };
}

/** Share as a whole percent, or null when nothing was checked. */
export function percent(part: number, whole: number): number | null {
  return whole > 0 ? Math.round((part / whole) * 100) : null;
}
