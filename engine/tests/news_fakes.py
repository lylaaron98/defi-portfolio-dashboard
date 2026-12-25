"""Made-up news and a made-up alert channel. Everything here is SYNTHETIC."""

from collections.abc import Mapping, Sequence
from datetime import UTC, datetime, timedelta
from typing import ClassVar, Self

from trade_engine.alerts import AlertChannel
from trade_engine.news import Kind, NewsError, NewsItem, NewsSource
from trade_engine.news_store import Seen
from trade_engine.originals import Original

START = datetime(2028, 1, 4, 19, 0, tzinfo=UTC)


def item(id_: str, minutes: float = 0, kind: Kind = Kind.RATES) -> NewsItem:
    return NewsItem(
        source="made-up",
        id=id_,
        kind=kind,
        title=f"SYNTHETIC {id_}",
        summary="Nothing real.",
        link=f"https://example.com/{id_}",
        published_at=START + timedelta(minutes=minutes),
    )


def seen(id_: str, late: float = 1, before: float | None = 0) -> Seen:
    """Published at START, seen `late` minutes after, last checked `before` minutes after."""
    return Seen(
        item=item(id_),
        seen_at=START + timedelta(minutes=late),
        checked_before=None if before is None else START + timedelta(minutes=before),
    )


class Clock:
    def __init__(self) -> None:
        self.now = START

    def __call__(self) -> datetime:
        return self.now

    def later(self, minutes: float) -> None:
        self.now += timedelta(minutes=minutes)


class FakeNews(NewsSource):
    """Shows whatever `items` holds. `broken` makes the page unreadable."""

    name: ClassVar[str] = "made-up"
    publisher: ClassVar[str] = "Made-up News"

    items: ClassVar[list[NewsItem]] = []

    def __init__(self, clock: Clock) -> None:
        self.clock = clock
        self.broken = False
        FakeNews.items = []

    @classmethod
    def from_settings(cls, env: Mapping[str, str]) -> Self:
        return cls(Clock())

    def feeds(self) -> Sequence[str]:
        return ("all",)

    def seconds_between(self, feed: str, now: datetime) -> float:
        return 0.01

    def fetch(self, feed: str) -> Original:
        ids = ",".join(each.id for each in self.items)
        body = b"broken" if self.broken else ids.encode()
        return Original(source=self.name, request=feed, received_at=self.clock(), body=body)

    @staticmethod
    def read(original: Original) -> Sequence[NewsItem]:
        if original.body == b"broken":
            raise NewsError("That isn't news.")
        return list(FakeNews.items)


class FakeChannel(AlertChannel):
    name: ClassVar[str] = "made-up"

    def __init__(self) -> None:
        self.sent: list[str] = []
        self.problem: Exception | None = None

    @classmethod
    def from_settings(cls, env: Mapping[str, str]) -> Self | None:
        return cls()

    @classmethod
    def check(cls, env: Mapping[str, str]) -> str:
        return "Sent."

    def send(self, text: str) -> None:
        if self.problem:
            raise self.problem
        self.sent.append(text)
