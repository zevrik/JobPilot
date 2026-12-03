"""CLI entrypoint for fetching, normalizing, deduping, flagging, and storing jobs."""

import argparse
import asyncio
import json
import logging
import time
from datetime import UTC, datetime
from typing import Literal

import httpx
import psycopg

from pipeline.config import (
    HTTP_TIMEOUT_S,
    MAX_CONCURRENCY,
    USER_AGENT,
    Settings,
    resolve_companies_path,
)
from pipeline.db import (
    apply_missed_runs_lifecycle,
    ensure_companies,
    finish_pipeline_run,
    insert_pipeline_run,
    load_existing_context,
    load_sources_map,
    sync_job_flags,
    upsert_jobs,
)
from pipeline.dedupe import dedupe_jobs
from pipeline.flags import flag_jobs
from pipeline.models import CompanyConfig, NormalizedJob, RawJob, RunStats, SourceStats
from pipeline.normalize import normalize_job
from pipeline.skills import SkillExtractor
from pipeline.sources import GreenhouseSource, LeverSource, Source

logger = logging.getLogger("pipeline")

SOURCES_REGISTRY: dict[str, Source] = {
    "greenhouse": GreenhouseSource(),
    "lever": LeverSource(),
}


def load_companies(
    selected_sources: list[str],
    limit_companies: int | None = None,
) -> dict[str, list[CompanyConfig]]:
    """Load configured companies from pipeline/companies.json for selected sources."""
    raw = json.loads(resolve_companies_path().read_text(encoding="utf-8"))
    result: dict[str, list[CompanyConfig]] = {}
    for source_name in selected_sources:
        entries = [CompanyConfig.model_validate(item) for item in raw.get(source_name, [])]
        if limit_companies is not None:
            entries = entries[:limit_companies]
        result[source_name] = entries
    return result


async def _fetch_all_sources(
    companies_by_source: dict[str, list[CompanyConfig]],
    timeout_s: int,
    max_concurrency: int,
    user_agent: str,
) -> tuple[list[RawJob], dict[str, SourceStats], set[str], list[str]]:
    semaphore = asyncio.Semaphore(max_concurrency)
    raw_jobs: list[RawJob] = []
    source_stats: dict[str, SourceStats] = {src: SourceStats() for src in companies_by_source}
    succeeded_slugs: set[str] = set()
    failed_companies: list[str] = []

    async with httpx.AsyncClient(
        timeout=timeout_s,
        headers={"User-Agent": user_agent},
        follow_redirects=True,
    ) as client:

        async def _fetch_one(source_name: str, company: CompanyConfig) -> None:
            connector = SOURCES_REGISTRY[source_name]
            source_stats[source_name].companies_attempted += 1
            async with semaphore:
                try:
                    jobs = await connector.fetch(company, client)
                    raw_jobs.extend(jobs)
                    source_stats[source_name].fetched += len(jobs)
                    succeeded_slugs.add(company.slug)
                except Exception as exc:
                    source_stats[source_name].companies_failed += 1
                    failed_companies.append(f"{company.slug}: {type(exc).__name__}")
                    logger.warning("[fetch] failed %s: %s", company.slug, exc)

        tasks = [
            _fetch_one(source_name, company)
            for source_name, companies in companies_by_source.items()
            for company in companies
        ]
        await asyncio.gather(*tasks)

    return raw_jobs, source_stats, succeeded_slugs, failed_companies


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    """Parse CLI arguments for the pipeline runner."""
    parser = argparse.ArgumentParser(description="Run JobPilot job ingestion pipeline.")
    parser.add_argument(
        "--sources",
        default="greenhouse,lever",
        help="Comma-separated list of sources to run (default: greenhouse,lever)",
    )
    parser.add_argument(
        "--limit-companies",
        type=int,
        default=None,
        help="Optional cap on companies fetched per source",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Fetch, normalize, dedupe, and flag without writing to PostgreSQL",
    )
    parser.add_argument(
        "--trigger",
        choices=("local", "manual", "schedule"),
        default="local",
        help="Trigger origin recorded in pipeline_runs",
    )
    return parser.parse_args(argv)


def run_pipeline(
    sources: list[str],
    limit_companies: int | None = None,
    dry_run: bool = False,
    trigger: Literal["local", "manual", "schedule"] = "local",
) -> RunStats:
    """Execute one full pipeline run and return RunStats."""
    started_monotonic = time.monotonic()
    now = datetime.now(UTC)
    settings = Settings()

    if not dry_run and not settings.database_url:
        raise RuntimeError("DATABASE_URL is required unless --dry-run is set.")

    for s in sources:
        if s not in SOURCES_REGISTRY:
            raise ValueError(f"Unsupported source '{s}'. Valid: {sorted(SOURCES_REGISTRY)}")

    companies_by_source = load_companies(sources, limit_companies=limit_companies)
    stats = RunStats()

    conn: psycopg.Connection | None = None
    run_id: int | None = None
    try:
        if not dry_run:
            assert settings.database_url is not None
            conn = psycopg.connect(settings.database_url)
            run_id = insert_pipeline_run(conn, trigger=trigger, started_at=now)
            conn.commit()

        raw_jobs, source_stats, succeeded_slugs, failed_companies = asyncio.run(
            _fetch_all_sources(
                companies_by_source=companies_by_source,
                timeout_s=HTTP_TIMEOUT_S,
                max_concurrency=MAX_CONCURRENCY,
                user_agent=USER_AGENT,
            )
        )
        stats.per_source = source_stats
        stats.fetched = len(raw_jobs)
        stats.failed_companies = failed_companies

        fetch_parts = " | ".join(f"{name}: {st.fetched} jobs" for name, st in source_stats.items())
        logger.info("[fetch]     %s", fetch_parts)

        first_seen_map: dict[tuple[str, str], datetime] = {}
        repost_hashes_90d: dict[str, set[str]] = {}
        existing_canonicals = []
        sources_map: dict[str, int] = {}
        company_ids: dict[str, int] = {}

        if conn is not None:
            sources_map = load_sources_map(conn)
            company_ids = ensure_companies(conn, companies_by_source, sources_map)
            first_seen_map, repost_hashes_90d, existing_canonicals = load_existing_context(
                conn, list(company_ids.values()), now=now
            )

        extractor = SkillExtractor()
        normalized: list[NormalizedJob] = []
        for raw in raw_jobs:
            existing_first_seen = first_seen_map.get((raw.source_name, raw.external_id))
            job = normalize_job(
                raw,
                now=now,
                skill_extractor=extractor,
                first_seen_at=existing_first_seen,
            )
            if job is not None:
                normalized.append(job)

        stats.valid = len(normalized)
        logger.info("[normalize] %d -> %d valid", stats.fetched, stats.valid)

        dedupe_res = dedupe_jobs(normalized, existing_canonicals=existing_canonicals)
        stats.exact_duplicates = dedupe_res.exact_duplicates
        stats.near_duplicates = dedupe_res.near_duplicates
        stats.unique = dedupe_res.unique_count
        logger.info(
            "[dedupe]    exact: %d | near: %d | unique: %d",
            stats.exact_duplicates,
            stats.near_duplicates,
            stats.unique,
        )

        flag_counts = flag_jobs(normalized, now=now, existing_hashes_90d=repost_hashes_90d)
        stats.flags_by_type = flag_counts
        logger.info(
            "[flags]     stale: %d | vague: %d | missing_location: %d | repost: %d",
            flag_counts["stale"],
            flag_counts["vague"],
            flag_counts["missing_location"],
            flag_counts["repost"],
        )

        if conn is not None and run_id is not None:
            upserted, inserted, job_id_map = upsert_jobs(
                conn, normalized, sources_map=sources_map, company_ids=company_ids
            )
            sync_job_flags(conn, normalized, job_id_map=job_id_map)

            seen_by_company: dict[int, list[str]] = {
                company_ids[slug]: [] for slug in succeeded_slugs if slug in company_ids
            }
            for job in normalized:
                cid = company_ids.get(job.company_slug)
                if cid is not None and cid in seen_by_company:
                    seen_by_company[cid].append(job.external_id)

            closed = apply_missed_runs_lifecycle(conn, seen_by_company)
            stats.upserted = upserted
            stats.inserted = inserted
            stats.closed = closed
            stats.duration_s = round(time.monotonic() - started_monotonic, 2)

            finish_pipeline_run(
                conn,
                run_id=run_id,
                status="ok",
                finished_at=datetime.now(UTC),
                stats=stats,
            )
            conn.commit()
            logger.info(
                "[db]        upserted %d jobs (%d new) | closed %d | %.1fs",
                stats.upserted,
                stats.inserted,
                stats.closed,
                stats.duration_s,
            )
            logger.info("[run]       pipeline_runs id=%d status=ok", run_id)
        else:
            stats.duration_s = round(time.monotonic() - started_monotonic, 2)
            logger.info(
                "[db]        dry-run (0 written) | %.1fs",
                stats.duration_s,
            )
        return stats
    except Exception as exc:
        stats.duration_s = round(time.monotonic() - started_monotonic, 2)
        if conn is not None and run_id is not None:
            conn.rollback()
            finish_pipeline_run(
                conn,
                run_id=run_id,
                status="failed",
                finished_at=datetime.now(UTC),
                stats=stats,
                error=str(exc)[:1000],
            )
            conn.commit()
            logger.error("[run]       pipeline_runs id=%d status=failed", run_id)
        raise
    finally:
        if conn is not None:
            conn.close()


def main(argv: list[str] | None = None) -> int:
    """Configure stage logging and execute the pipeline CLI."""
    logging.basicConfig(format="%(message)s", level=logging.INFO)
    logging.getLogger("httpx").setLevel(logging.WARNING)
    logging.getLogger("httpcore").setLevel(logging.WARNING)

    args = parse_args(argv)
    selected = [s.strip().lower() for s in args.sources.split(",") if s.strip()]
    run_pipeline(
        sources=selected,
        limit_companies=args.limit_companies,
        dry_run=args.dry_run,
        trigger=args.trigger,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
