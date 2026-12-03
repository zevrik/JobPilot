# JobPilot

AI-powered job matching platform: a daily Python pipeline ingests public job-board APIs,
normalizes and de-duplicates postings, flags stale/low-quality ones, and a Next.js app uses
Gemini (with response caching) to turn natural-language preferences into filters and to
explain matches with skill-gap analysis.

> Status: in progress. Build plan: [docs/PHASES.md](docs/PHASES.md).
> Contributors / AI agents: read [AGENTS.md](AGENTS.md).

(Screenshots, architecture diagram, metrics, and live demo link are added in Phase 9.)

## Repository layout

```text
JobPilot/
  AGENTS.md  CLAUDE.md  GEMINI.md  README.md  SETUP_GIT.md
  setup_repo.ps1  setup_repo.sh  .gitignore
  scripts/            check-env.mjs
  docs/
    agent/            CODING_STANDARDS, GIT_POLICY, SECURITY, WORKFLOW, VERIFICATION, PHASE_TRACKER
    architecture.md   adr/   METRICS.md
  .github/            workflows/ (ci, nightly, publish)  dependabot.yml  pull_request_template.md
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

