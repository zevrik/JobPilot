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

## Running tests

added in Phase 7

