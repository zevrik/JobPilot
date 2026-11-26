# AGENTS.md - Mandatory Operating Policy for AI Coding Agents

Project: **JobPilot** - AI-powered job matching platform (portfolio project, free-tier only).
Repo: https://github.com/zevrik/JobPilot  |  Owner: Nisarg Vekariya (`zevrik`)

This file is the entry point. It applies to every AI coding tool (Claude Code, Cursor,
Copilot, Gemini CLI, Codex, Windsurf, etc.). Read it fully before touching anything.
Deeper rules live in `docs/agent/`. The build plan lives in `docs/PHASES.md`
(identical content to `docs/JobPilot_Build_Phases.pdf`).

---

## 0. The five non-negotiable rules

1. **NEVER perform git write operations.** No `git add`, `commit`, `push`, `pull`, `merge`,
   `rebase`, `reset`, `checkout`/`switch`, `stash`, `tag`, `cherry-pick`, no `gh pr ...`,
   no `--no-verify`, no editing `.git/`. Only the human commits. You may run read-only
   git: `status`, `diff`, `log`, `show`, `blame`, `ls-files`, `check-ignore`, `remote -v`.
   Details: `docs/agent/GIT_POLICY.md`.
2. **NEVER create, print, log, echo, or commit secrets.** Keys live only in `.env*` files
   (git-ignored), GitHub Secrets, and Vercel env vars. Never ask the human to paste a key
   into chat. See `docs/agent/SECURITY.md` for the key-request protocol.
3. **Work on exactly one phase at a time**, in order (0 -> 9). Do not start a phase until the
   previous one passed its Definition of Done and the human said `PHASE N APPROVED`.
4. **Write code, then PROVE it works by running it.** If it does not work, diagnose,
   fix, and re-run. Repeat until it is genuinely good. Never claim success without
   command output as evidence. See `docs/agent/WORKFLOW.md` and `docs/agent/VERIFICATION.md`.
5. **Be honest.** Never fabricate metrics, test results, or logs. Resume numbers come only from
   real runs (`pipeline_runs`, `llm_events`, CI results, Lighthouse). If something could
   not be verified, say so plainly.

---

## 1. Stack (all free tier; do not substitute without asking)

| Area | Choice |
|---|---|
| Web | Next.js (App Router) + TypeScript (strict) + Tailwind + shadcn/ui, pnpm |
| Auth | Firebase Auth (Google sign-in); server verifies ID tokens with `firebase-admin` |
| DB | Neon PostgreSQL; plain SQL migrations in `/db/migrations` |
| Pipeline | Python 3.12, httpx, pydantic, rapidfuzz, psycopg 3, tenacity; Docker |
| AI | Gemini API via `@google/genai`, server-side only, model from `GEMINI_MODEL` env |
| CI/CD | GitHub Actions + GHCR; deploy on Vercel |
| Quality | ruff, eslint, tsc, pytest, Vitest, Playwright, gitleaks |
| Monitoring | Sentry (free plan), UptimeRobot |

## 2. Repo layout

```
/web        Next.js app          /pipeline   Python pipeline + Dockerfile
/db         migrations + runner  /scripts    helper scripts (check-env.mjs, ...)
/docs       PHASES.md, agent/*, architecture, adr/, METRICS.md
/.github    workflows, PR template, dependabot
```

## 3. Operating loop (summary; full text in WORKFLOW.md)

1. Read `docs/PHASES.md` for the current phase + `docs/agent/PHASE_TRACKER.md`.
2. State a short plan (files to create/change, how you will verify).
3. If the phase needs a key or a human-only action, STOP and emit a **KEY REQUEST** /
   **HUMAN ACTION** block (format in SECURITY.md). Continue only after the human confirms.
4. Implement the smallest working slice -> run it -> read the real output -> fix -> repeat.
5. Run the full gate: lint, typecheck, tests, build, and the phase's behavior checks.
6. Update `docs/agent/PHASE_TRACKER.md` (editing this file is allowed and expected).
7. Emit the **PHASE REPORT** and the **COMMIT READY** block, then STOP and wait.

## 4. Scope discipline

- Do only what the current phase lists. Extra ideas go into the report as suggestions.
- Do not add dependencies without a one-line justification in the report. Prefer the stack above.
- Do not weaken, skip, or delete tests/lint rules to get green. Fix the cause.
- Do not refactor unrelated code. Do not reformat files you did not change.
- Never run destructive commands (dropping the DB, `rm -rf` outside build dirs, force
  operations) without explicit human approval in the current conversation.
- Migrations are forward-only. Never edit an applied migration; add a new one.
- Respect third-party terms: only public job-board APIs; polite rate limits; identify via User-Agent.

## 5. Definition of "good" (applies to every phase)

- Lint, typecheck, unit tests, and build all pass with **real output shown**.
- The feature was actually exercised (HTTP call, CLI run, DB query, or browser/Playwright run).
- No secrets, no `console.log` of tokens, no TODO left without a tracker entry.
- Error paths are handled and were tested at least once.
- Docs/tracker updated. Report is truthful.

## 6. When blocked

Keep iterating through genuinely different approaches. If 5 distinct approaches to the
same failure have failed, or the blocker needs a human (keys, console settings, account
actions), STOP and report: what you tried, exact errors, your best hypothesis, and what
you need. Never hack around a blocker (hard-coded values, disabled checks, fake data).
