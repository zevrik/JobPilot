import { CHANGES_FOR_SIGNAL, type LearnSignal } from "@/server/llm/prompts/learn-patterns";
import type { LearnPatternsOutput, ParsedPreferences } from "@/server/llm/schemas";
import { tokenize } from "@/server/ranking/score";

import {
  changeKey,
  conflictOf,
  evidenceFor,
  isAlreadySet,
  sameText,
  strongEnough,
  type DecidedJob,
  type Evidence,
  type PreferenceChange,
} from "./changes";

/** Most suggestions shown at once. */
export const MAX_SUGGESTIONS = 4;
const MAX_INSIGHT_CHARS = 200;
const MAX_ROLE_WORDS = 4;
const MAX_ROLE_CHARS = 40;

/** A suggestion that passed every check, with counts measured by code. */
export interface VerifiedSuggestion {
  signal: string;
  change: PreferenceChange;
  insight: string;
  evidence: Evidence;
}

export interface VerifyContext {
  signals: LearnSignal[];
  jobs: DecidedJob[];
  prefs: ParsedPreferences;
  userSkills: string[];
  /** changeKey of every change the user already applied, rejected or undid. */
  decided: ReadonlySet<string>;
}

function collapse(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** A plain sentence written by code, used when the model's sentence is missing or fails the checks. */
export function templateInsight(change: PreferenceChange): string {
  switch (change.kind) {
    case "avoid_term":
      return `You tend to dismiss jobs that mention ${change.value}.`;
    case "exclude_industry":
      return `You tend to dismiss jobs in ${change.value}.`;
    case "exclude_company":
      return `You keep dismissing jobs at ${change.value}.`;
    case "add_role":
      return `You tend to save ${change.value} roles.`;
    case "add_skill":
      return `You tend to save jobs that list ${change.value}.`;
    case "set_work_mode":
      return change.value === "remote" ? "You tend to dismiss jobs that are not remote." : "You tend to dismiss remote jobs.";
  }
}

/**
 * The model's sentence, if it is short, has no numbers (counts come from code, never from the model), and has no
 * link or markup. Otherwise null.
 */
export function cleanInsight(text: string): string | null {
  const clean = collapse(text);
  if (!clean || clean.length > MAX_INSIGHT_CHARS) return null;
  if (/\d/.test(clean) || /[<>]/.test(clean) || /https?:|www\./i.test(clean)) return null;
  return clean;
}

/**
 * The change the model proposed, checked against its signal: the kind must be allowed for the signal and the value
 * must be the signal's own (a role must contain the signal's title word). Returns the change to use, or null.
 */
export function changeForSignal(signal: LearnSignal, proposed: PreferenceChange): PreferenceChange | null {
  const allowed = CHANGES_FOR_SIGNAL[signal.kind][signal.side] ?? [];
  if (!allowed.includes(proposed.kind)) return null;
  if (proposed.kind === "add_role") {
    const value = collapse(proposed.value);
    const words = tokenize(value);
    if (value.length > MAX_ROLE_CHARS || words.size > MAX_ROLE_WORDS || !words.has(signal.value.toLowerCase())) return null;
    return { kind: "add_role", value };
  }
  if (!sameText(proposed.value, signal.value)) return null;
  return { kind: proposed.kind, value: signal.value };
}

/**
 * Keep only suggestions that code can stand behind: a real signal, an allowed change on the signal's own value, not
 * already set or decided, not contradicting the user's preferences, and supported by counts recomputed with the
 * exact filter rule. Never more than four.
 */
export function verifySuggestions(output: LearnPatternsOutput, ctx: VerifyContext): VerifiedSuggestion[] {
  const signals = new Map(ctx.signals.map((s) => [s.id, s]));
  const seen = new Set<string>();
  const out: VerifiedSuggestion[] = [];
  for (const proposal of output.suggestions) {
    if (out.length >= MAX_SUGGESTIONS) break;
    const signal = signals.get(proposal.signal);
    if (!signal) continue;
    const change = changeForSignal(signal, proposal.change);
    if (!change) continue;
    const key = changeKey(change);
    if (seen.has(key) || ctx.decided.has(key)) continue;
    if (isAlreadySet(ctx.prefs, change) || conflictOf(ctx.prefs, ctx.userSkills, change)) continue;
    const evidence = evidenceFor(ctx.jobs, change);
    if (!strongEnough(change, evidence)) continue;
    seen.add(key);
    out.push({ signal: signal.id, change, insight: cleanInsight(proposal.insight) ?? templateInsight(change), evidence });
  }
  return out;
}

function capitalize(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

/**
 * Suggestions without the model, for when it is unavailable or the daily budget is spent. Only structured signals
 * (company, work mode, skills, title words) are used: whether a posting word is a real preference needs judgment.
 */
export function rulesOutput(signals: LearnSignal[]): LearnPatternsOutput {
  const suggestions = signals
    .filter((s) => s.kind !== "term")
    .flatMap((s) => {
      const kind = CHANGES_FOR_SIGNAL[s.kind][s.side]?.[0];
      if (!kind) return [];
      return [{ signal: s.id, insight: "", change: { kind, value: kind === "add_role" ? capitalize(s.value) : s.value } }];
    });
  return { suggestions };
}
