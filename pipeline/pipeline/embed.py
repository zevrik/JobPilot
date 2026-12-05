"""Embed active jobs with Gemini for meaning-based matching (shared/embedding.json).

Runs after ingestion as its own step (``python -m pipeline.embed``). It embeds active jobs seen in
the last 7 days that have no vector for the current model and text version, newest first, in
batches. Each batch is committed, so a stop (rate limit, time limit, per-run cap) keeps what was
done and the next run continues. A missing GEMINI_API_KEY skips the step without failing. The key
is sent in a header and never logged.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import logging
import math
import re
import time
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Protocol

import httpx
import psycopg
from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

from pipeline.config import PIPELINE_ROOT, REPO_ROOT

logger = logging.getLogger(__name__)

API_BASE = "https://generativelanguage.googleapis.com/v1beta"
# Gemini free tier limits embedding input tokens per minute (about 50 job texts); larger batches
# are halved on a 429.
BATCH_SIZE = 50
# Smallest batch tried after per-minute rate limits halve the batch size.
MIN_BATCH_SIZE = 5
CANDIDATE_WINDOW_DAYS = 7
MAX_RATE_LIMIT_RETRIES = 2
MAX_RETRY_WAIT_S = 65.0
HTTP_TIMEOUT_S = 60.0

_WHITESPACE = re.compile(r"[ \t\n\r\f\v\u00a0\u2028\u2029]+")


def resolve_embedding_config_path() -> Path:
    """Resolve shared/embedding.json in both the monorepo and the Docker image."""
    local_candidate = REPO_ROOT / "shared" / "embedding.json"
    if local_candidate.exists():
        return local_candidate
    return PIPELINE_ROOT / "shared" / "embedding.json"


@dataclass(frozen=True)
class EmbeddingConfig:
    """Model, vector size and job-text rules shared with the web app."""

    model: str
    dimensions: int
    text_version: str
    max_chars: int
    summary_chars: int
    requirement_headings: tuple[str, ...]


def load_embedding_config(path: Path | None = None) -> EmbeddingConfig:
    raw = json.loads((path or resolve_embedding_config_path()).read_text(encoding="utf-8"))
    return EmbeddingConfig(
        model=raw["model"],
        dimensions=int(raw["dimensions"]),
        text_version=raw["textVersion"],
        max_chars=int(raw["maxChars"]),
        summary_chars=int(raw["summaryChars"]),
        requirement_headings=tuple(raw["requirementHeadings"]),
    )


def _normalize_text(value: str) -> str:
    return _WHITESPACE.sub(" ", value.replace("\u2019", "'")).strip(" ")


def _find_requirements(text: str, headings: Sequence[str]) -> int | None:
    """Index of the first heading phrase found, trying phrases in order (strongest first)."""
    for phrase in headings:
        match = re.search(
            rf"(?<![A-Za-z0-9]){re.escape(phrase)}(?![A-Za-z0-9])", text, re.IGNORECASE
        )
        if match:
            return match.start()
    return None


def build_job_text(
    title: str, skills: Sequence[str], description: str, cfg: EmbeddingConfig
) -> str:
    """The text embedded for a job: title, listed skills, the opening and the requirements part.

    Descriptions often open with paragraphs about the company, so when a requirements heading
    appears after the opening, the text keeps the opening and continues from that heading. Lengths
    count characters (code points), the same as web/src/server/embeddings/text.ts;
    shared/embedding-text-fixtures.json pins both.
    """
    body = _normalize_text(description)
    heading_at = _find_requirements(body, cfg.requirement_headings)
    if heading_at is not None and heading_at > cfg.summary_chars:
        rest = cfg.max_chars - cfg.summary_chars
        excerpt = f"{body[: cfg.summary_chars]} \u2026 {body[heading_at : heading_at + rest]}"
    else:
        excerpt = body[: cfg.max_chars]
    lines = [_normalize_text(title)]
    clean_skills = [_normalize_text(s) for s in skills if _normalize_text(s)]
    if clean_skills:
        lines.append("Skills: " + ", ".join(clean_skills))
    if excerpt:
        lines.append(excerpt)
    return "\n".join(lines)


def text_hash(text: str, cfg: EmbeddingConfig) -> str:
    """``<text version>:<sha256 of model and text>``.

    The prefix lets SQL find vectors made from an older text version.
    """
    digest = hashlib.sha256(f"{cfg.model}|{text}".encode()).hexdigest()
    return f"{cfg.text_version}:{digest}"


def normalize_vector(values: Sequence[float]) -> list[float]:
    """Unit length: the API does not normalize vectors cut below the model's full size."""
    norm = math.sqrt(sum(v * v for v in values))
    if norm == 0:
        raise ValueError("zero vector")
    return [v / norm for v in values]


def vector_literal(values: Sequence[float]) -> str:
    return "[" + ",".join(format(v, ".7g") for v in values) + "]"


class RateLimitedError(RuntimeError):
    """Gemini kept answering 429 after the allowed retries."""

    def __init__(self, message: str, quota_ids: Sequence[str] = ()) -> None:
        super().__init__(message)
        self.quota_ids = tuple(quota_ids)

    @property
    def daily(self) -> bool:
        """A per-day quota is used up: retrying smaller batches today will not help."""
        return any("PerDay" in q for q in self.quota_ids)


def _quota_ids(response: httpx.Response) -> list[str]:
    """Quota names from a 429 (for example a per-minute token or a per-day request quota)."""
    try:
        details = response.json().get("error", {}).get("details", [])
        return [
            str(v.get("quotaId", ""))
            for d in details
            for v in d.get("violations", [])
            if v.get("quotaId")
        ]
    except (ValueError, AttributeError):
        return []


def _retry_delay_s(response: httpx.Response) -> float:
    """Seconds to wait from Gemini's RetryInfo (``"37s"``), else 30."""
    try:
        for detail in response.json().get("error", {}).get("details", []):
            delay = str(detail.get("retryDelay", ""))
            if delay.endswith("s"):
                return min(float(delay[:-1]) + 1.0, MAX_RETRY_WAIT_S)
    except (ValueError, AttributeError):
        pass
    return 30.0


class GeminiEmbedder:
    """Calls batchEmbedContents with task type RETRIEVAL_DOCUMENT."""

    def __init__(
        self,
        api_key: str,
        cfg: EmbeddingConfig,
        client: httpx.Client | None = None,
        sleep: Callable[[float], None] = time.sleep,
    ) -> None:
        self._api_key = api_key
        self._cfg = cfg
        self._client = client or httpx.Client(timeout=HTTP_TIMEOUT_S)
        self._sleep = sleep

    def embed_documents(self, texts: Sequence[str]) -> list[list[float]]:
        model = f"models/{self._cfg.model}"
        body = {
            "requests": [
                {
                    "model": model,
                    "content": {"parts": [{"text": t}]},
                    "taskType": "RETRIEVAL_DOCUMENT",
                    "outputDimensionality": self._cfg.dimensions,
                }
                for t in texts
            ]
        }
        url = f"{API_BASE}/{model}:batchEmbedContents"
        for attempt in range(MAX_RATE_LIMIT_RETRIES + 1):
            response = self._client.post(url, json=body, headers={"x-goog-api-key": self._api_key})
            if response.status_code == 429:
                if attempt == MAX_RATE_LIMIT_RETRIES:
                    ids = _quota_ids(response)
                    raise RateLimitedError("Gemini rate limit (429) after retries", ids)
                wait = _retry_delay_s(response)
                logger.info("[embed]     429 from Gemini, waiting %.0fs", wait)
                self._sleep(wait)
                continue
            if response.status_code >= 400:
                # The body explains the error; it never contains the key (sent as a header).
                raise RuntimeError(
                    f"Gemini embeddings HTTP {response.status_code}: {response.text[:300]}"
                )
            embeddings = response.json().get("embeddings", [])
            if len(embeddings) != len(texts):
                raise RuntimeError(f"expected {len(texts)} embeddings, got {len(embeddings)}")
            vectors = [normalize_vector(e["values"]) for e in embeddings]
            if any(len(v) != self._cfg.dimensions for v in vectors):
                raise RuntimeError("unexpected embedding size")
            return vectors
        raise RateLimitedError("unreachable")  # pragma: no cover


SELECT_PENDING_SQL = """
SELECT j.id, j.title, j.skills, j.description_text
FROM jobs j
LEFT JOIN job_embeddings je ON je.job_id = j.id AND je.model = %(model)s
WHERE j.status = 'active'
  AND j.last_seen_at >= now() - make_interval(days => %(days)s)
  AND (je.job_id IS NULL OR je.text_hash NOT LIKE %(prefix)s)
ORDER BY j.first_seen_at DESC, j.id DESC
LIMIT %(limit)s;
"""

UPSERT_SQL = """
INSERT INTO job_embeddings (job_id, model, text_hash, embedding, embedded_at)
VALUES (%s, %s, %s, %s::vector, now())
ON CONFLICT (job_id) DO UPDATE SET
  model = EXCLUDED.model,
  text_hash = EXCLUDED.text_hash,
  embedding = EXCLUDED.embedding,
  embedded_at = now();
"""

COUNT_SQL = """
SELECT
  count(*) FILTER (WHERE je.job_id IS NOT NULL AND je.text_hash LIKE %(prefix)s) AS embedded,
  count(*) AS active
FROM jobs j
LEFT JOIN job_embeddings je ON je.job_id = j.id AND je.model = %(model)s
WHERE j.status = 'active' AND j.last_seen_at >= now() - make_interval(days => %(days)s);
"""


@dataclass
class EmbedStats:
    selected: int = 0
    embedded: int = 0
    batches: int = 0
    stopped: str | None = None
    coverage: dict[str, int] = field(default_factory=dict)


class Embedder(Protocol):
    """Anything with embed_documents (the Gemini client, or a fake in tests)."""

    def embed_documents(self, texts: Sequence[str]) -> list[list[float]]: ...


def embed_pending_jobs(
    conn: psycopg.Connection,
    embedder: Embedder,
    cfg: EmbeddingConfig,
    max_jobs: int,
    max_seconds: float,
    clock: Callable[[], float] = time.monotonic,
    commit: Callable[[], None] | None = None,
) -> EmbedStats:
    """Embed up to max_jobs pending jobs, committing each batch, until done or out of time.

    `commit` defaults to conn.commit; the database tests pass a no-op so their transaction can be
    rolled back.
    """
    do_commit = commit or conn.commit
    started = clock()
    stats = EmbedStats()
    prefix = f"{cfg.text_version}:%"
    rows = conn.execute(
        SELECT_PENDING_SQL,
        {"model": cfg.model, "days": CANDIDATE_WINDOW_DAYS, "prefix": prefix, "limit": max_jobs},
    ).fetchall()
    stats.selected = len(rows)
    batch_size = BATCH_SIZE
    i = 0
    while i < len(rows):
        if clock() - started > max_seconds:
            stats.stopped = "time limit"
            break
        batch = rows[i : i + batch_size]
        texts = [build_job_text(r[1], r[2] or [], r[3] or "", cfg) for r in batch]
        try:
            vectors = embedder.embed_documents(texts)
        except RateLimitedError as err:
            logger.info(
                "[embed]     rate limited: %s", ", ".join(err.quota_ids) or "no quota details"
            )
            if err.daily or batch_size <= MIN_BATCH_SIZE:
                stats.stopped = "daily quota" if err.daily else "rate limited"
                break
            # A per-minute quota (often input tokens): a smaller batch fits in one minute.
            batch_size = max(MIN_BATCH_SIZE, batch_size // 2)
            continue
        with conn.cursor() as cur:
            cur.executemany(
                UPSERT_SQL,
                [
                    (row[0], cfg.model, text_hash(text, cfg), vector_literal(vec))
                    for row, text, vec in zip(batch, texts, vectors, strict=True)
                ],
            )
        do_commit()
        stats.embedded += len(batch)
        stats.batches += 1
        i += len(batch)
    count = conn.execute(
        COUNT_SQL, {"model": cfg.model, "days": CANDIDATE_WINDOW_DAYS, "prefix": prefix}
    ).fetchone()
    stats.coverage = {"embedded": int(count[0]), "active": int(count[1])} if count else {}
    return stats


class EmbedSettings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=PIPELINE_ROOT / ".env", env_file_encoding="utf-8", extra="ignore"
    )

    database_url: str | None = Field(default=None, alias="DATABASE_URL")
    gemini_api_key: str | None = Field(default=None, alias="GEMINI_API_KEY")
    # The free tier allows about 1,000 embedded texts a day per project, shared with the web
    # app's profile embeddings, so one night takes 800 and leaves room for profiles.
    max_jobs: int = Field(default=800, alias="EMBED_MAX_JOBS")
    max_seconds: float = Field(default=1800.0, alias="EMBED_MAX_SECONDS")


def main(
    argv: list[str] | None = None,
    embedder_factory: Callable[[str, EmbeddingConfig], Any] | None = None,
) -> int:
    logging.basicConfig(format="%(message)s", level=logging.INFO)
    logging.getLogger("httpx").setLevel(logging.WARNING)
    logging.getLogger("httpcore").setLevel(logging.WARNING)
    parser = argparse.ArgumentParser(description="Embed active jobs for meaning-based matching.")
    parser.add_argument("--max-jobs", type=int, default=None, help="Most jobs to embed this run.")
    args = parser.parse_args(argv)

    settings = EmbedSettings()
    if not settings.gemini_api_key:
        logger.info("[embed]     skipped: GEMINI_API_KEY is not set")
        return 0
    if not settings.database_url:
        raise RuntimeError("DATABASE_URL is required.")
    cfg = load_embedding_config()
    factory = embedder_factory or (lambda key, c: GeminiEmbedder(key, c))
    embedder = factory(settings.gemini_api_key, cfg)
    max_jobs = args.max_jobs if args.max_jobs is not None else settings.max_jobs
    with psycopg.connect(settings.database_url) as conn:
        stats = embed_pending_jobs(
            conn, embedder, cfg, max_jobs=max_jobs, max_seconds=settings.max_seconds
        )
    logger.info(
        "[embed]     model %s | pending %d | embedded %d in %d batches%s | coverage %s/%s active",
        cfg.model,
        stats.selected,
        stats.embedded,
        stats.batches,
        f" | stopped: {stats.stopped}" if stats.stopped else "",
        stats.coverage.get("embedded", "?"),
        stats.coverage.get("active", "?"),
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
