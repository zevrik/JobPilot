/**
 * Seed (or re-seed) the public demo user and precompute its matches and top-3 explanations.
 *
 * This is the ONLY place demo explanations are generated. The /demo page reads the stored
 * rows and never calls Gemini. Run from web/:
 *
 *   pnpm seed:demo
 *
 * It uses the same ranking code as POST /api/matches/refresh. With LLM_MODE=live it makes at
 * most 3 Gemini calls (cached, within the daily budget); otherwise it uses mock/fallback output.
 */
import { z } from "zod";

import { closePool, query } from "@/server/db";
import { DEMO_FIREBASE_UID, DEMO_PREFERENCES, DEMO_PREFERENCES_TEXT, DEMO_SKILLS } from "@/server/demo";
import { refreshMatchesForUser } from "@/server/matches/refresh";

async function main() {
  const users = await query(
    `
    INSERT INTO users (firebase_uid, email, display_name)
    VALUES ($1, NULL, 'Demo user')
    ON CONFLICT (firebase_uid) DO UPDATE SET display_name = EXCLUDED.display_name
    RETURNING id;
    `,
    [DEMO_FIREBASE_UID],
    z.object({ id: z.string().uuid() }),
  );
  const userId = users[0].id;

  await query(
    `
    INSERT INTO preferences (user_id, raw_text, parsed, version, updated_at)
    VALUES ($1::uuid, $2, $3::jsonb, 1, now())
    ON CONFLICT (user_id) DO UPDATE SET
      raw_text = EXCLUDED.raw_text, parsed = EXCLUDED.parsed,
      version = preferences.version + 1, updated_at = now()
    RETURNING user_id;
    `,
    [userId, DEMO_PREFERENCES_TEXT, JSON.stringify(DEMO_PREFERENCES)],
    z.looseObject({}),
  );

  await query(
    `
    INSERT INTO user_profiles (user_id, resume_text, skills, updated_at)
    VALUES ($1::uuid, NULL, $2::text[], now())
    ON CONFLICT (user_id) DO UPDATE SET skills = EXCLUDED.skills, updated_at = now()
    RETURNING user_id;
    `,
    [userId, DEMO_SKILLS],
    z.looseObject({}),
  );

  const result = await refreshMatchesForUser(userId, { includeStale: false, hideRepost: false });
  console.info("[demo-seed]", JSON.stringify(result));
}

main()
  .catch((err: unknown) => {
    console.error("[demo-seed] failed:", err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => closePool());
