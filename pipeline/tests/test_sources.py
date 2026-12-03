"""Unit tests for raw API fixture parsing (Greenhouse and Lever)."""

import json
from datetime import UTC, datetime
from pathlib import Path

from pipeline.models import CompanyConfig
from pipeline.normalize import normalize_job
from pipeline.skills import SkillExtractor
from pipeline.sources.greenhouse import parse_greenhouse_payload
from pipeline.sources.lever import parse_lever_payload

FIXTURES = Path(__file__).parent / "fixtures"


def test_greenhouse_fixture_parses_and_normalizes() -> None:
    payload = json.loads((FIXTURES / "greenhouse_sample.json").read_text(encoding="utf-8"))
    company = CompanyConfig(name="Bitwarden", slug="greenhouse:bitwarden", board_token="bitwarden")
    raw_jobs = parse_greenhouse_payload(payload, company)
    assert len(raw_jobs) == 3
    assert raw_jobs[0].source_name == "greenhouse"
    assert raw_jobs[0].external_id == "7930504003"

    extractor = SkillExtractor()
    now = datetime(2026, 12, 3, tzinfo=UTC)
    normalized = normalize_job(raw_jobs[0], now=now, skill_extractor=extractor)
    assert normalized is not None
    assert "<p>" not in normalized.description_text
    assert "&lt;" not in normalized.description_text
    assert normalized.apply_url.startswith("https://")


def test_lever_fixture_parses_and_normalizes() -> None:
    payload = json.loads((FIXTURES / "lever_sample.json").read_text(encoding="utf-8"))
    company = CompanyConfig(name="Cloudinary", slug="lever:cloudinary", board_token="cloudinary")
    raw_jobs = parse_lever_payload(payload, company)
    assert len(raw_jobs) == 3
    assert raw_jobs[0].source_name == "lever"
    assert raw_jobs[0].employment_type == "Full-time"

    extractor = SkillExtractor()
    now = datetime(2026, 12, 3, tzinfo=UTC)
    normalized = normalize_job(raw_jobs[0], now=now, skill_extractor=extractor)
    assert normalized is not None
    assert normalized.employment_type == "full-time"
    assert normalized.location == "London"
