import { z } from "zod";

import type { DecodedSignal, DecodedSummary, JobDecoding, SalaryEstimate, SalaryRange } from "@/lib/api-types";

import { DECODER } from "./config";

/**
 * SQL for the list view: the decoder's signal kinds and salary fields for job `j`, or NULL when it has not been decoded.
 * A scalar subquery, so callers' GROUP BY clauses stay as they are.
 */
export const DECODED_SUMMARY_SQL = `
    (
      SELECT json_build_object(
        'kinds', COALESCE((SELECT json_agg(s->>'kind') FROM jsonb_array_elements(jd.result->'signals') s), '[]'::json),
        'salary_min', jd.salary_min, 'salary_max', jd.salary_max,
        'salary_currency', jd.salary_currency, 'salary_period', jd.salary_period,
        'estimate_low', jd.estimate_low, 'estimate_high', jd.estimate_high,
        'estimate_currency', jd.estimate_currency, 'estimate_n', jd.estimate_n
      )
      FROM job_decodings jd WHERE jd.job_id = j.id
    ) AS decoded`;

/** SQL for the job detail: the whole decoding for job `j`, or NULL. */
export const DECODING_DETAIL_SQL = `
    (
      SELECT json_build_object(
        'result', jd.result, 'model', jd.model, 'decoded_at', jd.decoded_at,
        'estimate_low', jd.estimate_low, 'estimate_high', jd.estimate_high,
        'estimate_currency', jd.estimate_currency, 'estimate_n', jd.estimate_n, 'estimate_basis', jd.estimate_basis
      )
      FROM job_decodings jd WHERE jd.job_id = j.id
    ) AS decoding`;

const SIGNALS = new Map<string, DecodedSignal>(DECODER.signals.map((s) => [s.kind, { kind: s.kind, label: s.label, tone: s.tone }]));

const num = z.coerce.number();
const Period = z.enum(["year", "month", "hour"]);

export const DecodedSummaryRowSchema = z
  .object({
    kinds: z.array(z.string()),
    salary_min: num.nullable(),
    salary_max: num.nullable(),
    salary_currency: z.string().nullable(),
    salary_period: Period.nullable(),
    estimate_low: num.nullable(),
    estimate_high: num.nullable(),
    estimate_currency: z.string().nullable(),
    estimate_n: num.nullable(),
  })
  .nullable();

const EstimateFields = {
  estimate_low: num.nullable(),
  estimate_high: num.nullable(),
  estimate_currency: z.string().nullable(),
  estimate_n: num.nullable(),
};

const Line = z.object({ item: z.string(), quote: z.string() });

export const DecodingDetailRowSchema = z
  .object({
    result: z.object({
      mustHave: z.array(Line),
      niceToHave: z.array(Line),
      signals: z.array(z.object({ kind: z.string(), quote: z.string() })),
      salary: z
        .object({ min: num, max: num.nullable(), currency: z.string(), period: Period, quote: z.string() })
        .nullable(),
      dropped: num,
    }),
    model: z.string(),
    decoded_at: z.coerce.date(),
    ...EstimateFields,
    estimate_basis: z.string().nullable(),
  })
  .nullable();

type EstimateRow = { estimate_low: number | null; estimate_high: number | null; estimate_currency: string | null; estimate_n: number | null };

function toEstimate(r: EstimateRow): SalaryEstimate | null {
  if (r.estimate_low === null || r.estimate_high === null || !r.estimate_currency || r.estimate_n === null) return null;
  return { low: r.estimate_low, high: r.estimate_high, currency: r.estimate_currency, n: r.estimate_n };
}

/** Signal kinds in the order of shared/decoder.json; unknown kinds (from an older version) are left out. */
function knownSignals<T extends { kind: string }>(items: T[]): (T & DecodedSignal)[] {
  return items
    .filter((s) => SIGNALS.has(s.kind))
    .map((s) => ({ ...s, ...SIGNALS.get(s.kind)! }))
    .sort((a, b) => DECODER.signals.findIndex((s) => s.kind === a.kind) - DECODER.signals.findIndex((s) => s.kind === b.kind));
}

export function toDecodedSummary(raw: unknown): DecodedSummary | null {
  const parsed = DecodedSummaryRowSchema.safeParse(raw);
  if (!parsed.success || parsed.data === null) return null;
  const r = parsed.data;
  const statedSalary: SalaryRange | null =
    r.salary_min !== null && r.salary_currency && r.salary_period
      ? { min: r.salary_min, max: r.salary_max, currency: r.salary_currency, period: r.salary_period }
      : null;
  return {
    signals: knownSignals(r.kinds.map((kind) => ({ kind }))),
    statedSalary,
    estimate: statedSalary ? null : toEstimate(r),
  };
}

export function toJobDecoding(raw: unknown): JobDecoding | null {
  const parsed = DecodingDetailRowSchema.safeParse(raw);
  if (!parsed.success || parsed.data === null) return null;
  const { result, ...r } = parsed.data;
  const estimate = result.salary ? null : toEstimate(r);
  return {
    mustHave: result.mustHave,
    niceToHave: result.niceToHave,
    signals: knownSignals(result.signals),
    statedSalary: result.salary,
    estimate: estimate && r.estimate_basis ? { ...estimate, basis: r.estimate_basis } : null,
    dropped: result.dropped,
    model: r.model,
    decodedAt: r.decoded_at.toISOString(),
  };
}
