# Metrics

Real numbers from the production database (Neon), GitHub Actions, and test and Lighthouse runs. Each section says when
it was measured. Nothing here is rounded up; when a number needs context, the context is next to it.

## Pipeline: nightly run on GitHub Actions

Measured 2026-12-03 23:59 UTC, from `pipeline_runs` id 4, written by Pipeline Nightly run
[47229726618](https://github.com/zevrik/JobPilot/actions/runs/47229726618) (manual `workflow_dispatch`; the workflow
always records `trigger = 'schedule'`), 2026-12-03 23:42–23:43 UTC.

```sql
SELECT stats->>'fetched' AS fetched, stats->>'exact_duplicates' AS exact,
       stats->>'near_duplicates' AS near, stats->'flags_by_type' AS flags
FROM pipeline_runs WHERE status='ok' ORDER BY id DESC LIMIT 1;
```

| fetched | exact | near | flags |
|---|---|---|---|
| 16479 | 253 | 2705 | `{"stale": 8291, "vague": 1, "repost": 594, "missing_location": 0}` |

Other fields of the same run:

| Field | Value |
|---|---|
| Companies attempted | 58 (Greenhouse 38, Lever 20); 0 failed |
| Postings fetched | 16,479 (Greenhouse 14,470, Lever 2,009) |
| Valid after normalization | 16,479 |
| Duplicates removed | 2,958 (253 exact, 2,705 near) |
| Unique postings | 13,521 |
| New rows inserted / upserted | 14,134 / 16,479 |
| Duration | 50.09 s |

Idempotency (local runs 1 and 2 on 2026-12-03, same 10 companies, run back to back): run 1 inserted 2,364 rows;
run 2 inserted **0** and upserted the same 2,364.

## Database contents

Measured 2026-12-03 23:59 UTC.

```sql
SELECT count(DISTINCT source_id), count(DISTINCT company_id) FROM jobs WHERE status='active';
```

| sources | companies |
|---|---|
| 2 | 58 |

| Measure | Value | Query |
|---|---|---|
| Job rows | 16,498 | `SELECT status, count(*) FROM jobs GROUP BY status` |
| Active / stale / duplicate | 6,489 / 7,051 / 2,958 | same |
| Active jobs by source | Greenhouse 6,014 (38 companies), Lever 475 (20 companies) | join `sources` |
| Quality flags stored | 8,897, all with a non-empty reason | `SELECT count(*), count(*) FILTER (WHERE coalesce(reason,'') <> '') FROM job_flags` |
| Pipeline runs | 4, all `ok` (3 local, 1 GitHub Actions) | `SELECT count(*), count(*) FILTER (WHERE status='ok') FROM pipeline_runs` |

## Users

Measured 2026-12-04 00:08 UTC.

```sql
SELECT count(*) FROM users;
```

| users |
|---|
| 7 |

Breakdown: **1** real Google sign-in (the author), **5** test accounts created by automated checks and the demo
recording (`jobpilot-phase5-verify`, `jobpilot-phase6-newuser`, `jobpilot-phase8-newuser`, `jobpilot-phase9-demo`,
`jobpilot-phase9-demo2`), and **1** seeded demo profile
(`demo-public`, read by `/demo`). There are no external users; do not claim any.

## Gemini usage and caching

The public [/report-card](https://jobpilot.nisargvekariya.me/report-card) page shows the current 30-day figures and
the AI test set results; the numbers below are a dated snapshot.

Measured 2026-12-04 00:08 UTC.

The spec's query covers every logged event, including `LLM_MODE=mock` answers (model `mock`), which never call
Gemini:

```sql
SELECT avg(cache_hit::int) AS hit_rate FROM llm_events WHERE status <> 'budget_blocked';
```

| hit_rate |
|---|
| 0.569 (109 events) |

The honest figure for the real API counts only events whose model is a Gemini model:

```sql
SELECT count(*), sum(cache_hit::int),
       percentile_cont(0.5) WITHIN GROUP (ORDER BY latency_ms) FILTER (WHERE NOT cache_hit AND status='ok')
FROM llm_events WHERE model <> 'mock';
```

| Measure | Value |
|---|---|
| Live Gemini requests | 44 (2026-12-03 16:53 UTC – 2026-12-04 00:06 UTC: local development, acceptance checks and the demo recording) |
| Served from cache | 22 → **50.0%** cache hit rate |
| Actual Gemini API calls | 22 |
| By task (requests / cache hits) | explainMatch 28 / 14, parsePreferences 15 / 8, extractSkills 1 / 0 |
| Median latency, cache miss | 5,526 ms |
| Latency, cache hit | 0 ms model time (one database read) |
| Budget-blocked requests | 0 |
| Cached live answers (`llm_cache`) | 19 rows, `hit_count` total 19 (the event log above is the source for the hit rate; the two counters differ by 3) |

The demo GIF shows the cache at work: the first recording made 4 Gemini calls (parse 2.1 s; explanations 1.5–6.4 s),
and the second recording with the same input was served entirely from cache (4 hits, 0 ms model time).

Budget enforcement test (2026-12-03, Phase 5, real database): 10 parallel requests against a daily budget of 3 →
exactly 3 calls allowed, 7 blocked.

Production currently runs with `LLM_MODE=mock` (every production request since 2026-12-03 19:00 UTC is logged with
model `mock`), so no production traffic has reached Gemini yet. Re-measure after it is switched to `live`.

## Tests and CI

| Measure | Value | Measured |
|---|---|---|
| CI on `main` | green: `secrets-scan`, `web`, `e2e`, `pipeline`, `docker` — run [47231853588](https://github.com/zevrik/JobPilot/actions/runs/47231853588) (commit d4e2680) | 2026-12-03 23:56 UTC |
| Web unit tests (Vitest) | 91 passed | 2026-12-03, local and CI |
| Coverage, `src/server/ranking` + `src/server/llm` | 97.8% statements, 89.96% branches, 100% functions, 98.92% lines (gates 90/85/90/90) | same |
| Pipeline tests (pytest) | 100 passed, including 10 DB integration tests against a disposable Postgres 16 (CI provides one; without it those 10 are skipped) | 2026-12-04 local |
| Pipeline rule modules coverage | 100% of `normalize`, `dedupe`, `flags` (gate 90%) | CI run 47226126391 |
| End-to-end (Playwright) | 2 passed: Auth Emulator sign-in → preferences → ranked cards → drawer → Filtered out; `/demo` signed out | 2026-12-04 local, and CI |
| Dependency audit | 35 open Dependabot alerts → 0; `pnpm audit` 57 findings (1 critical) → 0 | 2026-12-04 |

## Live site

| Measure | Value | Measured |
|---|---|---|
| `/api/health` | HTTP 200 `{"status":"ok","db":"ok","lastRunAt":...}` | 2026-12-03 |
| Custom domain | https://jobpilot.nisargvekariya.me: `/`, `/demo`, `/api/health` HTTP 200; listed as a Firebase Auth authorized domain. The earlier `job-pilot-lovat-delta.vercel.app` URL serves the same deployment, and the rows below were measured there | 2026-12-04 |
| Lighthouse, deployed landing page (mobile) | Performance 99, Accessibility 100, Best practices 100, SEO 100 | 2026-12-03 22:55 UTC ([lighthouse.md](lighthouse.md) Run 2) |
| Lighthouse, deployed landing page (desktop) | 100 / 100 / 100 / 100 | same |
| Page checks, signed in | 36 of 36 page × viewport checks (9 pages at 360, 768, 1280 px + 1280 dark) with 0 console errors, 0 axe WCAG 2.1 AA violations, 0 horizontal overflow | 2026-12-03 |
| `/demo` Gemini calls | 0 (15 live loads, `llm_events` count unchanged) | 2026-12-03 |
| New user, preferences → ranked cards | 21.6 s with live Gemini (local production build, first run) | 2026-12-03 (Phase 6) |
| Error monitoring | test error delivered to Sentry (issue JOBPILOT-1); a real production crash was captured and fixed (JOBPILOT-2) | 2026-12-03 |

## Resume entry (every number above)

Use only these lines; each number is in a table above.

**JobPilot — AI job-matching platform** · https://jobpilot.nisargvekariya.me · github.com/zevrik/JobPilot

- Built a full-stack job-matching platform (Next.js, TypeScript, PostgreSQL) deployed on Vercel, with Google sign-in
  through Firebase, ranked job cards, filtered-out reasons and a public demo.
- Built an automated daily Python pipeline, containerized with Docker and scheduled through GitHub Actions, that
  ingests 16,479 postings from 58 companies (Greenhouse and Lever APIs) in 50 seconds, normalizes them, removes 2,958
  duplicates (253 exact, 2,705 fuzzy) and flags stale and low-quality postings with stored reasons.
- Integrated the Gemini API with response caching (SHA-256 keys over task, prompt version, model and input) to turn
  natural-language preferences into structured filters and explain top matches with skill-gap analysis; 50% of live
  requests were served from cache, cutting a median 5.5-second model call to a database read, with daily budgets
  enforced under a PostgreSQL advisory lock.
- Designed rule-based ranking (0–100 across skills, role, work mode and location, quality and freshness) with hard
  filters, so every job is either ranked or shown with the reason it was filtered out.
- Set up CI/CD with GitHub Actions (secret scanning, lint, type checks, 91 Vitest and 100 pytest tests, Playwright
  end-to-end tests with the Firebase Auth Emulator, Docker image published to GHCR) and Sentry error monitoring;
  deployed landing page scores 99–100 on Lighthouse.
