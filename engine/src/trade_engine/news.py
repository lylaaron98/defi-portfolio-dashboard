"""What a piece of official news is, and the one interface every news source follows.

News comes straight from the publisher, so nobody else decides what it says or when it arrives. Each
source has a folder in `adapters`, and nothing outside it knows which source is in use.
"""

import html
import re
from abc import ABC, abstractmethod
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from enum import StrEnum
from typing import ClassVar, Self
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo

from trade_engine.originals import Original

NEW_YORK = ZoneInfo("America/New_York")
_LONGEST = 600


class NewsError(Exception):
    """A source sent something that can't be read as news."""


class Kind(StrEnum):
    """What news is about. The owner chooses alerts by these."""

    RATES = "rates"
    SPEECHES = "speeches"
    INFLATION = "inflation"
    JOBS = "jobs"
    FILINGS = "filings"


TOPICS: Mapping[Kind, str] = {
    Kind.RATES: "Fed",
    Kind.SPEECHES: "Fed",
    Kind.INFLATION: "Economy",
    Kind.JOBS: "Economy",
    Kind.FILINGS: "Filings",
}


@dataclass(frozen=True, slots=True, kw_only=True)
class NewsItem:
    source: str
    id: str
    """The publisher's own name for it, which never changes."""
    kind: Kind
    title: str
    summary: str
    link: str
    published_at: datetime

    def __post_init__(self) -> None:
        title, at = checked(self.id, self.title, self.link, self.published_at)
        summary = _tidy(self.summary)
        object.__setattr__(self, "title", title)
        object.__setattr__(self, "summary", "" if summary == title else summary)
        object.__setattr__(self, "published_at", at)


@dataclass(frozen=True, slots=True, kw_only=True)
class Event:
    """Something due at a known time."""

    id: str
    title: str
    kind: Kind
    at: datetime


class NewsSource(ABC):
    name: ClassVar[str]
    """Stored with every item, so it can't change once one exists."""
    publisher: ClassVar[str]
    """The name to show."""

    warning: str | None = None
    """Something the owner should fix that doesn't stop the rest."""

    @classmethod
    @abstractmethod
    def from_settings(cls, env: Mapping[str, str]) -> Self:
        """Get ready to ask. Raises SettingsError if a setting it needs isn't there."""

    @abstractmethod
    def feeds(self) -> Sequence[str]:
        """The separate lists it checks. Raises SourceError if it has to ask and can't."""

    @abstractmethod
    def seconds_between(self, feed: str, now: datetime) -> float:
        """How long to leave between two checks of a feed. Shorter when news is due."""

    @abstractmethod
    def fetch(self, feed: str) -> Original:
        """The feed as it is now. Raises SourceError."""

    @staticmethod
    @abstractmethod
    def read(original: Original) -> Sequence[NewsItem]:
        """Turn one response into news, using nothing but the response. Raises NewsError."""

    def events(self) -> Sequence[Event]:
        """What's due, from the publisher's own timetable. Raises SourceError or NewsError."""
        return ()


def checked(id_: str, title: str, link: str, published_at: datetime) -> tuple[str, datetime]:
    """The title as plain text and the time in UTC. Raises NewsError if any part isn't usable."""
    title = _tidy(title)
    if not (id_ and title):
        raise NewsError("A piece of news has no name or title.")
    if urlsplit(link).scheme != "https":
        raise NewsError("A piece of news has an unsafe link.")
    if published_at.utcoffset() is None:
        raise NewsError("A piece of news has no time zone.")
    return title, published_at.astimezone(UTC)


def _tidy(text: str) -> str:
    """One line of plain text. Feeds can hold web code, line breaks and odd control characters."""
    # Some publishers encode their punctuation twice, so it's undone once more here.
    plain = re.sub(r"<[^>]*>", " ", html.unescape(text))
    plain = " ".join("".join(c if c.isprintable() else " " for c in plain).split())
    return plain if len(plain) <= _LONGEST else plain[: _LONGEST - 1].rstrip() + "…"
