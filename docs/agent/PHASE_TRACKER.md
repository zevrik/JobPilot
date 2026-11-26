# PHASE_TRACKER.md (agents update this file; humans approve)

Current phase: **0**   |   Last updated: 2026-11-26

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
1. Run `.\setup_repo.ps1` (or `bash setup_repo.sh`) to link local repo to `https://github.com/zevrik/JobPilot.git` and do initial scaffold commit per `SETUP_GIT.md`.
2. Provide Phase 0 specification / `docs/PHASES.md`.

## Decisions log (ADR-lite)
| Date | Decision | Reason |
|---|---|---|

## Known issues / follow-ups
