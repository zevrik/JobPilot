import { MAX_TOPICS, type InterviewTopicInput } from "@/server/llm/prompts/interview";
import { findSkillsInText } from "@/server/llm/skills-taxonomy";

/** A topic an interviewer is likely to probe. Listed by code; the AI must tie every question to one. */
export type InterviewTopic = InterviewTopicInput;

export interface TopicSource {
  job: { title: string; company: string; skills: string[] };
  /** The decoder's must-have lines with the posting's words; empty when the job is not decoded yet. */
  mustHave: { item: string; quote: string }[];
  /** Skills the user has: profile skills, must-haves and nice-to-haves, and skills found in the active resume. */
  heldSkills: string[];
}

const MAX_GAPS = 4;
const MAX_REQUIREMENTS = 4;
const MAX_STRENGTHS = 3;

const lower = (s: string) => s.trim().toLowerCase();

/**
 * Topics for one job, most likely to be asked first: skills the job wants that the user lacks (gaps), other
 * must-haves from the posting that are not on the skill list (requirements), job skills the user has (strengths),
 * and always the role itself (motivation, behaviour). Must-have lines come first because they carry the posting's
 * own words; the job's skill list fills in the rest.
 */
export function buildTopics(src: TopicSource): InterviewTopic[] {
  const held = new Set(src.heldSkills.map(lower));
  const bySkill = new Map<string, Omit<InterviewTopic, "id">>();
  const requirements: Omit<InterviewTopic, "id">[] = [];

  for (const line of src.mustHave) {
    const item = line.item.trim();
    if (!item) continue;
    const skills = findSkillsInText(item);
    if (skills.length === 0) {
      if (requirements.length < MAX_REQUIREMENTS && !requirements.some((r) => lower(r.label) === lower(item))) {
        requirements.push({ kind: "requirement", label: item, quote: line.quote.trim() || null });
      }
      continue;
    }
    for (const skill of skills) {
      if (bySkill.has(lower(skill))) continue;
      bySkill.set(lower(skill), {
        kind: held.has(lower(skill)) ? "strength" : "gap",
        label: skill,
        quote: line.quote.trim() || null,
      });
    }
  }
  for (const skill of src.job.skills) {
    if (!skill.trim() || bySkill.has(lower(skill))) continue;
    bySkill.set(lower(skill), { kind: held.has(lower(skill)) ? "strength" : "gap", label: skill, quote: null });
  }

  const skills = [...bySkill.values()];
  const ordered = [
    ...skills.filter((t) => t.kind === "gap").slice(0, MAX_GAPS),
    ...requirements,
    ...skills.filter((t) => t.kind === "strength").slice(0, MAX_STRENGTHS),
  ].slice(0, MAX_TOPICS - 1);

  return [
    ...ordered.map((t, i) => ({ id: `t${i + 1}`, ...t })),
    { id: "role", kind: "role", label: `${src.job.title} at ${src.job.company}`, quote: null },
  ];
}
