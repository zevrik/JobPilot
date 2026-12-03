import { createHash } from "node:crypto";

/** Recursively sort object keys so cache keys are invariant to property order. */
export function canonicalizeJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalizeJson(item)).join(",")}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const serialized = entries
    .map(([k, v]) => `${JSON.stringify(k)}:${canonicalizeJson(v)}`)
    .join(",");
  return `{${serialized}}`;
}

/** Build deterministic SHA-256 cache key: sha256(task|promptVersion|model|canonicalJson(input)). */
export function buildCacheKey(params: {
  task: string;
  promptVersion: string;
  model: string;
  input: unknown;
}): string {
  const payload = [
    params.task,
    params.promptVersion,
    params.model,
    canonicalizeJson(params.input),
  ].join("|");
  return createHash("sha256").update(payload, "utf8").digest("hex");
}
