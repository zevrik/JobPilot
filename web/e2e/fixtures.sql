-- E2E fixture data. Loaded by e2e/global-setup.ts into a DISPOSABLE local Postgres only.
-- Company names are fictional. Wipes all app data except `sources` (seeded by migrations).

TRUNCATE users, jobs, companies, pipeline_runs, llm_cache, llm_events RESTART IDENTITY CASCADE;

INSERT INTO companies (name, slug, source_id, board_token)
SELECT 'Northwind Labs', 'greenhouse:northwind-e2e', id, 'northwind-e2e' FROM sources WHERE name = 'greenhouse';

INSERT INTO jobs (
  source_id, external_id, company_id, title, location, is_remote, employment_type, seniority,
  salary_min, salary_max, currency, description_text, skills, apply_url, posted_at,
  first_seen_at, last_seen_at, content_hash, status, quality_score
)
SELECT s.id, v.ext, c.id, v.title, v.location, v.remote, 'full-time', v.seniority,
       v.smin, v.smax, 'USD', v.descr, v.skills, 'https://example.com/jobs/' || v.ext,
       now() - make_interval(days => v.age), now() - make_interval(days => v.age), now(),
       md5(v.ext), 'active', v.quality
FROM sources s
JOIN companies c ON c.slug = 'greenhouse:northwind-e2e'
CROSS JOIN (VALUES
  ('e2e-1', 'Senior Backend Engineer', 'Remote - US', true, 'senior', 140000, 170000, 3,
   ARRAY['Python', 'PostgreSQL', 'Docker'], 100,
   'Build and run backend services in Python on PostgreSQL. You will design APIs, own data models, and ship features with a small product team. Docker and cloud experience help.'),
  ('e2e-2', 'Backend Engineer, Payments', 'Remote', true, NULL, NULL, NULL, 5,
   ARRAY['Python', 'Go', 'PostgreSQL'], 100,
   'Work on payment APIs written in Python and Go with PostgreSQL storage. You will improve reliability and observability of a high-volume service.'),
  ('e2e-3', 'Data Engineer', 'Remote - Europe', true, NULL, NULL, NULL, 10,
   ARRAY['Python', 'SQL', 'AWS'], 100,
   'Build data pipelines in Python and SQL on AWS. Model warehouse tables and keep data fresh and tested for analytics users.'),
  ('e2e-4', 'Frontend Engineer', 'Remote', true, NULL, NULL, NULL, 7,
   ARRAY['TypeScript', 'React'], 100,
   'Build product UI in TypeScript and React. Work closely with design on accessible, responsive interfaces.'),
  ('e2e-5', 'Backend Engineer (On-site)', 'Austin, TX', false, NULL, NULL, NULL, 4,
   ARRAY['Python', 'PostgreSQL'], 100,
   'Python and PostgreSQL backend role in our Austin office, five days a week on site.'),
  ('e2e-6', 'Platform Engineer', 'Remote', true, NULL, NULL, NULL, 90,
   ARRAY['Kubernetes', 'Go'], 70,
   'Operate Kubernetes clusters and write Go tooling for internal developer platforms.')
) AS v(ext, title, location, remote, seniority, smin, smax, age, skills, quality, descr)
WHERE s.name = 'greenhouse';

INSERT INTO job_flags (job_id, flag_type, reason)
SELECT id, 'stale', 'Posting is 90 days old (threshold: 60 days)' FROM jobs WHERE external_id = 'e2e-6';

INSERT INTO pipeline_runs (started_at, finished_at, status, trigger, stats)
VALUES (now() - interval '1 hour', now() - interval '59 minutes', 'ok', 'local',
        '{"fetched": 6, "unique": 6, "exact_duplicates": 0, "near_duplicates": 0, "duration_s": 4.2, "flags_by_type": {"stale": 1}}'::jsonb);
