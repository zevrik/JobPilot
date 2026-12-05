-- 0008_preference_suggestions.sql: what the user decided about suggested preference changes. JobPilot suggests a
-- change from patterns in the jobs the user saved or dismissed; suggestions are computed on demand and never
-- stored. Only the user's decision is kept, so a turned-down suggestion is not offered again and an applied one can
-- be undone. Additive only: a new table, nothing else changes.

CREATE TABLE IF NOT EXISTS preference_suggestions (
  id bigserial PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (
    kind IN ('avoid_term', 'exclude_industry', 'exclude_company', 'add_role', 'add_skill', 'set_work_mode')
  ),
  value text NOT NULL CHECK (char_length(value) BETWEEN 1 AND 100),
  -- set_work_mode only: the work mode before the change, restored by undo.
  previous_value text,
  -- The counts behind the suggestion when it was decided (saved and dismissed jobs that match the change).
  evidence jsonb NOT NULL,
  decision text NOT NULL CHECK (decision IN ('applied', 'rejected', 'undone')),
  decided_at timestamptz NOT NULL DEFAULT now()
);

-- One decision per change (deciding again replaces it), compared without case like the filters themselves.
-- Its leading user_id column also serves the foreign key.
CREATE UNIQUE INDEX IF NOT EXISTS uq_preference_suggestions_change
  ON preference_suggestions (user_id, kind, lower(value));
