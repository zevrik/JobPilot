import { buildJobText, buildProfileText } from "@/server/embeddings/text";
import { cosine, meaningScore, mockEmbedding } from "@/server/embeddings/vector";
import { findSkillsInText } from "@/server/llm/skills-taxonomy";
import { ParsedPreferencesSchema } from "@/server/llm/schemas";
import { rankJob, type RankableJob } from "@/server/ranking/score";

import type { MatchingCase } from "./matching-cases";

export type EmbedKind = "query" | "document";

export interface EmbedAnswer {
  vectors: number[][];
  model: string;
  cacheHits: number;
  liveRequests: number;
}

export type EmbedFn = (kind: EmbedKind, texts: string[]) => Promise<EmbedAnswer>;

export interface MethodScore {
  /** Fit/not-fit job pairs compared. */
  pairs: number;
  /** Pairs where the fitting job scored higher (a tie counts as half). */
  correct: number;
  /** People whose top-scored job is a fit (a tie at the top counts the share of fits among the tied jobs). */
  topHits: number;
  cases: number;
}

export type Method = "fit" | "words" | "meaning" | "blend";

export interface MatchingResult {
  model: string;
  texts: number;
  cacheHits: number;
  liveRequests: number;
  jobs: number;
  /** Jobs whose text names none of the 42 listed skills. */
  jobsWithoutListedSkills: number;
  methods: Record<Method, MethodScore>;
  /** Per person, the share of pairs each method orders correctly (0-1). */
  cases: { id: string; fit: number; words: number; meaning: number; blend: number }[];
}

const NOW = new Date("2026-12-01T00:00:00Z");

/** A job as the ranker sees it; everything but title and skills is the same for every job, so only those count. */
function rankable(title: string, description: string, index: number): RankableJob {
  return {
    id: index,
    title,
    companyName: "Example",
    location: null,
    isRemote: true,
    employmentType: null,
    seniority: null,
    salaryMin: null,
    salaryMax: null,
    descriptionTermMentions: {},
    // The pipeline extracts listed skills from the posting text the same way.
    skills: findSkillsInText(`${title}\n${description}`),
    postedAt: NOW,
    firstSeenAt: NOW,
    status: "active",
    qualityScore: 100,
    flags: [],
  };
}

function pairScore(scores: number[], fits: boolean[]): { pairs: number; correct: number } {
  let pairs = 0;
  let correct = 0;
  scores.forEach((s, i) => {
    if (!fits[i]) return;
    scores.forEach((t, j) => {
      if (fits[j]) return;
      pairs++;
      correct += s > t ? 1 : s === t ? 0.5 : 0;
    });
  });
  return { pairs, correct };
}

function topHit(scores: number[], fits: boolean[]): number {
  const best = Math.max(...scores);
  const tied = scores.flatMap((s, i) => (s === best ? [i] : []));
  return tied.filter((i) => fits[i]).length / tied.length;
}

/**
 * Score every person's jobs four ways: the rule-based fit score (what ranks jobs today); word overlap between the
 * profile text and the job text (feature hashing, no AI), which shows how much comes just from reading the person's
 * own words and the whole posting; the meaning score (cosine similarity of Gemini embeddings); and a blend of the fit
 * and meaning scores (their average on the 0-100 scale). Plain code; the only AI is the embedding.
 */
export async function scoreMatching(cases: MatchingCase[], embed: EmbedFn): Promise<MatchingResult> {
  const profileTexts = cases.map((c) => buildProfileText(ParsedPreferencesSchema.parse({ roles: c.roles }), c.skills, c.rawText));
  const jobs = cases.flatMap((c) => c.jobs.map((j) => ({ caseId: c.id, job: j, rankable: rankable(j.title, j.description, 0) })));
  const jobTexts = jobs.map(({ job, rankable: r }) => buildJobText(job.title, r.skills, job.description));
  const queries = await embed("query", profileTexts);
  const documents = await embed("document", jobTexts);
  if (queries.model !== documents.model) throw new Error("Profile and job vectors come from different models.");

  const methods: Record<Method, MethodScore> = {
    fit: { pairs: 0, correct: 0, topHits: 0, cases: cases.length },
    words: { pairs: 0, correct: 0, topHits: 0, cases: cases.length },
    meaning: { pairs: 0, correct: 0, topHits: 0, cases: cases.length },
    blend: { pairs: 0, correct: 0, topHits: 0, cases: cases.length },
  };
  const perCase: MatchingResult["cases"] = [];
  let offset = 0;
  cases.forEach((c, ci) => {
    const preferences = ParsedPreferencesSchema.parse({ roles: c.roles });
    const fits = c.jobs.map((j) => j.fit);
    const fit = c.jobs.map((_, k) => rankJob(jobs[offset + k].rankable, preferences, c.skills, {}, NOW).score);
    const cos = c.jobs.map((_, k) => cosine(queries.vectors[ci], documents.vectors[offset + k]));
    const words = c.jobs.map((_, k) => cosine(mockEmbedding(profileTexts[ci]), mockEmbedding(jobTexts[offset + k])));
    const blend = fit.map((f, k) => (f + meaningScore(cos[k])) / 2);
    offset += c.jobs.length;
    const row = { id: c.id, fit: 0, words: 0, meaning: 0, blend: 0 };
    for (const [name, scores] of [["fit", fit], ["words", words], ["meaning", cos], ["blend", blend]] as const) {
      const p = pairScore(scores, fits);
      methods[name].pairs += p.pairs;
      methods[name].correct += p.correct;
      methods[name].topHits += topHit(scores, fits);
      row[name] = p.pairs ? p.correct / p.pairs : 0;
    }
    perCase.push(row);
  });

  return {
    model: documents.model,
    texts: profileTexts.length + jobTexts.length,
    cacheHits: queries.cacheHits + documents.cacheHits,
    liveRequests: queries.liveRequests + documents.liveRequests,
    jobs: jobs.length,
    jobsWithoutListedSkills: jobs.filter((j) => j.rankable.skills.length === 0).length,
    methods,
    cases: perCase,
  };
}
