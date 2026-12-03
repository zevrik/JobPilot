# PHASE_TRACKER.md (agents update this file; humans approve)

Current phase: **0**   |   Last updated: 2026-12-03

| # | Phase | Status | Human approved | Evidence (PR / run link) |
|---|---|---|---|---|
| 0 | Repo & engineering setup | [x] done (agent) | [ ] | local checks pass; awaiting PR/CI |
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
1. Switch to `phase-0-setup` (`git switch -c phase-0-setup`), review diff, commit, push, and open PR to `main`.
2. Confirm all 4 CI jobs (`secrets-scan`, `web`, `pipeline`, `docker`) are green on the PR, then squash-merge and enable GitHub branch protection on `main` requiring PR + those 4 status checks (`SETUP_GIT.md` step 5).
3. Reply `PHASE 0 APPROVED` once merged (`git switch main && git pull`).

## Decisions log (ADR-lite)
| Date | Decision | Reason |
|---|---|---|
| 2026-12-03 | Aligned `docs/PHASES.md` & `docs/JobPilot_Build_Phases.pdf` to `AGENTS.md` and `docs/agent/*` | Standardized on `db/migrate.mjs`, `pipeline` package (`pipeline/pipeline/config.py`), `pipeline/.env` & `web/.env.local`, `@google/genai`, `pydantic-settings`, and `docs/METRICS.md` per precedence rules. |

## Known issues / follow-ups
