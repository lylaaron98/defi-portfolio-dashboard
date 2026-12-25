"""Sends news to the owner's phone, through whichever channel is set up."""

from abc import ABC, abstractmethod
from collections.abc import Mapping
from datetime import timedelta
from typing import ClassVar, Self

from trade_engine.news import NEW_YORK, Kind
from trade_engine.news_store import Seen
from trade_engine.settings import SettingsError

CHOICE = "NEWS_ALERTS"
_USUAL = frozenset(Kind) - {Kind.SPEECHES}


class AlertError(Exception):
    """An alert didn't go. The message never holds a key."""

    def __init__(self, problem: str, wait: float | None = None) -> None:
        super().__init__(problem)
        self.wait = wait
        """How many seconds the channel asked to be left alone."""


class AlertChannel(ABC):
    name: ClassVar[str]

    @classmethod
    @abstractmethod
    def from_settings(cls, env: Mapping[str, str]) -> Self | None:
        """Ready to send, or None if it isn't set up. Raises SettingsError if it's half set up."""

    @classmethod
    @abstractmethod
    def check(cls, env: Mapping[str, str]) -> str:
        """Send a test message, or say what's left to set up."""

    @abstractmethod
    def send(self, text: str) -> None:
        """Send one plain message. Raises AlertError."""


def wanted(env: Mapping[str, str]) -> frozenset[Kind]:
    names = {name.strip().lower() for name in env.get(CHOICE, "").split(",")} - {""}
    if not names:
        return _USUAL
    if not names <= set(Kind):
        raise SettingsError(f"{CHOICE} in .env can only hold: {', '.join(Kind)}.")
    return frozenset(Kind(name) for name in names)


def words(seen: Seen, publisher: str) -> str:
    """The message. It says how late it is, because an old alert can look like fresh news."""
    item = seen.item
    out = item.published_at.astimezone(NEW_YORK)
    late = duration(seen.seen_at - item.published_at)
    lines = [item.title]
    if item.summary and item.summary != item.title:
        lines.append(item.summary)
    lines.append(f"{publisher}. Out {out:%H:%M} New York time on {out.day} {out:%b}, seen {late}.")
    lines.append(item.link)
    return "\n\n".join(lines)


def duration(gap: timedelta) -> str:
    seconds = round(gap.total_seconds())
    if seconds < 1:
        return "at once"
    if seconds < 120:
        return f"{seconds} second{'' if seconds == 1 else 's'} later"
    minutes = round(seconds / 60)
    if minutes < 120:
        return f"{minutes} minutes later"
    return f"{round(minutes / 60)} hours later"
