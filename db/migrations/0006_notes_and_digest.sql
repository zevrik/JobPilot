-- 0006_notes_and_digest.sql: Private notes and an applied date on each match, and an opt-in weekly email.
-- Additive only: new nullable or defaulted columns, nothing is changed or removed.

-- When the user applied (set when a match moves to "applied", editable) and their own notes on the job.
-- Existing applied matches keep a NULL date: matches.updated_at also changes on every refresh, so it is not
-- a reliable applied date.
ALTER TABLE matches
  ADD COLUMN IF NOT EXISTS applied_at timestamptz,
  ADD COLUMN IF NOT EXISTS notes text CHECK (notes IS NULL OR char_length(notes) <= 2000);

-- Weekly "new jobs for you" email. Off until the user turns it on in Settings.
-- digest_token identifies the user in the email's unsubscribe link without signing in.
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS digest_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS digest_token uuid NOT NULL DEFAULT gen_random_uuid(),
  ADD COLUMN IF NOT EXISTS digest_last_sent_at timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_digest_token ON users (digest_token);
CREATE INDEX IF NOT EXISTS idx_users_digest_enabled ON users (digest_last_sent_at NULLS FIRST) WHERE digest_enabled;
