-- 0003_seed_sources.sql: Seed initial supported public job-board sources

INSERT INTO sources (name, kind, base_url, enabled)
VALUES
  ('greenhouse', 'api', 'https://boards-api.greenhouse.io/v1/boards', true),
  ('lever', 'api', 'https://api.lever.co/v0/postings', true)
ON CONFLICT (name) DO NOTHING;
