"""Checks every news source over and over, stores what's new and sends alerts.

Each source is checked on its own, so a slow one can't hold up the rest.
"""

import hashlib
import threading
from collections import deque
from collections.abc import Callable, Mapping, Sequence
from contextlib import closing
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from time import monotonic

import psycopg

from trade_engine.alerts import AlertChannel, AlertError, duration, wanted, words
from trade_engine.database import connect, place
from trade_engine.headlines import HeadlineFollower, HeadlineSource, HeadlineStore
from trade_engine.news import Event, NewsError, NewsItem, NewsSource
from trade_engine.news_status import SourceStatus, Status, write_status
from trade_engine.news_store import Seen, known, mark_sent, save, waiting
from trade_engine.originals import OriginalStore, open_news_store
from trade_engine.price_source import SourceError
from trade_engine.settings import SettingsError

# Older news is only background, so a new feed doesn't bring years of it.
_RECENT = timedelta(days=45)
# After a long break, older news is on the page but isn't worth a message.
_WORTH_AN_ALERT = timedelta(hours=24)
_EVENTS_EVERY = 12 * 60 * 60
_LONGEST_PAUSE = 600.0
_WRITE_EVERY = 5.0
_NOTICE_EVERY = 0.25

type Say = Callable[[str], None]
type Clock = Callable[[], datetime]


def _now() -> datetime:
    return datetime.now(UTC)


class Alerts:
    """Sends alerts one at a time, and keeps trying one that didn't go."""

    def __init__(
        self,
        env: Mapping[str, str],
        channel: AlertChannel | None,
        publishers: Mapping[str, str],
        clock: Clock = _now,
    ) -> None:
        self._env = env
        self._channel = channel
        self._publishers = publishers
        self._clock = clock
        self._kinds = wanted(env)
        self._queue: deque[Seen] = deque()
        self._sent: deque[NewsItem] = deque()
        self._more = threading.Event()
        self._failures = 0
        self.state = "on" if channel else "off"

    def wants(self, seen: Seen, first_look: bool) -> bool:
        return (
            self._channel is not None
            and not first_look
            and seen.item.kind in self._kinds
            and seen.seen_at - seen.item.published_at < _WORTH_AN_ALERT
        )

    def add(self, news: Sequence[Seen]) -> None:
        self._queue.extend(news)
        self._more.set()

    def resume(self) -> None:
        """Pick up alerts that were still waiting when the engine last stopped."""
        if self._channel:
            with closing(connect(self._env)) as connection:
                self.add(waiting(connection, self._clock() - _WORTH_AN_ALERT))

    def step(self) -> float:
        """Send the next one, and say how many seconds to wait before another."""
        self._record_sent()
        if self._channel is None or not self._queue:
            return 30 if self._sent else 0
        seen = self._queue[0]
        try:
            self._channel.send(words(seen, self._publishers.get(seen.item.source, "")))
        except AlertError as error:
            self._failures += 1
            self.state = str(error)
            return error.wait or min(_LONGEST_PAUSE, 5.0 * 2**self._failures)
        self._queue.popleft()
        self._sent.append(seen.item)
        self._failures = 0
        self.state = "on"
        self._record_sent()
        return 1.1  # A chat takes about one message a second.

    def run(self, stop: threading.Event) -> None:
        while not stop.is_set():
            self._more.clear()
            pause = self.step()
            if pause:
                stop.wait(pause)
            elif not self._queue:
                self._more.wait(_WRITE_EVERY)

    def _record_sent(self) -> None:
        if not self._sent:
            return
        try:
            with closing(connect(self._env)) as connection:
                connection.autocommit = True
                while self._sent:
                    mark_sent(connection, self._sent[0])
                    self._sent.popleft()
        except psycopg.Error:
            pass  # It has gone. This is tried again, so that a restart doesn't repeat it.


class Follower:
    """Checks one source. Only `status`, `events` and `saved_at` are for other threads to read."""

    def __init__(
        self,
        env: Mapping[str, str],
        source: NewsSource,
        store: OriginalStore,
        alerts: Alerts,
        say: Say,
        clock: Clock = _now,
    ) -> None:
        self.status = SourceStatus(source.name, source.publisher)
        self.events: Sequence[Event] = ()
        self.saved_at: datetime | None = None
        self._env = env
        self._source = source
        self._store = store
        self._alerts = alerts
        self._say = say
        self._clock = clock
        self._checked: dict[str, datetime] = {}
        self._kept: dict[str, bytes] = {}
        self._read: dict[str, bytes] = {}
        self._unsaved: list[tuple[str, bool, list[Seen]]] = []
        with closing(connect(env)) as connection:
            self._ids, self._feeds = known(connection, source.name)

    def check(self, feed: str) -> None:
        """Look once. Raises SourceError, NewsError or a database error, and loses nothing."""
        self._save_unsaved()
        original = self._source.fetch(feed)
        now = original.received_at
        body = hashlib.sha256(original.body).digest()
        # Most checks bring the same page again, which isn't worth keeping twice.
        if body != self._kept.get(feed):
            self._store.save(original)
            self._kept[feed] = body
        if body != self._read.get(feed):
            self._take(feed, self._source.read(original), now)
            self._read[feed] = body
        self._checked[feed] = now
        self.status.checked_at = now.isoformat()
        self._save_unsaved()

    def look_ahead(self) -> None:
        self.events = self._source.events()

    def run(self, stop: threading.Event) -> None:
        feeds: dict[str, float] = {}
        failures: dict[str, int] = {}
        events_at = monotonic()
        events_problem: str | None = None
        while not stop.is_set():
            if not feeds:
                try:
                    feeds = {feed: monotonic() for feed in self._source.feeds()}
                    self.status.problem = self._source.warning
                except (SourceError, NewsError) as error:
                    self.status.problem = str(error)
                    stop.wait(60)
                    continue
            feed = min(feeds, key=lambda name: feeds[name])
            if stop.wait(max(0.0, feeds[feed] - monotonic())):
                return
            pause = self._source.seconds_between(feed, self._clock())
            problem = _attempt(lambda feed=feed: self.check(feed), self._env)  # type: ignore[misc]
            failures[feed] = failures.get(feed, 0) + 1 if problem else 0
            if problem:
                pause = max(pause, min(_LONGEST_PAUSE, 10.0 * 2 ** failures[feed]))
            feeds[feed] = monotonic() + pause
            if monotonic() >= events_at:
                events_problem = _attempt(self.look_ahead, self._env)
                events_at = monotonic() + (_LONGEST_PAUSE if events_problem else _EVENTS_EVERY)
            if problem or not any(failures.values()):
                self.status.problem = problem or events_problem or self._source.warning

    def _take(self, feed: str, items: Sequence[NewsItem], now: datetime) -> None:
        first_look = feed not in self._feeds
        self._feeds.add(feed)
        before = self._checked.get(feed)
        # A page can go up a moment before its official time, or this computer's clock can be slow.
        fresh = [
            Seen(
                item=replace(item, published_at=min(item.published_at, now)),
                seen_at=now,
                checked_before=before,
            )
            for item in items
            if item.id not in self._ids and item.published_at >= now - _RECENT
        ]
        if fresh:
            self._ids.update(seen.item.id for seen in fresh)
            self._unsaved.append((feed, first_look, fresh))

    def _save_unsaved(self) -> None:
        """Store what's been found. If the database is away, it's kept with its real times."""
        while self._unsaved:
            feed, first_look, found = self._unsaved[0]
            alert = {seen.item.id for seen in found if self._alerts.wants(seen, first_look)}
            with closing(connect(self._env)) as connection:
                connection.autocommit = True
                saved = save(connection, feed, found, alert)
            self._unsaved.pop(0)
            self.saved_at = self._clock()
            # Another copy of the engine may have stored it first, and then it sends the alert.
            self._alerts.add([seen for seen in saved if seen.item.id in alert])
            if first_look:
                self._say(f"{self._source.publisher}: {len(saved)} recent, from before now.")
                continue
            for seen in saved:
                late = duration(seen.seen_at - seen.item.published_at)
                self._say(f"{self._source.publisher}: {seen.item.title} (seen {late})")


def _attempt(work: Callable[[], None], env: Mapping[str, str]) -> str | None:
    """Do it, or say what went wrong. A source must never stop for good while the rest run."""
    try:
        work()
    except (SourceError, NewsError, SettingsError) as error:
        return str(error)
    except psycopg.Error:
        # The error itself can hold the database's address, so it isn't passed on.
        return f"Can't save to the {place(env)} database. It will be tried again."
    except OSError as error:
        return f"Can't write to the data folder ({type(error).__name__})."
    except Exception as error:
        return f"An unexpected problem ({type(error).__name__}). It will be tried again."
    return None


def watch(
    env: Mapping[str, str],
    sources: Sequence[type[NewsSource]],
    channel: AlertChannel | None,
    say: Say,
    stop: threading.Event,
    sites: Sequence[HeadlineSource] = (),
) -> None:
    """Run until `stop` is set."""
    alerts = Alerts(env, channel, {source.name: source.publisher for source in sources})
    store = open_news_store(env)
    off, followers = [], []
    for source in sources:
        try:
            ready = source.from_settings(env)
        except SettingsError as error:
            say(f"{source.publisher}: off. {error}")
            off.append(SourceStatus(source.name, source.publisher, problem=str(error)))
        else:
            followers.append(Follower(env, ready, store, alerts, say))
            say(f"{source.publisher}: on.")
    if not followers:
        raise SettingsError("No news source is set up. See docs/news.md.")
    headlines = HeadlineStore(env)
    readers = [HeadlineFollower(site, headlines, say) for site in sites]
    for site in sites:
        say(f"{site.publisher}: on.")
    alerts.resume()
    say(f"Alerts are {alerts.state}. Press Ctrl and C to stop.")
    everyone: list[Follower | HeadlineFollower] = [*followers, *readers]
    for run in (alerts.run, *(each.run for each in everyone)):
        threading.Thread(target=run, args=(stop,), daemon=True).start()
    told: dict[str, str | None] = {}
    while True:
        for each in everyone:
            name, problem = each.status.publisher, each.status.problem
            if problem != told.get(name):
                say(f"{name}: {problem or 'working again.'}")
                told[name] = problem
        if alerts.state != told.get("alerts", alerts.state):
            say(f"Alerts: {alerts.state}")
        told["alerts"] = alerts.state
        write_status(env, _status([each.status for each in everyone] + off, followers, alerts))
        # Something new is written down at once, because an open page is waiting for it.
        written, saved = monotonic(), [follower.saved_at for follower in followers]
        while monotonic() - written < _WRITE_EVERY and saved == [f.saved_at for f in followers]:
            if stop.wait(min(_NOTICE_EVERY, _WRITE_EVERY)):
                return


def _status(
    sources: Sequence[SourceStatus], followers: Sequence[Follower], alerts: Alerts
) -> Status:
    saved = [follower.saved_at for follower in followers if follower.saved_at]
    events = [event for follower in followers for event in follower.events]
    return Status(
        written_at=_now().isoformat(),
        saved_at=max(saved).isoformat() if saved else None,
        sources=sources,
        alerts=alerts.state,
        events=[
            {"id": e.id, "title": e.title, "kind": e.kind, "at": e.at.isoformat()}
            for e in sorted(events, key=lambda event: event.at)
        ],
    )
