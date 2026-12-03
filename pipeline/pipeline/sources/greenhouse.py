"""Greenhouse public Job Board API connector."""

from datetime import datetime
from typing import Any

import httpx

from pipeline.models import CompanyConfig, RawJob
from pipeline.sources.base import Source, fetch_json

GREENHOUSE_URL = "https://boards-api.greenhouse.io/v1/boards/{token}/jobs?content=true"


def _parse_iso_datetime(value: object) -> datetime | None:
    if not isinstance(value, str) or not value.strip():
        return None
    try:
        return datetime.fromisoformat(value.strip())
    except ValueError:
        return None


def parse_greenhouse_payload(payload: dict[str, Any], company: CompanyConfig) -> list[RawJob]:
    """Parse raw Greenhouse board JSON into RawJob models."""
    jobs_data = payload.get("jobs")
    if not isinstance(jobs_data, list):
        return []

    raw_jobs: list[RawJob] = []
    for item in jobs_data:
        if not isinstance(item, dict):
            continue
        job_id = item.get("id")
        title = item.get("title")
        apply_url = item.get("absolute_url")
        if job_id is None or not isinstance(title, str) or not isinstance(apply_url, str):
            continue

        loc_obj = item.get("location")
        location_name = (
            loc_obj.get("name")
            if isinstance(loc_obj, dict) and isinstance(loc_obj.get("name"), str)
            else None
        )
        company_name = item.get("company_name")
        resolved_company = (
            company_name.strip()
            if isinstance(company_name, str) and company_name.strip()
            else company.name
        )
        posted_at = _parse_iso_datetime(item.get("first_published")) or _parse_iso_datetime(
            item.get("updated_at")
        )
        content = item.get("content") if isinstance(item.get("content"), str) else ""

        raw_jobs.append(
            RawJob(
                source_name="greenhouse",
                company_name=resolved_company,
                company_slug=company.slug,
                external_id=str(job_id),
                title=title,
                location=location_name,
                description_html=content,
                apply_url=apply_url,
                posted_at=posted_at,
            )
        )
    return raw_jobs


class GreenhouseSource(Source):
    """Connector for Greenhouse's unauthenticated public job board endpoint."""

    name = "greenhouse"

    async def fetch(self, company: CompanyConfig, client: httpx.AsyncClient) -> list[RawJob]:
        """Fetch all published jobs for a Greenhouse board token."""
        url = GREENHOUSE_URL.format(token=company.board_token)
        payload = await fetch_json(client, url)
        if not isinstance(payload, dict):
            return []
        return parse_greenhouse_payload(payload, company)
