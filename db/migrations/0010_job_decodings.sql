-- 0010_job_decodings.sql: the job posting decoder. The nightly pipeline asks Gemini, once per job (not per user), to
-- split a posting into must-haves and nice-to-haves, name hidden signals (on-call, relocation, visa, ...) and read
-- the salary it states. Every line keeps the quote it came from, and code drops any line whose quote is not in the
-- posting. For jobs that state no salary, code estimates one from similar postings that do.
-- Additive only: one new table and one partial index.

CREATE TABLE IF NOT EXISTS job_decodings (
  job_id bigint PRIMARY KEY REFERENCES jobs(id) ON DELETE CASCADE,
  -- The generation model that read the posting (configuration, recorded per row).
  model text NOT NULL,
  prompt_version text NOT NULL,
  -- '<prompt version>:<md5 of title, location and description>'. A different value (new prompt version or edited
  -- posting) means the job is decoded again.
  text_hash text NOT NULL,
  -- {mustHave: [{item, quote}], niceToHave: [{item, quote}], signals: [{kind, quote}], salary: {...} | null,
  --  dropped: number of AI lines removed because their quote or numbers were not in the posting}
  result jsonb NOT NULL,
  -- Fixed lists in shared/decoder.json; used to find similar postings for the salary estimate.
  role_family text NOT NULL,
  level text NOT NULL,
  -- ISO 3166-1 alpha-2 country of the job, or NULL when the posting does not say (for example "remote, anywhere").
  country text CHECK (country ~ '^[A-Z]{2}$'),
  -- The salary the posting states, checked against its quote.
  salary_min integer CHECK (salary_min > 0),
  salary_max integer CHECK (salary_max > 0),
  salary_currency text CHECK (salary_currency ~ '^[A-Z]{3}$'),
  salary_period text CHECK (salary_period IN ('year', 'month', 'hour')),
  -- For jobs with no stated salary: the median yearly range of at least 5 similar postings that state one.
  estimate_low integer,
  estimate_high integer,
  estimate_currency text,
  estimate_n integer,
  estimate_basis text,
  decoded_at timestamptz NOT NULL DEFAULT now(),
  CHECK (salary_max IS NULL OR salary_min IS NULL OR salary_max >= salary_min),
  CHECK (estimate_high IS NULL OR estimate_low IS NULL OR estimate_high >= estimate_low)
);

-- Similar postings with a stated yearly salary, looked up by role, country and level.
CREATE INDEX IF NOT EXISTS job_decodings_salary_lookup
  ON job_decodings (role_family, country, level)
  WHERE salary_period = 'year' AND salary_min IS NOT NULL;
