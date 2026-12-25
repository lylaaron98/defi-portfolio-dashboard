"""The US Bureau of Labor Statistics' own feeds: inflation and jobs.

Its feeds are stamped when a release is prepared, often about 40 minutes before it's public. So the
official release time is used instead when it's later.
"""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime, time, timedelta
from typing import ClassVar, Self

from trade_engine.adapters.public_web import PublicWeb, contact, read_feed
from trade_engine.news import NEW_YORK, Event, Kind, NewsError, NewsItem, NewsSource
from trade_engine.originals import Original

_BASE = "https://www.bls.gov/feed/"
_TIMETABLE = "https://www.bls.gov/schedule/news_release/bls.ics"


@dataclass(frozen=True, slots=True)
class _Release:
    kind: Kind
    title: str
    """What the timetable calls it."""
    at: time


_RELEASES = {
    "cpi": _Release(Kind.INFLATION, "Consumer Price Index", time(8, 30)),
    "ppi": _Release(Kind.INFLATION, "Producer Price Index", time(8, 30)),
    "empsit": _Release(Kind.JOBS, "Employment Situation", time(8, 30)),
    "jolts": _Release(Kind.JOBS, "Job Openings and Labor Turnover Survey", time(10, 0)),
}


class LaborStatistics(NewsSource):
    name: ClassVar[str] = "labor-statistics"
    publisher: ClassVar[str] = "Bureau of Labor Statistics"

    def __init__(self, web: PublicWeb) -> None:
        self._web = web

    @classmethod
    def from_settings(cls, env: Mapping[str, str]) -> Self:
        return cls(PublicWeb(cls.name, cls.publisher, contact(env, cls.publisher)))

    def feeds(self) -> Sequence[str]:
        return tuple(_RELEASES)

    def seconds_between(self, feed: str, now: datetime) -> float:
        """It blocks programs that ask too often, so it's only asked quickly when one is due."""
        there = now.astimezone(NEW_YORK)
        due = datetime.combine(there.date(), _RELEASES[feed].at, NEW_YORK)
        if there.weekday() < 5 and timedelta(minutes=-1) <= there - due < timedelta(minutes=10):
            return 10
        # Never sleep through the moment one is due.
        until = (due - timedelta(seconds=60) - there).total_seconds()
        return min(300, until) if until > 0 else 300

    def fetch(self, feed: str) -> Original:
        return self._web.get(f"{_BASE}{feed}.rss")

    @staticmethod
    def read(original: Original) -> Sequence[NewsItem]:
        release = _RELEASES[original.request.removeprefix(_BASE).removesuffix(".rss")]
        items = []
        for entry in read_feed(original.body):
            stamped = entry.published_at.astimezone(NEW_YORK)
            official = datetime.combine(stamped.date(), release.at, NEW_YORK)
            items.append(
                NewsItem(
                    source=LaborStatistics.name,
                    id=entry.id,
                    kind=release.kind,
                    title=entry.title,
                    summary=entry.summary,
                    link=entry.link,
                    published_at=max(stamped, official),
                )
            )
        return items

    def events(self) -> Sequence[Event]:
        return read_timetable(self._web.get(_TIMETABLE).body)


def read_timetable(body: bytes) -> list[Event]:
    """The releases above, from a calendar file."""
    text = body.decode("utf-8", errors="replace").replace("\r\n", "\n")
    # A long line carries on after a line break and a space.
    lines = text.replace("\n ", "").replace("\n\t", "").split("\n")
    if lines[0].strip() != "BEGIN:VCALENDAR":
        raise NewsError("The Bureau of Labor Statistics' timetable can't be read.")
    kinds = {release.title: release.kind for release in _RELEASES.values()}
    events = []
    event: dict[str, str] = {}
    for line in lines:
        name, _, value = line.strip().partition(":")
        if name == "BEGIN":
            event = {}
        elif (name, value) == ("END", "VEVENT"):
            title = event.get("SUMMARY", "")
            if title in kinds:
                try:
                    at = datetime.strptime(event["DTSTART"], "%Y%m%dT%H%M%S")  # noqa: DTZ007
                except (KeyError, ValueError):
                    raise NewsError("The timetable has a release with no time.") from None
                at = at.replace(tzinfo=NEW_YORK)
                events.append(
                    Event(id=f"{title}-{at:%Y-%m-%d}", title=title, kind=kinds[title], at=at)
                )
        else:
            event[name.partition(";")[0]] = value
    return events
