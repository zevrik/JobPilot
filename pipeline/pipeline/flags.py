"""Pure quality/staleness flagging rules and quality score calculation."""

from datetime import UTC, datetime

from pipeline.config import REPOST_WINDOW_DAYS, STALE_DAYS, VAGUE_MIN_CHARS
from pipeline.models import JobFlagRecord, NormalizedJob

FLAG_WEIGHTS: dict[str, int] = {
    "stale": 30,
    "vague": 25,
    "missing_location": 10,
    "repost": 15,
}


def _ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=UTC)
    return dt.astimezone(UTC)


def check_stale(
    posted_at: datetime | None,
    first_seen_at: datetime,
    now: datetime,
    stale_days: int = STALE_DAYS,
) -> str | None:
    """Return a reason if the posting is older than stale_days, else None."""
    reference = _ensure_utc(posted_at or first_seen_at)
    age_days = (_ensure_utc(now) - reference).days
    if age_days > stale_days:
        return f"Posting is {age_days} days old (threshold: {stale_days} days)"
    return None


def check_vague(
    description_text: str,
    min_chars: int = VAGUE_MIN_CHARS,
) -> str | None:
    """Return a reason if description_text is shorter than min_chars, else None."""
    length = len(description_text.strip())
    if length < min_chars:
        return f"Description is {length} chars (minimum: {min_chars} chars)"
    return None


def check_missing_location(location: str | None) -> str | None:
    """Return a reason if location is missing or blank, else None."""
    if location is None or not location.strip():
        return "Posting has no location specified"
    return None


def check_repost(
    content_hash: str,
    hash_to_external_ids: dict[str, set[str]],
    window_days: int = REPOST_WINDOW_DAYS,
) -> str | None:
    """Return a reason if content_hash appears across 2+ external_ids in window_days."""
    ext_ids = hash_to_external_ids.get(content_hash)
    if ext_ids is not None and len(ext_ids) >= 2:
        return (
            f"Same content hash seen across {len(ext_ids)} distinct postings "
            f"within {window_days} days"
        )
    return None


def compute_quality_score(flag_types: set[str]) -> int:
    """Compute bounded 0-100 quality score from active flag types."""
    penalty = sum(FLAG_WEIGHTS.get(flag_type, 0) for flag_type in flag_types)
    return max(0, 100 - penalty)


def build_repost_index(
    jobs: list[NormalizedJob],
    existing_hashes_90d: dict[str, set[str]] | None = None,
) -> dict[str, set[str]]:
    """Combine 90-day DB external_ids with current batch external_ids per content_hash."""
    index: dict[str, set[str]] = {
        h: set(ext_ids) for h, ext_ids in (existing_hashes_90d or {}).items()
    }
    for job in jobs:
        index.setdefault(job.content_hash, set()).add(job.external_id)
    return index


def flag_jobs(
    jobs: list[NormalizedJob],
    now: datetime,
    existing_hashes_90d: dict[str, set[str]] | None = None,
) -> dict[str, int]:
    """Evaluate all flag rules and update each job's flags and quality_score."""
    repost_index = build_repost_index(jobs, existing_hashes_90d)
    counts: dict[str, int] = {
        "stale": 0,
        "vague": 0,
        "missing_location": 0,
        "repost": 0,
    }

    for job in jobs:
        flags: list[JobFlagRecord] = []
        rules = (
            ("stale", check_stale(job.posted_at, job.first_seen_at, now)),
            ("vague", check_vague(job.description_text)),
            ("missing_location", check_missing_location(job.location)),
            ("repost", check_repost(job.content_hash, repost_index)),
        )
        for flag_type, reason in rules:
            if reason is not None:
                flags.append(JobFlagRecord(flag_type=flag_type, reason=reason))
                counts[flag_type] += 1

        job.flags = flags
        job.quality_score = compute_quality_score({f.flag_type for f in flags})
        if job.status == "active" and any(f.flag_type == "stale" for f in flags):
            job.status = "stale"

    return counts
