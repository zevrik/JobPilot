<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/jobpilot-logo-dark.svg">
    <img alt="JobPilot" src="docs/brand/jobpilot-logo-light.svg" width="300">
  </picture>
</h1>

**Job matching that shows its work.** Describe the job you want in plain English. JobPilot ranks thousands of real
postings from public company job boards against it, and every score comes with its reasons.

**[Open the live app](https://jobpilot.nisargvekariya.me)** · **[Try the demo, no sign-in](https://jobpilot.nisargvekariya.me/demo)**

![Ranked matches with a score, skills and an AI summary for each job](web/public/product-matches.png)

<details>
<summary><b>Watch the 68-second walkthrough</b></summary>

![Walkthrough: landing page, plain-English preferences parsed by Gemini, ranked matches with AI summaries, the job drawer with skill gaps, Filtered out and the pipeline page](docs/demo.gif)

</details>

---

## Contents

- [What you can do](#what-you-can-do)
- [How it works](#how-it-works)
- [Run it locally](#run-it-locally)
- [Configuration](#configuration)
- [Tests](#tests)
- [Design decisions](#design-decisions)
- [Limitations](#limitations)
- [Project layout](#project-layout)

---

## What you can do

**Find jobs that fit**

- **Say what you want in plain English.** For example, "remote senior backend role, Python, around $140k, no
  gambling". Gemini turns it into filters (roles, skills, work mode, locations, salary, exclusions) that you can
  edit as chips.
- **See ranked matches with reasons.** Every job gets a 0–100 score: skills 40, role 20, work mode and location
  15, quality 15, freshness 10. The breakdown is shown on each job.
- **Read AI summaries.** The top 3 matches explain why they fit and which skills you are missing. Any other job
  can be explained on demand.
- **Search and filter your matches.** Search by title, company, skill or location. You can also show only remote
  jobs, only jobs that show a salary, a minimum score, or newest first. Filters stay in the URL, so reloading or
  sharing a link keeps them.
- **See why jobs were hidden.** Jobs removed by your filters are listed under **Filtered out** with the reason,
  and you can show any of them anyway.
- **Ask JobPilot, an agent that shows its work.** Ask a question in your own words, for example "remote Python
  jobs paying over $120k that I haven't applied to: which one fits my resume best?". Gemini answers it by calling
  three tools on your own matches (search, explain one job, compare jobs), up to 5 steps. The page shows each step
  as it happens: why the agent took it, what it asked for and which jobs came back. Every job the answer cites
  links to a real match, and any claim about a job the agent never looked up is removed before you see it.
- **Filters that learn from your choices, with your approval.** After about 20 saves or dismissals, JobPilot
  compares the jobs you saved with the ones you dismissed. It might say "You tend to dismiss jobs that mention
  on-call" and suggest adding on-call to your words to avoid. Each suggestion shows how many saved and dismissed
  jobs it matches, how many of your current matches it would hide or rank higher, and the jobs behind it. Nothing
  changes until you press Apply, and every applied change can be undone.
- **A public AI report card.** The [/report-card](https://jobpilot.nisargvekariya.me/report-card) page shows how
  JobPilot's AI does on a fixed test set: how often it reads a request into exactly the right filters, how often its
  match summaries name a skill the job does not ask for, and whether instructions hidden in job posts get through.
  From the request log it adds the cache hit rate, response times and tokens per person, with a paid-tier cost
  estimate. Failures are listed with the text that failed.
- **A meaning score next to the fit score.** The fit score only counts skills from a fixed list of 42, so a Swift,
  Figma or Salesforce job scores no skill points for anyone. Each card and job drawer also shows a meaning score
  (0-100): how close the job's text is to your profile and your own words, from Gemini embeddings compared in
  pgvector. It is shown side by side and does not change the ranking; the report card measures whether it orders
  jobs better.
- **A decoded posting.** Each job's drawer splits the posting into must-haves and nice-to-haves, lists signals such
  as on-call, relocation, visa sponsorship, set office days or "fast-paced", and shows the salary the posting states
  in its text. Every line shows the words it came from. Cards show the signals as chips. When a posting states no
  salary, an estimate from at least 5 similar postings that do (same role type, level and country) is shown and
  labelled as one.
- **A skill roadmap with real numbers.** The Skill roadmap page lists the skills that would lift the most of your
  matched jobs over a fit score of 60, 70 or 80, for example "+10 jobs would reach 70; 5 that do not list it would
  drop below, net +5". The ranking code counts these by scoring every job again with the skill added, so they are
  what Matches would show. A button asks Gemini for a short learning plan for the top 3 skills; the AI writes only
  the plan, and any line in it that states a job count is removed.
- **Interview prep for each saved job.** For a saved or applied job, JobPilot lists what an interviewer is likely
  to probe (skills the job asks for that you lack, other must-haves from the posting, your matching strengths and
  the role itself) and Gemini writes up to 8 questions about them. Practise in a chat: each answer is scored 1-5
  on relevance, specifics and structure, with feedback that quotes your answer, and the interviewer asks one
  follow-up. Questions and your last answers are saved with the job.

**Track your applications**

- **Saved board:** columns for Saved, Applied and Dismissed.
- **Applied date and notes:** marking a job as applied records the date, which you can change. Each job also has
  private notes (recruiter name, salary discussed, interview dates).
- **Weekly email (optional):** every Monday, up to 5 new jobs that fit you, at most 2 per company. It is off until
  you turn it on, Settings shows a preview, and every email has a one-click unsubscribe link.

**Improve your resume**

- **Resume score:** save up to 4 PDF resumes (only their text is kept), pick a role, and get a 0–100 score. The
  score is skills most listed in today's postings for that role 70, role wording 15 and resume structure 15. You
  also get AI tips, a shortlist of jobs to apply for, and a side-by-side comparison.
- **Rank with a resume:** choose which saved resume, and which of its skills, ranks your matches.
- **Tailor a resume to one job, fact-checked:** from a job, pick a resume and Gemini rewrites up to 10 of its most
  relevant bullet points for that job. Every change is then checked twice against your resume. Plain-code rules
  check every number, skill, name and leadership word, and a second Gemini request looks for invented results.
  Each bullet is marked verified, check this (stated elsewhere in your resume), or not in your resume. Only
  verified bullets are copied, and your resume itself is never changed.

**Stay in control of your data**

- **Download my data:** a JSON copy of everything stored about you.
- **Delete account:** removes your sign-in and all of your data, after you type DELETE to confirm.
- **[Privacy page](https://jobpilot.nisargvekariya.me/privacy):** what is stored, who processes it, and for how
  long.

**Behind the scenes**

- **Daily job collection:** jobs come from the public Greenhouse and Lever APIs for the companies in
  [pipeline/companies.json](pipeline/companies.json), collected nightly by GitHub Actions.
- **Duplicate removal:** exact duplicates are caught by a content hash. Near duplicates are caught by fuzzy title
  matching (rapidfuzz, ratio 92, same company and location).
- **Quality flags with reasons:** stale (over 60 days), vague (description under 300 characters), repost and
  missing location. Each one lowers a 0–100 quality score.
- **Monitoring and limits:** `/api/health`, Sentry error reports, security headers with a CSP, and daily Gemini
  budgets (overall and per user). CI runs secret scanning, lint, types, unit, end-to-end and Docker checks.

Measured numbers (jobs collected, duplicates removed, cache hit rate, tests, Lighthouse) are in
[docs/METRICS.md](docs/METRICS.md), each with the date it was measured.

---

## How it works

1. **Collect.** A nightly GitHub Actions job runs the Python pipeline in Docker. The pipeline fetches postings,
   cleans them up, removes duplicates, flags quality problems and saves everything to PostgreSQL.
2. **Understand.** When you describe what you want, Gemini turns your text into structured filters, checked
   against a schema.
3. **Rank.** Plain code (no AI) scores up to 2,000 recent jobs for you. When more are available, the most
   relevant are picked first: your work mode, then role words, then skills, then newest.
4. **Explain.** Gemini explains the top 3 matches. Every AI answer is cached, so repeating a request costs one
   database read.
5. **Answer questions.** In Ask JobPilot, each step Gemini picks one tool and returns its choice as JSON. The
   server checks it against a schema, runs the tool as a database query limited to your matches, and passes the
   result to the next step. The steps stream to the page as they finish.
6. **Learn.** Plain code compares your saved and dismissed jobs and counts the words, skills, companies, title
   words and work modes that are common in one group and rare in the other. Gemini picks up to 4 of these that
   are real preferences and words each one as a sentence. The server checks each pick again and recounts it with
   the ranker's own filter rule before showing it.
7. **Notify.** If you opted in, a Vercel Cron job emails you new matches each week through Resend.
8. **Measure.** A hand-started run sends 32 test cases through the real Gemini tasks and plain code scores the
   answers. The result is committed and shown on `/report-card` next to totals from the request log.
9. **Compare meaning.** After collecting, the nightly job turns each new posting into a Gemini embedding (a list of
   768 numbers) stored in pgvector. When your matches refresh, your profile is embedded once (cached until it
   changes) and compared with those vectors to give each job a meaning score next to its fit score.
10. **Decode.** The nightly job also sends each new posting to Gemini once, 5 to a request (not once per person).
    Gemini quotes the posting for every must-have, nice-to-have, signal and salary, and plain code throws away any
    line whose quote is not in the posting. Code then works out salary estimates from the postings that state one.
11. **Plan skills.** The Skill roadmap adds each skill from the jobs you were matched with to your profile, one at a
    time, scores every job again with the same code as Matches and counts the jobs that cross the line each way. On
    request, one Gemini call writes a learning plan for the top 3, with the counts as context only.
12. **Prepare.** For a saved job, code lists the interview topics from the job's skills, the decoded must-haves
    and your profile; one Gemini call writes questions, and each must name one of those topics. Each practice
    answer is one more call; code removes feedback whose quote is not in your answer and adds up the score.

```mermaid
flowchart LR
  subgraph Sources["Public job boards"]
    GH["Greenhouse API"]
    LV["Lever API"]
  end

  subgraph Actions["GitHub Actions"]
    CRON["Pipeline Nightly<br/>(cron 20:30 UTC + manual)"]
    CI["CI: gitleaks, lint, types,<br/>pytest, Vitest, Playwright"]
    PUB["Docker Publish"]
  end

  GHCR[("GHCR<br/>jobpilot-pipeline image")]
  PIPE["Python pipeline (Docker)<br/>fetch, normalize, dedupe, flag"]
  NEON[("Neon PostgreSQL<br/>jobs, flags, runs, users,<br/>preferences, resumes, matches,<br/>AI cache and usage")]

  subgraph Vercel["Next.js on Vercel"]
    UI["App Router pages<br/>(React, TanStack Query)"]
    API["API routes<br/>(Firebase ID token check)"]
    RANK["Rule-based ranking"]
    LLM["Gemini wrapper<br/>cache, budget, retry, fallback"]
    WEEK["Weekly email<br/>(Vercel Cron, Mondays)"]
  end

  GEM["Gemini API"]
  FB["Firebase Auth<br/>(Google sign-in)"]
  SEN["Sentry"]
  RES["Resend<br/>(email)"]

  PUB --> GHCR
  CRON -- "docker pull" --> GHCR
  CRON --> PIPE
  GH --> PIPE
  LV --> PIPE
  PIPE -- "upsert" --> NEON
  UI --> API
  UI -- "sign in" --> FB
  API --> RANK
  API --> LLM
  RANK --> NEON
  LLM -- "cache lookup / store" --> NEON
  LLM -- "cache miss only" --> GEM
  WEEK --> RANK
  WEEK -- "opted-in users only" --> RES
  Vercel -. "errors" .-> SEN
```

More detail: [docs/architecture.md](docs/architecture.md) and the database schema in [docs/schema.md](docs/schema.md).

---

## Run it locally

You need **no accounts or keys**. Everything runs on your machine: Postgres in Docker, the Firebase Auth Emulator
for sign-in, and `LLM_MODE=mock` for predictable AI answers.

**You need:** Docker, Node 22 with pnpm 10, Python 3.12 and Java 21 (for the Auth Emulator). Commands are for
bash; on Windows use Git Bash and activate the venv with `.venv/Scripts/activate`.

**1. Start a database and create the tables**

```bash
git clone https://github.com/zevrik/JobPilot.git && cd JobPilot
docker run -d --name jobpilot-pg -e POSTGRES_USER=jobpilot -e POSTGRES_PASSWORD=jobpilot -e POSTGRES_DB=jobpilot -p 55432:5432 pgvector/pgvector:pg16
export DATABASE_URL=postgresql://jobpilot:jobpilot@127.0.0.1:55432/jobpilot
pnpm --dir db install && node db/migrate.mjs up
```

**2. Load some real jobs** (2 companies per source, to keep it quick)

```bash
python -m venv .venv && . .venv/bin/activate && pip install -e ./pipeline
python -m pipeline.run --limit-companies 2
```

**3. Configure the web app**

```bash
cd web && pnpm install
cat > .env.local <<'EOF'
DATABASE_URL=postgresql://jobpilot:jobpilot@127.0.0.1:55432/jobpilot
NEXT_PUBLIC_FIREBASE_API_KEY=demo-api-key
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=demo-jobpilot.firebaseapp.com
NEXT_PUBLIC_FIREBASE_PROJECT_ID=demo-jobpilot
NEXT_PUBLIC_FIREBASE_APP_ID=1:000000000000:web:local
NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099
FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099
LLM_MODE=mock
EOF
```

**4. Start sign-in and the app**

```bash
pnpm exec firebase emulators:start --only auth --project demo-jobpilot --config e2e/firebase.json &
pnpm dev
```

**5. Try it.** Open http://localhost:3000 and follow these steps:

1. Choose **Get started**, then **Continue with Google**.
2. In the emulator window, choose **Add new account**, then **Auto-generate user information**.
3. Describe the job you want, press **Parse**, then **Show my matches**.

In mock mode the AI summaries read "Deterministic match summary for …". To fill `/demo` too, run `pnpm seed:demo`
from `web/`.

**Using real services instead:** copy [web/.env.example](web/.env.example) to `web/.env.local` and
[pipeline/.env.example](pipeline/.env.example) to `pipeline/.env`. Then fill in a Neon database and a Firebase
project (add `localhost` to its authorized domains). For live AI, also add a Gemini key and set `LLM_MODE=live`.

---

## Configuration

Secrets live only in `.env*` files (git-ignored), GitHub Secrets and Vercel environment variables.

| Variable | Needed? | What it does |
|---|---|---|
| `DATABASE_URL` | **yes** | PostgreSQL connection string (use Neon's **pooled** string for the web app) |
| `DATABASE_URL_DIRECT` | no | Neon direct string; migrations use it when set |
| `NEXT_PUBLIC_FIREBASE_API_KEY`, `_AUTH_DOMAIN`, `_PROJECT_ID`, `_APP_ID` | **yes** | Firebase web config (public by design) |
| `FIREBASE_SERVICE_ACCOUNT_BASE64` | **yes**, unless using the emulator | Service account used to verify sign-in tokens on the server |
| `NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST`, `FIREBASE_AUTH_EMULATOR_HOST` | local only | Point sign-in at the Auth Emulator (`127.0.0.1:9099`) |
| `LLM_MODE` | no (default `mock`) | `mock` gives predictable answers without calling Gemini; `live` calls Gemini |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | when `LLM_MODE=live` | Gemini key and model id (the model is configuration, never hard-coded) |
| `GEMINI_FALLBACK_MODEL` | no | Model tried once when the main one returns HTTP 429 |
| `LLM_DAILY_BUDGET`, `LLM_USER_DAILY_LIMIT` | no (150 / 20) | Live Gemini calls allowed per day, overall and per user |
| `RESEND_API_KEY` | no | Sends the weekly email. Without it, the weekly run only counts what it would send |
| `DIGEST_FROM` | no | Sender address for the weekly email, from a domain verified in Resend |
| `CRON_SECRET` | for the weekly email | Vercel Cron sends it to `/api/cron/digest`; other callers get 401 |
| `APP_URL` | no | Base URL for links in emails (defaults to the Vercel production domain) |
| `SENTRY_DSN` | no | Sends errors to Sentry when set |
| `SENTRY_AUTH_TOKEN` | no | Uploads source maps to Sentry during the Vercel build |

The nightly pipeline also reads `GEMINI_API_KEY` (a GitHub Actions secret) to embed new jobs; without it the step
is skipped and meaning scores are missing. `EMBED_MAX_JOBS` (default 800) and `EMBED_MAX_SECONDS` (default 1800)
cap one run. The embedding model and its settings are fixed in [shared/embedding.json](shared/embedding.json), which
both the pipeline and the web app read, so job and profile vectors always come from the same model.

The posting decoder step also needs the GitHub Actions **variable** `GEMINI_DECODER_MODEL` (the model is
configuration, not code; without it the step is skipped). Use a different model from the app's `GEMINI_MODEL` so
the two do not share a free-tier daily quota. `DECODE_MAX_REQUESTS` (default 150 requests of 5 jobs),
`DECODE_MAX_SECONDS` (1500) and `DECODE_MIN_INTERVAL_S` (4) cap a run. Its signal list, role types and checks are in
[shared/decoder.json](shared/decoder.json).

Production uses `LLM_MODE=live`; preview deployments use `mock`. The weekly email schedule (Mondays 08:00 UTC) is
in [web/vercel.json](web/vercel.json).

---

## Tests

All suites run in CI on every pull request ([.github/workflows/ci.yml](.github/workflows/ci.yml)). None of them
calls live Gemini or sends email.

| Suite | Where | Command |
|---|---|---|
| Web unit tests (Vitest) | `web/` | `pnpm test` |
| Web unit tests with coverage gate | `web/` | `pnpm test:coverage` (fails below 90% statements/lines/functions, 85% branches for ranking and the Gemini layer) |
| Web end-to-end (Playwright) | `web/` | `pnpm test:e2e` (see below) |
| Pipeline (pytest) | repo root | `pip install -e "./pipeline[dev]" && pytest -q pipeline/tests` |

**End-to-end setup.** These tests need Java 21+ and a **disposable** local Postgres. They wipe its data and refuse
any non-local host.

```bash
docker run -d --name jobpilot-test-pg -e POSTGRES_USER=jobpilot -e POSTGRES_PASSWORD=jobpilot -e POSTGRES_DB=jobpilot -p 55432:5432 pgvector/pgvector:pg16
DATABASE_URL=postgresql://jobpilot:jobpilot@127.0.0.1:55432/jobpilot node ../db/migrate.mjs up
pnpm exec playwright install chromium        # or set PW_CHANNEL=chrome to use installed Chrome
E2E_DATABASE_URL=postgresql://jobpilot:jobpilot@127.0.0.1:55432/jobpilot pnpm test:e2e
```

They sign in through the emulator, enter preferences, and check the ranked cards, the job drawer, Filtered out and
the signed-out `/demo`.

**AI test set.** [web/src/server/eval/cases.ts](web/src/server/eval/cases.ts) holds 20 preference requests and 12
jobs to explain, 4 of them with hidden instructions. `pnpm eval:mock` runs them with the mock answers and prints the
scores (nothing is written). `pnpm eval:live` (in `web/`, needs `GEMINI_API_KEY`, `GEMINI_MODEL` and
`DATABASE_URL` in `web/.env.local`) runs them through the real tasks: about 32 Gemini requests counted against
the daily budget, fewer when answers are already cached. It writes
[web/src/data/ai-eval-report.json](web/src/data/ai-eval-report.json); review it and commit it. CI never calls
Gemini: `pnpm test` runs the harness with mock answers to check the scoring, and fails if the committed report
is not a live run of the current cases and prompt versions.

The pipeline's database tests (`pipeline/tests/test_db.py`, `test_embed.py`) run only when
`PIPELINE_TEST_DATABASE_URL` points at a disposable local Postgres with pgvector (the `pgvector/pgvector:pg16`
image). CI also requires 90% coverage on the rule modules (`normalize`, `dedupe`, `flags`).

---

## Design decisions

- **A scheduled job, not a server, for collecting jobs.** Job boards change slowly, so once a day is enough. A
  GitHub Actions cron job costs nothing, needs no machine to patch, and logs every run. It can also be started by
  hand. Re-runs never duplicate rows, because saves are keyed on source and external id.
- **Rules for ranking, AI only where language matters.** Ranking thousands of jobs with a model would be slow,
  expensive, and hard to explain or test. Plain code scores every job in milliseconds, shows its breakdown, and is
  pinned by unit tests. Gemini only parses preferences, extracts resume skills, writes tips, explains the top 3,
  tailors resume bullets, picks the next step in Ask JobPilot (the tools it picks are plain SQL) and chooses which
  patterns in your choices are worth suggesting.
- **AI rewrites are checked, not trusted.** A rewritten resume bullet can quietly invent a number, a tool or a
  "led". So the rewrite is checked by rules that cannot hallucinate: every number, skill, name and leadership word
  must already be in that bullet. A second, separate Gemini request then looks for claims the rules cannot see,
  such as an invented result. Anything not in the resume is shown in red and is never included in the copy.
- **The agent shows its work, and its answer is checked.** Ask JobPilot uses no agent framework. Each step is one
  Gemini request that must return a tool choice as JSON, checked against a schema. The three tools are fixed,
  parameterized queries limited to your own matches, so the model never writes SQL and nothing it returns is
  executed. Tool results go back to the model marked as untrusted data. A run has at most 5 steps, the last one may
  only answer, and each live step counts against the daily AI budget. Before the answer is shown, every job id it
  cites is checked against the jobs the tools returned, and sentences or picks that cite any other id are removed.
  If the AI stops partway, you get the best-scoring jobs found so far, labelled as rule-based.
- **The AI is measured, and code does the grading.** Asking a model whether another model hallucinated adds a
  second model to trust. The report card's checks are plain code: a parsed request must match the expected
  filters field by field, and every skill a match summary names must be in the job's skill list or text. The live
  run is started by hand so CI stays free of API keys and costs, and the committed result is tied to a hash of
  the test cases and the prompt versions, so a changed prompt cannot ship with an old score.
- **Meaning is shown, not yet trusted.** The meaning score sits next to the fit score instead of changing the
  ranking until the numbers say it helps. The report card scores four ways of ordering 40 labelled jobs: the fit
  score, plain word overlap with no AI, the meaning score and a blend. The word-overlap baseline is there to be
  honest: most of the gain comes from reading your own words and the whole posting, not from the AI itself.
- **Decoded once per job, checked by code.** Decoding runs in the nightly pipeline, so its cost grows with new
  postings (about 10 a day once the backlog is done), not with users. The model must quote the posting for every
  line, and code drops a line whose quote is not in the posting, a signal whose quote does not mention it (or, for
  an offer such as visa sponsorship, says "not"), and a salary whose numbers are not in its quote. The salary
  estimate is computed by code from real stated salaries rather than guessed by the model, and broad role types
  (operations, other) get none, since a cook and a supply manager share that type.
- **Counts from code, plan from AI.** The roadmap's numbers come from the real ranker, not an estimate, so they
  include the jobs a new skill lowers: the skill part of the fit score is the share of your skills a job lists, so a
  new skill lowers jobs that do not list it. Both directions are shown and skills are ordered by the net change.
  The AI never supplies a number; the counts next to each plan are recomputed on the server.
- **Questions on listed topics, feedback that quotes you.** Interview questions must each name a topic code
  listed, so they come from the job and your gaps rather than a generic list. Scoring is AI judgement, so the page
  shows what it is based on: every comment must quote your answer word for word (code checks), the total is a
  plain sum, and an answer that tries to talk the scorer into a high score is treated as an answer.
- **Suggested, never silent.** Learning from your choices could quietly change what you see, so it never changes
  a filter on its own. Code finds every pattern and counts it. The AI only chooses among them and words the
  sentence, and it never sees your job history, only the counted patterns with short posting excerpts, marked as
  untrusted. The server keeps a pick only if it names a real pattern and allowed change, and is not already in
  your filters or already decided. It must also contradict none of your own skills or roles, and still separate
  saved from dismissed jobs when recounted with the exact rule the filter will use. So the counts you see are what
  the filter will do. Apply and undo each run in one transaction. A change you turn down or undo is not suggested
  again (unless you allow it again). If the AI is unavailable or over budget, you get only the structured patterns
  (companies, skills, title words, work mode), labelled as rules only.
- **Every Gemini answer is cached.** The free tier has a small daily quota, and the same prompts repeat. Answers are
  stored under `sha256(task | promptVersion | model | input)`, so a repeat costs one database read. Changing a
  prompt or model never serves an old answer.
- **Gemini is called only from the server.** The key never reaches the browser. Every call goes through the same
  cache, budget and schema checks, and answers are validated before anything is saved. `/demo` never calls Gemini.
- **The weekly email changes nothing.** It ranks the week's new jobs in memory and does not touch your saved
  matches. Each user is claimed before sending, so two overlapping runs cannot email twice. It is opt-in, and the
  unsubscribe link needs a button press, so a mail scanner opening the link cannot unsubscribe you by accident.
- **No ORM.** There are only a handful of tables, and the interesting queries (ranking inputs, budget reservations
  under a lock, grouped filter reasons) read better as SQL. All queries are parameterized and every row is
  validated with Zod. Migrations are plain, forward-only SQL files.

---

## Limitations

- Only two sources (Greenhouse and Lever) and a fixed list of companies.
- Jobs refresh once a day, so a posting can be up to a day old or already closed.
- Stale detection trusts the posting date from the board.
- Skills are matched against a fixed 42-skill list ([shared/skills.json](shared/skills.json)). Other skills do not
  count towards the fit score; the meaning score reads them but does not change the ranking.
- Meaning scores need an embedding for each job. The free Gemini tier allows about 50 embedded texts a minute and
  about 1,000 a day per project, shared by the nightly job (800 a night by default) and profile embeddings. So the
  existing jobs are covered over about a week, and jobs without an embedding show no meaning score. A busy day can
  use up the quota; refreshes then show no meaning scores until it resets. A posting edited after it was embedded
  keeps its first vector. Embedding requests report no token counts, so the cost estimate leaves them out.
- The posting decoder covers about 750 jobs a night, so the existing jobs are decoded over about 9 nights; until
  then a drawer says "Not decoded yet". A quote proves the words are in the posting, not that the model read them
  right (for example, "fast-paced" can describe a test process). Salary estimates need 5 postings with the same
  role type, level and country that state a salary, so many jobs have none. The decoded salary is shown, but the
  minimum-salary filter and "Shows salary" still use only the job board's salary fields.
- The skill roadmap only counts skills from the 42-skill list, one skill at a time, and leaves out jobs your filters
  hide and jobs you dismissed. With many skills on a profile, most skills lower about as many jobs as they lift; the
  page says so instead of hiding them.
- Interview scores are the AI's judgement on a short rubric, not a prediction of an interview result. Answers are
  typed, not spoken. Each scored answer uses one AI request from the daily limit of 20: the questions plus 8 answers
  and 8 follow-ups use 17, leaving little for other AI features that day. Starting over keeps the same questions
  unless the posting or your profile changed, because answers are cached.
- The resume score needs PDFs with selectable text (no OCR), and finds sections by common English headings.
- Near-duplicate detection only compares jobs at the same company and location.
- Live AI is capped by the daily budget (150 calls overall, 20 per user by default). Past the cap, you get
  rule-based explanations and a notice.
- Text matching assumes English postings. A minimum salary only removes jobs that publish a salary.
- Matches search covers your top 250 matches for the current filters.
- Ask JobPilot answers one question at a time: a new question does not see the previous answer. It works only from
  your current matches, and each question uses up to 5 of your daily AI calls (the same question again on the same
  day is answered from the cache).
- Suggestions from your choices need about 20 saves or dismissals, and at least 5 of each kind before they say
  anything about that kind. Words are matched as written, so a posting that says "no on-call" still counts as
  mentioning on-call. Only your 400 most recent choices are read.
- The AI report card's test set is small (32 cases) and written by the developer. It catches regressions; it is
  not a benchmark. Its scores change only when someone runs `pnpm eval:live`. The cost estimate does not include
  thinking tokens, which are not recorded.
- The weekly email needs a Resend account; without a verified domain, Resend only delivers to its own account
  owner.
- Free-tier hosting: the first request after a quiet period can be slower.

---

## Project layout

```text
JobPilot/
  web/          Next.js app: pages, API routes, ranking, Gemini layer, weekly email
  pipeline/     Python job collector (fetch, normalize, dedupe, flag) + Dockerfile + companies.json
  db/           Forward-only SQL migrations and the migration runner
  shared/       skills.json (skill list), embedding.json (embedding model), decoder.json (posting decoder), used by
                web and pipeline
  docs/         architecture, schema, METRICS, ADRs, brand assets, demo GIF
  docs/agent/   Rules and phase tracker for AI coding agents
  .github/      CI, nightly pipeline and Docker publish workflows
  scripts/      check-env.mjs (checks env vars are present without printing them), smoke-gemini.mjs
```

Contributors and AI agents: start with [AGENTS.md](AGENTS.md).

### Public demo data

`/demo` shows matches computed ahead of time for a sample profile, and never calls Gemini. To create or refresh it,
run `pnpm seed:demo` from `web/` (uses `web/.env.local`). The seed ranks current jobs with the same code as a normal
refresh, and may make up to 3 Gemini calls to explain the top 3. Re-run it after the pipeline has replaced most
jobs.
