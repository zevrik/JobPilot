"""Shared builders for pipeline tests."""

from datetime import UTC, datetime
from typing import Literal

from pipeline.models import NormalizedJob
from pipeline.normalize import compute_content_hash

NOW = datetime(2026, 12, 3, 12, 0, tzinfo=UTC)


def make_job(
    *,
    external_id: str = "1",
    source_name: Literal["greenhouse", "lever"] = "greenhouse",
    company_name: str = "Acme",
    company_slug: str = "greenhouse:acme",
    title: str = "Backend Engineer",
    location: str | None = "Remote",
    description_text: str = "A" * 350,
    posted_at: datetime | None = None,
    first_seen_at: datetime | None = None,
    last_seen_at: datetime | None = None,
) -> NormalizedJob:
    """Build a valid NormalizedJob with overridable fields."""
    return NormalizedJob(
        source_name=source_name,
        company_name=company_name,
        company_slug=company_slug,
        external_id=external_id,
        title=title,
        location=location,
        description_text=description_text,
        apply_url=f"https://example.com/jobs/{external_id}",
        posted_at=posted_at,
        first_seen_at=first_seen_at or NOW,
        last_seen_at=last_seen_at or NOW,
        content_hash=compute_content_hash(company_name, title, location),
    )
