"""Word-boundary skill extraction against shared/skills.json."""

import json
import re
from pathlib import Path

from pydantic import BaseModel

from pipeline.config import resolve_skills_path


class SkillEntry(BaseModel):
    """Canonical skill definition with optional aliases."""

    name: str
    aliases: list[str] = []


class SkillExtractor:
    """Extracts canonical skill names from job titles and descriptions."""

    def __init__(self, skills_path: Path | None = None) -> None:
        path = skills_path or resolve_skills_path()
        raw_items = json.loads(path.read_text(encoding="utf-8"))
        entries = [SkillEntry.model_validate(item) for item in raw_items]

        self._order: list[str] = [entry.name for entry in entries]
        self._ci_lookup: dict[str, str] = {}
        self._cs_lookup: dict[str, str] = {}

        for entry in entries:
            if entry.name == "Go":
                # Require exact case for "Go" to avoid matching the English verb "go".
                self._cs_lookup[entry.name] = entry.name
            else:
                self._ci_lookup[entry.name.lower()] = entry.name

            for alias in entry.aliases:
                cleaned = alias.strip()
                if cleaned:
                    self._ci_lookup[cleaned.lower()] = entry.name

        ci_terms = sorted(self._ci_lookup.keys(), key=len, reverse=True)
        cs_terms = sorted(self._cs_lookup.keys(), key=len, reverse=True)

        self._ci_pattern: re.Pattern[str] | None = (
            re.compile(
                r"(?<![A-Za-z0-9_])(?:"
                + "|".join(re.escape(t) for t in ci_terms)
                + r")(?![A-Za-z0-9_])",
                re.IGNORECASE,
            )
            if ci_terms
            else None
        )
        self._cs_pattern: re.Pattern[str] | None = (
            re.compile(
                r"(?<![A-Za-z0-9_])(?:"
                + "|".join(re.escape(t) for t in cs_terms)
                + r")(?![A-Za-z0-9_])"
            )
            if cs_terms
            else None
        )

    def extract(self, text: str) -> list[str]:
        """Return deduplicated canonical skills matched in text."""
        if not text:
            return []
        matched: set[str] = set()
        if self._ci_pattern is not None:
            for match in self._ci_pattern.finditer(text):
                canonical = self._ci_lookup.get(match.group(0).lower())
                if canonical is not None:
                    matched.add(canonical)
        if self._cs_pattern is not None:
            for match in self._cs_pattern.finditer(text):
                canonical = self._cs_lookup.get(match.group(0))
                if canonical is not None:
                    matched.add(canonical)
        return [name for name in self._order if name in matched]
