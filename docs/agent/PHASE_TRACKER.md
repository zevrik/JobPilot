# PHASE_TRACKER.md (agents update this file; humans approve)

Current phase: **0**   |   Last updated: 2026-12-03

| # | Phase | Status | Human approved | Evidence (PR / run link) |
|---|---|---|---|---|
| 0 | Repo & engineering setup | [ ] not started | [ ] | |
| 1 | Database (Neon + migrations) | [ ] | [ ] | |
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
1. Enable GitHub repo security & merge settings (`SETUP_GIT.md` step 5: Dependabot alerts, secret scanning, push protection, squash merge only, auto-delete head branches; branch protection required checks added after Phase 0 CI runs).
2. Answer preflight contradictions from `docs/PHASES.md` vs `docs/agent/*` (migration runner `db/migrate.py` vs `db/migrate.mjs`, pipeline package `jobpilot_pipeline` vs `pipeline`, env file locations, keeping `docs/PHASES.md` + `docs/JobPilot_Build_Phases.pdf` git-ignored vs tracked).
3. Create branch `git switch -c phase-0-setup` and instruct the agent to start Phase 0.

## Decisions log (ADR-lite)
| Date | Decision | Reason |
|---|---|---|

## Known issues / follow-ups
