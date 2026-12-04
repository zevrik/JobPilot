import "server-only";

import { z } from "zod";

import { query, withTransaction, type QueryFn } from "@/server/db";

/** Saved resumes per user; a 5th upload is refused until one is deleted. */
export const RESUME_LIMIT = 4;

export class ResumeLimitError extends Error {
  readonly status = 409;
  readonly code = "RESUME_LIMIT";
  constructor() {
    super(`You can save up to ${RESUME_LIMIT} resumes. Delete one to upload another.`);
  }
}

export class ResumeNotFoundError extends Error {
  readonly status = 404;
  readonly code = "NOT_FOUND";
  constructor() {
    super("Resume not found");
  }
}

const ResumeRowSchema = z.object({
  id: z.coerce.number().int(),
  name: z.string(),
  resume_text: z.string(),
  extracted_skills: z.array(z.string()),
  selected_skills: z.array(z.string()),
  score_role: z.string().nullable(),
  score_result: z.unknown().nullable(),
  scored_at: z.coerce.date().nullable(),
  created_at: z.coerce.date(),
  active: z.boolean(),
});
type ResumeRow = z.infer<typeof ResumeRowSchema>;

const COLUMNS = `
  r.id, r.name, r.resume_text, r.extracted_skills, r.selected_skills, r.score_role, r.score_result,
  r.scored_at, r.created_at, (p.active_resume_id IS NOT DISTINCT FROM r.id) AS active`;
const FROM = `FROM resumes r LEFT JOIN user_profiles p ON p.user_id = r.user_id`;

export interface ResumeDto {
  id: number;
  name: string;
  chars: number;
  extractedSkills: string[];
  selectedSkills: string[];
  active: boolean;
  createdAt: string;
  scoreRole: string | null;
  scoredAt: string | null;
  /** Last saved ResumeScoreData for scoreRole, or null if never scored. */
  lastScore: unknown;
}

function toDto(row: ResumeRow): ResumeDto {
  return {
    id: row.id,
    name: row.name,
    chars: row.resume_text.length,
    extractedSkills: row.extracted_skills,
    selectedSkills: row.selected_skills,
    active: row.active,
    createdAt: row.created_at.toISOString(),
    scoreRole: row.score_role,
    scoredAt: row.scored_at?.toISOString() ?? null,
    lastScore: row.score_result,
  };
}

export async function listResumes(userId: string): Promise<ResumeDto[]> {
  const rows = await query(`SELECT ${COLUMNS} ${FROM} WHERE r.user_id = $1::uuid ORDER BY r.created_at, r.id;`, [userId], ResumeRowSchema);
  return rows.map(toDto);
}

async function getRow(tx: QueryFn, userId: string, id: number): Promise<ResumeRow> {
  const rows = await tx(`SELECT ${COLUMNS} ${FROM} WHERE r.user_id = $1::uuid AND r.id = $2::bigint;`, [userId, id], ResumeRowSchema);
  if (!rows[0]) throw new ResumeNotFoundError();
  return rows[0];
}

/** Name, text and skills of one resume, for scoring and tailoring. */
export async function getResumeForScoring(
  userId: string,
  id: number,
): Promise<{ name: string; text: string; skills: string[] }> {
  const row = await getRow(query, userId, id);
  return { name: row.name, text: row.resume_text, skills: row.extracted_skills };
}

/** Makes a resume the one ranking uses: its text and selected skills go into user_profiles. */
async function activate(tx: QueryFn, userId: string, id: number): Promise<void> {
  await tx(
    `
    INSERT INTO user_profiles (user_id, resume_text, skills, active_resume_id, updated_at)
    SELECT r.user_id, r.resume_text, r.selected_skills, r.id, now() FROM resumes r
    WHERE r.user_id = $1::uuid AND r.id = $2::bigint
    ON CONFLICT (user_id) DO UPDATE SET
      resume_text = EXCLUDED.resume_text,
      skills = EXCLUDED.skills,
      active_resume_id = EXCLUDED.active_resume_id,
      updated_at = now()
    RETURNING user_id;
    `,
    [userId, id],
    z.object({ user_id: z.string() }),
  );
}

/**
 * Saves a new resume (all extracted skills selected). It becomes active when the user has no active resume yet,
 * so the first upload immediately feeds ranking. Serialized per user so two uploads cannot pass the limit.
 */
export async function createResume(
  userId: string,
  input: { name: string; text: string; skills: string[] },
): Promise<ResumeDto> {
  return withTransaction(async (tx) => {
    await tx("SELECT pg_advisory_xact_lock(hashtext($1)) AS locked;", [`resumes:${userId}`], z.object({ locked: z.unknown() }));
    const [{ n }] = await tx("SELECT count(*)::int AS n FROM resumes WHERE user_id = $1::uuid;", [userId], z.object({ n: z.number() }));
    if (n >= RESUME_LIMIT) throw new ResumeLimitError();

    const [{ id }] = await tx(
      `INSERT INTO resumes (user_id, name, resume_text, extracted_skills, selected_skills)
       VALUES ($1::uuid, $2, $3, $4::text[], $4::text[]) RETURNING id;`,
      [userId, input.name.slice(0, 120), input.text, input.skills],
      z.object({ id: z.coerce.number().int() }),
    );
    const [{ has_active }] = await tx(
      "SELECT EXISTS (SELECT 1 FROM user_profiles WHERE user_id = $1::uuid AND active_resume_id IS NOT NULL) AS has_active;",
      [userId],
      z.object({ has_active: z.boolean() }),
    );
    if (!has_active) await activate(tx, userId, id);
    return toDto(await getRow(tx, userId, id));
  });
}

/** Rename, change selected skills, and/or make active. Changing the active resume's skills updates ranking too. */
export async function updateResume(
  userId: string,
  id: number,
  patch: { name?: string; selectedSkills?: string[]; activate?: boolean },
): Promise<ResumeDto> {
  return withTransaction(async (tx) => {
    const current = await getRow(tx, userId, id);
    if (patch.name !== undefined || patch.selectedSkills !== undefined) {
      await tx(
        `UPDATE resumes SET name = COALESCE($3, name), selected_skills = COALESCE($4::text[], selected_skills), updated_at = now()
         WHERE user_id = $1::uuid AND id = $2::bigint RETURNING id;`,
        [userId, id, patch.name?.slice(0, 120) ?? null, patch.selectedSkills ?? null],
        z.object({ id: z.unknown() }),
      );
    }
    if (patch.activate || (current.active && patch.selectedSkills !== undefined)) await activate(tx, userId, id);
    return toDto(await getRow(tx, userId, id));
  });
}

/** Deletes a resume. If it was active, the newest remaining resume becomes active; with none left, the
 * profile keeps its current skills so ranking does not suddenly change. */
export async function deleteResume(userId: string, id: number): Promise<void> {
  await withTransaction(async (tx) => {
    const current = await getRow(tx, userId, id);
    await tx("DELETE FROM resumes WHERE user_id = $1::uuid AND id = $2::bigint RETURNING id;", [userId, id], z.object({ id: z.unknown() }));
    if (current.active) {
      const next = await tx(
        "SELECT id FROM resumes WHERE user_id = $1::uuid ORDER BY created_at DESC, id DESC LIMIT 1;",
        [userId],
        z.object({ id: z.coerce.number().int() }),
      );
      if (next[0]) await activate(tx, userId, next[0].id);
    }
  });
}

/** Stores the latest score (one per resume: the last role it was scored for). */
export async function saveResumeScore(userId: string, id: number, role: string, result: unknown): Promise<void> {
  await query(
    `UPDATE resumes SET score_role = $3, score_result = $4::jsonb, scored_at = now()
     WHERE user_id = $1::uuid AND id = $2::bigint RETURNING id;`,
    [userId, id, role, JSON.stringify(result)],
    z.object({ id: z.unknown() }),
  );
}

/** Keeps the active resume in step when the Profile page edits resume text or skills directly. */
export async function syncActiveResumeFromProfile(
  tx: QueryFn,
  userId: string,
  update: { resumeText?: string; skills?: string[]; extracted?: boolean },
): Promise<void> {
  await tx(
    `
    UPDATE resumes r SET
      resume_text = COALESCE($2, r.resume_text),
      selected_skills = COALESCE($3::text[], r.selected_skills),
      extracted_skills = CASE WHEN $4 THEN COALESCE($3::text[], r.extracted_skills) ELSE r.extracted_skills END,
      updated_at = now()
    FROM user_profiles p
    WHERE p.user_id = $1::uuid AND r.id = p.active_resume_id
    RETURNING r.id;
    `,
    [userId, update.resumeText ?? null, update.skills ?? null, update.extracted === true],
    z.object({ id: z.unknown() }),
  );
}
