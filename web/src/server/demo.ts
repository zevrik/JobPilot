import "server-only";

import { z } from "zod";

import { query } from "@/server/db";
import { ParsedPreferencesSchema, type ParsedPreferences } from "@/server/llm/schemas";
import { DECODING_DETAIL_SQL, toJobDecoding } from "@/server/decoder/result";
import { MATCH_LIST_SELECT, MatchListRowSchema, toMatchListItem } from "@/server/matches/list";

/** Fixed identity of the seeded public demo user. No Firebase account has this uid. */
export const DEMO_FIREBASE_UID = "demo-public";

export const DEMO_PREFERENCES_TEXT =
  "Senior or mid-level software engineer working on backend or full-stack products. Python or TypeScript, PostgreSQL, cloud infrastructure. Remote or hybrid is fine. No gambling or crypto companies.";

export const DEMO_PREFERENCES: ParsedPreferences = {
  roles: ["Software Engineer", "Backend Engineer", "Full Stack Engineer"],
  seniority: ["senior", "mid"],
  work_mode: "any",
  locations: [],
  must_have_skills: ["Python", "PostgreSQL"],
  nice_to_have_skills: ["TypeScript", "AWS", "Docker", "Kubernetes", "React"],
  excluded_industries: ["gambling", "crypto"],
  excluded_companies: [],
  excluded_terms: [],
  min_salary: null,
  employment_types: [],
};

export const DEMO_SKILLS = ["Python", "TypeScript", "PostgreSQL", "SQL", "Docker", "AWS", "React", "FastAPI", "Git"];

const DemoUserSchema = z.object({
  id: z.string().uuid(),
  raw_text: z.string().nullable(),
  parsed: z.unknown().nullable(),
  skills: z.array(z.string()).nullable(),
});

/** Descriptions are trimmed so the public page stays light. */
const DESCRIPTION_CHARS = 2500;

const FilteredCountSchema = z.object({ reason: z.string(), count: z.coerce.number().int() });

/**
 * Read-only snapshot of the demo user's precomputed matches. Pure SQL: it never calls Gemini,
 * the ranker, or any write path, so loading /demo cannot create llm_events rows.
 */
export async function loadDemoSnapshot(limit = 20) {
  const users = await query(
    `
    SELECT u.id, p.raw_text, p.parsed, up.skills
    FROM users u
    LEFT JOIN preferences p ON p.user_id = u.id
    LEFT JOIN user_profiles up ON up.user_id = u.id
    WHERE u.firebase_uid = $1;
    `,
    [DEMO_FIREBASE_UID],
    DemoUserSchema,
  );
  const user = users[0];
  if (!user) return null;

  const [rows, filtered] = await Promise.all([
    query(
      `${MATCH_LIST_SELECT.replace("j.apply_url,", `j.apply_url, left(j.description_text, $3::int) AS description_text, ${DECODING_DETAIL_SQL},`)}
      WHERE m.user_id = $1::uuid AND m.filtered_out = false
      GROUP BY m.id, j.id, c.name
      ORDER BY m.score DESC, m.id ASC
      LIMIT $2;`,
      [user.id, limit, DESCRIPTION_CHARS],
      MatchListRowSchema.extend({ description_text: z.string(), decoding: z.unknown() }),
    ),
    query(
      `
      SELECT split_part(filter_reason, ':', 1) AS reason, COUNT(*) AS count
      FROM matches
      WHERE user_id = $1::uuid AND filtered_out AND filter_reason IS NOT NULL
      GROUP BY 1
      ORDER BY 2 DESC;
      `,
      [user.id],
      FilteredCountSchema,
    ),
  ]);

  const parsed = ParsedPreferencesSchema.safeParse(user.parsed ?? {});
  return {
    preferencesText: user.raw_text ?? "",
    preferences: parsed.success ? parsed.data : null,
    skills: user.skills ?? [],
    matches: rows.map((r) => {
      const item = toMatchListItem(r);
      const text = r.description_text.trimEnd();
      return {
        ...item,
        job: {
          ...item.job,
          descriptionText: text.length >= DESCRIPTION_CHARS ? `${text}…` : text,
          decoding: toJobDecoding(r.decoding),
        },
      };
    }),
    filteredByReason: filtered,
  };
}

export type DemoSnapshot = NonNullable<Awaited<ReturnType<typeof loadDemoSnapshot>>>;
