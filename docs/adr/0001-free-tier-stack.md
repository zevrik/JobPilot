# 0001: Free-Tier-Only Technology Stack

- **Status:** Accepted
- **Date:** 2026-12-03

## Context

JobPilot is a portfolio project designed to demonstrate full-stack, data-pipeline, and applied-AI engineering while operating strictly within free-tier infrastructure limits and avoiding paid managed services or unverified API usage.

## Decision

Adopt the following free-tier stack across the monorepo (aligned with `AGENTS.md`):

- **Web (`/web`)**: Next.js (App Router), strict TypeScript, Tailwind CSS, shadcn/ui, `pnpm`.
- **Auth**: Firebase Auth (Google sign-in); server-side ID token verification via `firebase-admin`.
- **Database (`/db`)**: Neon PostgreSQL (free tier) with forward-only plain SQL migrations and a Node.js runner (`db/migrate.mjs`), using raw parameterized SQL (`pg`) in `/web` rather than an ORM.
- **Pipeline (`/pipeline`)**: Python 3.12, `httpx`, `pydantic`, `pydantic-settings`, `rapidfuzz`, `psycopg` (v3), `tenacity`, packaged in Docker.
- **AI**: Gemini API via `@google/genai`, called server-side only, with model IDs read from `GEMINI_MODEL` / `GEMINI_FALLBACK_MODEL` and backed by DB caching (`llm_cache`) and daily budget accounting (`llm_events`).
- **CI/CD & Hosting**: GitHub Actions, GitHub Container Registry (`ghcr.io`), Vercel (free plan).
- **Quality & Security**: `ruff`, `eslint`, `tsc`, `pytest`, Vitest, Playwright, `gitleaks`.
- **Monitoring**: Sentry (free plan) and UptimeRobot (free plan).

## Consequences

- Zero recurring infrastructure cost while maintaining production patterns (CI/CD, migrations, containerization, auth verification, and LLM cost/quota controls).
- Requires explicit quota guards (`LLM_MODE=mock` by default in dev/CI, DB cache, daily caps) and keeping scheduled pipeline runs within GitHub Actions free limits.
- Any new dependency outside this stack requires an explicit one-line justification in the corresponding phase report.
