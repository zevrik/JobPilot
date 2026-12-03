"""PostgreSQL persistence layer for pipeline runs, companies, jobs, flags, and lifecycle."""

import json
from datetime import UTC, datetime, timedelta
from typing import Literal

import psycopg

from pipeline.config import CLOSE_AFTER_MISSED_RUNS, REPOST_WINDOW_DAYS
from pipeline.dedupe import ExistingCanonical
from pipeline.models import CompanyConfig, NormalizedJob, RunStats


def insert_pipeline_run(
    conn: psycopg.Connection,
    trigger: Literal["schedule", "manual", "local"],
    started_at: datetime,
) -> int:
    """Create a running pipeline_runs record and return its id."""
    with conn.cursor() as cur:
        cur.execute(
            """
            INSERT INTO pipeline_runs (started_at, status, trigger, stats)
            VALUES (%s, 'running', %s, '{}'::jsonb)
            RETURNING id;
            """,
            (started_at, trigger),
        )
        row = cur.fetchone()
        assert row is not None
        return int(row[0])


def finish_pipeline_run(
    conn: psycopg.Connection,
    run_id: int,
    status: Literal["ok", "failed"],
    finished_at: datetime,
    stats: RunStats,
    error: str | None = None,
) -> None:
    """Finalize a pipeline_runs row with status, finished_at, and stats JSON."""
    with conn.cursor() as cur:
        cur.execute(
            """
            UPDATE pipeline_runs
            SET status = %s,
                finished_at = %s,
                stats = %s::jsonb,
                error = %s
            WHERE id = %s;
            """,
            (status, finished_at, json.dumps(stats.model_dump()), error, run_id),
        )


def load_sources_map(conn: psycopg.Connection) -> dict[str, int]:
    """Return mapping of enabled source name -> sources.id."""
    with conn.cursor() as cur:
        cur.execute("SELECT name, id FROM sources WHERE enabled = true;")
        return {str(name): int(source_id) for name, source_id in cur.fetchall()}


def ensure_companies(
    conn: psycopg.Connection,
    companies_by_source: dict[str, list[CompanyConfig]],
    sources_map: dict[str, int],
) -> dict[str, int]:
    """Upsert configured companies and return mapping of company slug -> companies.id."""
    slug_to_id: dict[str, int] = {}
    with conn.cursor() as cur:
        for source_name, companies in companies_by_source.items():
            source_id = sources_map.get(source_name)
            if source_id is None:
                continue
            for company in companies:
                cur.execute(
                    """
                    INSERT INTO companies (name, slug, source_id, board_token)
                    VALUES (%s, %s, %s, %s)
                    ON CONFLICT (slug) DO UPDATE
                    SET name = EXCLUDED.name,
                        source_id = EXCLUDED.source_id,
                        board_token = EXCLUDED.board_token
                    RETURNING id;
                    """,
                    (company.name, company.slug, source_id, company.board_token),
                )
                row = cur.fetchone()
                assert row is not None
                slug_to_id[company.slug] = int(row[0])
    return slug_to_id


def load_existing_context(
    conn: psycopg.Connection,
    company_ids: list[int],
    now: datetime,
) -> tuple[dict[tuple[str, str], datetime], dict[str, set[str]], list[ExistingCanonical]]:
    """Load existing first_seen_at map, 90-day repost hashes, and active canonicals."""
    if not company_ids:
        return {}, {}, []

    first_seen_map: dict[tuple[str, str], datetime] = {}
    repost_hashes: dict[str, set[str]] = {}
    canonicals: list[ExistingCanonical] = []
    cutoff = now.astimezone(UTC) - timedelta(days=REPOST_WINDOW_DAYS)

    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT s.name, j.external_id, j.first_seen_at
            FROM jobs j
            JOIN sources s ON s.id = j.source_id
            WHERE j.company_id = ANY(%s::integer[]);
            """,
            (company_ids,),
        )
        for source_name, ext_id, first_seen in cur.fetchall():
            first_seen_map[(str(source_name), str(ext_id))] = first_seen

        cur.execute(
            """
            SELECT content_hash, external_id
            FROM jobs
            WHERE first_seen_at >= %s;
            """,
            (cutoff,),
        )
        for content_hash, ext_id in cur.fetchall():
            repost_hashes.setdefault(str(content_hash), set()).add(str(ext_id))

        cur.execute(
            """
            SELECT j.id, s.name, j.external_id, c.name, j.location, j.title,
                   j.content_hash, j.first_seen_at
            FROM jobs j
            JOIN sources s ON s.id = j.source_id
            JOIN companies c ON c.id = j.company_id
            WHERE j.company_id = ANY(%s::integer[])
              AND j.status IN ('active', 'stale');
            """,
            (company_ids,),
        )
        for (
            job_id,
            source_name,
            ext_id,
            company_name,
            location,
            title,
            content_hash,
            first_seen,
        ) in cur.fetchall():
            canonicals.append(
                ExistingCanonical(
                    id=int(job_id),
                    source_name=str(source_name),
                    external_id=str(ext_id),
                    company_name=str(company_name),
                    location=location,
                    title=str(title),
                    content_hash=str(content_hash),
                    first_seen_at=first_seen,
                )
            )

    return first_seen_map, repost_hashes, canonicals


_UPSERT_JOB_SQL = """
INSERT INTO jobs (
  source_id, external_id, company_id, title, location, is_remote,
  employment_type, seniority, salary_min, salary_max, currency,
  description_text, skills, apply_url, posted_at, first_seen_at,
  last_seen_at, content_hash, canonical_job_id, missed_runs, status, quality_score
)
VALUES (
  %s, %s, %s, %s, %s, %s,
  %s, %s, %s, %s, %s,
  %s, %s, %s, %s, %s,
  %s, %s, %s, 0, %s, %s
)
ON CONFLICT (source_id, external_id) DO UPDATE SET
  company_id = EXCLUDED.company_id,
  title = EXCLUDED.title,
  location = EXCLUDED.location,
  is_remote = EXCLUDED.is_remote,
  employment_type = EXCLUDED.employment_type,
  seniority = EXCLUDED.seniority,
  salary_min = EXCLUDED.salary_min,
  salary_max = EXCLUDED.salary_max,
  currency = EXCLUDED.currency,
  description_text = EXCLUDED.description_text,
  skills = EXCLUDED.skills,
  apply_url = EXCLUDED.apply_url,
  posted_at = COALESCE(EXCLUDED.posted_at, jobs.posted_at),
  last_seen_at = EXCLUDED.last_seen_at,
  content_hash = EXCLUDED.content_hash,
  canonical_job_id = EXCLUDED.canonical_job_id,
  missed_runs = 0,
  status = EXCLUDED.status,
  quality_score = EXCLUDED.quality_score
RETURNING id, (xmax = 0) AS inserted;
"""


def upsert_jobs(
    conn: psycopg.Connection,
    jobs: list[NormalizedJob],
    sources_map: dict[str, int],
    company_ids: dict[str, int],
) -> tuple[int, int, dict[tuple[str, str], int]]:
    """Upsert non-duplicate jobs first, then duplicates, returning counts and ID map."""
    canonicals = [j for j in jobs if j.status != "duplicate"]
    duplicates = [j for j in jobs if j.status == "duplicate"]

    job_id_map: dict[tuple[str, str], int] = {}
    upserted = 0
    inserted = 0

    with conn.cursor() as cur:
        for group in (canonicals, duplicates):
            if not group:
                continue
            params_seq = []
            for job in group:
                source_id = sources_map[job.source_name]
                company_id = company_ids[job.company_slug]
                canonical_id = job.canonical_job_id
                if canonical_id is None and job.canonical_key is not None:
                    canonical_id = job_id_map.get(job.canonical_key)
                params_seq.append(
                    (
                        source_id,
                        job.external_id,
                        company_id,
                        job.title,
                        job.location,
                        job.is_remote,
                        job.employment_type,
                        job.seniority,
                        job.salary_min,
                        job.salary_max,
                        job.currency,
                        job.description_text,
                        job.skills,
                        job.apply_url,
                        job.posted_at,
                        job.first_seen_at,
                        job.last_seen_at,
                        job.content_hash,
                        canonical_id,
                        job.status,
                        job.quality_score,
                    )
                )

            cur.executemany(_UPSERT_JOB_SQL, params_seq, returning=True)
            idx = 0
            while True:
                row = cur.fetchone()
                if row is not None:
                    job = group[idx]
                    job_id_map[(job.source_name, job.external_id)] = int(row[0])
                    upserted += 1
                    if bool(row[1]):
                        inserted += 1
                    idx += 1
                if not cur.nextset():
                    break

    return upserted, inserted, job_id_map


def sync_job_flags(
    conn: psycopg.Connection,
    jobs: list[NormalizedJob],
    job_id_map: dict[tuple[str, str], int],
) -> None:
    """Upsert active flags and prune resolved flags for upserted jobs."""
    prune_params: list[tuple[int, list[str]]] = []
    upsert_params: list[tuple[int, str, str]] = []

    for job in jobs:
        job_id = job_id_map.get((job.source_name, job.external_id))
        if job_id is None:
            continue
        active_types = [flag.flag_type for flag in job.flags]
        prune_params.append((job_id, active_types))
        for flag in job.flags:
            upsert_params.append((job_id, flag.flag_type, flag.reason))

    with conn.cursor() as cur:
        if prune_params:
            cur.executemany(
                """
                DELETE FROM job_flags
                WHERE job_id = %s AND NOT (flag_type = ANY(%s::text[]));
                """,
                prune_params,
            )
        if upsert_params:
            cur.executemany(
                """
                INSERT INTO job_flags (job_id, flag_type, reason)
                VALUES (%s, %s, %s)
                ON CONFLICT (job_id, flag_type) DO UPDATE
                SET reason = EXCLUDED.reason;
                """,
                upsert_params,
            )


def apply_missed_runs_lifecycle(
    conn: psycopg.Connection,
    seen_external_ids_by_company: dict[int, list[str]],
    close_after: int = CLOSE_AFTER_MISSED_RUNS,
) -> int:
    """Increment missed_runs for unseen active jobs of succeeded companies; close at threshold."""
    if not seen_external_ids_by_company:
        return 0

    closed_total = 0
    params_seq = [
        (close_after, company_id, seen_ids)
        for company_id, seen_ids in seen_external_ids_by_company.items()
    ]
    with conn.cursor() as cur:
        cur.executemany(
            """
            UPDATE jobs
            SET missed_runs = missed_runs + 1,
                status = CASE
                    WHEN missed_runs + 1 >= %s THEN 'closed'
                    ELSE status
                END
            WHERE company_id = %s
              AND status IN ('active', 'stale')
              AND NOT (external_id = ANY(%s::text[]))
            RETURNING status;
            """,
            params_seq,
            returning=True,
        )
        while True:
            for (status,) in cur.fetchall():
                if status == "closed":
                    closed_total += 1
            if not cur.nextset():
                break
    return closed_total
