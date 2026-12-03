# PHASE_TRACKER.md (agents update this file; humans approve)

Current phase: **5**   |   Last updated: 2026-12-03

| # | Phase | Status | Human approved | Evidence (PR / run link) |
|---|---|---|---|---|
| 0 | Repo & engineering setup | [x] done (agent) | [x] | commit 2744686 on main |
| 1 | Database (Neon + migrations) | [x] done (agent) | [x] | commits cb59329, 98cfa2d on main |
| 2 | Python data pipeline | [x] done (agent) | [x] | commit 7ae36af on main; runs id=1,2 ok |
| 3 | Docker + CI/CD | [x] done (agent) | [x] | commits 83c733a, 009e887 on main; docker + actionlint ok |
| 4 | Web foundation + Firebase Auth | [x] done (agent) | [x] | commits c931e75, 4f24aab on main |
| 5 | Gemini layer (parse, cache, rank, explain) | [x] done (agent) | [ ] | lint/typecheck/vitest/build + live Gemini smoke + HTTP route checks pass |
| 6 | SaaS-level frontend | [ ] | [ ] | |
| 7 | Testing (pytest, Vitest, Playwright) | [ ] | [ ] | |
| 8 | Deploy + monitoring | [ ] | [ ] | |
| 9 | Final proof (docs, metrics, resume) | [ ] | [ ] | |

Status values: `[ ] not started` -> `[~] in progress` -> `[x] done (agent)` -> human sets approved.

## Open human actions
1. Review Phase 5 changes (`git status`, `git diff`) and commit/push directly to `main`.
2. Reply `PHASE 5 APPROVED` when ready to start Phase 6.

## Decisions log (ADR-lite)
| Date | Decision | Reason |
|---|---|---|
| 2026-12-03 | Aligned `docs/PHASES.md` & `docs/JobPilot_Build_Phases.pdf` to `AGENTS.md` and `docs/agent/*` | Standardized on `db/migrate.mjs`, `pipeline` package (`pipeline/pipeline/config.py`), `pipeline/.env` & `web/.env.local`, `@google/genai`, `pydantic-settings`, and `docs/METRICS.md` per precedence rules. |

## Known issues / follow-ups
