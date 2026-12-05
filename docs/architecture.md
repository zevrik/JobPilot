# Architecture

## Overview

JobPilot has two halves that only meet in PostgreSQL:

- **Offline:** a Python pipeline, packaged as a Docker image, runs once a day on GitHub Actions. It reads public
  job-board APIs, cleans the postings and writes them to Neon PostgreSQL.
- **Online:** a Next.js app on Vercel. Signed-in users describe the job they want; API routes rank the stored jobs
  with plain code and call Gemini only to understand the preferences and explain the best few matches.

Nothing in the web app calls a job board, and nothing in the pipeline calls Gemini. Each half can fail, be redeployed
or be tested without the other.

```mermaid
flowchart LR
  JB["Greenhouse + Lever APIs"] --> P["Pipeline (Docker, GitHub Actions cron)"]
  P --> DB[("Neon PostgreSQL")]
  U["Browser"] --> W["Next.js on Vercel"]
  W --> DB
  W -- "cache miss only" --> G["Gemini API"]
  U -- "Google sign-in" --> F["Firebase Auth"]
  W -. "errors" .-> S["Sentry"]
```

## Data flow

### Nightly ingestion (`.github/workflows/pipeline-nightly.yml`)

1. At 20:30 UTC (or on a manual run) the workflow pulls `ghcr.io/zevrik/jobpilot-pipeline:latest`, built and
   published by `docker-publish.yml` whenever `pipeline/` or `shared/` changes on `main`.
2. `python -m pipeline.run --sources greenhouse,lever --trigger schedule` loads the companies in
   `pipeline/companies.json` and fetches each board with `httpx` (timeouts, a `User-Agent`, and `tenacity` retries
   with exponential backoff on network errors and 5xx).
3. **Normalize** (`pipeline/normalize.py`): HTML to text with the standard library parser, remote and seniority
   detection, skills from `shared/skills.json` by whole-word match, and a SHA-256 content hash of the normalized
   `company | title | location`.
4. **Dedupe** (`pipeline/dedupe.py`): jobs are processed oldest first. Equal content hash means an exact duplicate;
   within the same normalized company and location, a rapidfuzz `token_set_ratio` of 92 or more between titles
   means a near duplicate. Duplicates are kept with `status = 'duplicate'` and a pointer to the canonical job.
   Existing rows from earlier runs take part, so a job seen yesterday stays canonical.
5. **Flag** (`pipeline/flags.py`): stale (older than 60 days by posting date), vague (description under 300
   characters), repost (one content hash under two or more job IDs within 90 days) and missing location. Each flag
   is stored in `job_flags` with a readable reason and subtracts from a 0–100 quality score (30 / 25 / 15 / 10).
   Stale jobs get `status = 'stale'`.
6. **Write** (`pipeline/db.py`): a `pipeline_runs` row is opened first; then one transaction upserts jobs on
   `(source_id, external_id)`, upserts flags on `(job_id, flag_type)`, and counts a missed run for every job a
   company's board no longer lists (after 3 missed runs in a row the job becomes `closed`). On success the run row
   gets its stats (fetched, exact and near duplicates, flags by type, per-source counts, duration); on any error the
   transaction is rolled back and the run is recorded as failed. Running it twice gives the same rows.
7. The workflow prints the run's stats JSON in the job summary and uploads it as an artifact.

### A user's first session

1. **Sign in:** the browser signs in with Firebase (Google popup). Every API call sends the Firebase ID token;
   `requireUser` verifies it with `firebase-admin` and upserts the `users` row.
2. **Preferences:** `POST /api/preferences/parse` sends the free text to the Gemini wrapper (task
   `parsePreferences`). The JSON answer is validated against a Zod schema and saved as a new version in
   `preferences`. The user can edit every field as chips before saving.
3. **Ranking:** `POST /api/matches/refresh` loads active jobs, applies hard filters (work mode, excluded
   companies and industries, seniority, employment type, minimum salary, and the stale and repost options), scores the rest out of 100
   (skills 40, role 20, work mode and location 15, quality 15, freshness 10) and upserts one `matches` row per job,
   either with a score or with a filter reason.
4. **Explanations:** the top 3 non-dismissed matches get a Gemini explanation with a skill-gap list (task
   `explainMatch`). Other jobs are explained only when the user presses **Explain**.
5. **Pages:** Matches, Filtered out (grouped by reason, with **Show anyway**), Saved/Applied board, Pipeline (run
   history), Profile (resume skills via task `extractSkills`) and Settings read from these tables through the API.

### The Gemini wrapper (`web/src/server/llm/client.ts`)

Every model call goes through `generateJson`:

1. Build the cache key `sha256(task | promptVersion | model | canonical JSON of the input)`. In mock mode the model
   part is `mock`, so mock answers can never be served as live ones.
2. Look up `llm_cache`. A hit returns the stored JSON, increments `hit_count` and logs an `llm_events` row with
   `cache_hit = true`.
3. In mock mode, build a deterministic answer, store it and return.
4. Reserve a live call: under a transaction-scoped advisory lock, count today's live calls overall and for the
   user; over `LLM_DAILY_BUDGET` or `LLM_USER_DAILY_LIMIT` the call is refused with a `budget_blocked` event.
5. Call Gemini with structured JSON output, retrying 5xx errors; on HTTP 429 try `GEMINI_FALLBACK_MODEL` once.
6. Validate with Zod, allow one repair attempt, store the answer in `llm_cache` and finish the event with latency
   and token counts.

Callers turn a refused or failed call into a deterministic fallback (rule-based explanation, or a message for
preference parsing), so the app keeps working when the quota is gone.

### Ask JobPilot (`web/src/server/agent/`)

`POST /api/ask` checks the token, validates the question (3 to 500 characters) and refuses a user with no matches
(422) before it starts streaming. The response is NDJSON: one `step` line per finished tool call, then a `done`
line with the answer, or an `error` line.

1. `loadAgentContext` reads the user's ranking inputs (resume skills and preferences). Only whether a resume is
   active is sent to the model, never its name, because the name is often the PDF's file name.
2. Each step calls the Gemini wrapper (task `agentStep`) with the question, the profile, and every earlier step
   with its result. The model returns `{thought, tool, ...arguments}`. Zod checks that the chosen tool's arguments
   are present; if not, the wrapper's single repair attempt runs.
3. `runTool` runs the chosen tool as parameterized SQL limited to the user's own matches: `search_jobs` (keywords,
   remote only, minimum salary in a currency, statuses, minimum score, sort, up to 8 results), `explain_match`
   (score breakdown, missing skills, the saved AI summary and the start of the description) or `compare_jobs`
   (2 to 5 ids). A repeated identical call is refused with a tool error the model can read. Results go back inside
   `<UNTRUSTED_TOOL_RESULT>` tags with `<` escaped, capped at 6,000 characters.
4. A run has at most 5 steps (`MAX_AGENT_STEPS`). The last step, and any step after 30 seconds, uses a schema that
   allows only the answer.
5. `groundAnswer` checks every `[#id]` the answer cites against the jobs the tools returned. Sentences and picks
   that cite any other id are dropped, and the counts (cited, verified, removed) are shown with the answer.
6. If the budget runs out or Gemini fails after jobs were found, the answer falls back to the top 3 of the last
   results by fit score, labelled as rule-based. If nothing was found yet, the run ends with 429
   `LLM_BUDGET_EXCEEDED` or 502 `AI_UNAVAILABLE`. If the browser disconnects, the run stops before the next step.

Every step goes through the normal cache and budget: each live step counts toward the daily limits, and the same
question asked again on the same day is answered from the cache.

## Components

| Area | Path | Responsibility |
|---|---|---|
| Pipeline CLI | `pipeline/pipeline/run.py` | Arguments, orchestration, run stats |
| Sources | `pipeline/pipeline/sources/` | Greenhouse and Lever clients with retries |
| Rules | `pipeline/pipeline/normalize.py`, `dedupe.py`, `flags.py` | Pure functions, unit-tested at 90%+ coverage |
| DB writer | `pipeline/pipeline/db.py` | Transactional upserts and `pipeline_runs` |
| Migrations | `db/migrations/*.sql`, `db/migrate.mjs` | Forward-only SQL, applied once each |
| Auth | `web/src/server/auth.ts`, `web/src/lib/firebase.ts` | Token verification (server), sign-in (browser) |
| Database access | `web/src/server/db.ts` | One `pg` pool, parameterized SQL, Zod row validation |
| Ranking | `web/src/server/ranking/score.ts` | Hard filters and the 100-point score |
| Matches | `web/src/server/matches/` | Refresh (rank + top-3 explanations) and listing |
| Gemini layer | `web/src/server/llm/` | Cache, budget, prompts, schemas, mock answers |
| Ask agent | `web/src/server/agent/` | The agent loop, its three SQL tools and the check of the job ids an answer cites |
| API | `web/src/app/api/` | `health`, `me`, `preferences`, `profile`, `matches`, `ask`, `pipeline/status` |
| Pages | `web/src/app/` | Landing, `/demo`, and the `/app/*` workspace |
| Monitoring | `web/src/instrumentation*.ts`, `web/src/sentry.*.ts` | Sentry for browser, server and edge |

Tables: `sources`, `companies`, `jobs`, `job_flags`, `pipeline_runs`, `users`, `user_profiles`, `preferences`,
`matches`, `llm_cache`, `llm_events` (details and diagram in [schema.md](schema.md)).

## Free-tier limits

Every service runs on a free plan, so the design keeps usage low and bounded:

| Service | How JobPilot stays inside it |
|---|---|
| Gemini API | Calls only for preferences, resume skills, the top 3 explanations and Ask JobPilot steps (at most 5 per question); every answer cached; hard daily caps (150 overall, 20 per user by default); deterministic fallback when capped; `/demo` never calls it |
| Neon PostgreSQL | One small database; stale and duplicate jobs are kept as statuses rather than copies; pooled connections from serverless functions |
| GitHub Actions | One pipeline run a day; the image is built only when `pipeline/` or `shared/` changes |
| Vercel | Serverless functions only; no background jobs on Vercel |
| Sentry | Errors only, 10% trace sampling, no session replay, no personal data collected |
| UptimeRobot | One HTTPS check of `/api/health` every 5 minutes |

Provider quotas change over time; check each provider's current free-plan page before relying on a specific number.
