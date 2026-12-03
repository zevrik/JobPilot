"""Abstract source interface and shared resilient HTTP fetch helper."""

from abc import ABC, abstractmethod
from typing import Any

import httpx
from tenacity import retry, retry_if_exception, stop_after_attempt, wait_exponential

from pipeline.models import CompanyConfig, RawJob


class RetryableHttpError(Exception):
    """Raised on HTTP 429 or 5xx responses to trigger tenacity backoff."""

    def __init__(self, status_code: int, url: str) -> None:
        super().__init__(f"HTTP {status_code} from {url}")
        self.status_code = status_code
        self.url = url


def _is_retryable(exc: BaseException) -> bool:
    return isinstance(exc, (RetryableHttpError, httpx.TimeoutException, httpx.TransportError))


@retry(
    retry=retry_if_exception(_is_retryable),
    stop=stop_after_attempt(3),
    wait=wait_exponential(multiplier=1, min=1, max=8),
    reraise=True,
)
async def fetch_json(client: httpx.AsyncClient, url: str) -> Any:
    """GET a JSON endpoint with 3 attempts and exponential backoff on 429/5xx."""
    response = await client.get(url)
    if response.status_code == 429 or response.status_code >= 500:
        raise RetryableHttpError(response.status_code, url)
    response.raise_for_status()
    return response.json()


class Source(ABC):
    """Base contract for public job-board API connectors."""

    name: str

    @abstractmethod
    async def fetch(self, company: CompanyConfig, client: httpx.AsyncClient) -> list[RawJob]:
        """Fetch raw job postings for a single company board."""
