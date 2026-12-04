import "server-only";

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";

const SkillTaxonomyItemSchema = z.object({
  name: z.string().min(1),
  aliases: z.array(z.string()).default([]),
});

type SkillTaxonomyItem = z.infer<typeof SkillTaxonomyItemSchema>;

let cachedItems: SkillTaxonomyItem[] | null = null;
let cachedMap: Map<string, string> | null = null;

function resolveSkillsFile(): string {
  const candidates = [
    path.resolve(process.cwd(), "..", "shared", "skills.json"),
    path.resolve(process.cwd(), "shared", "skills.json"),
  ];
  for (const candidate of candidates) {
    if (existsSync(/*turbopackIgnore: true*/ candidate)) {
      return candidate;
    }
  }
  throw new Error("Could not locate shared/skills.json");
}

function getItems(): SkillTaxonomyItem[] {
  if (!cachedItems) {
    const raw = JSON.parse(
      readFileSync(/*turbopackIgnore: true*/ resolveSkillsFile(), "utf8"),
    ) as unknown;
    cachedItems = z.array(SkillTaxonomyItemSchema).parse(raw);
  }
  return cachedItems;
}

function getAliasMap(): Map<string, string> {
  if (cachedMap) {
    return cachedMap;
  }
  const items = getItems();
  const map = new Map<string, string>();
  for (const item of items) {
    map.set(item.name.toLowerCase(), item.name);
    for (const alias of item.aliases) {
      const cleaned = alias.trim().toLowerCase();
      if (cleaned) {
        map.set(cleaned, item.name);
      }
    }
  }
  cachedMap = map;
  return map;
}

/** Normalize raw extracted skills against shared/skills.json into canonical skills and unknowns. */
export function normalizeExtractedSkills(rawSkills: string[]): {
  skills: string[];
  other: string[];
} {
  const aliasMap = getAliasMap();
  const canonicalSet = new Set<string>();
  const otherSet = new Set<string>();

  for (const raw of rawSkills) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const match = aliasMap.get(trimmed.toLowerCase());
    if (match) {
      canonicalSet.add(match);
    } else {
      otherSet.add(trimmed);
    }
  }

  return {
    skills: Array.from(canonicalSet),
    other: Array.from(otherSet),
  };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

interface SkillFinder {
  ci: RegExp | null;
  cs: RegExp | null;
  ciLookup: Map<string, string>;
  order: string[];
}

let cachedFinder: SkillFinder | null = null;

function getFinder(): SkillFinder {
  if (!cachedFinder) {
    const items = getItems();
    const ciLookup = new Map<string, string>();
    const csTerms: string[] = [];
    for (const item of items) {
      if (item.name === "Go") csTerms.push(item.name);
      else ciLookup.set(item.name.toLowerCase(), item.name);
      for (const alias of item.aliases) {
        const cleaned = alias.trim();
        if (cleaned) ciLookup.set(cleaned.toLowerCase(), item.name);
      }
    }
    const build = (terms: string[], flags: string) =>
      terms.length === 0
        ? null
        : new RegExp(
            `(?<![A-Za-z0-9_])(?:${[...terms].sort((a, b) => b.length - a.length).map(escapeRegExp).join("|")})(?![A-Za-z0-9_])`,
            flags,
          );
    cachedFinder = {
      ci: build([...ciLookup.keys()], "gi"),
      cs: build(csTerms, "g"),
      ciLookup,
      order: items.map((i) => i.name),
    };
  }
  return cachedFinder;
}

export interface SkillMatch {
  /** Canonical skill name from shared/skills.json, e.g. "AWS". */
  skill: string;
  /** The words as written in the text, e.g. "Amazon Web Services". */
  text: string;
  start: number;
  end: number;
}

/** Every skill mention in the text with its position, in text order (same matching rules as findSkillsInText). */
export function findSkillMatches(text: string): SkillMatch[] {
  if (!text.trim()) return [];
  const finder = getFinder();
  const out: SkillMatch[] = [];
  for (const m of text.matchAll(finder.ci ?? /$^/g)) {
    const skill = finder.ciLookup.get(m[0].toLowerCase());
    if (skill) out.push({ skill, text: m[0], start: m.index, end: m.index + m[0].length });
  }
  for (const m of text.matchAll(finder.cs ?? /$^/g)) {
    out.push({ skill: m[0], text: m[0], start: m.index, end: m.index + m[0].length });
  }
  return out.sort((a, b) => a.start - b.start);
}

/**
 * Rule-based skill extraction: whole-word matches of skill names and aliases, the same rules the pipeline
 * uses for job descriptions (pipeline/skills.py). "Go" must match case exactly so the verb "go" is ignored.
 * Used when Gemini is unavailable or over budget.
 */
export function findSkillsInText(text: string): string[] {
  if (!text.trim()) return [];
  const found = new Set(findSkillMatches(text).map((m) => m.skill));
  return getFinder().order.filter((name) => found.has(name));
}
