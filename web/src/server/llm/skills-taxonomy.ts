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

let cachedFinder: { ci: RegExp | null; cs: RegExp | null; ciLookup: Map<string, string>; order: string[] } | null = null;

/**
 * Rule-based skill extraction: whole-word matches of skill names and aliases, the same rules the pipeline
 * uses for job descriptions (pipeline/skills.py). "Go" must match case exactly so the verb "go" is ignored.
 * Used when Gemini is unavailable or over budget.
 */
export function findSkillsInText(text: string): string[] {
  if (!text.trim()) return [];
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
  const found = new Set<string>();
  for (const m of text.matchAll(cachedFinder.ci ?? /$^/g)) {
    const canonical = cachedFinder.ciLookup.get(m[0].toLowerCase());
    if (canonical) found.add(canonical);
  }
  for (const m of text.matchAll(cachedFinder.cs ?? /$^/g)) found.add(m[0]);
  return cachedFinder.order.filter((name) => found.has(name));
}
