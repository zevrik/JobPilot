-- 0009_job_embeddings.sql: meaning-based matching. The nightly pipeline stores one Gemini embedding per active job
-- (title, skills and the requirements part of the description), and a refresh stores how close each job is to the
-- user's profile as matches.meaning_score, shown next to the rule-based score. Ranking does not use it yet.
-- Additive only: the pgvector extension, a new table and a nullable column.

CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS job_embeddings (
  job_id bigint PRIMARY KEY REFERENCES jobs(id) ON DELETE CASCADE,
  -- Vectors from different models are not comparable: readers always filter on the model they use.
  model text NOT NULL,
  -- sha256 of the embedded text, its text version and the model. A different hash means the job is embedded again.
  text_hash text NOT NULL,
  embedding vector(768) NOT NULL,
  embedded_at timestamptz NOT NULL DEFAULT now()
);

-- 0-100, or NULL when the job or the profile has no embedding yet.
ALTER TABLE matches
  ADD COLUMN IF NOT EXISTS meaning_score numeric(5, 2) CHECK (meaning_score BETWEEN 0 AND 100);
