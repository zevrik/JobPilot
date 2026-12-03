# PHASE_TRACKER.md (agents update this file; humans approve)

Current phase: **1**   |   Last updated: 2026-12-03

| # | Phase | Status | Human approved | Evidence (PR / run link) |
|---|---|---|---|---|
| 0 | Repo & engineering setup | [x] done (agent) | [x] | commit 2744686 on main |
| 1 | Database (Neon + migrations) | [x] done (agent) | [ ] | 3 migrations applied idempotently to Neon; 12 tables verified |
| 2 | Python data pipeline | [ ] | [ ] | |
| 3 | Docker + CI/CD | [ ] | [ ] | |
| 4 | Web foundation + Firebase Auth | [ ] | [ ] | |
| 5 | Gemini layer (parse, cache, rank, explain) | [ ] | [ ] | |
| 6 | SaaS-level frontend | [ ] | [ ] | |
| 7 | Testing (pytest, Vitest, Playwright) | [ ] | [ ] | |
| 8 | Deploy + monitoring | [ ] | [ ] | |
| 9 | Final proof (docs, metrics, resume) | [ ] | [ ] | |

Status values: `[ ] not started` -> `[~] in progress` -> `[x] done (agent)` -> human sets approved.

## Open human actions
1. Switch to a Phase 1 branch (`git switch -c phase-1-database`), review `git status` / `git diff` (confirming `pipeline/.env` and `db/node_modules/` are ignored), commit, push, and open a PR to `main`.
2. Merge the PR once CI passes (`secrets-scan` green), pull `main` (`git switch main && git pull`), and reply `PHASE 1 APPROVED`.

## Decisions log (ADR-lite)
| Date | Decision | Reason |
|---|---|---|
| 2026-12-03 | Aligned `docs/PHASES.md` & `docs/JobPilot_Build_Phases.pdf` to `AGENTS.md` and `docs/agent/*` | Standardized on `db/migrate.mjs`, `pipeline` package (`pipeline/pipeline/config.py`), `pipeline/.env` & `web/.env.local`, `@google/genai`, `pydantic-settings`, and `docs/METRICS.md` per precedence rules. |

## Known issues / follow-ups
