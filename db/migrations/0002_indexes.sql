-- 0002_indexes.sql: Core query indexes and foreign-key indexes

-- Core indexes from docs/PHASES.md
CREATE INDEX IF NOT EXISTS idx_jobs_content_hash ON jobs (content_hash);
CREATE INDEX IF NOT EXISTS idx_jobs_status_last_seen_at ON jobs (status, last_seen_at);
CREATE INDEX IF NOT EXISTS idx_jobs_company_id ON jobs (company_id);
CREATE INDEX IF NOT EXISTS idx_job_flags_job_id ON job_flags (job_id);
CREATE INDEX IF NOT EXISTS idx_matches_user_filtered_score ON matches (user_id, filtered_out, score DESC);
CREATE INDEX IF NOT EXISTS idx_llm_cache_task_created_at ON llm_cache (task, created_at);
CREATE INDEX IF NOT EXISTS idx_llm_events_created_at_cache_hit ON llm_events (created_at, cache_hit);

-- Foreign-key indexes per docs/agent/CODING_STANDARDS.md
CREATE INDEX IF NOT EXISTS idx_companies_source_id ON companies (source_id);
CREATE INDEX IF NOT EXISTS idx_jobs_source_id ON jobs (source_id);
CREATE INDEX IF NOT EXISTS idx_jobs_canonical_job_id ON jobs (canonical_job_id);
CREATE INDEX IF NOT EXISTS idx_matches_job_id ON matches (job_id);
CREATE INDEX IF NOT EXISTS idx_llm_events_user_id ON llm_events (user_id);
