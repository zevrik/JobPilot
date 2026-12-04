import "server-only";

import { findSkillsInText } from "@/server/llm/skills-taxonomy";

/**
 * Finds the bullet points in resume text and picks the ones most relevant to a job. Rule-based, no AI.
 * Text from PDFs usually loses its bullet symbols and wraps long lines, so bullets are found from the
 * section structure (Summary / Experience / Projects) and sentence shape, and wrapped lines are re-joined.
 */

export type BulletSection = "summary" | "experience" | "projects" | "other";

export interface ResumeBullet {
  /** b1, b2, ... in document order. */
  id: string;
  section: BulletSection;
  /** The role or project line the bullet sits under, e.g. "Senior Backend Engineer, Sample Corp (2022 – present)". */
  context: string | null;
  text: string;
}

/** Most bullets sent to the AI per tailoring (the most relevant ones when a resume has more). */
export const MAX_TAILOR_BULLETS = 10;
const MIN_WORDS = 5;
const MAX_BULLET_CHARS = 400;
/** Longer lines are paragraphs: split into sentences. */
const PARAGRAPH_WORDS = 30;

type HeadingKind = BulletSection | "skip";

const HEADINGS: [HeadingKind, RegExp][] = [
  ["summary", /^((professional|career|personal)\s+)?(summary|profile|objective)$|^about( me)?$/],
  [
    "experience",
    /^((work|professional|relevant|employment|industry)\s+)?(experience|history|employment)(\s+history)?$|^volunteer(ing)?(\s+experience)?$|^internships?$/,
  ],
  ["projects", /^((personal|selected|key|side|academic|open[- ]source)\s+)?projects$/],
  ["other", /^(achievements|accomplishments|awards|leadership|activities|highlights)$/],
  [
    "skip",
    /^((technical|core|key|relevant)\s+)?(skills|technologies|tech stack|competencies|tools)(\s*(&|and)\s*(tools|technologies))?$|^(education|academic background|qualifications|certifications?|certificates|licenses|languages|interests|hobbies|references|contact|publications|courses|coursework)$/,
  ],
];

const BULLET_MARKER = /^\s*(?:[•‣⁃∙▪▫●○◦■□–—*·▪●◦-]|\d{1,2}[.)])\s+/;
const CONTACT =
  /@|https?:\/\/|www\.|linkedin\.com|github\.com|(?:\+\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)|\d{2,4})[\s.-]\d{3}[\s.-]\d{3,4}\b/i;
const YEAR = /\b(19|20)\d{2}\b|\bpresent\b|\bcurrent\b/i;

function headingKind(line: string): HeadingKind | null {
  const norm = line.trim().replace(/[:\s]+$/, "").replace(/\s+/g, " ").toLowerCase();
  if (!norm || norm.length > 40) return null;
  for (const [kind, re] of HEADINGS) if (re.test(norm)) return kind;
  // A short ALL-CAPS line with no sentence punctuation ("OPEN SOURCE") is a heading of some other section.
  const letters = line.replace(/[^A-Za-z]/g, "");
  if (letters.length >= 3 && letters === letters.toUpperCase() && wordCount(line) <= 4 && !/[.,;]/.test(line)) return "other";
  return null;
}

function wordCount(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

function clean(text: string): string {
  return text.replace(BULLET_MARKER, "").replace(/\s+/g, " ").trim();
}

/** A role, employer or project title line: has a date and is short, or is short and title-like (no full stop). */
function isHeaderLine(line: string): boolean {
  const words = wordCount(line);
  if (YEAR.test(line) && words <= 14 && !/[.!?]$/.test(line)) return true;
  return words <= 8 && !/[.!?]$/.test(line) && /[,|@–—]| at /.test(line);
}

const ABBREVIATIONS = /\b(e\.g|i\.e|etc|vs|inc|ltd|co|sr|jr|dr|st|no|approx)\.$/i;

/** Split at ". " + capital letter, except after abbreviations such as "e.g." or "Inc.". */
function splitSentences(text: string): string[] {
  const out: string[] = [];
  let start = 0;
  for (const m of text.matchAll(/[.!?]\s+(?=[A-Z])/g)) {
    const end = (m.index ?? 0) + 1;
    if (ABBREVIATIONS.test(text.slice(start, end))) continue;
    out.push(text.slice(start, end).trim());
    start = end;
  }
  out.push(text.slice(start).trim());
  return out.filter(Boolean);
}

/** Re-join lines that a PDF wrapped: a line without end punctuation followed by one starting in lower case. */
function joinWrappedLines(lines: string[]): string[] {
  const out: string[] = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    const prev = out[out.length - 1];
    const continues =
      prev !== undefined &&
      /^[a-z(]/.test(line) &&
      !BULLET_MARKER.test(line) &&
      !/[.!?:;]$/.test(prev) &&
      headingKind(prev) === null &&
      headingKind(line) === null;
    if (continues) out[out.length - 1] = `${prev} ${line}`;
    else out.push(line);
  }
  return out;
}

/** Summary text is tailored sentence by sentence; other lines only when they are paragraph-long. */
function toBullets(line: string, section: BulletSection): string[] {
  const text = clean(line);
  const parts = section === "summary" || wordCount(text) > PARAGRAPH_WORDS ? splitSentences(text) : [text];
  return parts.filter((p) => wordCount(p) >= MIN_WORDS).map((p) => p.slice(0, MAX_BULLET_CHARS));
}

/** Bullet points in document order. Without any section headings, every sentence after the name line counts. */
export function extractBullets(resumeText: string): ResumeBullet[] {
  const lines = joinWrappedLines(resumeText.split(/\r?\n/));
  const hasHeadings = lines.some((l) => headingKind(l) !== null);
  const found: Omit<ResumeBullet, "id">[] = [];

  if (!hasHeadings) {
    lines.forEach((line, i) => {
      if (i === 0 || CONTACT.test(line)) return;
      for (const sentence of splitSentences(clean(line))) {
        if (wordCount(sentence) >= MIN_WORDS) found.push({ section: "other", context: null, text: sentence.slice(0, MAX_BULLET_CHARS) });
      }
    });
  } else {
    let section: HeadingKind | null = null;
    let context: string | null = null;
    for (const line of lines) {
      const kind = headingKind(line);
      if (kind !== null) {
        section = kind;
        context = null;
        continue;
      }
      // Text before the first heading is the name and contact block.
      if (section === null || section === "skip" || CONTACT.test(line)) continue;
      if (section !== "summary" && isHeaderLine(clean(line))) {
        context = clean(line).slice(0, 120);
        continue;
      }
      for (const text of toBullets(line, section)) found.push({ section, context, text });
    }
  }
  return found.map((b, i) => ({ id: `b${i + 1}`, ...b }));
}

const STOP = new Set([
  "the", "and", "for", "with", "you", "your", "our", "are", "will", "that", "this", "from", "have", "has", "who",
  "what", "work", "team", "teams", "role", "about", "into", "their", "they", "them", "able", "years", "year",
  "experience", "strong", "including", "across", "using", "used", "build", "built", "help", "more", "other",
]);
const SENIORITY = new Set(["senior", "sr", "junior", "jr", "staff", "principal", "lead", "head", "ii", "iii", "iv", "i"]);

function words(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .split(/[^a-z0-9+#.]+/)
      .map((w) => w.replace(/^\.+|\.+$/g, ""))
      .filter((w) => w.length >= 2 && !STOP.has(w)),
  );
}

/** How relevant a bullet is to the job: shared skills count most, then role words, then posting words. */
export function bulletRelevance(
  bullet: ResumeBullet,
  job: { title: string; skills: string[]; description: string },
): number {
  const jobSkills = new Set(job.skills.map((s) => s.toLowerCase()));
  const skillHits = findSkillsInText(bullet.text).filter((s) => jobSkills.has(s.toLowerCase())).length;
  const bulletWords = words(bullet.text);
  const titleHits = [...words(job.title)].filter((w) => !SENIORITY.has(w) && bulletWords.has(w)).length;
  const descWords = words(job.description.slice(0, 4000));
  const descHits = Math.min(5, [...bulletWords].filter((w) => w.length >= 5 && descWords.has(w)).length);
  const quantified = /\d/.test(bullet.text) ? 1 : 0;
  const summary = bullet.section === "summary" ? 1 : 0;
  return skillHits * 3 + titleHits * 2 + descHits * 0.5 + quantified + summary;
}

/** The MAX bullets most relevant to the job, kept in document order (ties keep the earlier bullet). */
export function selectBullets(
  bullets: ResumeBullet[],
  job: { title: string; skills: string[]; description: string },
  max = MAX_TAILOR_BULLETS,
): ResumeBullet[] {
  if (bullets.length <= max) return bullets;
  const keep = new Set(
    bullets
      .map((b, i) => ({ b, i, score: bulletRelevance(b, job) }))
      .sort((x, y) => y.score - x.score || x.i - y.i)
      .slice(0, max)
      .map((x) => x.b.id),
  );
  return bullets.filter((b) => keep.has(b.id));
}
