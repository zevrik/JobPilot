import "server-only";

import { LEARN_MIN_CHOICES } from "@/lib/limits";
import { LlmBudgetError } from "@/server/llm/budget";
import { CHANGES_FOR_SIGNAL, type LearnSignal } from "@/server/llm/prompts/learn-patterns";
import { learnPatterns } from "@/server/llm/tasks";
import { loadRankingInputs } from "@/server/matches/refresh";

import { changeKey, isExclusion, type DecidedJob, type Evidence, type PreferenceChange } from "./changes";
import { findSignals } from "./signals";
import { countChoices, countImpact, listDecisions, loadDecidedJobs } from "./store";
import { rulesOutput, verifySuggestions } from "./verify";

/** Most evidence jobs listed under one suggestion. */
const MAX_EVIDENCE_JOBS = 6;

export class NotEnoughChoicesError extends Error {
  readonly status = 422;
  readonly code = "NOT_ENOUGH_CHOICES";
}

export interface SuggestionJob {
  matchId: number;
  title: string;
  company: string;
  liked: boolean;
}

export interface LearnSuggestion {
  change: PreferenceChange;
  insight: string;
  evidence: { liked: { hits: number; total: number }; passed: { hits: number; total: number } };
  /** Current matches (shown, not dismissed) the change would hide (exclusions) or boost (additions). */
  impact: number;
  /** Decided jobs behind the suggestion: dismissed ones for an exclusion, saved ones for an addition. */
  jobs: SuggestionJob[];
}

export interface LearnAnalysis {
  choices: { liked: number; passed: number };
  /** Patterns code found before any AI step. */
  signalsFound: number;
  suggestions: LearnSuggestion[];
  /** Who picked the suggestions: the AI, rules (the AI was unavailable), or nobody (nothing to pick from). */
  source: "ai" | "rules" | "none";
  /** True when the AI step ran in mock mode. */
  simulated: boolean;
  notice: string | null;
}

/**
 * Whether the user already decided a change made from this signal (applied, turned down or undone): they have given
 * their view on the pattern, so the AI is not shown it again and its picks go to open signals. A role is named by the
 * AI rather than taken from the signal, so title words stay open (a decided role is still dropped when verified).
 */
function alreadyDecided(signal: LearnSignal, decided: ReadonlySet<string>): boolean {
  const kinds = CHANGES_FOR_SIGNAL[signal.kind][signal.side] ?? [];
  return kinds.some((kind) => kind !== "add_role" && decided.has(changeKey({ kind, value: signal.value })));
}

function evidenceJobs(jobs: DecidedJob[], change: PreferenceChange, evidence: Evidence): SuggestionJob[] {
  const ids = new Set((isExclusion(change.kind) ? evidence.passed : evidence.liked).matchIds);
  return jobs
    .filter((j) => ids.has(j.matchId))
    .slice(0, MAX_EVIDENCE_JOBS)
    .map((j) => ({ matchId: j.matchId, title: j.title, company: j.company, liked: j.liked }));
}

/**
 * Find what the user's saves and dismissals have in common and propose preference changes. Code finds and counts the
 * patterns; the AI only chooses which are real preferences and words the sentence; code then checks every pick again.
 * Nothing is changed here: changes happen only when the user applies one.
 */
export async function analyzeChoices(userId: string): Promise<LearnAnalysis> {
  const choices = await countChoices(userId);
  if (choices.liked + choices.passed < LEARN_MIN_CHOICES) {
    throw new NotEnoughChoicesError(
      `Save or dismiss at least ${LEARN_MIN_CHOICES} jobs first (you have ${choices.liked + choices.passed}).`,
    );
  }

  const [jobs, inputs, decisions] = await Promise.all([loadDecidedJobs(userId), loadRankingInputs(userId), listDecisions(userId)]);
  const { preferences: prefs, userSkills } = inputs;
  const decided = new Set(decisions.map((d) => changeKey({ kind: d.kind, value: d.value })));
  const found = findSignals(jobs, prefs, userSkills);
  const signals = found.filter((s) => !alreadyDecided(s, decided));
  const base = { choices, signalsFound: found.length };
  if (signals.length === 0) return { ...base, suggestions: [], source: "none", simulated: false, notice: null };

  let output;
  let source: LearnAnalysis["source"] = "ai";
  let simulated = false;
  let notice: string | null = null;
  try {
    const res = await learnPatterns(
      {
        choices: { liked: jobs.filter((j) => j.liked).length, passed: jobs.filter((j) => !j.liked).length },
        preferences: {
          roles: prefs.roles,
          work_mode: prefs.work_mode,
          must_have_skills: prefs.must_have_skills,
          nice_to_have_skills: prefs.nice_to_have_skills,
          excluded_industries: prefs.excluded_industries,
          excluded_companies: prefs.excluded_companies,
          excluded_terms: prefs.excluded_terms,
        },
        signals,
      },
      userId,
    );
    output = res.data;
    simulated = res.model === "mock";
  } catch (err) {
    console.warn(`[learn] AI step unavailable, using rules: ${err instanceof Error ? err.name : "error"}`);
    output = rulesOutput(signals);
    source = "rules";
    notice =
      err instanceof LlmBudgetError
        ? "Today's AI budget is used up, so these suggestions come from simple rules (words in postings are left out)."
        : "The AI is unavailable right now, so these suggestions come from simple rules (words in postings are left out).";
  }

  const verified = verifySuggestions(output, {
    signals,
    jobs,
    prefs,
    userSkills,
    decided,
  });
  const impact = await countImpact(
    userId,
    verified.map((v) => v.change),
  );

  return {
    ...base,
    source,
    simulated,
    notice,
    suggestions: verified.map((v, i) => ({
      change: v.change,
      insight: v.insight,
      evidence: {
        liked: { hits: v.evidence.liked.hits, total: v.evidence.liked.total },
        passed: { hits: v.evidence.passed.hits, total: v.evidence.passed.total },
      },
      impact: impact[i] ?? 0,
      jobs: evidenceJobs(jobs, v.change, v.evidence),
    })),
  };
}
