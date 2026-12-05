import { EMBEDDING, MEANING_COSINE_HIGH, MEANING_COSINE_LOW } from "./config";

/** Unit length (Gemini does not normalize vectors cut below the model's full size). */
export function normalizeVector(values: readonly number[]): number[] {
  const norm = Math.hypot(...values);
  if (!Number.isFinite(norm) || norm === 0) throw new Error("Cannot normalize a zero vector.");
  return values.map((v) => v / norm);
}

/** Cosine similarity of two unit vectors. */
export function cosine(a: readonly number[], b: readonly number[]): number {
  if (a.length !== b.length) throw new Error("Vectors differ in size.");
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
}

/** The 0-100 meaning score for a cosine similarity, to two decimals. */
export function meaningScore(cos: number): number {
  const scaled = ((cos - MEANING_COSINE_LOW) / (MEANING_COSINE_HIGH - MEANING_COSINE_LOW)) * 100;
  return Math.round(Math.min(100, Math.max(0, scaled)) * 100) / 100;
}

/** pgvector text form. */
export function vectorLiteral(values: readonly number[]): string {
  return `[${values.map((v) => Number(v.toPrecision(7))).join(",")}]`;
}

function fnv1a(value: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash;
}

/**
 * Deterministic stand-in for LLM_MODE=mock and tests: each word adds +1 or -1 to one of the dimensions (feature
 * hashing), so texts sharing words are similar and nothing else is. It knows no meaning (FastAPI is not near Python).
 */
export function mockEmbedding(text: string, dimensions: number = EMBEDDING.dimensions): number[] {
  const vector = new Array<number>(dimensions).fill(0);
  for (const word of text.toLowerCase().match(/[a-z0-9+#]+/g) ?? []) {
    const h = fnv1a(word);
    vector[h % dimensions] += (h >>> 31) & 1 ? 1 : -1;
  }
  if (!vector.some((v) => v !== 0)) vector[0] = 1;
  return normalizeVector(vector);
}
