import "server-only";

import { z } from "zod";

import { query, withTransaction, type QueryFn } from "@/server/db";
import { LEARN_CHANGE_KINDS, ParsedPreferencesSchema, type ParsedPreferences } from "@/server/llm/schemas";
import { filterTermPatternSource, normalizeFilterTerm } from "@/server/ranking/score";

import {
  applyChange,
  changeMatchesRankable,
  isAlreadySet,
  revertChange,
  type DecidedJob,
  type Evidence,
  type PreferenceChange,
} from "./changes";

/** Most recent decisions read for one analysis (older choices say less about what the user wants now). */
export const MAX_DECIDED_JOBS = 400;
/** Longest stretch of a description read per job. */
const MAX_DESCRIPTION_CHARS = 20_000;
const MAX_HISTORY = 50;

export class LearnConflictError extends Error {
  readonly status = 409;
  readonly code = "CONFLICT";
}

export class LearnNotFoundError extends Error {
  readonly status = 404;
  readonly code = "NOT_FOUND";
}

const CountsRowSchema = z.object({ liked: z.coerce.number().int(), passed: z.coerce.number().int() });

/** How many matches the user saved or applied to, and how many they dismissed. */
export async function countChoices(userId: string): Promise<{ liked: number; passed: number }> {
  const rows = await query(
    `
    SELECT
      count(*) FILTER (WHERE status IN ('saved', 'applied')) AS liked,
      count(*) FILTER (WHERE status = 'dismissed') AS passed
    FROM matches
    WHERE user_id = $1::uuid;
    `,
    [userId],
    CountsRowSchema,
  );
  return rows[0] ?? { liked: 0, passed: 0 };
}

const DecidedRowSchema = z.object({
  match_id: z.coerce.number().int(),
  status: z.enum(["saved", "applied", "dismissed"]),
  title: z.string(),
  company_name: z.string(),
  location: z.string().nullable(),
  is_remote: z.boolean(),
  skills: z.array(z.string()),
  description: z.string(),
});

/** The user's saved, applied and dismissed jobs, most recently decided first. */
export async function loadDecidedJobs(userId: string): Promise<DecidedJob[]> {
  const rows = await query(
    `
    SELECT m.id AS match_id, m.status, j.title, c.name AS company_name, j.location, j.is_remote, j.skills,
           left(j.description_text, ${MAX_DESCRIPTION_CHARS}) AS description
    FROM matches m
    JOIN jobs j ON j.id = m.job_id
    JOIN companies c ON c.id = j.company_id
    WHERE m.user_id = $1::uuid AND m.status IN ('saved', 'applied', 'dismissed')
    ORDER BY m.updated_at DESC, m.id DESC
    LIMIT ${MAX_DECIDED_JOBS};
    `,
    [userId],
    DecidedRowSchema,
  );
  return rows.map((r) => ({
    matchId: r.match_id,
    liked: r.status !== "dismissed",
    title: r.title,
    company: r.company_name,
    location: r.location,
    isRemote: r.is_remote,
    skills: r.skills,
    description: r.description,
  }));
}

const VisibleRowSchema = z.object({
  title: z.string(),
  company_name: z.string(),
  location: z.string().nullable(),
  is_remote: z.boolean(),
  skills: z.array(z.string()),
  term_mentions: z.record(z.string(), z.coerce.number()),
});

/**
 * For each change, how many of the user's current matches (shown, not dismissed) it would hide or boost. The SQL
 * only counts description mentions (same pattern as the ranker); the decision itself is the ranker's code.
 */
export async function countImpact(userId: string, changes: PreferenceChange[]): Promise<number[]> {
  if (changes.length === 0) return [];
  const terms = [
    ...new Set(
      changes
        .filter((c) => c.kind === "avoid_term" || c.kind === "exclude_industry")
        .map((c) => normalizeFilterTerm(c.value))
        .filter(Boolean),
    ),
  ];
  const rows = await query(
    `
    SELECT j.title, c.name AS company_name, j.location, j.is_remote, j.skills,
      COALESCE(
        (
          SELECT jsonb_object_agg(t.term, (SELECT count(*) FROM regexp_matches(lower(j.description_text), t.pattern, 'g')))
          FROM unnest($2::text[], $3::text[]) AS t(term, pattern)
        ),
        '{}'::jsonb
      ) AS term_mentions
    FROM matches m
    JOIN jobs j ON j.id = m.job_id
    JOIN companies c ON c.id = j.company_id
    WHERE m.user_id = $1::uuid AND m.filtered_out = false AND m.status <> 'dismissed';
    `,
    [userId, terms, terms.map(filterTermPatternSource)],
    VisibleRowSchema,
  );
  return changes.map(
    (change) =>
      rows.filter((r) =>
        changeMatchesRankable(
          {
            title: r.title,
            companyName: r.company_name,
            location: r.location,
            isRemote: r.is_remote,
            skills: r.skills,
            descriptionTermMentions: r.term_mentions,
          },
          change,
        ),
      ).length,
  );
}

const DecisionRowSchema = z.object({
  id: z.coerce.number().int(),
  kind: z.enum(LEARN_CHANGE_KINDS),
  value: z.string(),
  previous_value: z.string().nullable(),
  evidence: z.unknown(),
  decision: z.enum(["applied", "rejected", "undone"]),
  decided_at: z.coerce.date(),
});

export type DecisionRow = z.infer<typeof DecisionRowSchema>;

const DECISION_COLUMNS = "id, kind, value, previous_value, evidence, decision, decided_at";

/** Past decisions, newest first. */
export async function listDecisions(userId: string): Promise<DecisionRow[]> {
  return query(
    `SELECT ${DECISION_COLUMNS} FROM preference_suggestions WHERE user_id = $1::uuid ORDER BY decided_at DESC, id DESC LIMIT ${MAX_HISTORY};`,
    [userId],
    DecisionRowSchema,
  );
}

const PrefsRowSchema = z.object({
  raw_text: z.string(),
  parsed: ParsedPreferencesSchema,
  version: z.coerce.number().int(),
  updated_at: z.coerce.date(),
});

export interface SavedPreferences {
  rawText: string;
  parsed: ParsedPreferences;
  version: number;
  updatedAt: string;
}

function toSaved(row: z.infer<typeof PrefsRowSchema>): SavedPreferences {
  return { rawText: row.raw_text, parsed: row.parsed, version: row.version, updatedAt: row.updated_at.toISOString() };
}

/** The preferences row, locked until the transaction ends (created with defaults when missing). */
async function lockPreferences(tx: QueryFn, userId: string): Promise<z.infer<typeof PrefsRowSchema>> {
  await tx(
    "INSERT INTO preferences (user_id, parsed) VALUES ($1::uuid, $2::jsonb) ON CONFLICT (user_id) DO NOTHING RETURNING user_id;",
    [userId, JSON.stringify(ParsedPreferencesSchema.parse({}))],
    z.unknown(),
  );
  const rows = await tx(
    "SELECT raw_text, parsed, version, updated_at FROM preferences WHERE user_id = $1::uuid FOR UPDATE;",
    [userId],
    PrefsRowSchema,
  );
  return rows[0];
}

async function savePreferences(tx: QueryFn, userId: string, parsed: ParsedPreferences): Promise<SavedPreferences> {
  const rows = await tx(
    `UPDATE preferences SET parsed = $2::jsonb, version = version + 1, updated_at = now()
     WHERE user_id = $1::uuid RETURNING raw_text, parsed, version, updated_at;`,
    [userId, JSON.stringify(parsed)],
    PrefsRowSchema,
  );
  return toSaved(rows[0]);
}

/** Counts kept with a decision (never the matching job ids or any text from the model). */
function storedEvidence(evidence: Evidence) {
  return {
    liked: { hits: evidence.liked.hits, total: evidence.liked.total },
    passed: { hits: evidence.passed.hits, total: evidence.passed.total },
  };
}

async function upsertDecision(
  tx: QueryFn,
  userId: string,
  change: PreferenceChange,
  decision: "applied" | "rejected",
  evidence: Evidence,
  previousValue: string | null,
): Promise<DecisionRow> {
  const rows = await tx(
    `
    INSERT INTO preference_suggestions (user_id, kind, value, previous_value, evidence, decision)
    VALUES ($1::uuid, $2, $3, $4, $5::jsonb, $6)
    ON CONFLICT (user_id, kind, lower(value)) DO UPDATE SET
      value = EXCLUDED.value,
      previous_value = EXCLUDED.previous_value,
      evidence = EXCLUDED.evidence,
      decision = EXCLUDED.decision,
      decided_at = now()
    RETURNING ${DECISION_COLUMNS};
    `,
    [userId, change.kind, change.value, previousValue, JSON.stringify(storedEvidence(evidence)), decision],
    DecisionRowSchema,
  );
  return rows[0];
}

/** Make the change and record it, in one transaction. Refused when the preferences already contain it. */
export async function applySuggestion(
  userId: string,
  change: PreferenceChange,
  evidence: Evidence,
): Promise<{ preferences: SavedPreferences; decision: DecisionRow }> {
  return withTransaction(async (tx) => {
    const current = await lockPreferences(tx, userId);
    if (isAlreadySet(current.parsed, change)) throw new LearnConflictError("Your preferences already include this.");
    const previous = change.kind === "set_work_mode" ? current.parsed.work_mode : null;
    const preferences = await savePreferences(tx, userId, applyChange(current.parsed, change));
    const decision = await upsertDecision(tx, userId, change, "applied", evidence, previous);
    return { preferences, decision };
  });
}

/** Record "Not for me": the change is not suggested again. Preferences are not touched. */
export async function rejectSuggestion(userId: string, change: PreferenceChange, evidence: Evidence): Promise<DecisionRow> {
  return withTransaction((tx) => upsertDecision(tx, userId, change, "rejected", evidence, null));
}

/**
 * Take a decision back. An applied change is removed from the preferences and marked undone (so it is not suggested
 * again); a rejected or undone one is forgotten, so it may be suggested again.
 */
export async function undoDecision(
  userId: string,
  decisionId: number,
): Promise<{ preferences: SavedPreferences | null; decision: DecisionRow | null }> {
  return withTransaction(async (tx) => {
    const rows = await tx(
      `SELECT ${DECISION_COLUMNS} FROM preference_suggestions WHERE id = $1::bigint AND user_id = $2::uuid FOR UPDATE;`,
      [decisionId, userId],
      DecisionRowSchema,
    );
    const row = rows[0];
    if (!row) throw new LearnNotFoundError("Decision not found");
    if (row.decision !== "applied") {
      await tx("DELETE FROM preference_suggestions WHERE id = $1::bigint RETURNING id;", [row.id], z.unknown());
      return { preferences: null, decision: null };
    }
    const current = await lockPreferences(tx, userId);
    const change = { kind: row.kind, value: row.value };
    const preferences = await savePreferences(tx, userId, revertChange(current.parsed, change, row.previous_value));
    const updated = await tx(
      `UPDATE preference_suggestions SET decision = 'undone', decided_at = now() WHERE id = $1::bigint RETURNING ${DECISION_COLUMNS};`,
      [row.id],
      DecisionRowSchema,
    );
    return { preferences, decision: updated[0] };
  });
}

/** A decision as the API returns it. */
export function toDecisionItem(row: DecisionRow) {
  const evidence = StoredEvidenceSchema.safeParse(row.evidence);
  return {
    id: row.id,
    kind: row.kind,
    value: row.value,
    decision: row.decision,
    decidedAt: row.decided_at.toISOString(),
    evidence: evidence.success ? evidence.data : null,
  };
}

const EvidenceCountSchema = z.object({ hits: z.number().int(), total: z.number().int() });
const StoredEvidenceSchema = z.object({ liked: EvidenceCountSchema, passed: EvidenceCountSchema });
