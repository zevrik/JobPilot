"""Unit tests for normalization, skill extraction, deduplication, and quality flags."""

from datetime import UTC, datetime, timedelta
from typing import Literal

from pipeline.dedupe import dedupe_jobs
from pipeline.flags import (
    check_missing_location,
    check_repost,
    check_stale,
    check_vague,
    compute_quality_score,
    flag_jobs,
)
from pipeline.models import NormalizedJob
from pipeline.normalize import compute_content_hash, detect_remote, strip_html
from pipeline.skills import SkillExtractor


def _make_job(
    *,
    external_id: str = "1",
    source_name: Literal["greenhouse", "lever"] = "greenhouse",
    company_name: str = "Acme",
    title: str = "Backend Engineer",
    location: str | None = "Remote",
    description_text: str = "A" * 350,
    posted_at: datetime | None = None,
    first_seen_at: datetime | None = None,
) -> NormalizedJob:
    now = datetime(2026, 12, 3, tzinfo=UTC)
    fs = first_seen_at or now
    return NormalizedJob(
        source_name=source_name,
        company_name=company_name,
        company_slug=f"{source_name}:acme",
        external_id=external_id,
        title=title,
        location=location,
        description_text=description_text,
        apply_url=f"https://example.com/jobs/{external_id}",
        posted_at=posted_at,
        first_seen_at=fs,
        last_seen_at=now,
        content_hash=compute_content_hash(company_name, title, location),
    )


def test_strip_html_and_remote_detection() -> None:
    raw = (
        "&lt;p&gt;Build APIs with &lt;strong&gt;Python&lt;/strong&gt;&lt;/p&gt;"
        "&lt;script&gt;x=1&lt;/script&gt;"
    )
    assert strip_html(raw) == "Build APIs with Python"
    assert detect_remote("Backend Engineer", "Remote, US") is True
    assert detect_remote("Backend Engineer (Remote)", "New York") is True
    assert detect_remote("Backend Engineer", "New York, NY", "onsite") is False
    assert detect_remote("Backend Engineer", "London", "remote") is True


def test_skill_extraction_word_boundaries() -> None:
    extractor = SkillExtractor()
    skills = extractor.extract(
        "We use Python, PostgreSQL (psql), TypeScript, and C++ daily. Let's go fast!"
    )
    assert "Python" in skills
    assert "PostgreSQL" in skills
    assert "TypeScript" in skills
    assert "C++" in skills
    assert "Go" not in skills


def test_exact_and_near_dedupe_keeps_earliest() -> None:
    t0 = datetime(2026, 12, 1, tzinfo=UTC)
    t1 = datetime(2026, 12, 2, tzinfo=UTC)
    j1 = _make_job(external_id="10", title="Senior Backend Engineer", first_seen_at=t1)
    j2 = _make_job(external_id="11", title="Senior Backend Engineer", first_seen_at=t0)
    j3 = _make_job(external_id="12", title="Backend Engineer, Senior", first_seen_at=t1)

    res = dedupe_jobs([j1, j2, j3])
    assert res.exact_duplicates == 1
    assert res.near_duplicates == 1
    assert res.unique_count == 1
    assert j2.status == "active"
    assert j1.status == "duplicate"
    assert j1.canonical_key == ("greenhouse", "11")
    assert j3.status == "duplicate"
    assert j3.canonical_key == ("greenhouse", "11")


def test_flag_boundaries_and_quality_score() -> None:
    now = datetime(2026, 12, 3, tzinfo=UTC)
    assert check_stale(now - timedelta(days=59), now, now) is None
    assert check_stale(now - timedelta(days=61), now, now) is not None
    assert check_vague("x" * 299) is not None
    assert check_vague("x" * 301) is None
    assert check_missing_location(None) is not None
    assert check_missing_location("  ") is not None
    assert check_missing_location("Austin, TX") is None

    repost_idx = {"h1": {"e1", "e2"}}
    assert check_repost("h1", repost_idx) is not None
    assert check_repost("h2", {"h2": {"e1"}}) is None

    assert compute_quality_score({"stale", "vague", "missing_location", "repost"}) == 20

    job = _make_job(
        external_id="99",
        location=None,
        description_text="short",
        posted_at=now - timedelta(days=75),
        first_seen_at=now,
    )
    counts = flag_jobs([job], now=now)
    assert counts["stale"] == 1
    assert counts["vague"] == 1
    assert counts["missing_location"] == 1
    assert job.quality_score == 35
    assert job.status == "stale"
