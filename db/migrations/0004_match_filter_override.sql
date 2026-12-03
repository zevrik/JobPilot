-- 0004_match_filter_override.sql: Persist a user's "Show anyway" choice on a filtered-out match
-- so the next ranking refresh does not hide the job again.

ALTER TABLE matches
  ADD COLUMN IF NOT EXISTS filter_override boolean NOT NULL DEFAULT false;
