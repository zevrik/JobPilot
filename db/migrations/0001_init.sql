-- 0001_init.sql: Initial JobPilot database schema

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE sources (
  id serial PRIMARY KEY,
  name text NOT NULL UNIQUE,
  kind text NOT NULL,
  base_url text NOT NULL,
  enabled boolean NOT NULL DEFAULT true
);

CREATE TABLE companies (
  id serial PRIMARY KEY,
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  source_id integer NOT NULL REFERENCES sources(id),
  board_token text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE jobs (
  id bigserial PRIMARY KEY,
  source_id integer NOT NULL REFERENCES sources(id),
  external_id text NOT NULL,
  company_id integer NOT NULL REFERENCES companies(id),
  title text NOT NULL,
  location text,
  is_remote boolean NOT NULL DEFAULT false,
  employment_type text,
  seniority text,
  salary_min integer,
  salary_max integer,
  currency text,
  description_text text NOT NULL,
  skills text[] NOT NULL DEFAULT '{}',
  apply_url text NOT NULL,
  posted_at timestamptz,
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  content_hash text NOT NULL,
  canonical_job_id bigint REFERENCES jobs(id),
  missed_runs integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'duplicate', 'stale', 'closed')),
  quality_score integer NOT NULL DEFAULT 100,
  UNIQUE (source_id, external_id)
);

CREATE TABLE job_flags (
  id bigserial PRIMARY KEY,
  job_id bigint NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  flag_type text NOT NULL,
  reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (job_id, flag_type)
);

CREATE TABLE pipeline_runs (
  id bigserial PRIMARY KEY,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  status text NOT NULL CHECK (status IN ('running', 'ok', 'failed')),
  trigger text NOT NULL CHECK (trigger IN ('schedule', 'manual', 'local')),
  stats jsonb NOT NULL DEFAULT '{}'::jsonb,
  error text
);

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  firebase_uid text NOT NULL UNIQUE,
  email text,
  display_name text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE user_profiles (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  resume_text text,
  skills text[] NOT NULL DEFAULT '{}',
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE preferences (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  raw_text text NOT NULL DEFAULT '',
  parsed jsonb NOT NULL DEFAULT '{}'::jsonb,
  version integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE matches (
  id bigserial PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  job_id bigint NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  score numeric(5, 2) NOT NULL,
  score_breakdown jsonb NOT NULL DEFAULT '{}'::jsonb,
  explanation jsonb,
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'saved', 'dismissed', 'applied')),
  filtered_out boolean NOT NULL DEFAULT false,
  filter_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, job_id)
);

CREATE TABLE llm_cache (
  key text PRIMARY KEY,
  task text NOT NULL,
  model text NOT NULL,
  prompt_version text NOT NULL,
  response jsonb NOT NULL,
  hit_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_hit_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE llm_events (
  id bigserial PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  task text NOT NULL,
  model text NOT NULL,
  prompt_version text NOT NULL,
  cache_hit boolean NOT NULL,
  status text NOT NULL CHECK (status IN ('ok', 'error', 'budget_blocked', 'fallback_used')),
  latency_ms integer,
  tokens_in integer,
  tokens_out integer
);
