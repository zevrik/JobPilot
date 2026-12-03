# Lighthouse: landing page

Actual scores, not targets. Targets from `docs/PHASES.md` (Phase 6): performance 90+, accessibility 95+.

## Run 1: local production build (Phase 6)

The site is not deployed until Phase 8, so this run measures a local production build
(`pnpm build` then `pnpm start`) on `http://localhost:3005/`. Re-run on the deployed URL in Phase 8 and add the numbers below.

- Date: 2026-12-04
- Lighthouse 13.7.0, Chrome (headless), default throttling
- Command: `npx lighthouse@13 http://localhost:3005/ [--preset=desktop] --only-categories=performance,accessibility,best-practices,seo`

| Preset | Performance | Accessibility | Best practices | SEO | FCP | LCP | TBT | CLS | Speed Index |
|---|---|---|---|---|---|---|---|---|---|
| Mobile (default) | 94 | 100 | 100 | 100 | 0.8 s | 2.3 s | 250 ms | 0 | 1.0 s |
| Desktop | 100 | 100 | 100 | 100 | 0.2 s | 0.5 s | 0 ms | 0.001 | 0.3 s |

Main remaining opportunities (mobile): unused JavaScript (about 69 KiB), 250 ms total blocking time, and a time to interactive of 4.7 s.

Localhost has no network latency, so the deployed numbers will differ.

## Run 2: deployed URL (Phase 8)

Not run yet.
