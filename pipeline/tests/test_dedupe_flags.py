"""Exact/near dedupe (batch and cross-run) and every flag rule at its boundary."""

from datetime import timedelta

import pytest

from pipeline.config import NEAR_DUP_RATIO, STALE_DAYS, VAGUE_MIN_CHARS
from pipeline.dedupe import ExistingCanonical, dedupe_jobs
from pipeline.flags import (
    FLAG_WEIGHTS,
    build_repost_index,
    check_repost,
    check_stale,
    check_vague,
    compute_quality_score,
    flag_jobs,
)
from pipeline.normalize import compute_content_hash
from tests.helpers import NOW, make_job


def _canonical(
    job_id: int,
    title: str,
    *,
    ext: str = "db-1",
    location: str | None = "Remote",
    days_ago: int = 5,
) -> ExistingCanonical:
    return ExistingCanonical(
        id=job_id,
        source_name="greenhouse",
        external_id=ext,
        company_name="Acme",
        location=location,
        title=title,
        content_hash=compute_content_hash("Acme", title, location),
        first_seen_at=NOW - timedelta(days=days_ago),
    )


class TestDedupe:
    def test_empty_batch(self) -> None:
        res = dedupe_jobs([])
        assert (res.exact_duplicates, res.near_duplicates, res.unique_count) == (0, 0, 0)

    def test_exact_duplicate_of_earlier_db_row(self) -> None:
        job = make_job(external_id="new-1", title="Data Engineer")
        res = dedupe_jobs([job], [_canonical(7, "Data Engineer")])
        assert res.exact_duplicates == 1
        assert job.status == "duplicate"
        assert job.canonical_job_id == 7

    def test_same_posting_seen_again_is_not_its_own_duplicate(self) -> None:
        job = make_job(external_id="db-1", title="Data Engineer")
        res = dedupe_jobs([job], [_canonical(7, "Data Engineer", ext="db-1")])
        assert res.unique_count == 1
        assert job.status == "active"
        assert job.canonical_job_id is None

    def test_db_row_first_seen_later_does_not_win(self) -> None:
        job = make_job(
            external_id="new-1", title="Data Engineer", first_seen_at=NOW - timedelta(days=9)
        )
        res = dedupe_jobs([job], [_canonical(7, "Data Engineer", days_ago=1)])
        assert res.unique_count == 1
        assert job.status == "active"

    def test_near_duplicate_of_db_row_same_company_and_location(self) -> None:
        job = make_job(external_id="new-1", title="Senior Data Engineer")
        res = dedupe_jobs([job], [_canonical(8, "Data Engineer, Senior")])
        assert res.near_duplicates == 1
        assert job.canonical_job_id == 8

    def test_near_match_in_other_location_is_unique(self) -> None:
        job = make_job(external_id="new-1", title="Senior Data Engineer", location="Berlin")
        res = dedupe_jobs([job], [_canonical(8, "Data Engineer, Senior", location="Remote")])
        assert res.unique_count == 1

    def test_titles_below_ratio_are_not_near_duplicates(self) -> None:
        a = make_job(
            external_id="a", title="Backend Engineer", first_seen_at=NOW - timedelta(days=1)
        )
        b = make_job(external_id="b", title="Frontend Engineer")
        res = dedupe_jobs([a, b])
        assert res.unique_count == 2
        assert b.status == "active"

    def test_ratio_threshold_is_inclusive(self) -> None:
        a = make_job(
            external_id="a", title="Platform Engineer", first_seen_at=NOW - timedelta(days=1)
        )
        b = make_job(external_id="b", title="Platform Engineers")
        # token_set_ratio("platform engineer", "platform engineers") is about 97.1
        assert dedupe_jobs([a, b], near_dup_ratio=97).near_duplicates == 1
        a.status = b.status = "active"
        assert dedupe_jobs([a, b], near_dup_ratio=98).near_duplicates == 0

    def test_default_threshold_is_92(self) -> None:
        assert NEAR_DUP_RATIO == 92

    def test_batch_order_independent_earliest_wins(self) -> None:
        late = make_job(external_id="late", title="ML Engineer", first_seen_at=NOW)
        early = make_job(
            external_id="early", title="ML Engineer", first_seen_at=NOW - timedelta(days=3)
        )
        dedupe_jobs([late, early])
        assert early.status == "active"
        assert late.canonical_key == ("greenhouse", "early")


class TestStaleRule:
    def test_threshold_constant(self) -> None:
        assert STALE_DAYS == 60

    @pytest.mark.parametrize(("days", "flagged"), [(59, False), (60, False), (61, True)])
    def test_boundary(self, days: int, flagged: bool) -> None:
        assert (check_stale(NOW - timedelta(days=days), NOW, NOW) is not None) is flagged

    def test_reason_states_age_and_threshold(self) -> None:
        assert check_stale(NOW - timedelta(days=61), NOW, NOW) == (
            "Posting is 61 days old (threshold: 60 days)"
        )

    def test_falls_back_to_first_seen_when_no_posted_at(self) -> None:
        assert check_stale(None, NOW - timedelta(days=61), NOW) is not None
        assert check_stale(None, NOW - timedelta(days=59), NOW) is None

    def test_naive_datetimes_treated_as_utc(self) -> None:
        naive_now = NOW.replace(tzinfo=None)
        assert check_stale(naive_now - timedelta(days=61), naive_now, naive_now) is not None


class TestVagueRule:
    def test_threshold_constant(self) -> None:
        assert VAGUE_MIN_CHARS == 300

    @pytest.mark.parametrize(("length", "flagged"), [(299, True), (300, False), (301, False)])
    def test_boundary(self, length: int, flagged: bool) -> None:
        assert (check_vague("x" * length) is not None) is flagged

    def test_surrounding_whitespace_not_counted(self) -> None:
        assert (
            check_vague("   " + "x" * 299 + "   ")
            == "Description is 299 chars (minimum: 300 chars)"
        )


class TestRepostRule:
    def test_needs_two_distinct_postings(self) -> None:
        assert check_repost("h", {"h": {"e1"}}) is None
        assert check_repost("h", {"h": {"e1", "e2"}}) is not None
        assert check_repost("missing", {}) is None

    def test_index_merges_db_window_and_batch(self) -> None:
        job = make_job(external_id="batch-1")
        index = build_repost_index([job], {job.content_hash: {"db-9"}})
        assert index[job.content_hash] == {"db-9", "batch-1"}
        flag_jobs([job], NOW, {job.content_hash: {"db-9"}})
        assert [f.flag_type for f in job.flags] == ["repost"]
        assert job.quality_score == 100 - FLAG_WEIGHTS["repost"]

    def test_existing_index_is_not_mutated(self) -> None:
        existing = {"h": {"e1"}}
        build_repost_index([], existing)
        assert existing == {"h": {"e1"}}


class TestQualityScore:
    @pytest.mark.parametrize(
        ("flags", "score"),
        [
            (set(), 100),
            ({"stale"}, 70),
            ({"vague"}, 75),
            ({"missing_location"}, 90),
            ({"repost"}, 85),
            ({"stale", "vague", "missing_location", "repost"}, 20),
            ({"unknown"}, 100),
        ],
    )
    def test_weights(self, flags: set[str], score: int) -> None:
        assert compute_quality_score(flags) == score

    def test_never_negative(self, monkeypatch: pytest.MonkeyPatch) -> None:
        monkeypatch.setitem(FLAG_WEIGHTS, "stale", 500)
        assert compute_quality_score({"stale"}) == 0


def test_clean_job_has_no_flags_and_stays_active() -> None:
    job = make_job(posted_at=NOW - timedelta(days=3))
    counts = flag_jobs([job], NOW)
    assert counts == {"stale": 0, "vague": 0, "missing_location": 0, "repost": 0}
    assert job.flags == [] and job.quality_score == 100 and job.status == "active"


def test_flagging_clears_previous_flags() -> None:
    job = make_job(description_text="short")
    flag_jobs([job], NOW)
    assert [f.flag_type for f in job.flags] == ["vague"]
    job.description_text = "x" * 400
    flag_jobs([job], NOW)
    assert job.flags == [] and job.quality_score == 100


def test_stale_duplicate_keeps_duplicate_status() -> None:
    job = make_job(posted_at=NOW - timedelta(days=90))
    job.status = "duplicate"
    flag_jobs([job], NOW)
    assert job.status == "duplicate"
    assert [f.flag_type for f in job.flags] == ["stale"]
