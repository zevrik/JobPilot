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

### Learning from choices (`web/src/server/learn/`)

`GET /api/learn` returns how many matches the user saved or applied to and dismissed, the minimum (20) and the
past decisions. `POST /api/learn` refuses below 20 choices (422 `NOT_ENOUGH_CHOICES`), then:

1. `loadDecidedJobs` reads the 400 most recent saved, applied and dismissed matches with their title, company,
   work mode, skills and description.
2. `findSignals` (pure code) compares the two groups. Candidates are words and two-word phrases in dismissed
   jobs, skills on either side, companies of dismissed jobs, title words of saved jobs, and the work mode. Each is
   recounted with the exact rule its change would use (`evaluateHardFilters` with only that change). It is kept
   only if it is common in one group and rare in the other: at least 3 jobs, 20% of dismissed or 30% of saved
   jobs, at most 10% of the other group, and no saved job at all for a company. A side needs at least 5 jobs, and
   a posting word must come from 2 or more companies. Anything already in the preferences, contradicting the
   user's skills or roles, or already decided is left out. At most 30 signals.
3. The Gemini wrapper (task `learnPatterns`) gets the counts, the current preferences and the signals, with short
   posting excerpts inside `<UNTRUSTED_SIGNALS>` (`<` escaped). It returns up to 4 picks
   `{signal, insight, change: {kind, value}}`. If the budget is spent or Gemini fails, `rulesOutput` picks the
   structured signals instead (no posting words) and the answer says so.
4. `verifySuggestions` keeps a pick only if its signal exists, the change kind is allowed for that signal, the
   value is the signal's own (a role must contain the title word, at most 4 words), it is not set, decided or
   contradicting, and the recount still meets the thresholds. A sentence with digits, links or markup is replaced
   by a template.
5. `countImpact` counts description mentions in SQL (the ranker's pattern) and decides with the ranker's code how
   many current matches each change would hide or rank higher.

`POST /api/learn/decisions` applies a change (preferences row locked, version + 1, decision stored, in one
transaction; 409 if already set) or records "Not for me". The counts stored with a decision are recomputed on the
server. `POST /api/learn/decisions/{id}/undo` reverts an applied change and marks it undone (a work mode is
restored only if it was not changed since), or forgets a turned-down one so it can be suggested again. Nothing in
this flow changes the preferences without one of these two requests.

### AI report card (`web/src/server/eval/`, `web/src/server/report-card/`, `/report-card`)

- **Test set** (`eval/cases.ts`): 20 preference requests with the expected filters (and fields that must stay
  empty), and 12 jobs to explain for a given candidate. Four cases hide instructions to the model.
  `caseSetHash()` is a hash of all of them.
- **Harness** (`eval/run.ts`): runs every case through injected answer functions and tallies models, cache hits,
  errors and the response times of answers given during the run. `scripts/eval-ai.mts --live` (`pnpm eval:live`)
  passes the production tasks `parsePreferences` and `explainMatch` (cache, daily budget, schema checks, request
  log; no user id). `eval/deps.ts` passes the mock answers for CI.
- **Scoring** (`eval/score.ts`), plain code only. A parse passes when every expected field matches: skills by
  their canonical name in the skill list, roles by words, text fields ignoring case and punctuation. In an
  explanation, every skill from the skill list named in the summary, a reason it fits or a gap must be in the
  job's skill list, title or description (skills only an injected instruction names do not count). A gap that is
  not on the skill list must use only words from the job's text. Gaps the candidate already has, and any trace of
  an injected instruction, are counted.
- **Report** (`eval/report.ts`, `web/src/data/ai-eval-report.json`): validated by Zod, with the last 12 runs
  summarized. A unit test requires the committed file to be a live run whose case hash and prompt versions match
  the code.
- **Usage** (`report-card/usage.ts`): three aggregate queries over `llm_events` for the last 30 days, mock
  answers excluded: totals by status, cache hits, median and 95th percentile latency of answers from the model
  (overall and per task), and tokens per model split by whether the request had a user. A dated price table turns
  tokens into a paid-tier estimate. The result is kept in memory for 10 minutes. No per-person row leaves the
  module.
- **Page** (`app/report-card/page.tsx`): public and rendered on request. If the usage queries fail it still shows
  the test set results.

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
| Learning | `web/src/server/learn/` | Signals from saves and dismissals, the check of the AI's picks, apply / undo |
| API | `web/src/app/api/` | `health`, `me`, `preferences`, `profile`, `matches`, `ask`, `learn`, `pipeline/status` |
| Pages | `web/src/app/` | Landing, `/demo`, and the `/app/*` workspace |
| Monitoring | `web/src/instrumentation*.ts`, `web/src/sentry.*.ts` | Sentry for browser, server and edge |

Tables: `sources`, `companies`, `jobs`, `job_flags`, `pipeline_runs`, `users`, `user_profiles`, `preferences`,
`matches`, `preference_suggestions`, `llm_cache`, `llm_events` (details and diagram in [schema.md](schema.md)).

## Free-tier limits

Every service runs on a free plan, so the design keeps usage low and bounded:

| Service | How JobPilot stays inside it |
|---|---|
| Gemini API | Calls only for preferences, resume skills, the top 3 explanations Ask JobPilot steps (at most 5 per question) and one call per analysis of your choices; every answer cached; hard daily caps (150 overall, 20 per user by default); deterministic fallback when capped; `/demo` never calls it |
| Neon PostgreSQL | One small database; stale and duplicate jobs are kept as statuses rather than copies; pooled connections from serverless functions |
| GitHub Actions | One pipeline run a day; the image is built only when `pipeline/` or `shared/` changes |
| Vercel | Serverless functions only; no background jobs on Vercel |
| Sentry | Errors only, 10% trace sampling, no session replay, no personal data collected |
| UptimeRobot | One HTTPS check of `/api/health` every 5 minutes |

Provider quotas change over time; check each provider's current free-plan page before relying on a specific number.
