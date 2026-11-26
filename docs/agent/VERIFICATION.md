# VERIFICATION.md - Evidence rules and commands

**Evidence rule:** a claim is only true if a command run in this session showed it.
Paste trimmed real output in the PHASE REPORT. Show the command and the decisive lines.

## Commands by component
| Component | Lint / types | Tests | Run for real |
|---|---|---|---|
| pipeline | `ruff check . && ruff format --check .` (+ `mypy pipeline` if configured) | `pytest -q --cov=pipeline` | `python -m pipeline.run --sources greenhouse --limit-companies 3` then run it AGAIN (idempotency) |
| db | - | `node db/migrate.mjs status` | `node --env-file=pipeline/.env db/migrate.mjs up` twice; `psql "$DATABASE_URL" -c "\dt"` |
| web | `pnpm lint && pnpm typecheck` | `pnpm test` (Vitest) | `pnpm build`, `pnpm dev` + `curl -i localhost:3000/api/health` |
| e2e | - | `pnpm test:e2e` (Playwright) | headed/trace on failure; keep the screenshot path |
| docker | `docker build -t jobpilot-pipeline ./pipeline` | `docker run --rm jobpilot-pipeline --help` | run against DB with `--env-file`; confirm non-root: `docker run --rm --entrypoint id jobpilot-pipeline` |
| workflows | `docker run --rm -v "$PWD":/repo -w /repo rhysd/actionlint:latest` | - | human confirms Actions tab is green |

(Use equivalent commands on Windows: Git Bash or WSL recommended.)

## Behavior verification, not just compilation
- **API route**: call it with curl for success, bad input (expect 400), no token (401), and
  invalid token (401). Show status codes.
- **Pipeline**: run twice; row counts must not grow on the second run; `pipeline_runs`
  gets a row each time; flags have non-empty reasons.
- **Gemini layer**: same request twice -> second is a cache hit (check `llm_events.cache_hit`);
  simulate Gemini failure -> fallback path returns deterministic results.
- **UI**: use Playwright (or a browser tool) to load the page, take a screenshot, check there
  are no console errors, no placeholder text (`lorem`, `TODO`, `undefined`, `NaN`).
- **Responsive/a11y**: check 375px and 1280px widths; run axe via Playwright (0 serious/critical).

## Things you cannot verify alone (say so, never fake)
Google sign-in popup, Vercel dashboard state, GitHub Actions run status, Sentry dashboard,
UptimeRobot. Provide the human a short checklist and wait for their confirmation.
