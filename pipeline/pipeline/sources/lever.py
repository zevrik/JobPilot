"""Lever public Postings API connector."""

from datetime import UTC, datetime
from typing import Any

import httpx

from pipeline.models import CompanyConfig, RawJob
from pipeline.sources.base import Source, fetch_json

LEVER_URL = "https://api.lever.co/v0/postings/{token}?mode=json"


def _parse_epoch_ms(value: object) -> datetime | None:
    if not isinstance(value, (int, float)):
        return None
    try:
        return datetime.fromtimestamp(value / 1000.0, tz=UTC)
    except (OSError, OverflowError, ValueError):
        return None


def _build_lever_html(item: dict[str, Any]) -> str:
    parts: list[str] = []
    for key in ("opening", "descriptionBody", "description"):
        val = item.get(key)
        if isinstance(val, str) and val.strip():
            parts.append(val)
            if key == "descriptionBody":
                break

    lists = item.get("lists")
    if isinstance(lists, list):
        for section in lists:
            if not isinstance(section, dict):
                continue
            heading = section.get("text")
            content = section.get("content")
            if isinstance(heading, str) and heading.strip():
                parts.append(f"<h3>{heading}</h3>")
            if isinstance(content, str) and content.strip():
                parts.append(content)

    additional = item.get("additional")
    if isinstance(additional, str) and additional.strip():
        parts.append(additional)
    return "\n".join(parts)


def _parse_lever_salary(item: dict[str, Any]) -> tuple[int | None, int | None, str | None]:
    salary = item.get("salaryRange")
    if not isinstance(salary, dict):
        return None, None, None
    s_min = salary.get("min")
    s_max = salary.get("max")
    currency = salary.get("currency")
    min_val = int(s_min) if isinstance(s_min, (int, float)) else None
    max_val = int(s_max) if isinstance(s_max, (int, float)) else None
    curr_val = currency.strip().upper() if isinstance(currency, str) and currency.strip() else None
    return min_val, max_val, curr_val


def parse_lever_payload(payload: list[Any], company: CompanyConfig) -> list[RawJob]:
    """Parse raw Lever postings JSON array into RawJob models."""
    raw_jobs: list[RawJob] = []
    for item in payload:
        if not isinstance(item, dict):
            continue
        job_id = item.get("id")
        title = item.get("text")
        apply_url = item.get("hostedUrl") or item.get("applyUrl")
        if (
            not isinstance(job_id, str)
            or not isinstance(title, str)
            or not isinstance(apply_url, str)
        ):
            continue

        categories = item.get("categories")
        location_name: str | None = None
        commitment: str | None = None
        if isinstance(categories, dict):
            loc = categories.get("location")
            if isinstance(loc, str) and loc.strip():
                location_name = loc.strip()
            elif isinstance(categories.get("allLocations"), list):
                locs = [
                    x.strip()
                    for x in categories["allLocations"]
                    if isinstance(x, str) and x.strip()
                ]
                if locs:
                    location_name = ", ".join(locs)
            comm = categories.get("commitment")
            if isinstance(comm, str) and comm.strip():
                commitment = comm.strip()

        workplace = item.get("workplaceType")
        workplace_type = (
            workplace.strip().lower() if isinstance(workplace, str) and workplace.strip() else None
        )
        salary_min, salary_max, currency = _parse_lever_salary(item)

        raw_jobs.append(
            RawJob(
                source_name="lever",
                company_name=company.name,
                company_slug=company.slug,
                external_id=job_id,
                title=title,
                location=location_name,
                workplace_type=workplace_type,
                employment_type=commitment,
                salary_min=salary_min,
                salary_max=salary_max,
                currency=currency,
                description_html=_build_lever_html(item),
                apply_url=apply_url,
                posted_at=_parse_epoch_ms(item.get("createdAt")),
            )
        )
    return raw_jobs


class LeverSource(Source):
    """Connector for Lever's unauthenticated public postings endpoint."""

    name = "lever"

    async def fetch(self, company: CompanyConfig, client: httpx.AsyncClient) -> list[RawJob]:
        """Fetch all published postings for a Lever company token."""
        url = LEVER_URL.format(token=company.board_token)
        payload = await fetch_json(client, url)
        if not isinstance(payload, list):
            return []
        return parse_lever_payload(payload, company)
