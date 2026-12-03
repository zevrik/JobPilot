"""Exact and near-duplicate job detection."""

from dataclasses import dataclass
from datetime import datetime

from rapidfuzz import fuzz

from pipeline.config import NEAR_DUP_RATIO
from pipeline.models import NormalizedJob
from pipeline.normalize import normalize_for_hash


@dataclass(frozen=True)
class ExistingCanonical:
    """Minimal DB representation of an existing canonical job for cross-run dedupe."""

    id: int
    source_name: str
    external_id: str
    company_name: str
    location: str | None
    title: str
    content_hash: str
    first_seen_at: datetime


@dataclass
class DedupeResult:
    """Result summary of batch + cross-run deduplication."""

    exact_duplicates: int = 0
    near_duplicates: int = 0
    unique_count: int = 0


def dedupe_jobs(
    jobs: list[NormalizedJob],
    existing_canonicals: list[ExistingCanonical] | None = None,
    near_dup_ratio: int = NEAR_DUP_RATIO,
) -> DedupeResult:
    """Mark exact and near duplicates, keeping the earliest first_seen_at as canonical."""
    result = DedupeResult()
    if not jobs:
        return result

    existing = existing_canonicals or []
    existing_by_hash: dict[str, ExistingCanonical] = {}
    existing_by_bucket: dict[tuple[str, str], list[ExistingCanonical]] = {}
    for row in existing:
        prev = existing_by_hash.get(row.content_hash)
        if prev is None or row.first_seen_at < prev.first_seen_at:
            existing_by_hash[row.content_hash] = row
        bucket = (normalize_for_hash(row.company_name), normalize_for_hash(row.location))
        existing_by_bucket.setdefault(bucket, []).append(row)

    # Sort deterministically so earliest first_seen_at wins.
    ordered = sorted(
        jobs,
        key=lambda j: (j.first_seen_at, j.source_name, j.external_id),
    )

    canonical_by_hash: dict[str, NormalizedJob] = {}
    canonical_by_bucket: dict[tuple[str, str], list[NormalizedJob]] = {}

    for job in ordered:
        job_key = (job.source_name, job.external_id)
        bucket = (normalize_for_hash(job.company_name), normalize_for_hash(job.location))

        # 1. Exact duplicate against earlier canonical in DB (different external job)
        db_exact = existing_by_hash.get(job.content_hash)
        if (
            db_exact is not None
            and (db_exact.source_name, db_exact.external_id) != job_key
            and db_exact.first_seen_at <= job.first_seen_at
        ):
            job.status = "duplicate"
            job.canonical_job_id = db_exact.id
            result.exact_duplicates += 1
            continue

        # 2. Exact duplicate within current batch
        batch_exact = canonical_by_hash.get(job.content_hash)
        if batch_exact is not None:
            job.status = "duplicate"
            job.canonical_key = (batch_exact.source_name, batch_exact.external_id)
            result.exact_duplicates += 1
            continue

        # 3. Near duplicate against existing DB canonicals in same (company, location)
        norm_title = normalize_for_hash(job.title)
        matched_db_near: ExistingCanonical | None = None
        for cand in existing_by_bucket.get(bucket, ()):
            if (cand.source_name, cand.external_id) == job_key:
                continue
            if cand.first_seen_at <= job.first_seen_at and (
                fuzz.token_set_ratio(norm_title, normalize_for_hash(cand.title)) >= near_dup_ratio
            ):
                matched_db_near = cand
                break
        if matched_db_near is not None:
            job.status = "duplicate"
            job.canonical_job_id = matched_db_near.id
            result.near_duplicates += 1
            continue

        # 4. Near duplicate within current batch in same (company, location)
        matched_batch_near: NormalizedJob | None = None
        for cand_job in canonical_by_bucket.get(bucket, ()):
            if (
                fuzz.token_set_ratio(norm_title, normalize_for_hash(cand_job.title))
                >= near_dup_ratio
            ):
                matched_batch_near = cand_job
                break
        if matched_batch_near is not None:
            job.status = "duplicate"
            job.canonical_key = (matched_batch_near.source_name, matched_batch_near.external_id)
            result.near_duplicates += 1
            continue

        # Canonical job
        job.status = "active"
        job.canonical_key = None
        job.canonical_job_id = None
        canonical_by_hash[job.content_hash] = job
        canonical_by_bucket.setdefault(bucket, []).append(job)
        result.unique_count += 1

    return result
