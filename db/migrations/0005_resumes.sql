-- 0005_resumes.sql: Up to 4 saved resumes per user, each with its own text, skills and last score.
-- The active resume's selected skills are copied into user_profiles.skills, which ranking already reads.
-- Additive only: existing rows are copied, nothing is changed or removed.

CREATE TABLE IF NOT EXISTS resumes (
  id bigserial PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL,
  resume_text text NOT NULL,
  -- Every canonical skill found in the resume.
  extracted_skills text[] NOT NULL DEFAULT '{}',
  -- The skills the user chose to rank with (a subset of, or additions to, extracted_skills).
  selected_skills text[] NOT NULL DEFAULT '{}',
  score_role text,
  score_result jsonb,
  scored_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_resumes_user ON resumes (user_id, created_at);

ALTER TABLE user_profiles
  ADD COLUMN IF NOT EXISTS active_resume_id bigint REFERENCES resumes(id) ON DELETE SET NULL;

-- Carry over each user's current resume text as their first saved resume, and make it active.
INSERT INTO resumes (user_id, name, resume_text, extracted_skills, selected_skills, created_at, updated_at)
SELECT p.user_id, 'My resume', p.resume_text, p.skills, p.skills, p.updated_at, p.updated_at
FROM user_profiles p
WHERE btrim(coalesce(p.resume_text, '')) <> ''
  AND NOT EXISTS (SELECT 1 FROM resumes r WHERE r.user_id = p.user_id);

UPDATE user_profiles p
SET active_resume_id = r.id
FROM resumes r
WHERE r.user_id = p.user_id
  AND p.active_resume_id IS NULL;
