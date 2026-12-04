/**
 * Rule-based resume score for a target role (0-100), measured against today's active postings for that role.
 *
 *   Skills employers ask for   70  share-weighted coverage of the skills most often listed in matching postings
 *   Role wording               15  the role's words (e.g. "backend", "engineer") appear in the resume
 *   Resume structure           15  experience 4, education 3, skills 3, projects/summary 2, quantified results 3
 *
 * No AI is involved, so the same resume and role give the same score on the same day's data.
 */

export interface RolePosting {
  id: number;
  title: string;
  company: string;
  location: string | null;
  isRemote: boolean;
  applyUrl: string;
  postedAt: Date | null;
  skills: string[];
  qualityScore: number;
}

export interface SkillDemand {
  skill: string;
  /** Matching postings that list this skill. */
  postings: number;
  /** postings / postingsAnalyzed, 0-1. */
  share: number;
  hasSkill: boolean;
}

export interface ResumeSections {
  experience: boolean;
  education: boolean;
  skills: boolean;
  projectsOrSummary: boolean;
}

export interface JobToApply {
  id: number;
  title: string;
  company: string;
  location: string | null;
  isRemote: boolean;
  applyUrl: string;
  postedAt: string | null;
  matched: string[];
  missing: string[];
  /** Same company and title posted in other locations, folded into this entry. */
  otherLocations: number;
}

export interface ResumeScoreResult {
  role: string;
  /** null when fewer than MIN_POSTINGS active postings match the role. */
  score: number | null;
  breakdown: { skills: number | null; roleWording: number; structure: number };
  postingsAnalyzed: number;
  /** True when seniority words (senior, lead, ...) were dropped to find enough postings. */
  broadened: boolean;
  demand: SkillDemand[];
  sections: ResumeSections;
  quantifiedResults: number;
  roleTermsFound: string[];
  roleTermsMissing: string[];
  jobsToApply: JobToApply[];
}

export const RESUME_SCORE_MAX = { skills: 70, roleWording: 15, structure: 15 } as const;
export const MIN_POSTINGS = 5;
export const MAX_DEMANDED_SKILLS = 15;
export const MAX_JOBS_TO_APPLY = 10;
/** Keeps the shortlist varied: one employer with many similar openings cannot fill it. */
export const MAX_JOBS_PER_COMPANY = 2;

const STOP_WORDS = new Set(["and", "or", "of", "the", "a", "an", "for", "in", "to", "with", "&", "-", "/"]);
const SENIORITY_WORDS = new Set([
  "senior", "sr", "junior", "jr", "staff", "principal", "lead", "head", "intern", "entry", "level",
  "mid", "i", "ii", "iii", "iv",
]);

export function tokenizeWords(value: string): string[] {
  return value
    .toLowerCase()
    .split(/[^a-z0-9+#.]+/)
    .map((t) => t.replace(/^\.+|\.+$/g, ""))
    .filter((t) => t.length > 0);
}

/** The role's meaningful words, and the same without seniority words. */
export function roleTerms(role: string): { all: string[]; core: string[] } {
  const all = [...new Set(tokenizeWords(role).filter((t) => !STOP_WORDS.has(t)))];
  const core = all.filter((t) => !SENIORITY_WORDS.has(t));
  return { all, core: core.length > 0 ? core : all };
}

function titleHasAll(title: string, terms: string[]): boolean {
  const words = new Set(tokenizeWords(title));
  return terms.every((t) => words.has(t));
}

/**
 * Postings whose title contains every word of the role. If that finds fewer than MIN_POSTINGS,
 * seniority words are dropped ("Senior Backend Engineer" -> "Backend Engineer") and broadened is set.
 */
export function selectRolePostings(
  postings: RolePosting[],
  role: string,
): { postings: RolePosting[]; broadened: boolean } {
  const { all, core } = roleTerms(role);
  if (all.length === 0) return { postings: [], broadened: false };
  const exact = postings.filter((p) => titleHasAll(p.title, all));
  if (exact.length >= MIN_POSTINGS || core.length === all.length) return { postings: exact, broadened: false };
  const wider = postings.filter((p) => titleHasAll(p.title, core));
  return wider.length > exact.length ? { postings: wider, broadened: true } : { postings: exact, broadened: false };
}

const SECTION_PATTERNS: Record<keyof ResumeSections, RegExp> = {
  experience: /^((work|professional|relevant|employment)\s+)?(experience|history|employment)(\s+history)?$/,
  education: /^(education|academic background|education and training|qualifications)$/,
  skills: /^((technical|core|key|relevant)\s+)?(skills|technologies|tech stack|competencies)(\s*(&|and)\s*(tools|technologies))?$/,
  projectsOrSummary: /^((personal|selected|key|side)\s+)?projects$|^((professional|career)\s+)?(summary|profile|objective)$|^about( me)?$/,
};

/** Finds section headings: short lines such as "EXPERIENCE" or "Technical Skills:". */
export function detectSections(resumeText: string): ResumeSections {
  const found: ResumeSections = { experience: false, education: false, skills: false, projectsOrSummary: false };
  for (const rawLine of resumeText.split(/\r?\n/)) {
    const line = rawLine.trim().replace(/[:\s]+$/, "").replace(/\s+/g, " ").toLowerCase();
    if (!line || line.length > 40) continue;
    for (const key of Object.keys(SECTION_PATTERNS) as (keyof ResumeSections)[]) {
      if (SECTION_PATTERNS[key].test(line)) found[key] = true;
    }
  }
  return found;
}

const QUANTIFIED =
  /[$€£₹]\s?\d[\d,.]*|\b\d[\d,.]*\s?(%|percent\b|x\b|k\b|ms\b|million\b|billion\b|users\b|customers\b|requests\b|rows\b|services\b|engineers\b|people\b|hours\b|days\b)/gi;

/** Counts measurable results ("38%", "$2M", "1,200 requests", "14 services"). */
export function countQuantifiedResults(resumeText: string): number {
  return resumeText.match(QUANTIFIED)?.length ?? 0;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export function scoreStructure(sections: ResumeSections, quantified: number): number {
  return (
    (sections.experience ? 4 : 0) +
    (sections.education ? 3 : 0) +
    (sections.skills ? 3 : 0) +
    (sections.projectsOrSummary ? 2 : 0) +
    (quantified >= 3 ? 3 : quantified >= 1 ? 1.5 : 0)
  );
}

/** A role word counts when a resume word equals it or extends it ("engineer" -> "engineering"). */
export function findRoleTerms(resumeText: string, terms: string[]): { found: string[]; missing: string[] } {
  const words = tokenizeWords(resumeText);
  const found: string[] = [];
  const missing: string[] = [];
  for (const term of terms) {
    (words.some((w) => w === term || (term.length >= 4 && w.startsWith(term))) ? found : missing).push(term);
  }
  return { found, missing };
}

export function skillDemand(postings: RolePosting[], resumeSkills: string[]): SkillDemand[] {
  const have = new Set(resumeSkills.map((s) => s.toLowerCase()));
  const counts = new Map<string, number>();
  for (const p of postings) {
    for (const skill of new Set(p.skills)) counts.set(skill, (counts.get(skill) ?? 0) + 1);
  }
  const minCount = Math.max(2, Math.ceil(postings.length * 0.05));
  return [...counts.entries()]
    .filter(([, n]) => n >= minCount)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, MAX_DEMANDED_SKILLS)
    .map(([skill, n]) => ({
      skill,
      postings: n,
      share: Math.round((n / postings.length) * 1000) / 1000,
      hasSkill: have.has(skill.toLowerCase()),
    }));
}

/**
 * Jobs to apply for: matching postings ordered by (skills you have - half the skills you lack), so a job
 * that lists 5 of your skills and 1 gap beats one that lists 5 and 9 gaps. Ties: quality, then newest.
 * The same title at the same company in several locations (the pipeline dedupes only within one
 * location) is shown once, as its best-ranked posting, with the number of other locations.
 * At most MAX_JOBS_PER_COMPANY entries per company.
 */
export function pickJobsToApply(postings: RolePosting[], resumeSkills: string[]): JobToApply[] {
  const have = new Set(resumeSkills.map((s) => s.toLowerCase()));
  const ranked = postings
    .filter((p) => p.skills.length > 0)
    .map((p) => {
      const matched = p.skills.filter((s) => have.has(s.toLowerCase()));
      const missing = p.skills.filter((s) => !have.has(s.toLowerCase()));
      return { p, matched, missing, key: matched.length - missing.length / 2 };
    })
    .filter((x) => x.matched.length > 0)
    .sort(
      (a, b) =>
        b.key - a.key ||
        b.p.qualityScore - a.p.qualityScore ||
        (b.p.postedAt?.getTime() ?? 0) - (a.p.postedAt?.getTime() ?? 0) ||
        a.p.id - b.p.id,
    );

  const groups = new Map<string, { first: (typeof ranked)[number]; others: number }>();
  for (const item of ranked) {
    const key = `${item.p.company.trim().toLowerCase()}|${item.p.title.trim().toLowerCase()}`;
    const group = groups.get(key);
    if (group) group.others += 1;
    else groups.set(key, { first: item, others: 0 });
  }

  // Map keeps insertion order, so groups stay in rank order of their best posting.
  const perCompany = new Map<string, number>();
  const shortlist = [...groups.values()].filter(({ first }) => {
    const company = first.p.company.trim().toLowerCase();
    const n = perCompany.get(company) ?? 0;
    perCompany.set(company, n + 1);
    return n < MAX_JOBS_PER_COMPANY;
  });
  return shortlist.slice(0, MAX_JOBS_TO_APPLY).map(({ first: { p, matched, missing }, others }) => ({
    id: p.id,
    title: p.title,
    company: p.company,
    location: p.location,
    isRemote: p.isRemote,
    applyUrl: p.applyUrl,
    postedAt: p.postedAt?.toISOString() ?? null,
    matched,
    missing,
    otherLocations: others,
  }));
}

/** Scores a resume (text + canonical skills) for a role against the given active postings. */
export function scoreResume(params: {
  role: string;
  resumeText: string;
  resumeSkills: string[];
  postings: RolePosting[];
}): ResumeScoreResult {
  const role = params.role.trim();
  const selected = selectRolePostings(params.postings, role);
  const sections = detectSections(params.resumeText);
  const quantifiedResults = countQuantifiedResults(params.resumeText);
  const terms = findRoleTerms(params.resumeText, roleTerms(role).core);

  const structure = scoreStructure(sections, quantifiedResults);
  const roleWording =
    terms.found.length + terms.missing.length === 0
      ? 0
      : round1((terms.found.length / (terms.found.length + terms.missing.length)) * RESUME_SCORE_MAX.roleWording);

  const enough = selected.postings.length >= MIN_POSTINGS;
  const demand = enough ? skillDemand(selected.postings, params.resumeSkills) : [];
  let skills: number | null = null;
  if (enough && demand.length > 0) {
    const total = demand.reduce((sum, d) => sum + d.share, 0);
    const covered = demand.filter((d) => d.hasSkill).reduce((sum, d) => sum + d.share, 0);
    skills = round1((covered / total) * RESUME_SCORE_MAX.skills);
  }

  return {
    role,
    score: skills === null ? null : Math.round(skills + roleWording + structure),
    breakdown: { skills, roleWording, structure },
    postingsAnalyzed: selected.postings.length,
    broadened: selected.broadened,
    demand,
    sections,
    quantifiedResults,
    roleTermsFound: terms.found,
    roleTermsMissing: terms.missing,
    jobsToApply: pickJobsToApply(selected.postings, params.resumeSkills),
  };
}
