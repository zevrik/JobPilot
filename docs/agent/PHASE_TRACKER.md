# PHASE_TRACKER.md (agents update this file; humans approve)

Current phase: **5**   |   Last updated: 2026-12-03

| # | Phase | Status | Human approved | Evidence (PR / run link) |
|---|---|---|---|---|
| 0 | Repo & engineering setup | [x] done (agent) | [x] | commit 2744686 on main |
| 1 | Database (Neon + migrations) | [x] done (agent) | [x] | commits cb59329, 98cfa2d on main |
| 2 | Python data pipeline | [x] done (agent) | [x] | commit 7ae36af on main; runs id=1,2 ok |
| 3 | Docker + CI/CD | [x] done (agent) | [x] | commits 83c733a, 009e887 on main; docker + actionlint ok |
| 4 | Web foundation + Firebase Auth | [x] done (agent) | [x] | commits c931e75, 4f24aab on main |
| 5 | Gemini layer (parse, cache, rank, explain) | [x] done (agent) | [ ] | base 22cae4a + verification fixes (uncommitted); vitest 37/37; live smoke 1 live call + 1 HIT; llm_events 42-47 = 4 live calls; routes 401/400/404/200 checked |
| 6 | SaaS-level frontend | [ ] | [ ] | |
| 7 | Testing (pytest, Vitest, Playwright) | [ ] | [ ] | |
| 8 | Deploy + monitoring | [ ] | [ ] | |
| 9 | Final proof (docs, metrics, resume) | [ ] | [ ] | |

Status values: `[ ] not started` -> `[~] in progress` -> `[x] done (agent)` -> human sets approved.

## Open human actions
1. Review the Phase 5 verification fixes (`git status`, `git diff`), commit them, and push.
2. Optional cleanup: Firebase Auth test user `jobpilot-phase5-verify` and its `users`/`matches`/`preferences`/`user_profiles` rows were created during verification.
3. Reply `PHASE 5 APPROVED` when ready to start Phase 6.

## Decisions log (ADR-lite)
| Date | Decision | Reason |
|---|---|---|
| 2026-12-03 | Aligned `docs/PHASES.md` & `docs/JobPilot_Build_Phases.pdf` to `AGENTS.md` and `docs/agent/*` | Standardized on `db/migrate.mjs`, `pipeline` package (`pipeline/pipeline/config.py`), `pipeline/.env` & `web/.env.local`, `@google/genai`, `pydantic-settings`, and `docs/METRICS.md` per precedence rules. |
| 2026-12-03 | Gemini model ids are config only (no code defaults); live mode refuses to start without `GEMINI_MODEL` | Plan: "model name is configuration, not code". |
| 2026-12-03 | Excluded-industry filter: whole-word hit in company/title, or >= 2 whole-word mentions in description, counted in SQL | Substring matching over-filtered; shipping descriptions made refresh ~20s (now ~2s). |
| 2026-12-03 | Industry regex avoids backslash escapes | The Neon DB regex engine reads `\s` as the letter "s" (verified); bracket escapes behave identically in JS and SQL (0/8,240 mismatches on real jobs). |
| 2026-12-03 | Refresh clears explanations and prunes untouched (`new`) matches whose job left the candidate set | Explanations must follow current preferences; re-explaining identical inputs is an `llm_cache` hit. |

## Known issues / follow-ups
- Budget guard is soft: concurrent requests can each pass the count check before inserting events, so the daily budget can be exceeded by the number of in-flight calls.
- Observed live Gemini latency 2.5-14.3s (20s timeout); top-3 explanations on refresh run sequentially, so a live refresh can take ~30s+. Consider parallelizing in Phase 6.
- "Show anyway" (`PATCH filteredOut=false`) is overwritten by the next refresh; Phase 6 should decide whether it is a persistent override.
- Each refresh upsert consumes ~1 `matches.id` sequence value per candidate (bigserial, harmless).
- `scripts/smoke-gemini.mjs` keeps its own copy of the cache-key/schema logic (it cannot import TS); production path was verified separately through the HTTP routes.
