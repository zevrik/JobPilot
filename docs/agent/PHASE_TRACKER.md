# PHASE_TRACKER.md (agents update this file; humans approve)

Current phase: **4**   |   Last updated: 2026-12-03

| # | Phase | Status | Human approved | Evidence (PR / run link) |
|---|---|---|---|---|
| 0 | Repo & engineering setup | [x] done (agent) | [x] | commit 2744686 on main |
| 1 | Database (Neon + migrations) | [x] done (agent) | [x] | commits cb59329, 98cfa2d on main |
| 2 | Python data pipeline | [x] done (agent) | [x] | commit 7ae36af on main; runs id=1,2 ok |
| 3 | Docker + CI/CD | [x] done (agent) | [x] | commits 83c733a, 009e887 on main; docker + actionlint ok |
| 4 | Web foundation + Firebase Auth | [~] in progress | [ ] | |
| 5 | Gemini layer (parse, cache, rank, explain) | [ ] | [ ] | |
| 6 | SaaS-level frontend | [ ] | [ ] | |
| 7 | Testing (pytest, Vitest, Playwright) | [ ] | [ ] | |
| 8 | Deploy + monitoring | [ ] | [ ] | |
| 9 | Final proof (docs, metrics, resume) | [ ] | [ ] | |

Status values: `[ ] not started` -> `[~] in progress` -> `[x] done (agent)` -> human sets approved.

## Open human actions
1. Set up Firebase project (enable Google sign-in, confirm `localhost` authorized domain, get Web App config + Service Account JSON).
2. Populate `web/.env.local` with `NEXT_PUBLIC_FIREBASE_API_KEY`, `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`, `NEXT_PUBLIC_FIREBASE_PROJECT_ID`, `NEXT_PUBLIC_FIREBASE_APP_ID`, `FIREBASE_SERVICE_ACCOUNT_BASE64`, and `DATABASE_URL` (pooled).
3. Reply `KEY SET NEXT_PUBLIC_FIREBASE_API_KEY NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN NEXT_PUBLIC_FIREBASE_PROJECT_ID NEXT_PUBLIC_FIREBASE_APP_ID FIREBASE_SERVICE_ACCOUNT_BASE64 DATABASE_URL`.

## Decisions log (ADR-lite)
| Date | Decision | Reason |
|---|---|---|
| 2026-12-03 | Aligned `docs/PHASES.md` & `docs/JobPilot_Build_Phases.pdf` to `AGENTS.md` and `docs/agent/*` | Standardized on `db/migrate.mjs`, `pipeline` package (`pipeline/pipeline/config.py`), `pipeline/.env` & `web/.env.local`, `@google/genai`, `pydantic-settings`, and `docs/METRICS.md` per precedence rules. |

## Known issues / follow-ups
