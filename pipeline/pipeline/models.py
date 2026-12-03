"""Pydantic data models for raw, normalized, flagged, and summarized pipeline data."""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field


class CompanyConfig(BaseModel):
    """Configured company board entry from companies.json."""

    name: str
    slug: str
    board_token: str


class RawJob(BaseModel):
    """Raw job record emitted by a source connector before normalization."""

    source_name: Literal["greenhouse", "lever"]
    company_name: str
    company_slug: str
    external_id: str
    title: str
    location: str | None = None
    workplace_type: str | None = None
    employment_type: str | None = None
    salary_min: int | None = None
    salary_max: int | None = None
    currency: str | None = None
    description_html: str = ""
    apply_url: str
    posted_at: datetime | None = None


class JobFlagRecord(BaseModel):
    """Single quality/staleness flag with human-readable reason."""

    flag_type: Literal["stale", "vague", "missing_location", "repost"]
    reason: str


class NormalizedJob(BaseModel):
    """Normalized, skill-extracted, deduped, and flagged job ready for DB upsert."""

    source_name: Literal["greenhouse", "lever"]
    company_name: str
    company_slug: str
    external_id: str
    title: str
    location: str | None = None
    is_remote: bool = False
    employment_type: str | None = None
    seniority: str | None = None
    salary_min: int | None = None
    salary_max: int | None = None
    currency: str | None = None
    description_text: str
    skills: list[str] = Field(default_factory=list)
    apply_url: str
    posted_at: datetime | None = None
    first_seen_at: datetime
    last_seen_at: datetime
    content_hash: str
    status: Literal["active", "duplicate", "stale", "closed"] = "active"
    canonical_key: tuple[str, str] | None = None
    canonical_job_id: int | None = None
    quality_score: int = 100
    flags: list[JobFlagRecord] = Field(default_factory=list)


class SourceStats(BaseModel):
    """Per-source fetch and failure summary."""

    fetched: int = 0
    companies_attempted: int = 0
    companies_failed: int = 0


class RunStats(BaseModel):
    """Run-level telemetry persisted into pipeline_runs.stats."""

    fetched: int = 0
    valid: int = 0
    exact_duplicates: int = 0
    near_duplicates: int = 0
    unique: int = 0
    flags_by_type: dict[str, int] = Field(
        default_factory=lambda: {
            "stale": 0,
            "vague": 0,
            "missing_location": 0,
            "repost": 0,
        }
    )
    upserted: int = 0
    inserted: int = 0
    closed: int = 0
    failed_companies: list[str] = Field(default_factory=list)
    duration_s: float = 0.0
    per_source: dict[str, SourceStats] = Field(default_factory=dict)
