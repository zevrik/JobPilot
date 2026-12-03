import type { PipelineRun } from "@/lib/api-types";

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

export interface RunStats {
  fetched: number;
  unique: number;
  duplicates: number;
  flagged: number;
  durationS: number;
  flagsByType: Record<string, number>;
  failedCompanies: number;
}

/** Read the loosely typed pipeline_runs.stats JSON written by the Python pipeline. */
export function runStats(run: PipelineRun): RunStats {
  const s = run.stats;
  const flags = (s.flags_by_type && typeof s.flags_by_type === "object" ? s.flags_by_type : {}) as Record<string, unknown>;
  const flagsByType = Object.fromEntries(Object.entries(flags).map(([k, v]) => [k, num(v)]));
  const started = Date.parse(run.startedAt);
  const finished = run.finishedAt ? Date.parse(run.finishedAt) : NaN;
  return {
    fetched: num(s.fetched),
    unique: num(s.unique),
    duplicates: num(s.exact_duplicates) + num(s.near_duplicates),
    flagged: Object.values(flagsByType).reduce((a, b) => a + b, 0),
    durationS: num(s.duration_s) || (Number.isFinite(finished) ? Math.max(0, (finished - started) / 1000) : 0),
    flagsByType,
    failedCompanies: Array.isArray(s.failed_companies) ? s.failed_companies.length : 0,
  };
}

export function formatDuration(seconds: number): string {
  if (seconds < 60) return `${seconds.toFixed(seconds < 10 ? 1 : 0)}s`;
  const m = Math.floor(seconds / 60);
  return `${m}m ${Math.round(seconds % 60)}s`;
}

/** A "nice" axis maximum (1, 2, 2.5 or 5 × 10^n) at or above the value. */
export function niceMax(value: number): number {
  if (value <= 0) return 1;
  const pow = 10 ** Math.floor(Math.log10(value));
  for (const step of [1, 2, 2.5, 5, 10]) {
    if (step * pow >= value) return step * pow;
  }
  return 10 * pow;
}
