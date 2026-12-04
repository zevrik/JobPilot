import "server-only";

import { findSkillMatches, type SkillMatch } from "@/server/llm/skills-taxonomy";

/**
 * Rule-based fact-check of one rewritten resume bullet against the original bullet and the whole resume.
 * Every claim-like part of the rewritten bullet (numbers, skills, other names, leadership or seniority words)
 * must come from the original bullet. If it appears elsewhere in the resume it is "elsewhere" (check that it
 * applies here); if the resume never says it, it is "nowhere" (not in your resume).
 * The AI fact-check (verifyTailoring task) adds what rules cannot see, such as invented results.
 */

export type IssueKind = "number" | "name" | "skill" | "leadership" | "ai";
export type IssueWhere = "elsewhere" | "nowhere";
export type BulletStatus = "verified" | "check" | "unsupported";

export interface FactIssue {
  /** The words in the rewritten bullet that make the claim. */
  phrase: string;
  kind: IssueKind;
  where: IssueWhere;
  source: "rules" | "ai";
}

interface Mention {
  phrase: string;
  start: number;
  end: number;
}

interface SpanIssue extends FactIssue {
  start: number;
  end: number;
}

// "one" is left out: it is mostly not a count ("one of the", "one-click").
const WORD_NUMBERS: Record<string, number> = {
  two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20,
  thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, dozen: 12,
};

// A number not glued to letters ("p95" and "EC2" are names), with an optional currency sign and unit.
const NUMBER_RE =
  /(?<![A-Za-z0-9.])(?:[$€£₹]\s?)?\d+(?:[.,]\d+)*(?:\s?(?:%|percent|x|k|m|bn|million|billion|thousand)(?![A-Za-z]))?(?![A-Za-z0-9])/gi;
const MULTIPLIER: Record<string, number> = { k: 1e3, thousand: 1e3, m: 1e6, million: 1e6, bn: 1e9, billion: 1e9 };

/** Words that claim responsibility or rank (a classic way to overstate a role), grouped by root. */
const LEADERSHIP: Record<string, string> = {
  led: "lead", lead: "lead", leads: "lead", leading: "lead",
  managed: "manage", manage: "manage", manages: "manage", managing: "manage",
  mentored: "mentor", mentor: "mentor", mentors: "mentor", mentoring: "mentor",
  supervised: "supervise", supervise: "supervise", supervising: "supervise",
  owned: "own", spearheaded: "spearhead", spearheading: "spearhead", headed: "head", head: "head",
  directed: "direct", architected: "architect", architect: "architect",
  oversaw: "oversee", oversee: "oversee", overseeing: "oversee",
  senior: "senior", principal: "principal", staff: "staff", director: "director", manager: "manager", chief: "chief",
};

/**
 * Taxonomy aliases that are not exact synonyms. A broader word for the same skill is fine ("Docker" → "containers",
 * "GitHub Actions" → "CI/CD"); a narrower one is a new claim ("containers" → "Docker", "CI/CD" → "GitHub Actions").
 */
const BROAD_FORMS = new Set(["containers", "ci/cd"]);
const NARROW_FORMS = new Set(["docker", "github actions", "gitlab ci"]);

const NOT_NAMES = new Set(["i", "e.g", "i.e", "etc", "vs"]);
const TOKEN_RE = /[A-Za-z][A-Za-z0-9.+#/-]*[A-Za-z0-9+#]|[A-Za-z]/g;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Numbers in text with their value: "1,200", "1.2k" and "1200" are all 1200; "five" is 5. */
export function numberValues(text: string): (Mention & { value: number })[] {
  const out: (Mention & { value: number })[] = [];
  for (const m of text.matchAll(NUMBER_RE)) {
    const core = m[0].match(/\d+(?:[.,]\d+)*/)?.[0] ?? "";
    const base = Number(/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(core) ? core.replace(/,/g, "") : core.replace(",", "."));
    const unit = m[0].toLowerCase().match(/(k|thousand|m|million|bn|billion)$/)?.[1];
    out.push({ phrase: m[0], start: m.index, end: m.index + m[0].length, value: unit ? base * MULTIPLIER[unit] : base });
  }
  for (const m of text.matchAll(/[A-Za-z]+/g)) {
    const n = WORD_NUMBERS[m[0].toLowerCase()];
    if (n !== undefined) out.push({ phrase: m[0], start: m.index, end: m.index + m[0].length, value: n });
  }
  return out;
}

/** Whole-word, case-insensitive match that also accepts a plural ("API" / "APIs"). */
function hasWord(text: string, word: string): boolean {
  const stem = word.length > 3 && /s$/i.test(word) ? word.slice(0, -1) : word;
  return new RegExp(`(?<![A-Za-z0-9])${escapeRegExp(stem)}(?:s|es)?(?![A-Za-z0-9])`, "i").test(text);
}

function isSentenceStart(text: string, index: number): boolean {
  const before = text.slice(0, index).trimEnd();
  return before === "" || /[.!?:;]$/.test(before);
}

/** Tool, product, employer or other proper-name-like word. */
function isNameLike(token: string, atStart: boolean): boolean {
  if (NOT_NAMES.has(token.toLowerCase())) return false;
  if (/\d/.test(token)) return true; // S3, EC2, p95 (tokens start with a letter)
  if (/[.+#]/.test(token.slice(1))) return true; // Node.js, C#, U.S
  if (/[a-z][A-Z]/.test(token)) return true; // OpenAI, GitHub
  if (/^[A-Z][A-Z/-]*[A-Z]s?$/.test(token)) return true; // ETL, APIs, TCP/IP
  return /^[A-Z][a-z]/.test(token) && !atStart; // Stripe, Salesforce (mid-sentence)
}

/** Does an existing mention of a skill back up a new mention of it? */
function backs(existing: SkillMatch, mention: SkillMatch): boolean {
  if (existing.skill !== mention.skill) return false;
  const had = existing.text.toLowerCase();
  const now = mention.text.toLowerCase();
  if (had === now || BROAD_FORMS.has(now)) return true;
  return !NARROW_FORMS.has(now) && !BROAD_FORMS.has(had); // true synonyms: k8s / Kubernetes, postgres / PostgreSQL
}

function roots(text: string): Set<string> {
  const out = new Set<string>();
  for (const m of text.matchAll(/[A-Za-z]+/g)) {
    const root = LEADERSHIP[m[0].toLowerCase()];
    if (root) out.add(root);
  }
  return out;
}

export function ruleCheck(original: string, rewritten: string, resumeText: string): FactIssue[] {
  const found: SpanIssue[] = [];
  const add = (m: Mention, kind: IssueKind, where: IssueWhere) => found.push({ ...m, kind, where, source: "rules" });

  // 1. Numbers must come from this bullet.
  const originalValues = new Set(numberValues(original).map((n) => n.value));
  const resumeValues = new Set(numberValues(resumeText).map((n) => n.value));
  const seenValues = new Set<number>();
  for (const n of numberValues(rewritten)) {
    if (originalValues.has(n.value) || seenValues.has(n.value)) continue;
    seenValues.add(n.value);
    add(n, "number", resumeValues.has(n.value) ? "elsewhere" : "nowhere");
  }

  // 2. Skills, compared as skills: "k8s" is Kubernetes, but "containers" does not prove "Docker".
  const originalSkills = findSkillMatches(original);
  const resumeSkills = findSkillMatches(resumeText);
  const skillMentions = findSkillMatches(rewritten);
  const seenSkills = new Set<string>();
  for (const s of skillMentions) {
    if (originalSkills.some((o) => backs(o, s)) || seenSkills.has(s.skill)) continue;
    seenSkills.add(s.skill);
    add({ phrase: s.text, start: s.start, end: s.end }, "skill", resumeSkills.some((o) => backs(o, s)) ? "elsewhere" : "nowhere");
  }

  // 3. Leadership and seniority words.
  const originalRoots = roots(original);
  const resumeRoots = roots(resumeText);
  const seenRoots = new Set<string>();
  for (const m of rewritten.matchAll(/[A-Za-z]+/g)) {
    const root = LEADERSHIP[m[0].toLowerCase()];
    if (!root || originalRoots.has(root) || seenRoots.has(root)) continue;
    seenRoots.add(root);
    add({ phrase: m[0], start: m.index, end: m.index + m[0].length }, "leadership", resumeRoots.has(root) ? "elsewhere" : "nowhere");
  }

  // 4. Other names (tools, products, employers) outside skill mentions.
  const seenNames = new Set<string>();
  for (const m of rewritten.matchAll(TOKEN_RE)) {
    const token = m[0];
    const start = m.index;
    const end = start + token.length;
    const lower = token.toLowerCase();
    if (skillMentions.some((s) => s.start < end && start < s.end)) continue;
    if (LEADERSHIP[lower] || WORD_NUMBERS[lower] !== undefined || seenNames.has(lower)) continue;
    if (!isNameLike(token, isSentenceStart(rewritten, start)) || hasWord(original, token)) continue;
    seenNames.add(lower);
    add({ phrase: token, start, end }, "name", hasWord(resumeText, token) ? "elsewhere" : "nowhere");
  }

  // Adjacent names and skills with the same verdict read as one phrase: "Google Cloud" + "Run".
  found.sort((a, b) => a.start - b.start);
  const merged: SpanIssue[] = [];
  for (const issue of found) {
    const prev = merged[merged.length - 1];
    const words = (i: SpanIssue) => i.kind === "name" || i.kind === "skill";
    if (prev && prev.where === issue.where && words(prev) && words(issue) && rewritten.slice(prev.end, issue.start) === " ") {
      prev.end = issue.end;
      prev.phrase = rewritten.slice(prev.start, prev.end);
      prev.kind = "name";
    } else {
      merged.push({ ...issue });
    }
  }
  return merged.map(({ phrase, kind, where, source }) => ({ phrase, kind, where, source }));
}

/**
 * Adds the AI fact-check's findings, skipping phrases the rules already flagged (the rules know whether a claim
 * is elsewhere in the resume) and phrases that are in the original bullet word for word (an AI false alarm).
 */
export function mergeAiFindings(
  issues: FactIssue[],
  ai: { unsupported: string[]; elsewhere: string[] } | null,
  original: string,
): FactIssue[] {
  if (!ai) return issues;
  const out = [...issues];
  const lowerOriginal = original.toLowerCase();
  const add = (phrases: string[], where: IssueWhere) => {
    for (const raw of phrases) {
      const phrase = raw.trim().replace(/^["']|["']$/g, "");
      const lower = phrase.toLowerCase();
      if (phrase.length < 2 || lowerOriginal.includes(lower)) continue;
      const overlaps = out.some((i) => {
        const other = i.phrase.toLowerCase();
        return other.includes(lower) || lower.includes(other);
      });
      if (!overlaps) out.push({ phrase, kind: "ai", where, source: "ai" });
    }
  };
  add(ai.unsupported, "nowhere");
  add(ai.elsewhere, "elsewhere");
  return out;
}

/** Red if anything is not in the resume at all, amber if something is only elsewhere in it, green otherwise. */
export function bulletStatus(issues: FactIssue[]): BulletStatus {
  if (issues.some((i) => i.where === "nowhere")) return "unsupported";
  if (issues.length > 0) return "check";
  return "verified";
}
