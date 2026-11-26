# CODING_STANDARDS.md

## General
- Small, single-purpose modules. Clear names. No dead code, no commented-out blocks.
- Comments explain *why*, not *what*. Public functions get a one-line docstring/TSDoc.
- Fail loudly at boundaries (validation), gracefully at user edges (fallbacks, toasts).
- Config only through validated env modules: `web/src/lib/env.ts` (Zod) and
  `pipeline/pipeline/config.py` (pydantic-settings). No `process.env` scattered around.

## TypeScript / Next.js
- `strict: true`, no `any`, no non-null `!` without a comment. Zod schemas are the single source
  of truth; derive types with `z.infer`.
- Server code in `src/server/**` (import `server-only`). Client components only when needed.
- Route handlers return typed JSON `{ data }` or `{ error: { code, message } }` with proper HTTP status.
- UI: shadcn/ui + Tailwind tokens, dark mode, loading skeletons, empty states, error toasts,
  keyboard access, visible focus, ARIA labels, no layout shift.
- Files: kebab-case; components PascalCase; tests next to source as `*.test.ts(x)`.

## Python
- Python 3.12, type hints everywhere, pydantic models for data, `ruff` (lint + format).
- Pure functions for rules (normalize, dedupe, flags) so they are trivially testable.
- I/O isolated in connectors and `db.py`. Use `tenacity` retries + timeouts on every HTTP call.
- Logging via `logging` with the exact stage format in the phase doc; never print secrets.

## SQL / migrations
- Files `db/migrations/NNNN_description.sql`, forward-only, idempotent where practical,
  each wrapped in a transaction by the runner. Never edit an applied migration.
- Every FK and frequently filtered column is indexed. Use `timestamptz`, `UUID`, `JSONB`.

## Commits (human performs them; agent proposes messages)
Conventional Commits. One logical change per commit. Mention phase in the PR, not the subject.

## CI expectations
All workflows: least-privilege `permissions`, pinned major versions of actions, caching,
`concurrency` cancel-in-progress for PRs, `workflow_dispatch` where useful.
