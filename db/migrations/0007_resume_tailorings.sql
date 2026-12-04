-- 0007_resume_tailorings.sql: Resume bullets tailored to one job by AI, with the fact-check result for each line.
-- One row per (match, resume): tailoring again replaces it. Additive only: a new table, nothing else changes.

CREATE TABLE IF NOT EXISTS resume_tailorings (
  id bigserial PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  match_id bigint NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  resume_id bigint NOT NULL REFERENCES resumes(id) ON DELETE CASCADE,
  -- Original and tailored bullets, per-bullet fact-check issues, models used (see web/src/server/tailor/run.ts).
  result jsonb NOT NULL,
  -- Fact-check counts, kept as columns so the fact-check rate can be measured without reading the JSON.
  bullets_total integer NOT NULL CHECK (bullets_total >= 0),
  bullets_verified integer NOT NULL CHECK (bullets_verified >= 0),
  bullets_check integer NOT NULL CHECK (bullets_check >= 0),
  bullets_unsupported integer NOT NULL CHECK (bullets_unsupported >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (match_id, resume_id)
);

CREATE INDEX IF NOT EXISTS idx_resume_tailorings_user ON resume_tailorings (user_id, created_at DESC);
