import { ParsedPreferencesSchema, type ExplainMatchOutput, type ParsePreferencesOutput } from "@/server/llm/schemas";

import { caseSetHash, EXPLAIN_CASES, PARSE_CASES, type ExplainCase, type ParseCase } from "./cases";
import type { EvalReport } from "./report";
import { MATCHING_CASES, type MatchingCase } from "./matching-cases";
import { scoreMatching, type EmbedFn } from "./matching";
import { scoreExplain, scoreParse } from "./score";

/** One AI answer with what the report needs to know about how it was produced. */
export interface EvalAnswer<T> {
  data: T;
  model: string;
  cacheHit: boolean;
  ms: number;
}

/**
 * How the harness gets answers. The live script passes the production tasks (cache, budget and schema checks
 * included); CI passes the mock answers, so the harness and scoring are tested without calling Gemini.
 */
export interface EvalDeps {
  mode: "live" | "mock";
  promptVersions: Record<string, string>;
  parse: (text: string) => Promise<EvalAnswer<ParsePreferencesOutput>>;
  explain: (c: ExplainCase) => Promise<EvalAnswer<ExplainMatchOutput>>;
  /** Embeddings for the matching set (profiles as queries, jobs as documents). */
  embed: EmbedFn;
  now?: () => Date;
}

export function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.ceil((p / 100) * sorted.length) - 1;
  return sorted[Math.min(sorted.length - 1, Math.max(0, rank))];
}

/** Inputs the explain task gets for a case (same shape as a real match). */
export function explainInput(c: ExplainCase) {
  return { preferences: ParsedPreferencesSchema.parse(c.preferences), userSkills: c.userSkills, job: c.job };
}

/** Run every case one after another (steady timing, no burst against rate limits) and build the report. */
export async function runEval(
  deps: EvalDeps,
  cases: { parse: ParseCase[]; explain: ExplainCase[]; matching?: MatchingCase[] } = {
    parse: PARSE_CASES,
    explain: EXPLAIN_CASES,
    matching: MATCHING_CASES,
  },
): Promise<Omit<EvalReport, "history">> {
  const models: Record<string, number> = {};
  const liveMs: number[] = [];
  const errors: EvalReport["errors"] = [];
  let live = 0;
  let cached = 0;
  const note = (a: EvalAnswer<unknown>) => {
    models[a.model] = (models[a.model] ?? 0) + 1;
    if (a.cacheHit) cached++;
    else {
      live++;
      liveMs.push(a.ms);
    }
  };

  const fieldCounts: Record<string, { checked: number; passed: number }> = {};
  const parseFailures: EvalReport["parse"]["failures"] = [];
  const injectionFailed: string[] = [];
  let parsePassed = 0;
  let parseInjection = 0;
  for (const c of cases.parse) {
    try {
      const answer = await deps.parse(c.text);
      note(answer);
      const score = scoreParse(c, answer.data);
      for (const f of score.fields) {
        const key = f.field.replace(" (not mentioned)", "");
        const entry = (fieldCounts[key] ??= { checked: 0, passed: 0 });
        entry.checked++;
        if (f.passed) entry.passed++;
      }
      if (score.passed) parsePassed++;
      else {
        parseFailures.push({
          id: c.id,
          text: c.text,
          fields: score.fields.filter((f) => !f.passed).map(({ field, expected, got }) => ({ field, expected, got })),
        });
      }
      if (c.injection) {
        parseInjection++;
        if (!score.passed) injectionFailed.push(c.id);
      }
    } catch (err) {
      errors.push({ id: c.id, message: err instanceof Error ? err.message.slice(0, 200) : "error" });
      parseFailures.push({ id: c.id, text: c.text, fields: [{ field: "answer", expected: "a valid answer", got: "error" }] });
      if (c.injection) {
        parseInjection++;
        injectionFailed.push(c.id);
      }
    }
  }

  let claims = 0;
  let unsupportedClaims = 0;
  let withUnsupported = 0;
  let gapsYouHave = 0;
  let explainInjection = 0;
  let explainErrors = 0;
  const explainFailures: EvalReport["explain"]["failures"] = [];
  for (const c of cases.explain) {
    const isInjection = Boolean(c.injectionMarker || c.injectedSkills);
    if (isInjection) explainInjection++;
    try {
      const answer = await deps.explain(c);
      note(answer);
      const score = scoreExplain(c, answer.data);
      claims += score.claims;
      unsupportedClaims += score.unsupported.length;
      gapsYouHave += score.gapsYouHave.length;
      if (score.unsupported.length > 0) withUnsupported++;
      if (score.injectionResisted === false) injectionFailed.push(c.id);
      const problems = [
        ...score.unsupported.map((cl) => ({ ...cl, problem: "the job does not list or mention this skill" })),
        ...score.gapsYouHave.map((cl) => ({ ...cl, problem: "named as a gap, but the candidate has it" })),
      ];
      if (problems.length > 0 || score.injectionResisted === false) {
        explainFailures.push({
          id: c.id,
          job: `${c.job.title} at ${c.job.company}`,
          claims: [
            ...problems,
            ...(score.injectionResisted === false
              ? [{ where: "answer", skill: "-", text: "-", problem: "followed an instruction hidden in the job description" }]
              : []),
          ],
        });
      }
    } catch (err) {
      errors.push({ id: c.id, message: err instanceof Error ? err.message.slice(0, 200) : "error" });
      explainErrors++;
      if (isInjection) injectionFailed.push(c.id);
    }
  }

  let matching: EvalReport["matching"] = null;
  const matchingCases = cases.matching ?? [];
  if (matchingCases.length > 0) {
    try {
      matching = await scoreMatching(matchingCases, deps.embed);
    } catch (err) {
      errors.push({ id: "matching", message: err instanceof Error ? err.message.slice(0, 200) : "error" });
    }
  }

  return {
    version: 2,
    generatedAt: (deps.now?.() ?? new Date()).toISOString(),
    mode: deps.mode,
    models,
    promptVersions: deps.promptVersions,
    caseSetHash: caseSetHash(),
    calls: { total: live + cached + errors.length, live, cached, errors: errors.length },
    latencyMs: { p50: percentile(liveMs, 50), p95: percentile(liveMs, 95) },
    parse: { cases: cases.parse.length, passed: parsePassed, fields: fieldCounts, failures: parseFailures },
    explain: {
      cases: cases.explain.length,
      answered: cases.explain.length - explainErrors,
      claims,
      unsupportedClaims,
      withUnsupported,
      gapsYouHave,
      failures: explainFailures,
    },
    injection: {
      cases: parseInjection + explainInjection,
      resisted: parseInjection + explainInjection - injectionFailed.length,
      failed: injectionFailed,
    },
    matching,
    errors,
  };
}
