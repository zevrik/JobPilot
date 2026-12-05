import { createHash } from "node:crypto";

import type { ParsedPreferences } from "@/server/llm/schemas";

import { EMBEDDING, PROFILE_TEXT_VERSION } from "./config";

const WHITESPACE = /[ \t\n\r\f\v\u00a0\u2028\u2029]+/g;

function normalizeText(value: string): string {
  return value.replace(/\u2019/g, "'").replace(WHITESPACE, " ").replace(/^ +| +$/g, "");
}

const escapeRegExp = (v: string) => v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The text the pipeline embeds for a job (port of pipeline/pipeline/embed.py build_job_text; the shared fixture
 * shared/embedding-text-fixtures.json pins both). Lengths count characters (code points), as Python does.
 */
export function buildJobText(title: string, skills: readonly string[], description: string): string {
  const body = normalizeText(description);
  let headingAt: number | null = null;
  for (const phrase of EMBEDDING.requirementHeadings) {
    const match = new RegExp(`(?<![A-Za-z0-9])${escapeRegExp(phrase)}(?![A-Za-z0-9])`, "i").exec(body);
    if (match) {
      headingAt = Array.from(body.slice(0, match.index)).length;
      break;
    }
  }
  const chars = Array.from(body);
  let excerpt: string;
  if (headingAt !== null && headingAt > EMBEDDING.summaryChars) {
    const rest = EMBEDDING.maxChars - EMBEDDING.summaryChars;
    excerpt = `${chars.slice(0, EMBEDDING.summaryChars).join("")} \u2026 ${chars.slice(headingAt, headingAt + rest).join("")}`;
  } else {
    excerpt = chars.slice(0, EMBEDDING.maxChars).join("");
  }
  const lines = [normalizeText(title)];
  const cleanSkills = skills.map(normalizeText).filter(Boolean);
  if (cleanSkills.length > 0) lines.push(`Skills: ${cleanSkills.join(", ")}`);
  if (excerpt) lines.push(excerpt);
  return lines.join("\n");
}

/** `<text version>:<sha256 of model and text>`, as the pipeline stores in job_embeddings.text_hash. */
export function jobTextHash(text: string): string {
  return `${EMBEDDING.textVersion}:${createHash("sha256").update(`${EMBEDDING.model}|${text}`, "utf8").digest("hex")}`;
}

const MAX_RAW_TEXT_CHARS = 1000;

/**
 * The text embedded for a person: target roles and seniority, every skill they listed, and what they wrote in their
 * own words (where skills outside the 42-skill list, such as FastAPI, usually appear). Empty when there is nothing
 * to match on.
 */
export function buildProfileText(
  preferences: Pick<ParsedPreferences, "roles" | "seniority" | "must_have_skills" | "nice_to_have_skills">,
  userSkills: readonly string[],
  rawText: string,
): string {
  const unique = (values: readonly string[]) => {
    const seen = new Set<string>();
    return values.map(normalizeText).filter((v) => v && !seen.has(v.toLowerCase()) && seen.add(v.toLowerCase()));
  };
  const roles = unique(preferences.roles);
  const seniority = unique(preferences.seniority);
  const skills = unique([...preferences.must_have_skills, ...userSkills, ...preferences.nice_to_have_skills]);
  const words = Array.from(normalizeText(rawText)).slice(0, MAX_RAW_TEXT_CHARS).join("");
  const lines: string[] = [];
  if (roles.length) lines.push(`Looking for: ${roles.join(", ")}${seniority.length ? ` (${seniority.join(", ")})` : ""}`);
  if (skills.length) lines.push(`Skills: ${skills.join(", ")}`);
  if (words) lines.push(`In their words: ${words}`);
  return lines.join("\n");
}

export { PROFILE_TEXT_VERSION };
