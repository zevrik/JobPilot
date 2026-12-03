"""Normalization: HTML stripping, remote detection, seniority, employment type, salary parsing."""

import pytest

from pipeline.models import CompanyConfig, RawJob
from pipeline.normalize import (
    compute_content_hash,
    detect_remote,
    infer_seniority,
    normalize_employment_type,
    normalize_for_hash,
    normalize_job,
    strip_html,
)
from pipeline.skills import SkillExtractor
from pipeline.sources.lever import parse_lever_payload
from tests.helpers import NOW


class TestStripHtml:
    def test_block_tags_become_spaces_not_glued_words(self) -> None:
        assert strip_html("<p>Build</p><p>APIs</p><ul><li>Go</li><li>SQL</li></ul>") == (
            "Build APIs Go SQL"
        )

    def test_br_and_inline_tags(self) -> None:
        assert strip_html("Line one<br>Line <b>two</b>") == "Line one Line two"

    def test_double_escaped_html_from_greenhouse(self) -> None:
        assert strip_html("&lt;p&gt;Tom &amp;amp; Jerry&lt;/p&gt;") == "Tom & Jerry"

    def test_script_and_style_content_removed_even_nested(self) -> None:
        raw = "<style>p{color:red}</style><div>Keep<script>var a = '<b>x</b>';</script> me</div>"
        assert strip_html(raw) == "Keep me"

    def test_whitespace_collapsed(self) -> None:
        assert strip_html("  a \n\n\t b  ") == "a b"

    @pytest.mark.parametrize("raw", ["", "<p></p>", "<script>only()</script>"])
    def test_empty_results(self, raw: str) -> None:
        assert strip_html(raw) == ""


class TestDetectRemote:
    @pytest.mark.parametrize(
        ("title", "location", "workplace", "expected"),
        [
            ("Engineer", "Remote - USA", None, True),
            ("Engineer (Work from Home)", "Austin", None, True),
            ("Engineer, WFH", None, None, True),
            ("Engineer", "Berlin", "remote", True),
            ("Engineer", "Berlin", " Remote ", True),
            ("Engineer", "Berlin", "hybrid", False),
            ("Engineer", "New York (not remote)", None, False),
            ("Engineer", "Non-remote, Paris", None, False),
            ("Engineer", None, None, False),
            ("Remotely Sensing Analyst", "Denver", None, False),
        ],
    )
    def test_cases(
        self, title: str, location: str | None, workplace: str | None, expected: bool
    ) -> None:
        assert detect_remote(title, location, workplace) is expected


@pytest.mark.parametrize(
    ("title", "expected"),
    [
        ("Software Engineering Intern", "intern"),
        ("Principal Engineer", "principal"),
        ("Staff Data Scientist", "staff"),
        ("Tech Lead, Payments", "lead"),
        ("Sr. Backend Engineer", "senior"),
        ("Senior Product Designer", "senior"),
        ("Junior Developer", "junior"),
        ("Entry-level Analyst", "junior"),
        ("Backend Engineer", None),
    ],
)
def test_infer_seniority(title: str, expected: str | None) -> None:
    assert infer_seniority(title) == expected


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("Full Time", "full-time"),
        ("FULL-TIME", "full-time"),
        ("Part-time", "part-time"),
        ("Contractor", "contract"),
        ("Temporary", "contract"),
        ("Internship", "internship"),
        ("Seasonal", "seasonal"),
        (None, None),
        ("   ", None),
    ],
)
def test_normalize_employment_type(raw: str | None, expected: str | None) -> None:
    assert normalize_employment_type(raw) == expected


def test_content_hash_ignores_case_and_whitespace() -> None:
    a = compute_content_hash("Acme  Inc", "Backend Engineer", "Remote")
    b = compute_content_hash(" acme inc", "backend   ENGINEER ", "remote ")
    assert a == b
    assert len(a) == 64
    assert a != compute_content_hash("Acme Inc", "Backend Engineer", "Berlin")
    assert normalize_for_hash(None) == ""


def _raw(**overrides: object) -> RawJob:
    base: dict[str, object] = {
        "source_name": "greenhouse",
        "company_name": "  Acme   Corp ",
        "company_slug": "greenhouse:acme",
        "external_id": " 42 ",
        "title": "  Senior   Python Engineer ",
        "location": "  Remote,  US ",
        "employment_type": "Full-time",
        "description_html": "<p>We use Python and PostgreSQL.</p>",
        "apply_url": " https://example.com/42 ",
    }
    base.update(overrides)
    return RawJob.model_validate(base)


def test_normalize_job_cleans_fields_and_extracts_skills() -> None:
    job = normalize_job(_raw(), NOW, SkillExtractor())
    assert job is not None
    assert job.company_name == "Acme Corp"
    assert job.title == "Senior Python Engineer"
    assert job.location == "Remote, US"
    assert job.external_id == "42"
    assert job.apply_url == "https://example.com/42"
    assert job.is_remote is True
    assert job.seniority == "senior"
    assert job.employment_type == "full-time"
    assert job.description_text == "We use Python and PostgreSQL."
    assert {"Python", "PostgreSQL"} <= set(job.skills)
    assert job.first_seen_at == NOW and job.last_seen_at == NOW
    assert job.content_hash == compute_content_hash(
        "Acme Corp", "Senior Python Engineer", "Remote, US"
    )


def test_normalize_job_keeps_existing_first_seen() -> None:
    earlier = NOW.replace(month=11)
    job = normalize_job(_raw(), NOW, SkillExtractor(), first_seen_at=earlier)
    assert job is not None
    assert job.first_seen_at == earlier
    assert job.last_seen_at == NOW


@pytest.mark.parametrize("field", ["title", "company_name", "apply_url", "external_id"])
def test_normalize_job_rejects_blank_required_fields(field: str) -> None:
    assert normalize_job(_raw(**{field: "   "}), NOW, SkillExtractor()) is None


def test_normalize_job_blank_location_becomes_none() -> None:
    job = normalize_job(_raw(location="   "), NOW, SkillExtractor())
    assert job is not None
    assert job.location is None


COMPANY = CompanyConfig(name="Acme", slug="lever:acme", board_token="acme")


def _lever_item(**overrides: object) -> dict[str, object]:
    item: dict[str, object] = {
        "id": "abc",
        "text": "Backend Engineer",
        "hostedUrl": "https://jobs.example.com/abc",
        "categories": {"location": "Berlin", "commitment": "Full-time"},
        "descriptionPlain": "Build things.",
        "createdAt": 1764720000000,
    }
    item.update(overrides)
    return item


class TestLeverSalaryParsing:
    def test_full_range(self) -> None:
        item = _lever_item(salaryRange={"min": 120000, "max": 150000.7, "currency": " usd "})
        job = parse_lever_payload([item], COMPANY)[0]
        assert (job.salary_min, job.salary_max, job.currency) == (120000, 150000, "USD")

    def test_missing_range(self) -> None:
        job = parse_lever_payload([_lever_item()], COMPANY)[0]
        assert (job.salary_min, job.salary_max, job.currency) == (None, None, None)

    def test_non_numeric_values_ignored(self) -> None:
        item = _lever_item(salaryRange={"min": "120k", "max": None, "currency": ""})
        job = parse_lever_payload([item], COMPANY)[0]
        assert (job.salary_min, job.salary_max, job.currency) == (None, None, None)

    def test_partial_range(self) -> None:
        item = _lever_item(salaryRange={"min": 90000, "currency": "EUR"})
        job = parse_lever_payload([item], COMPANY)[0]
        assert (job.salary_min, job.salary_max, job.currency) == (90000, None, "EUR")
