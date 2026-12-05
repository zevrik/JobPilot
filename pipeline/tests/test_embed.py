"""Job embedding step: the job text (pinned by a fixture shared with the web app), the Gemini
client, and the run."""

import json
import logging
import math
import os
from collections.abc import Iterator, Sequence
from datetime import UTC, datetime

import httpx
import psycopg
import pytest

from pipeline import embed
from pipeline.config import REPO_ROOT
from pipeline.embed import (
    EmbeddingConfig,
    GeminiEmbedder,
    RateLimitedError,
    build_job_text,
    embed_pending_jobs,
    load_embedding_config,
    normalize_vector,
    text_hash,
    vector_literal,
)

CFG = load_embedding_config()
FIXTURES = json.loads(
    (REPO_ROOT / "shared" / "embedding-text-fixtures.json").read_text(encoding="utf-8")
)


@pytest.mark.parametrize("case", FIXTURES, ids=[c["name"] for c in FIXTURES])
def test_job_text_matches_the_shared_fixture(case: dict[str, object]) -> None:
    text = build_job_text(case["title"], case["skills"], case["description"], CFG)  # type: ignore[arg-type]
    assert text == case["expectedText"]
    assert text_hash(text, CFG) == case["expectedHash"]


def test_job_text_keeps_the_opening_and_the_requirements() -> None:
    opening = "About us. " * 80
    text = build_job_text(
        "Data Engineer", ["SQL"], opening + "Requirements: Spark, dbt and Airflow.", CFG
    )
    assert text.startswith("Data Engineer\nSkills: SQL\nAbout us.")
    assert "\u2026 Requirements: Spark, dbt and Airflow." in text
    assert len(text.split("\n", 2)[2]) <= CFG.max_chars + 3


def test_config_matches_the_shared_file() -> None:
    assert CFG.model == "gemini-embedding-001"
    assert CFG.dimensions == 768
    assert text_hash("x", CFG).startswith(f"{CFG.text_version}:")
    assert text_hash("x", CFG) != text_hash("y", CFG)


def test_normalize_and_literal() -> None:
    v = normalize_vector([3.0, 4.0])
    assert v == [0.6, 0.8]
    assert math.isclose(sum(x * x for x in normalize_vector([0.1, -2.0, 7.5])), 1.0)
    with pytest.raises(ValueError):
        normalize_vector([0.0, 0.0])
    assert vector_literal([0.5, -0.25, 1e-9]) == "[0.5,-0.25,1e-09]"


def small_cfg() -> EmbeddingConfig:
    return EmbeddingConfig(
        model=CFG.model,
        dimensions=3,
        text_version=CFG.text_version,
        max_chars=CFG.max_chars,
        summary_chars=CFG.summary_chars,
        requirement_headings=CFG.requirement_headings,
    )


def client_with(responses: list[httpx.Response], seen: list[httpx.Request]) -> httpx.Client:
    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return responses.pop(0)

    return httpx.Client(transport=httpx.MockTransport(handler))


def ok(n: int) -> httpx.Response:
    return httpx.Response(200, json={"embeddings": [{"values": [3.0, 4.0, 0.0]} for _ in range(n)]})


def test_gemini_embedder_sends_one_batch_request_and_normalizes() -> None:
    seen: list[httpx.Request] = []
    embedder = GeminiEmbedder("test-key", small_cfg(), client=client_with([ok(2)], seen))
    vectors = embedder.embed_documents(["a", "b"])
    assert vectors == [[0.6, 0.8, 0.0], [0.6, 0.8, 0.0]]
    (req,) = seen
    assert req.url.path.endswith("/models/gemini-embedding-001:batchEmbedContents")
    assert req.headers["x-goog-api-key"] == "test-key"
    assert "test-key" not in str(req.url)
    body = json.loads(req.content)
    assert [r["taskType"] for r in body["requests"]] == ["RETRIEVAL_DOCUMENT"] * 2
    assert body["requests"][0]["outputDimensionality"] == 3
    assert body["requests"][1]["content"] == {"parts": [{"text": "b"}]}


def test_gemini_embedder_waits_on_429_then_gives_up() -> None:
    seen: list[httpx.Request] = []
    waits: list[float] = []
    limited = httpx.Response(429, json={"error": {"details": [{"retryDelay": "7s"}]}})
    embedder = GeminiEmbedder(
        "k", small_cfg(), client=client_with([limited, ok(1)], seen), sleep=waits.append
    )
    assert len(embedder.embed_documents(["a"])) == 1
    assert waits == [8.0]

    always = [
        httpx.Response(429, text="slow down") for _ in range(embed.MAX_RATE_LIMIT_RETRIES + 1)
    ]
    embedder = GeminiEmbedder(
        "k", small_cfg(), client=client_with(always, seen), sleep=waits.append
    )
    with pytest.raises(RateLimitedError) as caught:
        embedder.embed_documents(["a"])
    assert waits[-1] == 30.0
    assert caught.value.quota_ids == () and not caught.value.daily

    daily_body = {
        "error": {
            "details": [
                {
                    "violations": [
                        {"quotaId": "EmbedContentRequestsPerDayPerProjectPerModel-FreeTier"}
                    ]
                },
                {"retryDelay": "5s"},
            ]
        }
    }
    daily = [httpx.Response(429, json=daily_body) for _ in range(embed.MAX_RATE_LIMIT_RETRIES + 1)]
    embedder = GeminiEmbedder("k", small_cfg(), client=client_with(daily, seen), sleep=waits.append)
    with pytest.raises(RateLimitedError) as caught:
        embedder.embed_documents(["a"])
    assert caught.value.daily
    assert caught.value.quota_ids == ("EmbedContentRequestsPerDayPerProjectPerModel-FreeTier",)


@pytest.mark.parametrize(
    ("response", "message"),
    [
        (httpx.Response(400, text="bad request"), "HTTP 400"),
        (httpx.Response(200, json={"embeddings": []}), "expected 1 embeddings"),
        (
            httpx.Response(200, json={"embeddings": [{"values": [1.0, 0.0]}]}),
            "unexpected embedding size",
        ),
    ],
)
def test_gemini_embedder_rejects_bad_answers(response: httpx.Response, message: str) -> None:
    embedder = GeminiEmbedder("k", small_cfg(), client=client_with([response], []))
    with pytest.raises(RuntimeError, match=message):
        embedder.embed_documents(["a"])


class FakeResult:
    def __init__(self, rows: list[tuple[object, ...]]) -> None:
        self.rows = rows

    def fetchall(self) -> list[tuple[object, ...]]:
        return self.rows

    def fetchone(self) -> tuple[object, ...] | None:
        return self.rows[0] if self.rows else None


class FakeConn:
    """Answers the pending-jobs and coverage queries; records upserts and commits."""

    def __init__(self, pending: list[tuple[object, ...]]) -> None:
        self.pending = pending
        self.upserts: list[tuple[object, ...]] = []
        self.commits = 0
        self.params: list[dict[str, object]] = []

    def execute(self, sql: str, params: dict[str, object]) -> FakeResult:
        self.params.append(params)
        if "LIMIT" in sql:
            return FakeResult(self.pending[: int(params["limit"])])  # type: ignore[call-overload]
        return FakeResult([(len(self.upserts), len(self.pending))])

    def cursor(self) -> "FakeConn":
        return self

    def __enter__(self) -> "FakeConn":
        return self

    def __exit__(self, *exc: object) -> None:
        return None

    def executemany(self, sql: str, rows: list[tuple[object, ...]]) -> None:
        self.upserts.extend(rows)

    def commit(self) -> None:
        self.commits += 1


class FakeEmbedder:
    def __init__(
        self, fail_after: int | None = None, max_batch: int | None = None, daily: bool = False
    ) -> None:
        self.calls = 0
        self.sizes: list[int] = []
        self.fail_after = fail_after
        self.max_batch = max_batch
        self.daily = daily

    def embed_documents(self, texts: Sequence[str]) -> list[list[float]]:
        self.sizes.append(len(texts))
        quota = ("EmbedContentRequestsPerDay-FreeTier",) if self.daily else ("TokensPerMinute",)
        if self.fail_after is not None and self.calls >= self.fail_after:
            raise RateLimitedError("429", quota)
        if self.max_batch is not None and len(texts) > self.max_batch:
            raise RateLimitedError("429", quota)
        self.calls += 1
        return [[1.0, 0.0, 0.0] for _ in texts]


def pending(n: int) -> list[tuple[object, ...]]:
    return [(i, f"Job {i}", ["Python"], "Build things.") for i in range(n)]


def test_run_embeds_in_batches_and_commits_each() -> None:
    conn = FakeConn(pending(250))
    stats = embed_pending_jobs(conn, FakeEmbedder(), small_cfg(), max_jobs=1000, max_seconds=60)  # type: ignore[arg-type]
    assert (stats.selected, stats.embedded, stats.batches, stats.stopped) == (250, 250, 5, None)
    assert conn.commits == 5
    job_id, model, digest, literal = conn.upserts[0]
    assert (job_id, model, literal) == (0, CFG.model, "[1,0,0]")
    assert digest == text_hash(
        build_job_text("Job 0", ["Python"], "Build things.", small_cfg()), small_cfg()
    )
    assert conn.params[0]["prefix"] == f"{CFG.text_version}:%"
    assert stats.coverage == {"embedded": 250, "active": 250}


def test_run_stops_cleanly_on_rate_limit_cap_and_time() -> None:
    conn = FakeConn(pending(250))
    stats = embed_pending_jobs(
        conn, FakeEmbedder(fail_after=1), small_cfg(), max_jobs=1000, max_seconds=60
    )  # type: ignore[arg-type]
    assert (stats.embedded, stats.stopped, conn.commits) == (50, "rate limited", 1)

    # A per-minute limit halves the batch until it fits, then carries on with that size.
    fake = FakeEmbedder(max_batch=30)
    stats = embed_pending_jobs(
        FakeConn(pending(120)),
        fake,
        small_cfg(),
        max_jobs=1000,
        max_seconds=60,  # type: ignore[arg-type]
    )
    assert (stats.embedded, stats.stopped) == (120, None)
    assert fake.sizes == [50, 25, 25, 25, 25, 20]

    # A per-day limit stops at once.
    fake = FakeEmbedder(fail_after=0, daily=True)
    stats = embed_pending_jobs(
        FakeConn(pending(120)),
        fake,
        small_cfg(),
        max_jobs=1000,
        max_seconds=60,  # type: ignore[arg-type]
    )
    assert (stats.embedded, stats.stopped, fake.sizes) == (0, "daily quota", [50])

    stats = embed_pending_jobs(
        FakeConn(pending(250)), FakeEmbedder(), small_cfg(), max_jobs=120, max_seconds=60
    )  # type: ignore[arg-type]
    assert (stats.selected, stats.embedded) == (120, 120)

    ticks = iter([0.0, 0.0, 100.0])
    stats = embed_pending_jobs(
        FakeConn(pending(250)),
        FakeEmbedder(),
        small_cfg(),
        max_jobs=1000,
        max_seconds=60,
        clock=lambda: next(ticks),  # type: ignore[arg-type]
    )
    assert (stats.embedded, stats.stopped) == (50, "time limit")


def test_main_skips_without_a_key(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    monkeypatch.setenv("GEMINI_API_KEY", "")
    monkeypatch.setenv("DATABASE_URL", "")
    with caplog.at_level(logging.INFO):
        assert embed.main([]) == 0
    assert "skipped: GEMINI_API_KEY is not set" in caplog.text


TEST_DB_URL = os.environ.get("PIPELINE_TEST_DATABASE_URL")


@pytest.fixture
def db() -> Iterator[psycopg.Connection]:
    if not TEST_DB_URL:
        pytest.skip(
            "PIPELINE_TEST_DATABASE_URL not set (needs a disposable Postgres with pgvector)"
        )
    host = TEST_DB_URL.split("@")[-1].split("/")[0].split(":")[0]
    if host not in {"localhost", "127.0.0.1", "postgres"}:
        pytest.fail(f"Refusing to run DB tests against non-local host {host!r}")
    with psycopg.connect(TEST_DB_URL, connect_timeout=10) as connection:
        try:
            yield connection
        finally:
            connection.rollback()


def test_run_against_postgres_writes_vectors_and_skips_embedded_jobs(
    db: psycopg.Connection,
) -> None:
    from pipeline.db import ensure_companies, load_sources_map, upsert_jobs
    from pipeline.models import CompanyConfig
    from tests.helpers import make_job

    company = CompanyConfig(name="Acme", slug="greenhouse:acme-embed", board_token="acme-embed")
    sources = load_sources_map(db)
    companies = ensure_companies(db, {"greenhouse": [company]}, sources)
    now = datetime.now(UTC)
    jobs = [
        make_job(
            external_id=f"e{i}", title=f"Engineer {i}", company_slug=company.slug, last_seen_at=now
        )
        for i in range(3)
    ]
    _, _, ids = upsert_jobs(db, jobs, sources_map=sources, company_ids=companies)
    cfg = EmbeddingConfig(
        model="test-embedding-model",
        dimensions=768,
        text_version=CFG.text_version,
        max_chars=CFG.max_chars,
        summary_chars=CFG.summary_chars,
        requirement_headings=CFG.requirement_headings,
    )

    class Unit:
        def embed_documents(self, texts: Sequence[str]) -> list[list[float]]:
            return [[1.0] + [0.0] * 767 for _ in texts]

    first = embed_pending_jobs(db, Unit(), cfg, max_jobs=1000, max_seconds=60, commit=lambda: None)
    assert first.embedded >= 3
    rows = db.execute(
        "SELECT job_id, text_hash, embedding <=> %s::vector FROM job_embeddings"
        " WHERE job_id = ANY(%s)",
        (vector_literal([1.0] + [0.0] * 767), list(ids.values())),
    ).fetchall()
    assert len(rows) == 3
    assert all(r[1].startswith(f"{CFG.text_version}:") and r[2] == pytest.approx(0.0) for r in rows)
    second = embed_pending_jobs(db, Unit(), cfg, max_jobs=1000, max_seconds=60, commit=lambda: None)
    assert second.selected == 0
