import type { AgentGrounding, AgentJob, AgentPick } from "@/lib/api-types";

/** A [#123] reference in the answer text. */
const REF = /\[#(\d{1,12})\]/g;
/** A bare #123 (3+ digits): the model sometimes drops the brackets, and it still counts as a citation. */
const BARE_REF = /(?<![[\w#])#(\d{3,12})\b/g;

export interface RawAnswer {
  summary: string;
  picks: { match_id: number; reason: string }[];
}

/**
 * Check every job the answer cites against the jobs the tools returned in this run (`seen`). A pick for an unknown
 * id is dropped, and so is any sentence that cites one, so no claim about an invented or unchecked job survives.
 * Picks carry the job as the tool returned it, so the page shows real data next to the model's reason.
 */
export function groundAnswer(
  raw: RawAnswer,
  seen: ReadonlyMap<number, AgentJob>,
): { answer: { summary: string; picks: AgentPick[] }; grounding: AgentGrounding } {
  const cited = new Set<number>();
  const removed = new Set<number>();
  const known = (id: number) => {
    cited.add(id);
    if (!seen.has(id)) removed.add(id);
    return seen.has(id);
  };
  const clean = (text: string) =>
    text
      .replace(BARE_REF, "[#$1]")
      .split(/(?<=[.!?])\s+/)
      .filter((sentence) => {
        // Check every reference (not just the first bad one), so each unknown id is counted.
        const ids = [...sentence.matchAll(REF)].map((m) => Number(m[1]));
        return ids.map(known).every(Boolean);
      })
      .join(" ")
      .trim();

  const picks: AgentPick[] = [];
  for (const p of raw.picks) {
    const job = known(p.match_id) ? seen.get(p.match_id) : undefined;
    if (!job || picks.some((x) => x.job.id === job.id)) continue;
    picks.push({ job, reason: clean(p.reason) || "Its reason cited a job the agent never looked up, so it was removed." });
  }
  const summary = clean(raw.summary) || "The answer only described jobs the agent never looked up, so it was removed.";
  return {
    answer: { summary, picks },
    grounding: { cited: cited.size, verified: cited.size - removed.size, removed: [...removed].sort((a, b) => a - b) },
  };
}
