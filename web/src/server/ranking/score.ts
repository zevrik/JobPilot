import type { ParsedPreferences } from "@/server/llm/schemas";

export interface RankableJob {
  id: number;
  title: string;
  companyName: string;
  location: string | null;
  isRemote: boolean;
  employmentType: string | null;
  seniority: string | null;
  salaryMin: number | null;
  salaryMax: number | null;
  /** Whole-word mention counts in the description, keyed by normalized excluded-industry term or word to avoid. */
  descriptionTermMentions: Record<string, number>;
  skills: string[];
  postedAt: Date | null;
  firstSeenAt: Date;
  status: string;
  qualityScore: number;
  flags: string[];
}

export interface FilterOptions {
  /** Also rank jobs the pipeline marked stale (posted more than 60 days ago but still listed). */
  includeStale?: boolean;
  hideRepost?: boolean;
}

export interface HardFilterResult {
  filteredOut: boolean;
  filterReason: string | null;
}

export interface ScoreBreakdown {
  skill_overlap: number;
  role_match: number;
  work_mode_location: number;
  freshness: number;
  quality: number;
}

export interface RankedJobResult {
  score: number;
  scoreBreakdown: ScoreBreakdown;
  filteredOut: boolean;
  filterReason: string | null;
}

const MS_PER_DAY = 86_400_000;

function normalizeText(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

/** Token split shared with candidate selection (SQL uses the same character class). */
export const TITLE_TOKEN_SPLIT = "[^a-z0-9+.#-]+";

/** Title tokens as ranking sees them (role match, candidate priority, and suggested roles). */
export function tokenize(value: string): Set<string> {
  const parts = value
    .toLowerCase()
    .split(new RegExp(TITLE_TOKEN_SPLIT))
    .filter((token) => token.length > 0);
  return new Set(parts);
}

/**
 * Terms used to choose which jobs are worth scoring when there are more candidates than the cap:
 * role words (matched as whole title tokens, like scoreRoleMatch) and skills (matched like scoreSkillOverlap).
 */
export function candidatePriorityTerms(
  preferences: ParsedPreferences,
  userSkills: string[],
): { roleTokens: string[]; skills: string[] } {
  const roleTokens = new Set<string>();
  for (const role of preferences.roles) for (const token of tokenize(role)) roleTokens.add(token);
  const skills = new Set<string>();
  for (const skill of [...preferences.must_have_skills, ...preferences.nice_to_have_skills, ...userSkills]) {
    const norm = normalizeText(skill);
    if (norm) skills.add(norm);
  }
  return { roleTokens: [...roleTokens].sort(), skills: [...skills].sort() };
}

/** Minimum whole-word mentions in the description before an industry term counts as the job's industry. */
const INDUSTRY_DESCRIPTION_MIN_MENTIONS = 2;

/**
 * Whitespace accepted between words of a multi-word term, written as literal characters because
 * the production database's regex engine reads a backslash-s escape as the letter "s".
 */
const TERM_GAP = "[ \t\n\r\f\v ]+";

/** Normalize an excluded-industry term or word to avoid: lower-case, collapsed spaces, no backslash, `]` or `^`. */
export function normalizeFilterTerm(term: string): string {
  return normalizeText(term.replace(/[\\\]^]/g, " "));
}

/**
 * Whole-word pattern source for a normalized term, shared verbatim by the TS ranker and the SQL
 * count in the refresh route. It uses no backslash escapes (special characters go in brackets),
 * and its trailing boundary is a lookahead so adjacent mentions ("finance finance") each count.
 */
export function filterTermPatternSource(normalizedTerm: string): string {
  const words = normalizedTerm
    .split(" ")
    .filter(Boolean)
    .map((word) => word.replace(/[^a-z0-9]/g, (ch) => `[${ch}]`));
  return `(^|[^a-z0-9])${words.join(TERM_GAP)}(?=$|[^a-z0-9])`;
}

/** Count whole-word mentions of each term in a text (TS twin of the SQL count in the refresh route). */
export function countTermMentions(text: string, terms: string[]): Record<string, number> {
  const haystack = text.toLowerCase();
  const counts: Record<string, number> = {};
  for (const raw of terms) {
    const term = normalizeFilterTerm(raw);
    if (term) {
      counts[term] = haystack.match(new RegExp(filterTermPatternSource(term), "g"))?.length ?? 0;
    }
  }
  return counts;
}

/**
 * Jobs carry no industry field, so infer it: a whole-word hit in the company name or title counts,
 * but the description must repeat the term, so one passing mention ("our finance team") does not
 * exclude an otherwise unrelated job.
 */
export function mentionsExcludedIndustry(
  job: Pick<RankableJob, "companyName" | "title" | "descriptionTermMentions">,
  industry: string,
): boolean {
  const term = normalizeFilterTerm(industry);
  if (!term) return false;
  const pattern = new RegExp(filterTermPatternSource(term));
  if (pattern.test(`${job.companyName} ${job.title}`.toLowerCase())) return true;
  return (job.descriptionTermMentions[term] ?? 0) >= INDUSTRY_DESCRIPTION_MIN_MENTIONS;
}

/**
 * A word to avoid describes the job itself ("on-call", "relocation"), so one mention in the title or description is
 * enough, unlike an industry. The company name is not checked: avoiding a company is what excluded companies are for.
 */
export function mentionsAvoidedTerm(job: Pick<RankableJob, "title" | "descriptionTermMentions">, word: string): boolean {
  const term = normalizeFilterTerm(word);
  if (!term) return false;
  if (new RegExp(filterTermPatternSource(term)).test(job.title.toLowerCase())) return true;
  return (job.descriptionTermMentions[term] ?? 0) >= 1;
}

/** Evaluate hard exclusion rules and return a human-readable filter reason if rejected. */
export function evaluateHardFilters(
  job: RankableJob,
  preferences: ParsedPreferences,
  options: FilterOptions = {},
): HardFilterResult {
  const allowedStale = job.status === "stale" && options.includeStale === true;
  if (job.status !== "active" && !allowedStale) {
    return {
      filteredOut: true,
      filterReason: `Job is ${job.status}`,
    };
  }

  if (options.hideRepost && job.flags.includes("repost")) {
    return {
      filteredOut: true,
      filterReason: "Flagged as repost",
    };
  }

  const companyLower = normalizeText(job.companyName);
  for (const excluded of preferences.excluded_companies) {
    const exLower = normalizeText(excluded);
    if (exLower && companyLower.includes(exLower)) {
      return {
        filteredOut: true,
        filterReason: `Excluded company: ${job.companyName}`,
      };
    }
  }

  for (const industry of preferences.excluded_industries) {
    if (mentionsExcludedIndustry(job, industry)) {
      return {
        filteredOut: true,
        filterReason: `Excluded industry: ${industry}`,
      };
    }
  }

  for (const word of preferences.excluded_terms) {
    if (mentionsAvoidedTerm(job, word)) {
      return {
        filteredOut: true,
        filterReason: `Word to avoid: ${word}`,
      };
    }
  }

  if (preferences.work_mode === "remote" && !job.isRemote) {
    return {
      filteredOut: true,
      filterReason: "Work-mode mismatch: requires remote",
    };
  }
  if (preferences.work_mode === "onsite" && job.isRemote) {
    const locLower = normalizeText(job.location ?? "");
    const hasOnsiteHint = locLower.includes("onsite") || locLower.includes("on-site") || locLower.includes("hybrid");
    if (!hasOnsiteHint) {
      return {
        filteredOut: true,
        filterReason: "Work-mode mismatch: requires onsite",
      };
    }
  }

  if (preferences.seniority.length > 0 && job.seniority) {
    const allowed = new Set(preferences.seniority.map((s) => normalizeText(s)));
    if (!allowed.has(normalizeText(job.seniority))) {
      return {
        filteredOut: true,
        filterReason: `Seniority mismatch: ${job.seniority}`,
      };
    }
  }

  if (preferences.min_salary !== null) {
    const knownMaxSalary = job.salaryMax ?? job.salaryMin;
    if (knownMaxSalary !== null && knownMaxSalary < preferences.min_salary) {
      return {
        filteredOut: true,
        filterReason: `Below minimum salary (${knownMaxSalary} < ${preferences.min_salary})`,
      };
    }
  }

  if (preferences.employment_types.length > 0 && job.employmentType) {
    const allowedTypes = preferences.employment_types.map((t) => normalizeText(t));
    const jobType = normalizeText(job.employmentType);
    if (!allowedTypes.some((t) => jobType.includes(t) || t.includes(jobType))) {
      return {
        filteredOut: true,
        filterReason: `Employment-type mismatch: ${job.employmentType}`,
      };
    }
  }

  return { filteredOut: false, filterReason: null };
}

/** The skill part (0-40): the weighted share of the user's skills (must-haves count double) the job lists. */
export function scoreSkillOverlap(
  jobSkills: string[],
  preferences: ParsedPreferences,
  userSkills: string[],
): number {
  const jobSet = new Set(jobSkills.map((s) => normalizeText(s)));
  const weights = new Map<string, number>();

  for (const skill of preferences.must_have_skills) {
    const norm = normalizeText(skill);
    if (norm) weights.set(norm, 2);
  }
  for (const skill of preferences.nice_to_have_skills) {
    const norm = normalizeText(skill);
    if (norm && !weights.has(norm)) weights.set(norm, 1);
  }
  for (const skill of userSkills) {
    const norm = normalizeText(skill);
    if (norm && !weights.has(norm)) weights.set(norm, 1);
  }

  if (weights.size === 0) {
    return 0;
  }

  let totalWeight = 0;
  let matchedWeight = 0;
  for (const [skill, weight] of weights.entries()) {
    totalWeight += weight;
    if (jobSet.has(skill)) {
      matchedWeight += weight;
    }
  }

  return Number(((matchedWeight / totalWeight) * 40).toFixed(2));
}

function scoreRoleMatch(jobTitle: string, roles: string[]): number {
  if (roles.length === 0) {
    return 0;
  }
  const titleTokens = tokenize(jobTitle);
  let bestRatio = 0;

  for (const role of roles) {
    const roleTokens = tokenize(role);
    if (roleTokens.size === 0) continue;
    let hits = 0;
    for (const token of roleTokens) {
      if (titleTokens.has(token)) hits += 1;
    }
    const ratio = hits / roleTokens.size;
    if (ratio > bestRatio) {
      bestRatio = ratio;
    }
  }

  return Number((bestRatio * 20).toFixed(2));
}

function scoreWorkModeAndLocation(
  job: RankableJob,
  preferences: ParsedPreferences,
): number {
  let workModePts = 8;
  if (preferences.work_mode === "remote") {
    workModePts = job.isRemote ? 8 : 0;
  } else if (preferences.work_mode === "hybrid") {
    const loc = normalizeText(job.location ?? "");
    workModePts = loc.includes("hybrid") ? 8 : job.isRemote ? 5 : 3;
  } else if (preferences.work_mode === "onsite") {
    workModePts = !job.isRemote ? 8 : 2;
  }

  let locationPts = 7;
  if (preferences.locations.length > 0) {
    const jobLoc = normalizeText(job.location ?? "");
    const matched = preferences.locations.some((loc) => {
      const target = normalizeText(loc);
      if (!target) return false;
      if (target === "remote" && job.isRemote) return true;
      return jobLoc.includes(target);
    });
    locationPts = matched ? 7 : job.isRemote && preferences.work_mode !== "onsite" ? 4 : 0;
  }

  return Number((workModePts + locationPts).toFixed(2));
}

function scoreFreshness(job: RankableJob, now: Date): number {
  const refDate = job.postedAt ?? job.firstSeenAt;
  const daysSincePosted = Math.max(0, (now.getTime() - refDate.getTime()) / MS_PER_DAY);
  const raw = 10 * Math.max(0, 1 - daysSincePosted / 60);
  return Number(raw.toFixed(2));
}

function scoreQuality(qualityScore: number): number {
  const bounded = Math.max(0, Math.min(100, qualityScore));
  return Number(((bounded / 100) * 15).toFixed(2));
}

/** The 0-100 total of a breakdown (rounded to 2 decimals), shared by rankJob and the skill roadmap's what-ifs. */
export function totalScore(breakdown: ScoreBreakdown): number {
  return Math.min(
    100,
    Math.max(
      0,
      Number(
        (
          breakdown.skill_overlap +
          breakdown.role_match +
          breakdown.work_mode_location +
          breakdown.freshness +
          breakdown.quality
        ).toFixed(2),
      ),
    ),
  );
}

/** Compute deterministic 0-100 match score, score breakdown, and hard-filter outcome. */
export function rankJob(
  job: RankableJob,
  preferences: ParsedPreferences,
  userSkills: string[],
  options: FilterOptions = {},
  now: Date = new Date(),
): RankedJobResult {
  const filter = evaluateHardFilters(job, preferences, options);
  const breakdown: ScoreBreakdown = {
    skill_overlap: scoreSkillOverlap(job.skills, preferences, userSkills),
    role_match: scoreRoleMatch(job.title, preferences.roles),
    work_mode_location: scoreWorkModeAndLocation(job, preferences),
    freshness: scoreFreshness(job, now),
    quality: scoreQuality(job.qualityScore),
  };

  return {
    score: totalScore(breakdown),
    scoreBreakdown: breakdown,
    filteredOut: filter.filteredOut,
    filterReason: filter.filterReason,
  };
}
