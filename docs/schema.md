# JobPilot Database Schema

Managed PostgreSQL on Neon with forward-only plain SQL migrations in `db/migrations/` applied by `db/migrate.mjs` (using `DATABASE_URL_DIRECT` locally for DDL and `DATABASE_URL` pooled for runtime queries).

## Entity Relationship Diagram

```mermaid
erDiagram
  sources ||--o{ companies : "has"
  sources ||--o{ jobs : "ingests"
  companies ||--o{ jobs : "posts"
  jobs ||--o{ jobs : "canonical_job_id"
  jobs ||--o{ job_flags : "flagged_by"
  jobs ||--o| job_embeddings : "embedded_as"
  jobs ||--o| job_decodings : "decoded_as"
  jobs ||--o{ matches : "matched_in"
  users ||--o| user_profiles : "has"
  users ||--o| preferences : "sets"
  users ||--o{ matches : "receives"
  users ||--o{ resumes : "saves"
  users ||--o{ llm_events : "triggers"
  matches ||--o{ resume_tailorings : "tailored_for"
  resumes ||--o{ resume_tailorings : "tailored_from"
  matches ||--o| interview_preps : "prepared_for"
  users ||--o{ preference_suggestions : "decides"

  sources {
    serial id PK
    text name UK
    text kind
    text base_url
    boolean enabled
  }

  companies {
    serial id PK
    text name
    text slug UK
    integer source_id FK
    text board_token
    timestamptz created_at
  }

  jobs {
    bigserial id PK
    integer source_id FK
    text external_id
    integer company_id FK
    text title
    text location
    boolean is_remote
    text employment_type
    text seniority
    integer salary_min
    integer salary_max
    text currency
    text description_text
    text_array skills
    text apply_url
    timestamptz posted_at
    timestamptz first_seen_at
    timestamptz last_seen_at
    text content_hash
    bigint canonical_job_id FK
    integer missed_runs
    text status
    integer quality_score
  }

  job_flags {
    bigserial id PK
    bigint job_id FK
    text flag_type
    text reason
    timestamptz created_at
  }

  job_embeddings {
    bigint job_id PK,FK
    text model
    text text_hash
    vector embedding
    timestamptz embedded_at
  }

  job_decodings {
    bigint job_id PK,FK
    text model
    text prompt_version
    text text_hash
    jsonb result
    text role_family
    text level
    text country
    integer salary_min
    integer salary_max
    text salary_currency
    text salary_period
    integer estimate_low
    integer estimate_high
    text estimate_currency
    integer estimate_n
    text estimate_basis
    timestamptz decoded_at
  }

  pipeline_runs {
    bigserial id PK
    timestamptz started_at
    timestamptz finished_at
    text status
    text trigger
    jsonb stats
    text error
  }

  users {
    uuid id PK
    text firebase_uid UK
    text email
    text display_name
    timestamptz created_at
    boolean digest_enabled
    uuid digest_token UK
    timestamptz digest_last_sent_at
  }

  user_profiles {
    uuid user_id PK,FK
    text resume_text
    text_array skills
    timestamptz updated_at
  }

  preferences {
    uuid user_id PK,FK
    text raw_text
    jsonb parsed
    integer version
    timestamptz updated_at
  }

  matches {
    bigserial id PK
    uuid user_id FK
    bigint job_id FK
    numeric score
    numeric meaning_score
    jsonb score_breakdown
    jsonb explanation
    text status
    boolean filtered_out
    text filter_reason
    boolean filter_override
    timestamptz applied_at
    text notes
    timestamptz created_at
    timestamptz updated_at
  }

  resumes {
    bigserial id PK
    uuid user_id FK
    text name
    text resume_text
    text_array extracted_skills
    text_array selected_skills
    text score_role
    jsonb score_result
    timestamptz scored_at
    timestamptz created_at
    timestamptz updated_at
  }

  resume_tailorings {
    bigserial id PK
    uuid user_id FK
    bigint match_id FK
    bigint resume_id FK
    jsonb result
    integer bullets_total
    integer bullets_verified
    integer bullets_check
    integer bullets_unsupported
    timestamptz created_at
  }

  interview_preps {
    bigserial id PK
    uuid user_id FK
    bigint match_id FK, UK
    jsonb result
    jsonb answers
    integer answers_scored
    timestamptz created_at
    timestamptz updated_at
  }

  preference_suggestions {
    bigserial id PK
    uuid user_id FK
    text kind
    text value
    text previous_value
    jsonb evidence
    text decision
    timestamptz decided_at
  }

  llm_cache {
    text key PK
    text task
    text model
    text prompt_version
    jsonb response
    integer hit_count
    timestamptz created_at
    timestamptz last_hit_at
  }

  llm_events {
    bigserial id PK
    timestamptz created_at
    uuid user_id FK
    text task
    text model
    text prompt_version
    boolean cache_hit
    text status
    integer latency_ms
    integer tokens_in
    integer tokens_out
  }

  schema_migrations {
    text version PK
    timestamptz applied_at
  }
```

## Notes on recent columns

- `user_profiles.active_resume_id` (migration 0005) points at the resume whose selected skills ranking uses.
- `matches.applied_at` and `matches.notes` (migration 0006): set when a job moves to Applied (editable), cleared
  when it moves out; notes are private, at most 2,000 characters. Refresh never prunes a match that has notes.
- `users.digest_enabled`, `digest_token`, `digest_last_sent_at` (migration 0006): the opt-in weekly email. The
  token identifies the user in the email's unsubscribe link; the timestamp keeps sends at most one per 6 days.
- `resume_tailorings` (migration 0007): one row per (match, resume), replaced when the same resume is tailored to
  the same job again. `result` holds the original and rewritten bullets with their fact-check issues. The counts
  (`bullets_verified`, `bullets_check`, `bullets_unsupported`) count only bullets the AI changed, so
  `bullets_total` minus their sum is the number left unchanged. Rows are deleted with their user, match or resume.
  Refresh never prunes a match that has a tailoring.
- `interview_preps` (migration 0011): one row per match. `result` holds the topics, the checked questions, the
  number of AI questions removed and whether mock mode wrote them; `answers` maps a question id to its turns (the
  scored answer, then the scored answer to its follow-up). Making the questions again replaces `result` and clears
  `answers`; `answers_scored` counts every scored answer over the row's life. Rows are deleted with their user or
  match. Refresh never prunes a match that has an interview prep.
- `preferences.parsed.excluded_terms` (no migration; `parsed` is JSONB): words to avoid. A job whose title or
  description mentions one (whole word, once is enough) is filtered out; the company name is not checked.
  Re-parsing a preferences text keeps the existing words to avoid.
- `preference_suggestions` (migration 0008): the user's decisions on suggested preference changes, one row per
  (user, kind, lower(value)). `kind` is `avoid_term`, `exclude_industry`, `exclude_company`, `add_role`,
  `add_skill` or `set_work_mode`; `decision` is `applied`, `rejected` or `undone`. `previous_value` holds
  the work mode before a `set_work_mode` change, so undo can restore it. `evidence` holds only the counts
  (saved and dismissed jobs matching the change, of how many), recomputed on the server. Suggestions themselves
  are not stored: an analysis is recomputed on request. Rows are deleted with their user; "Allow again" deletes
  one.
- `job_embeddings` (migration 0009, needs the `vector` extension): one Gemini embedding per job, `vector(768)`,
  normalized, written by the nightly pipeline. `model` is the embedding model; similarity queries only compare
  vectors from the same model. `text_hash` is `job-v1:` plus a hash of the model and the embedded text; a job is
  re-embedded when the prefix changes (a new text version), not when the posting text changes. No vector index
  yet: queries compare one profile with at most 2,000 candidate jobs. Rows are deleted with their job.
- `matches.meaning_score` (migration 0009): 0-100, how close the job's text is to the user's profile, written at
  refresh next to `score`. Null when the job has no embedding or the profile could not be embedded. It does not
  affect ranking. The profile vector is not stored in a table; it is cached in `llm_cache` like other AI answers.
- `job_decodings` (migration 0010): one row per decoded job, written by the nightly pipeline. `result` holds the
  checked must-haves and nice-to-haves (`{item, quote}`), signals (`{kind, quote}`), the stated salary with its
  quote, and `dropped` (AI lines removed by the quote check). `role_family` and `level` come from fixed lists in
  `shared/decoder.json`; `country` is an ISO code or null. `text_hash` is `<prompt version>:<md5 of title, location
  and description>`, so a new prompt version or an edited posting is decoded again. The `estimate_*` columns are
  recomputed after every run for jobs with no stated or listed salary; a partial index on (role_family, country,
  level) covers the stated yearly salaries they are computed from. Rows are deleted with their job.
