/**
 * Matches search and filters. The state lives in the URL (?q=&remote=1&salary=1&min=70&sort=newest&page=2) so a
 * filtered view survives reloads, back/forward and sharing a link; the API applies the same filters in SQL.
 */
import { SEARCH_MAX } from "@/lib/limits";

export type MatchSort = "score" | "newest";

export interface MatchFilters {
  /** Free text: every word must appear in the title, company, location or skills. */
  q: string;
  remote: boolean;
  salary: boolean;
  /** Lowest fit score to show (0 = any). */
  minScore: number;
  sort: MatchSort;
}

export const DEFAULT_FILTERS: MatchFilters = { q: "", remote: false, salary: false, minScore: 0, sort: "score" };

export const MIN_SCORE_OPTIONS = [0, 50, 60, 70, 80] as const;

/** Most search words used (extra words are ignored). */
export const MAX_SEARCH_TERMS = 6;

type Params = { get(name: string): string | null };

/** Read filters from URL search params; anything invalid falls back to the default. */
export function parseFilters(params: Params): MatchFilters {
  const min = Number(params.get("min"));
  return {
    q: (params.get("q") ?? "").slice(0, SEARCH_MAX),
    remote: params.get("remote") === "1",
    salary: params.get("salary") === "1",
    minScore: (MIN_SCORE_OPTIONS as readonly number[]).includes(min) ? min : 0,
    sort: params.get("sort") === "newest" ? "newest" : "score",
  };
}

/** Build the query string for a page of filtered matches (no leading "?"; empty for the default view). */
export function filtersToQuery(filters: MatchFilters, page = 1): string {
  const p = new URLSearchParams();
  const q = filters.q.trim();
  if (q) p.set("q", q);
  if (filters.remote) p.set("remote", "1");
  if (filters.salary) p.set("salary", "1");
  if (filters.minScore > 0) p.set("min", String(filters.minScore));
  if (filters.sort !== "score") p.set("sort", filters.sort);
  if (page > 1) p.set("page", String(page));
  return p.toString();
}

/** True when any filter differs from the default view. */
export function hasActiveFilters(filters: MatchFilters): boolean {
  return filtersToQuery(filters) !== "";
}

/** Split search text into unique lower-case words (max MAX_SEARCH_TERMS). */
export function searchTerms(q: string): string[] {
  const words = q
    .slice(0, SEARCH_MAX)
    .toLowerCase()
    .split(/\s+/)
    .map((w) => w.replace(/^[^\p{L}\p{N}+#.]+|[^\p{L}\p{N}+#]+$/gu, ""))
    .filter(Boolean);
  return [...new Set(words)].slice(0, MAX_SEARCH_TERMS);
}

/** ILIKE patterns for search words: LIKE wildcards in the input match literally. */
export function searchPatterns(q: string): string[] {
  return searchTerms(q).map((w) => `%${w.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
}
