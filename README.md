<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/jobpilot-logo-dark.svg">
    <img alt="JobPilot" src="docs/brand/jobpilot-logo-light.svg" width="300">
  </picture>
</h1>

**Job matching that shows its work:** a nightly Python pipeline pulls public job boards into PostgreSQL, removes
duplicates and flags stale postings, and a Next.js app ranks the jobs against what you describe in plain English,
with Gemini explaining the top matches.

**Live:** https://jobpilot.nisargvekariya.me · **No sign-in demo:** https://jobpilot.nisargvekariya.me/demo

![Ranked matches with a score, skills and an AI summary for each job](web/public/product-matches.png)

![68-second walkthrough: landing page, plain-English preferences parsed by Gemini, ranked matches with AI summaries, the job drawer with skill gaps, Filtered out and the pipeline page](docs/demo.gif)

Measured numbers (jobs ingested, duplicates removed, cache hit rate, test counts, Lighthouse) are in
[docs/METRICS.md](docs/METRICS.md), each with the date it was measured. Contributors and AI agents: read
[AGENTS.md](AGENTS.md).

## Features

- **Daily ingestion** from the public Greenhouse and Lever job-board APIs for the companies in
  [pipeline/companies.json](pipeline/companies.json), run by a scheduled GitHub Actions workflow inside a Docker image.
- **Normalization and de-duplication:** HTML to text, remote and seniority detection, a SHA-256 content hash for exact
  duplicates and fuzzy title matching (rapidfuzz, ratio 92 within the same company and location) for near duplicates.
- **Quality flags with stored reasons:** stale (over 60 days), vague (description under 300 characters), repost
  (same hash under two or more job IDs within 90 days) and missing location; each lowers a 0–100 quality score.
- **Plain-English preferences:** Gemini turns "remote senior backend role, Python, around $140k, no gambling" into
  validated JSON (roles, skills, work mode, locations, salary, exclusions) that you can edit as chips.
- **Rule-based ranking** (0–100: skills 40, role 20, work mode and location 15, quality 15, freshness 10) with hard
  filters, so every job is either ranked or listed under **Filtered out** with the reason.
- **Explanations and skill gaps** for the top 3 matches (Gemini, cached); other jobs explain on demand.
- **Resume skills:** paste a resume to extract skills against a fixed 42-skill taxonomy
  ([shared/skills.json](shared/skills.json)).
- **Resume score:** save up to 4 PDF resumes (only their text is kept), pick a role, and get a rule-based 0–100
  score for one or all of them (skills most listed in today's postings for that role 70, role wording 15, resume
  structure 15), improvement tips from Gemini (cached, rule-based when over budget), a shortlist of postings to apply
  for, and a side-by-side comparison. Scores are saved per resume.
- **Rank with a resume:** on Matches and in onboarding, pick which saved resume ranks your jobs (Matches re-ranks at once) and which of its
  skills count, or upload a resume just to pick skills.
- **Workspace pages:** Matches, Filtered out, Saved/Applied board, Pipeline (run history chart with a table view),
  Profile, Settings, a `Ctrl+K` command palette, light and dark themes, and a public `/demo`.
- **Operations:** `/api/health`, Sentry error monitoring, security headers with a CSP, daily Gemini budgets
  (global and per user), and CI with secret scanning, lint, types, unit, end-to-end and Docker checks.

## Architecture

```mermaid
flowchart LR
  subgraph Sources["Public job boards"]
    GH["Greenhouse API"]
    LV["Lever API"]
  end

  subgraph Actions["GitHub Actions"]
    CRON["Pipeline Nightly<br/>(cron 20:30 UTC + manual)"]
    CI["CI: gitleaks, lint, types,<br/>pytest, Vitest, Playwright"]
    PUB["Docker Publish"]
  end

  GHCR[("GHCR<br/>jobpilot-pipeline image")]
  PIPE["Python pipeline (Docker)<br/>fetch, normalize, dedupe, flag"]
  NEON[("Neon PostgreSQL<br/>jobs, job_flags, pipeline_runs,<br/>users, preferences, matches,<br/>llm_cache, llm_events")]

  subgraph Vercel["Next.js on Vercel"]
    UI["App Router pages<br/>(React, TanStack Query)"]
    API["API routes<br/>(Firebase ID token check)"]
    RANK["Rule-based ranking"]
    LLM["Gemini wrapper<br/>cache, budget, retry, fallback"]
  end

  GEM["Gemini API"]
  FB["Firebase Auth<br/>(Google sign-in)"]
  SEN["Sentry"]

  PUB --> GHCR
  CRON -- "docker pull" --> GHCR
  CRON --> PIPE
  GH --> PIPE
  LV --> PIPE
  PIPE -- "upsert" --> NEON
  UI --> API
  UI -- "sign in" --> FB
  API --> RANK
  API --> LLM
  RANK --> NEON
  LLM -- "cache lookup / store" --> NEON
  LLM -- "cache miss only" --> GEM
  Vercel -. "errors" .-> SEN
```

More detail: [docs/architecture.md](docs/architecture.md) and the schema in [docs/schema.md](docs/schema.md).

## Run it locally

This path needs **no accounts or keys**: a local Postgres in Docker, the Firebase Auth Emulator for sign-in, and
`LLM_MODE=mock` for deterministic AI responses. You need Docker, Node 22 with pnpm 10, Python 3.12, and Java 21
(the Auth Emulator runs on Java). Commands are for bash (Git Bash on Windows; there, activate the venv with
`.venv/Scripts/activate`).

```bash
git clone https://github.com/zevrik/JobPilot.git && cd JobPilot
docker run -d --name jobpilot-pg -e POSTGRES_USER=jobpilot -e POSTGRES_PASSWORD=jobpilot -e POSTGRES_DB=jobpilot -p 55432:5432 postgres:16-alpine
export DATABASE_URL=postgresql://jobpilot:jobpilot@127.0.0.1:55432/jobpilot && pnpm --dir db install && node db/migrate.mjs up
python -m venv .venv && . .venv/bin/activate && pip install -e ./pipeline
python -m pipeline.run --limit-companies 2        # fetches real public postings from 2 companies per source
cd web && pnpm install && cat > .env.local <<'EOF'
DATABASE_URL=postgresql://jobpilot:jobpilot@127.0.0.1:55432/jobpilot
NEXT_PUBLIC_FIREBASE_API_KEY=demo-api-key
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=demo-jobpilot.firebaseapp.com
NEXT_PUBLIC_FIREBASE_PROJECT_ID=demo-jobpilot
NEXT_PUBLIC_FIREBASE_APP_ID=1:000000000000:web:local
NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099
FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099
LLM_MODE=mock
EOF
pnpm exec firebase emulators:start --only auth --project demo-jobpilot --config e2e/firebase.json &
pnpm dev
```

Open http://localhost:3000, choose **Get started**, then **Continue with Google**. The emulator opens its own
sign-in window: choose **Add new account**, then **Auto-generate user information**. Describe the job you want,
press **Parse**, then **Show my matches**. In mock mode the AI summaries read "Deterministic match summary for …";
set `LLM_MODE=live` with a Gemini key to get real ones. To fill `/demo` as well, run `pnpm seed:demo` from `web/`.

**With real services instead:** copy [web/.env.example](web/.env.example) to `web/.env.local` and
[pipeline/.env.example](pipeline/.env.example) to `pipeline/.env`, fill in a Neon database, a Firebase project
(add `localhost` to its authorized domains) and, for live AI, a Gemini API key with `LLM_MODE=live`.

## Environment variables

| Variable | Used by | Required | Purpose |
|---|---|---|---|
| `DATABASE_URL` | web, pipeline, migrations | yes | PostgreSQL connection string (Neon **pooled** string for the web app) |
| `DATABASE_URL_DIRECT` | migrations | no | Neon direct (non-pooled) string; `db/migrate.mjs` prefers it when set |
| `NEXT_PUBLIC_FIREBASE_API_KEY`, `_AUTH_DOMAIN`, `_PROJECT_ID`, `_APP_ID` | web (browser) | yes | Firebase Web SDK config (public by design) |
| `FIREBASE_SERVICE_ACCOUNT_BASE64` | web (server) | yes, unless the emulator is used | Base64 service-account JSON used by `firebase-admin` to verify ID tokens |
| `NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST`, `FIREBASE_AUTH_EMULATOR_HOST` | web | local only | Point the browser and server at the Auth Emulator (`127.0.0.1:9099`) |
| `LLM_MODE` | web (server) | no (default `mock`) | `mock` returns deterministic responses without calling Gemini; `live` calls Gemini |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | web (server) | when `LLM_MODE=live` | Gemini key and model id (the model is configuration, never hard-coded) |
| `GEMINI_FALLBACK_MODEL` | web (server) | no | Model tried once when the primary returns HTTP 429 |
| `LLM_DAILY_BUDGET`, `LLM_USER_DAILY_LIMIT` | web (server) | no (150 / 20) | Live Gemini calls allowed per day, overall and per user |
| `SENTRY_DSN` | web | no | Sends errors to Sentry when set |
| `SENTRY_AUTH_TOKEN` | web build | no | Uploads source maps to Sentry during the Vercel build |

Secrets live only in `.env*` files (git-ignored), GitHub Secrets (`DATABASE_URL` for the nightly workflow) and
Vercel environment variables. Production uses `LLM_MODE=live`; preview deployments use `mock`.

## Design decisions

- **A scheduled GitHub Actions job instead of a server.** Job boards change slowly, so one run a day is enough. A
  cron workflow that pulls the pipeline image from GHCR costs nothing, has no machine to patch, keeps a log and a
  stats summary for every run, and can be started by hand. The pipeline is idempotent (upserts keyed on source and
  external id), so a re-run never duplicates rows.
- **Caching every Gemini response.** The free tier has a small daily quota, and the same prompts repeat (the same
  preferences text, the same user and job pair). Responses are stored in `llm_cache` under
  `sha256(task | promptVersion | model | canonical JSON input)`, so a repeat costs one database read instead of a
  model call, and changing a prompt version or model never serves stale output.
- **Rule-based ranking before AI.** Ranking thousands of jobs per user with a model would be slow, expensive and
  impossible to explain or test. Plain code scores every job in milliseconds, the score breakdown is shown to the
  user, unit tests pin the behaviour, and Gemini is used only where language matters: parsing preferences,
  extracting resume skills and explaining the top 3.
- **Gemini is called only from the server.** The API key never reaches the browser, every call passes the same
  cache, budget and schema checks, and responses are validated with Zod (with one repair attempt) before anything
  is saved. `/demo` reads precomputed rows and never calls Gemini.
- **No ORM.** The data model is a handful of tables, and the interesting queries (ranking inputs, budget
  reservations under an advisory lock, grouped filter reasons) are clearer as SQL. The web app uses a single `pg`
  pool with parameterized queries and validates every row with Zod; migrations are plain forward-only SQL files.

## Limitations

- Two sources only (Greenhouse and Lever) and a fixed list of companies; no scraping of other sites.
- Data is refreshed once a day, so a posting can be up to a day old or already closed.
- Stale detection trusts the posting date from the board; a job that is re-dated or kept open for months is judged
  by that date.
- Skills are matched against a fixed 42-skill taxonomy, so skills outside it do not count towards the score.
- The resume score reads PDFs with selectable text only (no OCR for scanned resumes), finds sections by common
  English headings, and compares against postings whose title contains every word of the chosen role.
- Near-duplicate detection only compares jobs at the same company and location; the same role posted in two cities
  is kept twice.
- Live AI is limited by the daily budget (150 calls overall, 20 per user by default). When it is reached, users get
  deterministic fallback explanations and a notice.
- Text matching (skills, roles, excluded industries) assumes English postings. A minimum-salary preference only
  removes jobs whose board publishes a salary; jobs without one are kept.
- Free-tier hosting: the first request after a quiet period can be slower (serverless cold start), and there is no
  email alerting on the uptime monitor.

## Repository layout

```text
JobPilot/
  AGENTS.md  CLAUDE.md  GEMINI.md  README.md  SETUP_GIT.md
  setup_repo.ps1  setup_repo.sh  .gitignore
  scripts/            check-env.mjs
  docs/
    agent/            CODING_STANDARDS, GIT_POLICY, SECURITY, WORKFLOW, VERIFICATION, PHASE_TRACKER
    architecture.md   adr/   METRICS.md   lighthouse.md   interview-notes.md   demo.gif
    brand/            logo (light/dark SVG) and mark
  .github/            workflows/ (ci, pipeline-nightly, docker-publish)  dependabot.yml  pull_request_template.md
  db/                 migrations/  migrate.mjs
  shared/             skills.json
  pipeline/           pipeline/  tests/  Dockerfile  companies.json
  web/                Next.js app
```

## Public demo data

`/demo` shows precomputed matches for a seeded demo user and never calls Gemini. To create or refresh that data
(run from `web/`; uses `web/.env.local`):

```bash
pnpm seed:demo
```

The seed re-ranks current jobs for the demo profile with the same code as `POST /api/matches/refresh`, which may make
up to 3 Gemini calls (cached and counted against the daily budget) to explain the top 3. Re-run it after the pipeline
has replaced most jobs.

## Running tests

All three suites run in CI on every pull request (`.github/workflows/ci.yml`). None of them calls live Gemini.

**Web unit tests (Vitest)**, from `web/`:

```bash
pnpm test            # all unit tests
pnpm test:coverage   # same, and fails below 90% statements/lines/functions, 85% branches for src/server/ranking + src/server/llm
```

**Web end-to-end (Playwright)**, from `web/`. Needs Java 21+ (for the Firebase Auth Emulator) and a
**disposable** local Postgres with migrations applied; the tests wipe its data and refuse any non-local host:

```bash
docker run -d --name jobpilot-test-pg -e POSTGRES_USER=jobpilot -e POSTGRES_PASSWORD=jobpilot -e POSTGRES_DB=jobpilot -p 55432:5432 postgres:16-alpine
DATABASE_URL=postgresql://jobpilot:jobpilot@127.0.0.1:55432/jobpilot node ../db/migrate.mjs up
pnpm exec playwright install chromium        # or set PW_CHANNEL=chrome to use installed Chrome
E2E_DATABASE_URL=postgresql://jobpilot:jobpilot@127.0.0.1:55432/jobpilot pnpm test:e2e
```

It starts the Auth Emulator and a production build in `.next-e2e` with `LLM_MODE=mock`, then signs in through
the emulator, enters preferences, checks ranked cards, the job drawer and Filtered out, and loads `/demo` signed out.

**Pipeline (pytest)**, from the repo root:

```bash
pip install -e "./pipeline[dev]"
pytest -q pipeline/tests
```

The DB integration tests (`pipeline/tests/test_db.py`) run only when `PIPELINE_TEST_DATABASE_URL` points at a local
disposable Postgres (for example the container above); otherwise they are skipped. CI also enforces 90% coverage on
the rule modules (`normalize`, `dedupe`, `flags`).
