# JobPilot

AI-powered job matching platform: a daily Python pipeline ingests public job-board APIs,
normalizes and de-duplicates postings, flags stale/low-quality ones, and a Next.js app uses
Gemini (with response caching) to turn natural-language preferences into filters and to
explain matches with skill-gap analysis.

> Status: in progress. Build plan: [docs/PHASES.md](docs/PHASES.md).
> Contributors / AI agents: read [AGENTS.md](AGENTS.md).

(Screenshots, architecture diagram, metrics, and live demo link are added in Phase 9.)
