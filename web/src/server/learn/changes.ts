import {
  ParsedPreferencesSchema,
  WorkModeSchema,
  type LearnChangeKind,
  type ParsedPreferences,
} from "@/server/llm/schemas";
import {
  evaluateHardFilters,
  filterTermPatternSource,
  normalizeFilterTerm,
  tokenize,
  type RankableJob,
} from "@/server/ranking/score";

/** A job the user saved, applied to, or dismissed, with what finding patterns needs. */
export interface DecidedJob {
  matchId: number;
  /** Saved or applied (true), or dismissed (false). */
  liked: boolean;
  title: string;
  company: string;
  location: string | null;
  isRemote: boolean;
  skills: string[];
  description: string;
}

/** One preference change: add a value to a list, or set the work mode. */
export interface PreferenceChange {
  kind: LearnChangeKind;
  value: string;
}

/** How strong a pattern must be before it becomes a suggestion; checked again on the change's own rule. */
export const LEARN_RULES = {
  /** Fewest jobs that must share the feature. */
  minHits: 3,
  /** Share of dismissed jobs a pattern behind an exclusion must cover. */
  minPassedShare: 0.2,
  /** Share of saved jobs a pattern behind an addition must cover. */
  minLikedShare: 0.3,
  /** Share of the other group allowed to have it, rounded down (with fewer than 10 jobs, none). */
  maxOtherShare: 0.1,
  /** A group smaller than this yields no patterns of its own. */
  minGroupJobs: 5,
} as const;

const LIST_FIELD = {
  avoid_term: "excluded_terms",
  exclude_industry: "excluded_industries",
  exclude_company: "excluded_companies",
  add_role: "roles",
  add_skill: "nice_to_have_skills",
} as const satisfies Record<Exclude<LearnChangeKind, "set_work_mode">, keyof ParsedPreferences>;

const POSITIVE_KINDS: ReadonlySet<LearnChangeKind> = new Set(["add_role", "add_skill"]);

/** Additions give jobs points; every other change hides jobs. */
export function isExclusion(kind: LearnChangeKind): boolean {
  return !POSITIVE_KINDS.has(kind);
}

/** Case- and space-insensitive comparison, as the filters compare values. */
export function sameText(a: string, b: string): boolean {
  return normalizeFilterTerm(a) === normalizeFilterTerm(b);
}

/** Identity of a change: one decision is kept per key. */
export function changeKey(change: PreferenceChange): string {
  return `${change.kind}|${normalizeFilterTerm(change.value)}`;
}

/** Whether the preferences already contain this change. */
export function isAlreadySet(prefs: ParsedPreferences, change: PreferenceChange): boolean {
  if (change.kind === "set_work_mode") return prefs.work_mode === change.value;
  return prefs[LIST_FIELD[change.kind]].some((v) => sameText(v, change.value));
}

/** The preferences with the change made (unchanged when it is already there). */
export function applyChange(prefs: ParsedPreferences, change: PreferenceChange): ParsedPreferences {
  if (isAlreadySet(prefs, change)) return prefs;
  if (change.kind === "set_work_mode") return { ...prefs, work_mode: WorkModeSchema.parse(change.value) };
  const field = LIST_FIELD[change.kind];
  return { ...prefs, [field]: [...prefs[field], change.value.trim()] };
}

/**
 * The preferences with the change taken back. A work mode is restored only while it is still the one the change set,
 * so an undo never overwrites a mode the user picked since.
 */
export function revertChange(
  prefs: ParsedPreferences,
  change: PreferenceChange,
  previousValue: string | null,
): ParsedPreferences {
  if (change.kind === "set_work_mode") {
    if (prefs.work_mode !== change.value) return prefs;
    return { ...prefs, work_mode: WorkModeSchema.catch("any").parse(previousValue ?? "any") };
  }
  const field = LIST_FIELD[change.kind];
  return { ...prefs, [field]: prefs[field].filter((v) => !sameText(v, change.value)) };
}

/** Why the change would contradict the user's own preferences, or null when it does not. */
export function conflictOf(prefs: ParsedPreferences, userSkills: string[], change: PreferenceChange): string | null {
  const value = normalizeFilterTerm(change.value);
  const skills = new Set([...prefs.must_have_skills, ...prefs.nice_to_have_skills, ...userSkills].map(normalizeFilterTerm));
  const roleWords = new Set(prefs.roles.flatMap((role) => [...tokenize(role)]));
  const avoided = prefs.excluded_terms.map(normalizeFilterTerm);

  if (change.kind === "avoid_term" || change.kind === "exclude_industry") {
    if (skills.has(value)) return "It is one of your skills.";
    if ([...tokenize(value)].some((word) => roleWords.has(word))) return "It is part of a role you are looking for.";
  }
  if (change.kind === "add_skill" && avoided.includes(value)) return "It is one of your words to avoid.";
  if (change.kind === "add_role") {
    const words = tokenize(value);
    if (avoided.some((term) => words.has(term))) return "It contains one of your words to avoid.";
  }
  return null;
}

const NO_PREFERENCES = ParsedPreferencesSchema.parse({});

/** Lower-cased descriptions, so counting many terms over the same jobs lower-cases each description once. */
const loweredDescriptions = new WeakMap<DecidedJob, string>();

/** Whole-word mentions of one term in the job's description, keyed like the ranker's counts. */
function descriptionMentions(job: DecidedJob, value: string): Record<string, number> {
  const term = normalizeFilterTerm(value);
  if (!term) return {};
  let lowered = loweredDescriptions.get(job);
  if (lowered === undefined) {
    lowered = job.description.toLowerCase();
    loweredDescriptions.set(job, lowered);
  }
  // Same pattern and count as countTermMentions, without lower-casing the description again.
  return { [term]: lowered.match(new RegExp(filterTermPatternSource(term), "g"))?.length ?? 0 };
}

/**
 * Whether the change would hide this job (exclusions, work mode) or give it points (a role whose every word is in
 * the title, a listed skill). Exclusions run the ranker's own hard filter with only this change, so the counts shown
 * to the user are exactly what the filter will do.
 */
export function changeMatchesJob(job: DecidedJob, change: PreferenceChange): boolean {
  const readsDescription = change.kind === "avoid_term" || change.kind === "exclude_industry";
  const mentions = readsDescription ? descriptionMentions(job, change.value) : {};
  return changeMatchesRankable(
    {
      title: job.title,
      companyName: job.company,
      location: job.location,
      isRemote: job.isRemote,
      skills: job.skills,
      descriptionTermMentions: mentions,
    },
    change,
  );
}

/** The fields of a job a change looks at; description mentions must include the change's value when it has one. */
export type ChangeTarget = Pick<
  RankableJob,
  "title" | "companyName" | "location" | "isRemote" | "skills" | "descriptionTermMentions"
>;

/** {@link changeMatchesJob} on a job whose description mentions were already counted (for example in SQL). */
export function changeMatchesRankable(job: ChangeTarget, change: PreferenceChange): boolean {
  if (change.kind === "add_role") {
    const title = tokenize(job.title);
    const role = [...tokenize(change.value)];
    return role.length > 0 && role.every((word) => title.has(word));
  }
  if (change.kind === "add_skill") return job.skills.some((skill) => sameText(skill, change.value));

  const rankable: RankableJob = {
    ...job,
    id: 0,
    employmentType: null,
    seniority: null,
    salaryMin: null,
    salaryMax: null,
    postedAt: null,
    firstSeenAt: new Date(0),
    status: "active",
    qualityScore: 0,
    flags: [],
  };
  return evaluateHardFilters(rankable, applyChange(NO_PREFERENCES, change)).filteredOut;
}

export interface EvidenceSide {
  hits: number;
  total: number;
  /** Up to `maxIds` of the matching jobs, so the page can link to them. */
  matchIds: number[];
}

export interface Evidence {
  liked: EvidenceSide;
  passed: EvidenceSide;
}

/** How many saved and dismissed jobs the change matches. */
export function evidenceFor(jobs: DecidedJob[], change: PreferenceChange, maxIds = 8): Evidence {
  const side = (liked: boolean): EvidenceSide => {
    const group = jobs.filter((job) => job.liked === liked);
    const hits = group.filter((job) => changeMatchesJob(job, change));
    return { hits: hits.length, total: group.length, matchIds: hits.slice(0, maxIds).map((job) => job.matchId) };
  };
  return { liked: side(true), passed: side(false) };
}

/** Most jobs of a group of `total` that may share a pattern found in the other group. */
export function allowedInOtherGroup(total: number): number {
  return Math.floor(total * LEARN_RULES.maxOtherShare);
}

/**
 * Whether the evidence supports the change: an exclusion needs many dismissed jobs and (almost) no saved ones; an
 * addition the reverse. Excluding a company tolerates no saved job at all.
 */
export function strongEnough(change: PreferenceChange, evidence: Evidence): boolean {
  const { liked, passed } = evidence;
  if (change.kind === "exclude_company") return passed.hits >= LEARN_RULES.minHits && liked.hits === 0;
  if (isExclusion(change.kind)) {
    return (
      passed.total > 0 &&
      passed.hits >= LEARN_RULES.minHits &&
      passed.hits / passed.total >= LEARN_RULES.minPassedShare &&
      liked.hits <= allowedInOtherGroup(liked.total)
    );
  }
  return (
    liked.total > 0 &&
    liked.hits >= LEARN_RULES.minHits &&
    liked.hits / liked.total >= LEARN_RULES.minLikedShare &&
    passed.hits <= allowedInOtherGroup(passed.total)
  );
}
