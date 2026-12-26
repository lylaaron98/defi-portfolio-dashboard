"""Keeps news in the main database, with when each piece came out and when the engine saw it.

A database that charges for time awake can sleep between pieces of news. So this is only asked when
something new arrives, never on each check.
"""

from collections.abc import Collection, Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta

import psycopg

from trade_engine.news import Kind, NewsItem

# A delay only says how fast a source is if the engine was checking steadily at the time.
_STEADY = timedelta(minutes=11)


def is_steady(seen_at: datetime, checked_before: datetime | None) -> bool:
    return checked_before is not None and seen_at - checked_before <= _STEADY


@dataclass(frozen=True, slots=True, kw_only=True)
class Seen:
    """A piece of news as stored. No trading rule may use it before `seen_at`."""

    item: NewsItem
    seen_at: datetime
    checked_before: datetime | None
    """The check just before, which didn't have it. None if there wasn't one since starting."""

    @property
    def steady(self) -> bool:
        return is_steady(self.seen_at, self.checked_before)


@dataclass(frozen=True, slots=True)
class Speed:
    source: str
    items: int
    median_seconds: float
    slowest_seconds: float


_COLUMNS = "source, id, kind, title, summary, link, published_at, seen_at, checked_before"


def known(connection: psycopg.Connection, source: str) -> tuple[set[str], set[str]]:
    """The ids stored from a source, and the feeds they came from."""
    rows = connection.execute(
        "SELECT id, feed FROM engine.news_item WHERE source = %s", (source,)
    ).fetchall()
    return {row[0] for row in rows}, {row[1] for row in rows}


def save(
    connection: psycopg.Connection, feed: str, found: Sequence[Seen], alert: Collection[str]
) -> list[Seen]:
    """Store news, and give back what wasn't there before. `alert` holds the ids to tell about.

    The first copy stays as it was, so a later change can't look as if it was known earlier.
    """
    fresh = []
    with connection.transaction():
        for seen in found:
            item = seen.item
            row = connection.execute(
                f"INSERT INTO engine.news_item (feed, alert, {_COLUMNS})"  # noqa: S608
                " VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)"
                " ON CONFLICT DO NOTHING RETURNING id",
                (
                    feed,
                    "waiting" if item.id in alert else None,
                    item.source,
                    item.id,
                    item.kind,
                    item.title,
                    item.summary,
                    item.link,
                    item.published_at,
                    seen.seen_at,
                    seen.checked_before,
                ),
            ).fetchone()
            if row:
                fresh.append(seen)
    return fresh


def waiting(connection: psycopg.Connection, since: datetime) -> list[Seen]:
    """News whose alert never went, oldest first."""
    rows = connection.execute(
        f"SELECT {_COLUMNS} FROM engine.news_item"  # noqa: S608
        " WHERE alert = 'waiting' AND seen_at >= %s ORDER BY seen_at, id",
        (since,),
    )
    return [_seen(row) for row in rows]


def mark_sent(connection: psycopg.Connection, item: NewsItem) -> None:
    connection.execute(
        "UPDATE engine.news_item SET alert = 'sent' WHERE source = %s AND id = %s",
        (item.source, item.id),
    )


def latest(connection: psycopg.Connection, limit: int) -> list[Seen]:
    rows = connection.execute(
        f"SELECT {_COLUMNS} FROM engine.news_item"  # noqa: S608
        " ORDER BY published_at DESC, source, id LIMIT %s",
        (limit,),
    )
    return [_seen(row) for row in rows]


def speeds(connection: psycopg.Connection) -> list[Speed]:
    """How long after publishing each source's news arrived, while the engine was checking."""
    rows = connection.execute(
        "SELECT source, count(*),"
        " percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM seen_at - published_at)),"
        " max(extract(epoch FROM seen_at - published_at))"
        " FROM engine.news_item WHERE seen_at - checked_before <= %s"
        " GROUP BY source ORDER BY source",
        (_STEADY,),
    )
    return [Speed(name, count, float(half), float(most)) for name, count, half, most in rows]


def _seen(row: tuple[str, str, str, str, str, str, datetime, datetime, datetime | None]) -> Seen:
    source, id_, kind, title, summary, link, published_at, seen_at, checked_before = row
    item = NewsItem(
        source=source,
        id=id_,
        kind=Kind(kind),
        title=title,
        summary=summary,
        link=link,
        published_at=published_at,
    )
    return Seen(item=item, seen_at=seen_at, checked_before=checked_before)
