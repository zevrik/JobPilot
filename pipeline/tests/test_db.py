"""Integration tests against a disposable Postgres with all migrations applied.

They run only when PIPELINE_TEST_DATABASE_URL is set (CI sets it to its Postgres service).
Each test runs in a transaction that is rolled back, and hosted databases are refused so a
real database can never be written by the test suite.
"""

import os
from collections.abc import Iterator
from datetime import timedelta

import psycopg
import pytest

from pipeline.db import (
    apply_missed_runs_lifecycle,
    ensure_companies,
    load_existing_context,
    load_sources_map,
    sync_job_flags,
    upsert_jobs,
)
from pipeline.dedupe import dedupe_jobs
from pipeline.flags import flag_jobs
from pipeline.models import CompanyConfig, NormalizedJob
from tests.helpers import NOW, make_job

TEST_DB_URL = os.environ.get("PIPELINE_TEST_DATABASE_URL")

pytestmark = pytest.mark.skipif(
    not TEST_DB_URL, reason="PIPELINE_TEST_DATABASE_URL not set (needs a disposable Postgres)"
)

COMPANY = CompanyConfig(name="Acme", slug="greenhouse:acme-test", board_token="acme-test")


@pytest.fixture
def conn() -> Iterator[psycopg.Connection]:
    assert TEST_DB_URL is not None
    host = TEST_DB_URL.split("@")[-1].split("/")[0].split(":")[0]
    if host not in {"localhost", "127.0.0.1", "postgres"}:
        pytest.fail(f"Refusing to run DB tests against non-local host {host!r}")
    with psycopg.connect(TEST_DB_URL, connect_timeout=10) as connection:
        try:
            yield connection
        finally:
            connection.rollback()


def _setup(conn: psycopg.Connection) -> tuple[dict[str, int], dict[str, int]]:
    sources = load_sources_map(conn)
    companies = ensure_companies(conn, {"greenhouse": [COMPANY]}, sources)
    return sources, companies


def _jobs(*specs: tuple[str, str], **kw: object) -> list[NormalizedJob]:
    return [
        make_job(external_id=ext, title=title, company_slug=COMPANY.slug, **kw)  # type: ignore[arg-type]
        for ext, title in specs
    ]


def _count(conn: psycopg.Connection, sql: str, params: tuple[object, ...] = ()) -> int:
    with conn.cursor() as cur:
        cur.execute(sql, params)
        row = cur.fetchone()
        assert row is not None
        return int(row[0])


def test_sources_are_seeded_by_migrations(conn: psycopg.Connection) -> None:
    assert set(load_sources_map(conn)) >= {"greenhouse", "lever"}


def test_ensure_companies_is_idempotent(conn: psycopg.Connection) -> None:
    _, first = _setup(conn)
    _, second = _setup(conn)
    assert first == second
    assert _count(conn, "SELECT count(*) FROM companies WHERE slug = %s", (COMPANY.slug,)) == 1


def test_upsert_is_idempotent(conn: psycopg.Connection) -> None:
    sources, companies = _setup(conn)
    batch = _jobs(("u1", "Backend Engineer"), ("u2", "Data Engineer"))
    flag_jobs(batch, NOW)
    upserted, inserted, ids_first = upsert_jobs(conn, batch, sources, companies)
    assert (upserted, inserted) == (2, 2)

    again = _jobs(("u1", "Backend Engineer"), ("u2", "Data Engineer"))
    flag_jobs(again, NOW)
    upserted2, inserted2, ids_second = upsert_jobs(conn, again, sources, companies)
    assert (upserted2, inserted2) == (2, 0)
    assert ids_first == ids_second
    company_id = companies[COMPANY.slug]
    assert _count(conn, "SELECT count(*) FROM jobs WHERE company_id = %s", (company_id,)) == 2


def test_upsert_updates_fields_and_keeps_first_seen(conn: psycopg.Connection) -> None:
    sources, companies = _setup(conn)
    first_seen = NOW - timedelta(days=10)
    original = _jobs(("u1", "Backend Engineer"), first_seen_at=first_seen)
    upsert_jobs(conn, original, sources, companies)

    later = _jobs(("u1", "Backend Engineer II"), first_seen_at=NOW, last_seen_at=NOW)
    _, _, ids = upsert_jobs(conn, later, sources, companies)
    with conn.cursor() as cur:
        cur.execute(
            "SELECT title, first_seen_at, last_seen_at FROM jobs WHERE id = %s",
            (ids[("greenhouse", "u1")],),
        )
        title, fs, ls = cur.fetchone()  # type: ignore[misc]
    assert title == "Backend Engineer II"
    assert fs == first_seen
    assert ls == NOW


def test_duplicates_link_to_canonical_row(conn: psycopg.Connection) -> None:
    sources, companies = _setup(conn)
    batch = _jobs(("c1", "ML Engineer"), ("c2", "ML Engineer"))
    batch[1].first_seen_at = NOW + timedelta(minutes=1)
    dedupe_jobs(batch)
    _, _, ids = upsert_jobs(conn, batch, sources, companies)
    with conn.cursor() as cur:
        cur.execute(
            "SELECT status, canonical_job_id FROM jobs WHERE id = %s", (ids[("greenhouse", "c2")],)
        )
        status, canonical = cur.fetchone()  # type: ignore[misc]
    assert status == "duplicate"
    assert canonical == ids[("greenhouse", "c1")]


def test_flag_sync_upserts_and_prunes(conn: psycopg.Connection) -> None:
    sources, companies = _setup(conn)
    job = _jobs(("f1", "Backend Engineer"), description_text="short", location=None)[0]
    flag_jobs([job], NOW)
    _, _, ids = upsert_jobs(conn, [job], sources, companies)
    sync_job_flags(conn, [job], ids)
    job_id = ids[("greenhouse", "f1")]
    q = "SELECT count(*) FROM job_flags WHERE job_id = %s"
    assert _count(conn, q, (job_id,)) == 2

    job.description_text = "x" * 400
    flag_jobs([job], NOW)
    sync_job_flags(conn, [job], ids)
    with conn.cursor() as cur:
        cur.execute("SELECT flag_type, reason FROM job_flags WHERE job_id = %s", (job_id,))
        assert cur.fetchall() == [("missing_location", "Posting has no location specified")]


def test_missed_runs_close_job_after_three_runs(conn: psycopg.Connection) -> None:
    sources, companies = _setup(conn)
    company_id = companies[COMPANY.slug]
    upsert_jobs(
        conn, _jobs(("keep", "Backend Engineer"), ("gone", "Data Engineer")), sources, companies
    )

    def state(ext: str) -> tuple[int, str]:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT missed_runs, status FROM jobs WHERE company_id = %s AND external_id = %s",
                (company_id, ext),
            )
            return cur.fetchone()  # type: ignore[return-value]

    closed = [apply_missed_runs_lifecycle(conn, {company_id: ["keep"]}) for _ in range(3)]
    assert closed == [0, 0, 1]
    assert state("gone") == (3, "closed")
    assert state("keep") == (0, "active")

    # A closed job is not counted again.
    assert apply_missed_runs_lifecycle(conn, {company_id: ["keep"]}) == 0
    assert state("gone") == (3, "closed")


def test_seen_again_resets_missed_runs(conn: psycopg.Connection) -> None:
    sources, companies = _setup(conn)
    company_id = companies[COMPANY.slug]
    upsert_jobs(conn, _jobs(("j1", "Backend Engineer")), sources, companies)
    apply_missed_runs_lifecycle(conn, {company_id: []})
    apply_missed_runs_lifecycle(conn, {company_id: []})
    q = "SELECT missed_runs FROM jobs WHERE company_id = %s AND external_id = 'j1'"
    assert _count(conn, q, (company_id,)) == 2
    upsert_jobs(conn, _jobs(("j1", "Backend Engineer")), sources, companies)
    assert _count(conn, q, (company_id,)) == 0


def test_lifecycle_ignores_companies_not_fetched(conn: psycopg.Connection) -> None:
    assert apply_missed_runs_lifecycle(conn, {}) == 0


def test_existing_context_feeds_cross_run_dedupe(conn: psycopg.Connection) -> None:
    sources, companies = _setup(conn)
    earlier = _jobs(("r1", "Platform Engineer"), first_seen_at=NOW - timedelta(days=3))
    upsert_jobs(conn, earlier, sources, companies)

    first_seen, repost_hashes, canonicals = load_existing_context(
        conn, [companies[COMPANY.slug]], NOW
    )
    assert first_seen[("greenhouse", "r1")] == NOW - timedelta(days=3)
    repost = _jobs(("r2", "Platform Engineer"))
    assert "r1" in repost_hashes[repost[0].content_hash]
    dedupe_jobs(repost, canonicals)
    assert repost[0].status == "duplicate"
    assert load_existing_context(conn, [], NOW) == ({}, {}, [])
