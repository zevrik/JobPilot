import type { LearnChange, LearnChangeKind, LearnDecision, LearnEvidenceCounts, ParsedPreferences } from "@/lib/api-types";

const LIST_FIELD: Record<Exclude<LearnChangeKind, "set_work_mode">, keyof ParsedPreferences> = {
  avoid_term: "excluded_terms",
  exclude_industry: "excluded_industries",
  exclude_company: "excluded_companies",
  add_role: "roles",
  add_skill: "nice_to_have_skills",
};

/** Additions give jobs points; every other change hides jobs. */
export function isExclusionKind(kind: LearnChangeKind): boolean {
  return kind !== "add_role" && kind !== "add_skill";
}

const norm = (v: string) => v.trim().toLowerCase().replace(/\s+/g, " ");

/** Whether the preferences already contain the change (for example after a manual edit). */
export function isChangeSet(prefs: ParsedPreferences | undefined, change: LearnChange): boolean {
  if (!prefs) return false;
  if (change.kind === "set_work_mode") return prefs.work_mode === change.value;
  const list = prefs[LIST_FIELD[change.kind]];
  return Array.isArray(list) && list.some((v) => typeof v === "string" && norm(v) === norm(change.value));
}

/** What the change does, in the words of the preferences editor. */
export function changeLabel(change: LearnChange): string {
  switch (change.kind) {
    case "avoid_term":
      return `Add “${change.value}” to words to avoid`;
    case "exclude_industry":
      return `Exclude the ${change.value} industry`;
    case "exclude_company":
      return `Exclude ${change.value}`;
    case "add_role":
      return `Add the role “${change.value}”`;
    case "add_skill":
      return `Add ${change.value} as a nice-to-have skill`;
    case "set_work_mode":
      return change.value === "remote" ? "Show remote jobs only" : "Show on-site and hybrid jobs only";
  }
}

/** The counts behind a suggestion, group with the pattern first. */
export function evidenceText(kind: LearnChangeKind, e: LearnEvidenceCounts): string {
  const dismissed = `${e.passed.hits} of ${e.passed.total} jobs you dismissed`;
  const saved = `${e.liked.hits} of ${e.liked.total} jobs you saved or applied to`;
  return isExclusionKind(kind) ? `Matches ${dismissed}, and ${saved}.` : `Matches ${saved}, and ${dismissed}.`;
}

/** How many current matches the change would affect. */
export function impactText(kind: LearnChangeKind, impact: number): string {
  const jobs = `${impact.toLocaleString()} of your current matches`;
  return isExclusionKind(kind) ? `Would hide ${jobs}.` : `Would rank ${jobs} higher.`;
}

export function decisionLabel(decision: LearnDecision["decision"]): string {
  return decision === "applied" ? "Applied" : decision === "rejected" ? "Not for me" : "Undone";
}

/** Choices still needed before suggestions (0 when ready). */
export function choicesNeeded(liked: number, passed: number, min: number): number {
  return Math.max(0, min - liked - passed);
}

const SEEN_PREFIX = "jobpilot.learn.seen:";

function browserStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** Choice count when the user last opened or hid the suggestions banner (this browser only). */
export function readLearnSeen(uid: string | undefined, storage: Storage | null = browserStorage()): number {
  if (!uid || !storage) return 0;
  try {
    const n = Number(storage.getItem(SEEN_PREFIX + uid));
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  } catch {
    return 0;
  }
}

export function writeLearnSeen(uid: string | undefined, total: number, storage: Storage | null = browserStorage()): void {
  if (!uid || !storage) return;
  try {
    storage.setItem(SEEN_PREFIX + uid, String(total));
  } catch {
    // Storage full or blocked: the banner just shows again.
  }
}

/** Show the banner once the user has enough choices, and again after each further batch of `min`. */
export function shouldShowLearnBanner(total: number, seen: number, min: number): boolean {
  return total >= min && total >= seen + min;
}
