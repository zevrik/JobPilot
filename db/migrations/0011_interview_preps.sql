-- 0011_interview_preps.sql: Interview prep for one saved job: likely questions (AI, tied to topics listed by code)
-- and the user's last scored practice answers. One row per match: making new questions replaces it.
-- Additive only: a new table, nothing else changes.

CREATE TABLE IF NOT EXISTS interview_preps (
  id bigserial PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  match_id bigint NOT NULL UNIQUE REFERENCES matches(id) ON DELETE CASCADE,
  -- Topics, questions and the model used (see web/src/server/interview/run.ts).
  result jsonb NOT NULL,
  -- Practice turns by question id: the scored answer and, if answered, the follow-up.
  answers jsonb NOT NULL DEFAULT '{}'::jsonb,
  -- Answers scored over the row's life, kept as a column so practice use can be measured without reading the JSON.
  answers_scored integer NOT NULL DEFAULT 0 CHECK (answers_scored >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_interview_preps_user ON interview_preps (user_id, updated_at DESC);
