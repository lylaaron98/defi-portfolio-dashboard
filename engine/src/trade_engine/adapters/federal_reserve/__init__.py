"""The US central bank's own feeds: interest rates, and what its officials say.

Rate decisions carry their official time, 14:00 in New York, so the delay it measures is real. The
bank doesn't say how soon its feeds change after that.
"""

from collections.abc import Mapping, Sequence
from datetime import date, datetime, time
from typing import ClassVar, Self

from trade_engine.adapters.public_web import PublicWeb, read_feed
from trade_engine.news import NEW_YORK, Event, Kind, NewsItem, NewsSource
from trade_engine.originals import Original

_BASE = "https://www.federalreserve.gov/feeds/"
_KINDS = {"press_monetary": Kind.RATES, "speeches_and_testimony": Kind.SPEECHES}

# From the schedule the bank announced on 12 November 2026, which it calls tentative:
# https://www.federalreserve.gov/newsevents/pressreleases/monetary20261112a.htm
# The meeting of 26 and 27 October 2027 is left out, because it won't end with a decision.
_DECISIONS = (
    date(2027, 1, 27),
    date(2027, 3, 17),
    date(2027, 4, 28),
    date(2027, 6, 9),
    date(2027, 7, 28),
    date(2027, 9, 15),
    date(2027, 11, 17),
    date(2028, 1, 26),
)


class FederalReserve(NewsSource):
    name: ClassVar[str] = "federal-reserve"
    publisher: ClassVar[str] = "Federal Reserve"

    def __init__(self, web: PublicWeb) -> None:
        self._web = web

    @classmethod
    def from_settings(cls, env: Mapping[str, str]) -> Self:
        return cls(PublicWeb(cls.name, cls.publisher))

    def feeds(self) -> Sequence[str]:
        return tuple(_KINDS)

    def seconds_between(self, feed: str, now: datetime) -> float:
        there = now.astimezone(NEW_YORK)
        if there.weekday() > 4 or not 7 <= there.hour < 19:
            return 300
        if _KINDS[feed] is Kind.RATES and time(13, 59) <= there.time() < time(14, 10):
            return 5
        return 30

    def fetch(self, feed: str) -> Original:
        return self._web.get(f"{_BASE}{feed}.xml")

    @staticmethod
    def read(original: Original) -> Sequence[NewsItem]:
        feed = original.request.removeprefix(_BASE).removesuffix(".xml")
        return [
            NewsItem(
                source=FederalReserve.name,
                id=entry.id,
                kind=_KINDS[feed],
                title=entry.title,
                # The rate feed only repeats the title here.
                summary="" if entry.summary == entry.title else entry.summary,
                link=entry.link,
                published_at=entry.published_at,
            )
            for entry in read_feed(original.body)
        ]

    def events(self) -> Sequence[Event]:
        return [
            Event(
                id=f"decision-{day}",
                title="Interest rate decision",
                kind=Kind.RATES,
                at=datetime.combine(day, time(14), NEW_YORK),
            )
            for day in _DECISIONS
        ]
