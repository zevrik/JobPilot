# Interview notes

Short answers I can defend line by line. Numbers come from [METRICS.md](METRICS.md); code paths are linked so I can
open them during a screen share.

## Why this architecture?

- **Two halves that only meet in PostgreSQL.** A Python pipeline ingests jobs once a day; a Next.js app serves users.
  The web app never calls a job board and the pipeline never calls Gemini, so each half can fail, deploy and be tested
  on its own.
- **Python for the pipeline** because the work is data cleaning (HTML to text, fuzzy matching with rapidfuzz,
  pydantic models), and it runs as a batch job, not a server.
- **GitHub Actions cron instead of a server** because once a day is enough for job boards. A scheduled workflow that
  pulls a Docker image from GHCR costs nothing, has no machine to patch, keeps a log and a stats summary per run, and
  can be started by hand. The pipeline is idempotent (upserts on `(source_id, external_id)`), so re-running is safe.
- **Next.js on Vercel** gives the UI and the API routes in one TypeScript codebase, and the API routes are where the
  secrets live (database URL, Firebase service account, Gemini key).
- **Rules first, AI second.** Ranking is plain code that scores every job in milliseconds and can be unit-tested and
  explained. Gemini only does language work: turning preferences into JSON, extracting resume skills, and explaining
  the top 3 matches.
- **No ORM.** A handful of tables and a few non-trivial queries (budget reservation under an advisory lock, grouped
  filter reasons) read better as SQL. Every row is validated with Zod, and migrations are plain forward-only SQL.

## How does dedupe work, and when does it fail?

Code: [pipeline/pipeline/dedupe.py](../pipeline/pipeline/dedupe.py), hash in
[normalize.py](../pipeline/pipeline/normalize.py).

1. Each job gets a SHA-256 hash of normalized `company | title | location` (lower-case, trimmed, whitespace
   collapsed).
2. Jobs are processed oldest first, so the earliest posting stays canonical; rows from earlier runs take part too.
3. **Exact duplicate:** same hash as an earlier job with a different external id.
4. **Near duplicate:** same normalized company and location, and rapidfuzz `token_set_ratio` of the titles ≥ 92.
5. Duplicates are not deleted: they keep `status = 'duplicate'` and point at the canonical job, so the decision can be
   audited and reversed.

Failure cases (the scores below were measured with the real function and normalizer):

- **False positives from `token_set_ratio`:** it scores 100 when one title's words are a subset of the other's.
  "Senior Software Engineer" vs "Software Engineer" scores **100**, and "Software Engineer II" vs "Software Engineer
  III" scores **97.6**, so at the same company and location those would be merged even though they are different
  levels. A fix would be to compare seniority and level tokens separately before fuzzy matching.
- **Exact-hash false positives:** two genuinely separate openings with the same title and location (for example two
  teams hiring "Software Engineer" in London) collapse into one, because the hash ignores the description.
- **False negatives:** the same job with location written differently ("San Francisco, CA" vs "San Francisco") lands
  in different buckets and is never compared; the same role posted in two cities is kept twice by design.
- Punctuation matters more than it should: "Backend Engineer" vs "Backend Engineer, Payments" scores 76.2 partly
  because the comma stays attached to the token.

## How could stale detection be wrong?

Code: [pipeline/pipeline/flags.py](../pipeline/pipeline/flags.py). A job is stale when its posting date (or, if the
board gives none, the first day we saw it) is more than 60 days old.

- **Evergreen roles** ("General Application", always-open pipelines) are old by date but still hiring, so they are
  flagged stale wrongly.
- **Re-dated postings:** some boards refresh `updated_at` or repost with a new id; a truly old job then looks fresh
  (the repost flag catches part of this when the content hash repeats).
- **Missing dates:** when a board omits the posting date, the age starts the first day we ingested it, so a job that was
  already months old looks new on day one.
- **Closed jobs that linger:** a job removed from the board is only marked closed after it is missing for 3 nightly
  runs in a row, so a filled job can still show as active for a few days.
- The 60-day threshold is a single global number; hiring speed differs a lot between companies and roles.

Stale is a flag with a stored reason ("Posting is 74 days old (threshold: 60 days)") and a `stale` status, not a
deletion, so a wrong call can be audited and reversed by changing the threshold and re-running. Today stale jobs are
not ranked at all; letting users opt in to seeing them (the Settings switch only affects active jobs) is on my list.

## How are cache keys built?

Code: [web/src/server/llm/cache-key.ts](../web/src/server/llm/cache-key.ts) and
[client.ts](../web/src/server/llm/client.ts).

`key = sha256(task | promptVersion | model | canonicalJson(input))`

- `canonicalJson` sorts object keys recursively and drops `undefined`, so `{a, b}` and `{b, a}` give the same key.
- `promptVersion` is part of the key, so editing a prompt and bumping its version never serves an old answer.
- `model` is part of the key, so switching models (or the 429 fallback model) never mixes answers, and mock mode uses
  the model id `mock`, so mock answers can never be served as live ones.
- The input is the exact data the prompt uses (for an explanation: the job fields and the user's skills and
  preferences), so a change in either produces a new key.
- On a hit the row's `hit_count` goes up and an `llm_events` row is written with `cache_hit = true`, which is how the
  hit rate in METRICS.md is measured.

## What happens when the Gemini quota runs out?

Code: [web/src/server/llm/budget.ts](../web/src/server/llm/budget.ts).

- Two app-level caps: `LLM_DAILY_BUDGET` (150 live calls a day overall) and `LLM_USER_DAILY_LIMIT` (20 per user),
  counted per UTC day. Cache hits and mock answers do not count.
- Before every live call the server reserves a slot inside a transaction holding a Postgres advisory lock, so
  concurrent requests cannot overshoot the cap. In a test, 10 parallel requests against a budget of 3 gave exactly 3
  calls and 7 blocks.
- Over the cap, the call is refused with a `budget_blocked` event and an `LlmBudgetError`:
  - **Refresh matches** still ranks everything (that is plain code) and uses deterministic explanations, with the
    notice "Daily Gemini quota reached; deterministic fallback explanations were used."
  - **Explain** on a single job returns a rule-based explanation marked as a fallback.
  - **Parse preferences** returns HTTP 429 with a clear message; the user can still edit the preference chips by hand.
- If Gemini itself returns HTTP 429, the wrapper retries once with `GEMINI_FALLBACK_MODEL`; 5xx errors are retried.
- Anything already cached keeps working, and `/demo` never calls Gemini at all.

## One real bug I hit and fixed

**Every signed-in API route crashed on Vercel, but worked everywhere else.**

- *Symptom:* after the first production deploy, `/api/me`, `/api/matches` and the other authenticated routes returned
  HTTP 500 with an empty body, even with no token at all, which meant the route module was failing to load, before my
  code ran. `/api/health` and `/demo` were fine.
- *What I ruled out:* the same build passed all checks on Windows, in a Linux Node 22 container, and as a
  trace-only standalone bundle with Vercel's environment variables set. Pinning Node 22 on Vercel did not help.
- *Root cause:* Sentry and the Vercel log showed `ERR_REQUIRE_ESM`: `firebase-admin` 14 depends on `jwks-rsa` 4,
  which `require()`s `jose` 6, an ESM-only package. My local Node allows `require()` of ES modules; Vercel's function
  runtime did not.
- *Proof and fix:* I reproduced it locally with `node --no-experimental-require-module` (14.5.1 failed with the same
  error, 13.10.0 loaded), then pinned `firebase-admin` to 13.x, whose `jwks-rsa` 3 uses the CommonJS build of `jose`
  4. The APIs I use (`cert`, `initializeApp`, `getAuth`, `verifyIdToken`) are unchanged. Sentry recorded the crash as
  an issue, which is how I got the exact error.
- *Lesson:* when production differs from local, get the real error first, then reproduce the production
  constraint locally instead of guessing.

Two smaller ones:

- **Neon's regex engine read `\s` as the letter "s".** Industry exclusion used `\s` in a SQL regex; on Neon it matched
  the letter instead of whitespace. I switched to bracket character classes that behave the same in JavaScript and
  PostgreSQL and checked them against all jobs (0 mismatches out of 8,240 comparisons).
- **Sentry was silently off on the server.** The instrumentation file sat next to `src/`, but Next.js only loads it
  from inside `src/` when the app uses a `src` directory. The test error never arrived; moving the file fixed it, and a
  temporary route then confirmed delivery before I deleted the route.

## What would I build next?

1. **Better dedupe:** compare seniority and level tokens before fuzzy matching, normalize locations (city, region,
   country), and add a description similarity check for exact-hash collisions.
2. **More sources** through the same source interface (for example Ashby or Workable public boards), with a per-source
   health metric in `pipeline_runs`.
3. **Email digests:** a weekly email of new top matches, using the existing ranking and cached explanations.
4. **Learning from feedback:** use Save, Dismiss and Applied actions to adjust the score weights per user, keeping the
   rule-based score as the explainable base.
5. **Observability:** alert when a nightly run fails or fetches far fewer jobs than usual, and chart cache hit rate
   and Gemini latency over time.
