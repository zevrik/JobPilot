"""Pipeline configuration and immutable threshold constants."""

from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

STALE_DAYS = 60
VAGUE_MIN_CHARS = 300
NEAR_DUP_RATIO = 92
CLOSE_AFTER_MISSED_RUNS = 3
REPOST_WINDOW_DAYS = 90
HTTP_TIMEOUT_S = 15
MAX_CONCURRENCY = 5
USER_AGENT = "JobPilotBot/0.1 (+https://github.com/zevrik/JobPilot)"

PIPELINE_ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = PIPELINE_ROOT.parent


def resolve_skills_path() -> Path:
    """Resolve shared/skills.json in both local monorepo and Docker container."""
    local_candidate = REPO_ROOT / "shared" / "skills.json"
    if local_candidate.exists():
        return local_candidate
    container_candidate = PIPELINE_ROOT / "shared" / "skills.json"
    return container_candidate


def resolve_companies_path() -> Path:
    """Resolve pipeline/companies.json."""
    return PIPELINE_ROOT / "companies.json"


class Settings(BaseSettings):
    """Runtime settings loaded from environment or pipeline/.env."""

    model_config = SettingsConfigDict(
        env_file=PIPELINE_ROOT / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    database_url: str | None = Field(default=None, alias="DATABASE_URL")
    http_timeout_s: int = HTTP_TIMEOUT_S
    max_concurrency: int = MAX_CONCURRENCY
    user_agent: str = USER_AGENT
