"""Pure HTML stripping and job field normalization."""

import hashlib
import html
import re
from datetime import datetime
from html.parser import HTMLParser

from pipeline.models import NormalizedJob, RawJob
from pipeline.skills import SkillExtractor

_BLOCK_TAGS = frozenset(
    {
        "p",
        "br",
        "div",
        "li",
        "ul",
        "ol",
        "h1",
        "h2",
        "h3",
        "h4",
        "h5",
        "h6",
        "tr",
        "td",
        "th",
        "section",
        "article",
        "blockquote",
    }
)
_SKIP_TAGS = frozenset({"script", "style"})
_REMOTE_RE = re.compile(r"\b(remote|work from home|wfh)\b", re.IGNORECASE)
_NOT_REMOTE_RE = re.compile(r"\b(not remote|non-remote|no remote)\b", re.IGNORECASE)


class _PlainTextHTMLParser(HTMLParser):
    """Minimal stdlib HTML-to-text parser skipping scripts/styles."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self._chunks: list[str] = []
        self._skip_depth = 0

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        lower = tag.lower()
        if lower in _SKIP_TAGS:
            self._skip_depth += 1
        elif lower in _BLOCK_TAGS and self._skip_depth == 0:
            self._chunks.append(" ")

    def handle_endtag(self, tag: str) -> None:
        lower = tag.lower()
        if lower in _SKIP_TAGS and self._skip_depth > 0:
            self._skip_depth -= 1
        elif lower in _BLOCK_TAGS and self._skip_depth == 0:
            self._chunks.append(" ")

    def handle_data(self, data: str) -> None:
        if self._skip_depth == 0 and data:
            self._chunks.append(data)

    def get_text(self) -> str:
        return " ".join("".join(self._chunks).split())


def strip_html(raw_html: str) -> str:
    """Unescape HTML entities and strip markup to collapsed plain text."""
    if not raw_html:
        return ""
    unescaped = html.unescape(raw_html)
    parser = _PlainTextHTMLParser()
    parser.feed(unescaped)
    parser.close()
    return html.unescape(parser.get_text()).strip()


def normalize_for_hash(value: str | None) -> str:
    """Lower-case, trim, and collapse whitespace for deterministic hashing."""
    if not value:
        return ""
    return " ".join(value.strip().lower().split())


def compute_content_hash(company: str, title: str, location: str | None) -> str:
    """Compute SHA-256 hex digest of normalized company|title|location."""
    payload = "|".join(
        [
            normalize_for_hash(company),
            normalize_for_hash(title),
            normalize_for_hash(location),
        ]
    )
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def detect_remote(title: str, location: str | None, workplace_type: str | None = None) -> bool:
    """Detect whether a posting allows remote work from structured or text cues."""
    if workplace_type and workplace_type.strip().lower() == "remote":
        return True
    combined = f"{title} {location or ''}"
    if _NOT_REMOTE_RE.search(combined):
        return False
    return bool(_REMOTE_RE.search(combined))


def infer_seniority(title: str) -> str | None:
    """Infer seniority level from common title keywords when present."""
    lower = title.lower()
    if re.search(r"\b(intern|internship)\b", lower):
        return "intern"
    if re.search(r"\b(principal|distinguished)\b", lower):
        return "principal"
    if re.search(r"\bstaff\b", lower):
        return "staff"
    if re.search(r"\b(lead|tech lead|team lead)\b", lower):
        return "lead"
    if re.search(r"\b(senior|sr\.?)\b", lower):
        return "senior"
    if re.search(r"\b(junior|jr\.?|entry[- ]level|associate)\b", lower):
        return "junior"
    return None


def normalize_employment_type(raw_type: str | None) -> str | None:
    """Normalize employment type strings into consistent labels."""
    if not raw_type or not raw_type.strip():
        return None
    lower = normalize_for_hash(raw_type)
    if "full" in lower:
        return "full-time"
    if "part" in lower:
        return "part-time"
    if "contract" in lower or "temp" in lower:
        return "contract"
    if "intern" in lower:
        return "internship"
    return lower


def normalize_job(
    raw: RawJob,
    now: datetime,
    skill_extractor: SkillExtractor,
    first_seen_at: datetime | None = None,
) -> NormalizedJob | None:
    """Validate and normalize a RawJob into a NormalizedJob, returning None if invalid."""
    title = " ".join(raw.title.split())
    company = " ".join(raw.company_name.split())
    apply_url = raw.apply_url.strip()
    external_id = raw.external_id.strip()

    if not title or not company or not apply_url or not external_id:
        return None

    location = " ".join(raw.location.split()) if raw.location and raw.location.strip() else None
    description_text = strip_html(raw.description_html)
    skills = skill_extractor.extract(f"{title}\n{description_text}")

    return NormalizedJob(
        source_name=raw.source_name,
        company_name=company,
        company_slug=raw.company_slug,
        external_id=external_id,
        title=title,
        location=location,
        is_remote=detect_remote(title, location, raw.workplace_type),
        employment_type=normalize_employment_type(raw.employment_type),
        seniority=infer_seniority(title),
        salary_min=raw.salary_min,
        salary_max=raw.salary_max,
        currency=raw.currency,
        description_text=description_text,
        skills=skills,
        apply_url=apply_url,
        posted_at=raw.posted_at,
        first_seen_at=first_seen_at or now,
        last_seen_at=now,
        content_hash=compute_content_hash(company, title, location),
    )
