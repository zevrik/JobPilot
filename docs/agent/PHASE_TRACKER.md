# PHASE_TRACKER.md (agents update this file; humans approve)

Current phase: **5**   |   Last updated: 2026-12-03

| # | Phase | Status | Human approved | Evidence (PR / run link) |
|---|---|---|---|---|
| 0 | Repo & engineering setup | [x] done (agent) | [x] | commit 2744686 on main |
| 1 | Database (Neon + migrations) | [x] done (agent) | [x] | commits cb59329, 98cfa2d on main |
| 2 | Python data pipeline | [x] done (agent) | [x] | commit 7ae36af on main; runs id=1,2 ok |
| 3 | Docker + CI/CD | [x] done (agent) | [x] | commits 83c733a, 009e887 on main; docker + actionlint ok |
| 4 | Web foundation + Firebase Auth | [x] done (agent) | [x] | commits c931e75, 4f24aab on main |
| 5 | Gemini layer (parse, cache, rank, explain) | [x] done (agent) | [ ] | commits 22cae4a, a685a06 + final fixes (uncommitted); vitest 39/39; migration 0004 applied; budget race 10 parallel -> 3 ok / 7 blocked (real DB); live: smoke 1 call + HIT, routes parse/extract/explain, refresh top-3 parallel then 3 HITs |
| 6 | SaaS-level frontend | [ ] | [ ] | |
| 7 | Testing (pytest, Vitest, Playwright) | [ ] | [ ] | |
| 8 | Deploy + monitoring | [ ] | [ ] | |
| 9 | Final proof (docs, metrics, resume) | [ ] | [ ] | |

Status values: `[ ] not started` -> `[~] in progress` -> `[x] done (agent)` -> human sets approved.

## Open human actions
1. Review and commit the final Phase 5 changes (`git status`, `git diff`), then push and confirm the four CI checks are green (CI applies migration `0004` to its Postgres service).
2. Optional cleanup: Firebase Auth test user `jobpilot-phase5-verify` and its `users`/`matches`/`preferences`/`user_profiles` rows were created during verification.
3. Reply `PHASE 5 APPROVED` when ready to start Phase 6.

## Decisions log (ADR-lite)
| Date | Decision | Reason |
|---|---|---|
| 2026-12-03 | Aligned `docs/PHASES.md` & `docs/JobPilot_Build_Phases.pdf` to `AGENTS.md` and `docs/agent/*` | Standardized on `db/migrate.mjs`, `pipeline` package (`pipeline/pipeline/config.py`), `pipeline/.env` & `web/.env.local`, `@google/genai`, `pydantic-settings`, and `docs/METRICS.md` per precedence rules. |
| 2026-12-03 | Gemini model ids are config only (no code defaults); live mode refuses to start without `GEMINI_MODEL` | Plan: "model name is configuration, not code". |
| 2026-12-03 | Excluded-industry filter: whole-word hit in company/title, or >= 2 whole-word mentions in description, counted in SQL | Substring matching over-filtered; shipping descriptions made refresh ~20s (now ~2s). |
| 2026-12-03 | Industry regex avoids backslash escapes | The Neon DB regex engine reads `\s` as the letter "s" (verified); bracket escapes behave identically in JS and SQL (0/8,240 mismatches on real jobs). |
| 2026-12-03 | Budget is reserved per live call under `pg_advisory_xact_lock`; the event row starts as `error` and is finalized after the call | A crashed call still counts against quota; concurrent requests cannot overshoot. |
| 2026-12-03 | Added forward-only migration `0004_match_filter_override.sql` | Persist "Show anyway" across refreshes. |
| 2026-12-03 | Refresh clears explanations and prunes untouched (`new`) matches whose job left the candidate set | Explanations must follow current preferences; re-explaining identical inputs is an `llm_cache` hit. |

## Known issues / follow-ups
Resolved in Phase 5 (kept for the record):
- Budget overshoot under concurrency: live calls now reserve their `llm_events` row under a transaction-scoped advisory lock; verified on the real DB (10 parallel calls, 3 slots -> 3 ok, 7 `budget_blocked`, 3 SDK calls).
- Mock generations were counted as live Gemini calls (budget and `/api/pipeline/status`); counts now exclude `model LIKE 'mock%'`.
- Top-3 explanations ran sequentially; now parallel (live refresh waited for the slowest call, not the sum).
- "Show anyway" was overwritten by refresh; persisted via `matches.filter_override` (migration 0004); hiding again clears it.
- Refresh upsert burned ~1 `matches.id` per candidate per refresh; now update-then-insert (sequence unchanged across refreshes).
- `scripts/smoke-gemini.mjs` duplicated production logic; it now runs `web/src/server/llm/live.smoke.ts` through the real `generateJson`.
- An idle pooled DB connection reset (`ECONNRESET`) crashed a refresh with an uncaughtException; the pool now has an `error` listener, keep-alive, and a 10s idle timeout (unit test fails without the listener).

Open: none for Phase 5.
