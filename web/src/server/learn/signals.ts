import type { ParsedPreferences } from "@/server/llm/schemas";
import { MAX_LEARN_SIGNALS, MAX_SIGNAL_EXAMPLE_CHARS, type LearnSignal } from "@/server/llm/prompts/learn-patterns";
import { filterTermPatternSource, normalizeFilterTerm, tokenize } from "@/server/ranking/score";

import {
  LEARN_RULES,
  allowedInOtherGroup,
  conflictOf,
  evidenceFor,
  isAlreadySet,
  type DecidedJob,
  type Evidence,
  type PreferenceChange,
} from "./changes";

/** Words that say nothing about a job: grammar, and language every posting uses. */
const STOPWORDS = new Set(
  (
    "a about above across after again against all also am an and any are as at be because been before being below " +
    "between both but by can could did do does doing down during each either etc every few for from further had has " +
    "have having he her here hers him his how i if in into is it its itself just may me might more most must my no " +
    "nor not now of off on once only or other our ours out over own per same she should so some such than that the " +
    "their theirs them then there these they this those through to too under until up upon us very via was we were " +
    "what when where which while who whom why will with within without would you your yours yourself " +
    "able ability additional applicants apply applying based best build building candidate candidates " +
    "company culture day days deliver drive equal employer employment environment excellent experience " +
    "experienced field get great help high highly ideal including join key know knowledge large like looking make " +
    "member members mission new offer one opportunity part people plus position preferred product products " +
    "provide qualifications related required requirements responsibilities role roles skills strong success " +
    "support team teams time two use using value values want way well work working world year years"
  ).split(" "),
);

/** Title words that describe level, not the kind of role. */
const LEVEL_WORDS = new Set(
  "senior sr sr. junior jr jr. lead staff principal associate intern internship entry mid level head chief i ii iii iv".split(" "),
);

/** Candidate terms kept for the exact recount, strongest first. */
const MAX_TERM_CANDIDATES = 30;
const CAPS = { work_mode: 2, term: 12, skill: 4, company: 4, title_word: 6 } as const;
const EXAMPLE_RADIUS = 60;

const WORD_SPLIT = /[^a-z0-9-]+/;

function trimHyphens(word: string): string {
  let start = 0;
  let end = word.length;
  while (start < end && word[start] === "-") start++;
  while (end > start && word[end - 1] === "-") end--;
  return word.slice(start, end);
}

function words(text: string): string[] {
  return text
    .toLowerCase()
    .split(WORD_SPLIT)
    .map(trimHyphens)
    .filter((w) => w.length >= 3 && w.length <= 30 && /[a-z]/.test(w));
}

/** Distinct words and two-word phrases of a job's title and description, minus stopwords. */
export function termsOf(job: Pick<DecidedJob, "title" | "description">): Set<string> {
  const out = new Set<string>();
  const list = words(`${job.title}\n${job.description}`);
  for (let i = 0; i < list.length; i++) {
    const w = list[i];
    if (STOPWORDS.has(w)) continue;
    out.add(w);
    const next = list[i + 1];
    if (next && !STOPWORDS.has(next)) out.add(`${w} ${next}`);
  }
  return out;
}

/** About 120 characters of the description around the first mention of the term, or null. */
export function exampleFor(description: string, term: string): string | null {
  const match = new RegExp(filterTermPatternSource(normalizeFilterTerm(term))).exec(description.toLowerCase());
  if (!match) return null;
  const start = Math.max(0, match.index - EXAMPLE_RADIUS);
  const end = Math.min(description.length, match.index + match[0].length + EXAMPLE_RADIUS);
  const text = description.slice(start, end).replace(/\s+/g, " ").trim();
  const clipped = `${start > 0 ? "…" : ""}${text}${end < description.length ? "…" : ""}`;
  return clipped.slice(0, MAX_SIGNAL_EXAMPLE_CHARS);
}

interface Candidate {
  kind: LearnSignal["kind"];
  side: LearnSignal["side"];
  value: string;
  evidence: Evidence;
  example: string | null;
}

type Side = LearnSignal["side"];

/** Everything the per-kind finders share. */
interface Context {
  jobs: DecidedJob[];
  liked: DecidedJob[];
  passed: DecidedJob[];
  prefs: ParsedPreferences;
  userSkills: string[];
}

function share(hits: number, total: number): number {
  return total > 0 ? hits / total : 0;
}

function contrast(c: Candidate): number {
  const likedShare = share(c.evidence.liked.hits, c.evidence.liked.total);
  const passedShare = share(c.evidence.passed.hits, c.evidence.passed.total);
  return c.side === "passed" ? passedShare - likedShare : likedShare - passedShare;
}

/** The pattern rule on raw counts: common in one group, (almost) absent from the other. */
function separates(likedHits: number, passedHits: number, likedTotal: number, passedTotal: number, side: Side): boolean {
  const [hits, total, otherHits, otherTotal, minShare] =
    side === "passed"
      ? [passedHits, passedTotal, likedHits, likedTotal, LEARN_RULES.minPassedShare]
      : [likedHits, likedTotal, passedHits, passedTotal, LEARN_RULES.minLikedShare];
  return hits >= LEARN_RULES.minHits && share(hits, total) >= minShare && otherHits <= allowedInOtherGroup(otherTotal);
}

function strongForSide(e: Evidence, side: Side): boolean {
  return separates(e.liked.hits, e.passed.hits, e.liked.total, e.passed.total, side);
}

function usable(ctx: Context, change: PreferenceChange): boolean {
  return !isAlreadySet(ctx.prefs, change) && !conflictOf(ctx.prefs, ctx.userSkills, change);
}

function byContrast(list: Candidate[], cap: number): Candidate[] {
  return [...list].sort((a, b) => contrast(b) - contrast(a) || a.value.localeCompare(b.value)).slice(0, cap);
}

function findWorkModes(ctx: Context): Candidate[] {
  if (ctx.prefs.work_mode !== "any") return [];
  const out: Candidate[] = [];
  for (const value of ["remote", "onsite"] as const) {
    const evidence = evidenceFor(ctx.jobs, { kind: "set_work_mode", value });
    if (strongForSide(evidence, "passed")) out.push({ kind: "work_mode", side: "passed", value, evidence, example: null });
  }
  return out;
}

function findCompanies(ctx: Context): Candidate[] {
  const names = new Map<string, string>();
  for (const job of ctx.passed) {
    const key = normalizeFilterTerm(job.company);
    if (key && !names.has(key)) names.set(key, job.company.trim());
  }
  const out: Candidate[] = [];
  for (const value of names.values()) {
    const change: PreferenceChange = { kind: "exclude_company", value };
    if (!usable(ctx, change)) continue;
    const evidence = evidenceFor(ctx.jobs, change);
    if (evidence.passed.hits >= LEARN_RULES.minHits && evidence.liked.hits === 0) {
      out.push({ kind: "company", side: "passed", value, evidence, example: null });
    }
  }
  return out;
}

function documentFrequency(jobs: DecidedJob[]): Map<string, number> {
  const df = new Map<string, number>();
  for (const job of jobs) for (const t of termsOf(job)) df.set(t, (df.get(t) ?? 0) + 1);
  return df;
}

/** Fast pass on word counts: the terms most likely to separate the groups, before the exact recount. */
function roughTerms(ctx: Context): string[] {
  const likedDf = documentFrequency(ctx.liked);
  const passedDf = documentFrequency(ctx.passed);
  const likedTotal = Math.max(ctx.liked.length, 1);
  return [...passedDf.entries()]
    .filter(([t, n]) => separates(likedDf.get(t) ?? 0, n, ctx.liked.length, ctx.passed.length, "passed"))
    .map(([t, n]) => ({ t, score: n / ctx.passed.length - (likedDf.get(t) ?? 0) / likedTotal }))
    .sort((a, b) => b.score - a.score || a.t.localeCompare(b.t))
    .slice(0, MAX_TERM_CANDIDATES)
    .map(({ t }) => t);
}

/** A term recounted with the word-to-avoid rule; null unless it still separates the groups across companies. */
function exactTerm(ctx: Context, term: string): Candidate | null {
  const change: PreferenceChange = { kind: "avoid_term", value: term };
  if (!usable(ctx, change) || isAlreadySet(ctx.prefs, { kind: "exclude_industry", value: term })) return null;
  const evidence = evidenceFor(ctx.jobs, change, ctx.jobs.length);
  if (!strongForSide(evidence, "passed")) return null;
  const hitIds = new Set(evidence.passed.matchIds);
  const hitJobs = ctx.passed.filter((j) => hitIds.has(j.matchId));
  // One company's boilerplate is not a pattern.
  if (new Set(hitJobs.map((j) => normalizeFilterTerm(j.company))).size < 2) return null;
  const example = hitJobs.map((j) => exampleFor(j.description, term)).find((e) => e !== null) ?? null;
  return { kind: "term", side: "passed", value: term, evidence, example };
}

function sameJobs(a: Evidence, b: Evidence): boolean {
  return a.liked.hits === b.liked.hits && a.passed.matchIds.join() === b.passed.matchIds.join();
}

function findTerms(ctx: Context): Candidate[] {
  const exact = roughTerms(ctx)
    .map((t) => exactTerm(ctx, t))
    .filter((c): c is Candidate => c !== null);
  // A phrase that matches exactly the jobs one of its words matches adds nothing: keep the word.
  return exact.filter((c) => {
    if (!c.value.includes(" ")) return true;
    const parts = new Set(c.value.split(" "));
    return !exact.some((o) => parts.has(o.value) && sameJobs(o.evidence, c.evidence));
  });
}

function findSkills(ctx: Context, side: Side, takenTerms: Set<string>): Candidate[] {
  const group = side === "passed" ? ctx.passed : ctx.liked;
  const own = new Set(
    [...ctx.prefs.must_have_skills, ...ctx.prefs.nice_to_have_skills, ...ctx.userSkills].map(normalizeFilterTerm),
  );
  const seen = new Map<string, { skill: string; jobs: number }>();
  for (const job of group) {
    for (const key of new Set(job.skills.map((s) => normalizeFilterTerm(s)).filter(Boolean))) {
      const entry = seen.get(key);
      if (entry) entry.jobs++;
      else seen.set(key, { skill: job.skills.find((s) => normalizeFilterTerm(s) === key)!.trim(), jobs: 1 });
    }
  }
  const out: Candidate[] = [];
  for (const [key, { skill, jobs }] of seen) {
    // Listed on too few jobs of the group to be a pattern; skip the exact (description) recount.
    if (jobs < LEARN_RULES.minHits) continue;
    if (takenTerms.has(key) || (side === "liked" && own.has(key))) continue;
    const change: PreferenceChange = side === "passed" ? { kind: "avoid_term", value: key } : { kind: "add_skill", value: skill };
    if (!usable(ctx, change)) continue;
    const evidence = evidenceFor(ctx.jobs, change);
    if (strongForSide(evidence, side)) out.push({ kind: "skill", side, value: change.value, evidence, example: null });
  }
  return out;
}

function findTitleWords(ctx: Context): Candidate[] {
  const roleWords = new Set(ctx.prefs.roles.flatMap((r) => [...tokenize(r)]));
  const seen = new Set<string>();
  for (const job of ctx.liked) for (const w of tokenize(job.title)) seen.add(w);
  const out: Candidate[] = [];
  for (const w of seen) {
    if (w.length < 3 || !/[a-z]/.test(w) || STOPWORDS.has(w) || LEVEL_WORDS.has(w) || roleWords.has(w)) continue;
    const change: PreferenceChange = { kind: "add_role", value: w };
    if (!usable(ctx, change)) continue;
    const evidence = evidenceFor(ctx.jobs, change);
    if (strongForSide(evidence, "liked")) out.push({ kind: "title_word", side: "liked", value: w, evidence, example: null });
  }
  return out;
}

/**
 * Compare saved (and applied) jobs with dismissed ones and return the features that clearly separate them, with
 * counts measured by the same rule the matching filter would use. Code finds and counts; the model only picks.
 */
export function findSignals(jobs: DecidedJob[], prefs: ParsedPreferences, userSkills: string[]): LearnSignal[] {
  const ctx: Context = { jobs, liked: jobs.filter((j) => j.liked), passed: jobs.filter((j) => !j.liked), prefs, userSkills };
  const passedOk = ctx.passed.length >= LEARN_RULES.minGroupJobs;
  const likedOk = ctx.liked.length >= LEARN_RULES.minGroupJobs;

  const terms = passedOk ? findTerms(ctx) : [];
  const termValues = new Set(terms.map((t) => t.value));
  const ordered = [
    ...(passedOk ? byContrast(findWorkModes(ctx), CAPS.work_mode) : []),
    ...(passedOk ? byContrast(findCompanies(ctx), CAPS.company) : []),
    ...byContrast(terms, CAPS.term),
    ...(passedOk ? byContrast(findSkills(ctx, "passed", termValues), CAPS.skill) : []),
    ...(likedOk ? byContrast(findTitleWords(ctx), CAPS.title_word) : []),
    ...(likedOk ? byContrast(findSkills(ctx, "liked", termValues), CAPS.skill) : []),
  ].slice(0, MAX_LEARN_SIGNALS);

  return ordered.map((c, i) => ({
    id: `s${i + 1}`,
    kind: c.kind,
    side: c.side,
    value: c.value,
    liked: c.evidence.liked.hits,
    passed: c.evidence.passed.hits,
    example: c.example,
  }));
}
