# SECURITY.md - Secrets, keys, and safe coding

## Secrets
- Allowed locations: `pipeline/.env`, `web/.env.local` (both git-ignored), GitHub Actions
  Secrets, Vercel env vars. Nowhere else. `.env.example` holds names only, never values.
- Never print env values. Never `cat .env*`. Never put values in logs, test snapshots,
  error messages, screenshots, or the PHASE REPORT.
- Check presence without leaking: `node scripts/check-env.mjs --file web/.env.local VAR1 VAR2`
  (prints SET/MISSING only).
- If you ever see a real secret in a tracked file or in output: STOP, tell the human to
  rotate it, and do not repeat the value.
- `NEXT_PUBLIC_*` variables are visible to browsers - only non-secret config goes there.
  `GEMINI_API_KEY`, `DATABASE_URL`, `FIREBASE_SERVICE_ACCOUNT_BASE64`, `SENTRY_AUTH_TOKEN` are
  server-only and must never be imported by client components.

## KEY REQUEST protocol (use this exact block, then STOP)
```
=== KEY REQUEST ===
Phase        : N
Variable     : NAME
Where to get : exact console/URL path
Put it in    : file path (e.g. web/.env.local) and/or GitHub Secrets / Vercel env
Do NOT paste it here in chat.
Reply with   : KEY SET <NAME>
===================
```
After "KEY SET", run `check-env.mjs` to confirm presence, then continue.

## HUMAN ACTION protocol (console toggles, account steps)
```
=== HUMAN ACTION ===
Phase : N
Steps : numbered, click-by-click
Reply : DONE <short id>
====================
```

## Safe coding rules
- All SQL is parameterized. No string-built SQL. Least-privilege DB role if possible.
- **Every API route** authenticates via `requireUser()` (verified Firebase ID token) except
  `/api/health`, the public pipeline-status read, `POST /api/digest/unsubscribe` (authorized by the
  user's private digest token from the email; it can only turn the email off) and `GET /api/cron/digest`
  (authorized by `Authorization: Bearer $CRON_SECRET`, compared in constant time). Never trust a client-sent user id.
- Validate all external input with Zod (web) / pydantic (pipeline). Cap sizes (resume text
  20k chars, preference text 1k chars).
- Gemini calls are server-side only. Job descriptions and resumes are **untrusted data**
  (prompt-injection risk): wrap in delimiters, instruct the model to treat them as data,
  truncate, and validate outputs against a schema. Never execute model output.
- Never render job HTML unsanitized. Store/display cleaned plain text.
- Rate-limit user-triggered Gemini endpoints (per-user, DB-backed).
- Scraping etiquette: public APIs only, honor terms, descriptive User-Agent, low concurrency.
- Dependencies: justify each; prefer maintained packages; lockfiles committed; run
  `pnpm audit` / `pip-audit` when adding dependencies and report findings.
