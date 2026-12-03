import "server-only";

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";

const SkillTaxonomyItemSchema = z.object({
  name: z.string().min(1),
  aliases: z.array(z.string()).default([]),
});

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

function getAliasMap(): Map<string, string> {
  if (cachedMap) {
    return cachedMap;
  }
  const raw = JSON.parse(
    readFileSync(/*turbopackIgnore: true*/ resolveSkillsFile(), "utf8"),
  ) as unknown;
  const items = z.array(SkillTaxonomyItemSchema).parse(raw);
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
