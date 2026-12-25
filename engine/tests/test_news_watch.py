"""Collecting news into a real database, and alerting about it. All news here is SYNTHETIC."""

import os
import threading
import time
from collections.abc import Iterator
from contextlib import closing
from datetime import timedelta
from pathlib import Path

import psycopg
import pytest
from alembic import command
from alembic.config import Config
from news_fakes import START, Clock, FakeChannel, FakeNews, item, seen

from trade_engine import news_watch
from trade_engine.alerts import AlertError
from trade_engine.database import connect
from trade_engine.news import Kind, NewsError, NewsItem
from trade_engine.news_status import read_status
from trade_engine.news_store import latest, save, speeds
from trade_engine.news_watch import Alerts, Follower, watch
from trade_engine.originals import OriginalStore

ENV = os.environ


@pytest.fixture(autouse=True)
def tables(empty_database: str, alembic_config: Config) -> Iterator[None]:
    """The collector makes its own connections, so its changes are removed and not undone."""
    command.upgrade(alembic_config, "head")
    yield
    with closing(connect(ENV)) as connection:
        connection.autocommit = True
        connection.execute("TRUNCATE engine.news_item")


class Desk:
    """One run of the collector, one step at a time."""

    def __init__(self, folder: Path, clock: Clock, channel: FakeChannel | None = None) -> None:
        self.clock = clock
        self.source = FakeNews(clock)
        self.channel = channel or FakeChannel()
        self.alerts = Alerts(ENV, self.channel, {"made-up": "Made-up News"}, clock)
        self.said: list[str] = []
        self.store = OriginalStore(folder)
        self.follower = Follower(ENV, self.source, self.store, self.alerts, self.said.append, clock)

    def check(self, *items: NewsItem) -> None:
        FakeNews.items = list(items)
        self.follower.check("all")
        while self.alerts._queue and not self.channel.problem:
            self.alerts.step()


@pytest.fixture
def desk(tmp_path: Path) -> Desk:
    return Desk(tmp_path, Clock())


def stored() -> dict[str, tuple[object, ...]]:
    with closing(connect(ENV)) as connection:
        rows = connection.execute(
            "SELECT id, seen_at - published_at, checked_before, alert FROM engine.news_item"
        ).fetchall()
    return {row[0]: row[1:] for row in rows}


def test_the_first_look_fills_the_page_without_alerts(desk: Desk) -> None:
    desk.check(item("old", -60), item("older", -120))
    assert desk.channel.sent == []
    assert stored()["old"] == (timedelta(hours=1), None, None)
    assert desk.said == ["Made-up News: 2 recent, from before now."]


def test_new_news_is_stored_with_its_real_delay_and_sent_once(desk: Desk) -> None:
    desk.check(item("old", -60))
    desk.clock.later(5)
    for _ in range(3):
        desk.check(item("old", -60), item("new", 4.5))
    assert stored()["new"] == (timedelta(seconds=30), START, "sent")
    [text] = desk.channel.sent
    assert "SYNTHETIC new" in text
    assert "seen 30 seconds later" in text
    assert "Out 14:04 New York time on 4 Jan" in text


def test_a_page_is_kept_once_until_it_changes(desk: Desk) -> None:
    desk.check(item("a", -1))
    desk.check(item("a", -1))
    assert desk.store.size("made-up").files == 1
    desk.check(item("a", -1), item("b", -1))
    assert desk.store.size("made-up").files == 2


def test_a_correction_never_changes_what_was_first_seen(desk: Desk) -> None:
    desk.check(item("a", -60))
    with closing(connect(ENV)) as connection:
        assert save(connection, "all", [seen("a", late=9)], ()) == []
    assert stored()["a"][0] == timedelta(hours=1)


def test_news_dated_after_now_counts_as_seen_at_once(desk: Desk) -> None:
    desk.check(item("early", 2))
    assert stored()["early"][0] == timedelta(0)


def test_very_old_news_is_left_out(desk: Desk) -> None:
    desk.check(item("ancient", -60 * 24 * 60))
    assert stored() == {}


def test_only_chosen_kinds_are_sent(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("NEWS_ALERTS", "jobs, filings")
    desk = Desk(tmp_path, Clock())
    desk.check(item("old", -60))
    desk.clock.later(1)
    desk.check(item("rate"), item("job", kind=Kind.JOBS), item("talk", kind=Kind.SPEECHES))
    assert ["SYNTHETIC job" in text for text in desk.channel.sent] == [True]
    assert set(stored()) == {"old", "rate", "job", "talk"}


def test_news_missed_while_stopped_is_sent_late_but_not_after_a_day(tmp_path: Path) -> None:
    clock = Clock()
    Desk(tmp_path, clock).check(item("old", -60))
    clock.later(60 * 30)
    again = Desk(tmp_path, clock)
    again.check(item("yesterday", 1), item("today", 60 * 28))
    [text] = again.channel.sent
    assert "SYNTHETIC today" in text
    assert "seen 2 hours later" in text
    # With no check just before, the delay says nothing about the source.
    assert stored()["today"][1] is None


def test_news_found_while_the_database_is_away_keeps_its_time(
    desk: Desk, monkeypatch: pytest.MonkeyPatch
) -> None:
    desk.check(item("old", -60))
    desk.clock.later(1)

    def away(_: object) -> psycopg.Connection:
        raise psycopg.OperationalError("away")

    with monkeypatch.context() as patch:
        patch.setattr(news_watch, "connect", away)
        with pytest.raises(psycopg.OperationalError):
            desk.check(item("new"))
    desk.clock.later(9)
    desk.check(item("new"))
    assert stored()["new"] == (timedelta(minutes=1), START, "sent")
    assert len(desk.channel.sent) == 1


def test_a_page_that_cant_be_read_is_kept_once_and_read_again_when_fixed(desk: Desk) -> None:
    desk.source.broken = True
    for _ in range(3):
        with pytest.raises(NewsError):
            desk.check(item("a", -1))
    assert desk.store.size("made-up").files == 1
    desk.source.broken = False
    desk.check(item("a", -1))
    assert set(stored()) == {"a"}


def test_an_alert_that_fails_is_tried_again_and_survives_a_restart(tmp_path: Path) -> None:
    clock = Clock()
    desk = Desk(tmp_path, clock)
    desk.check(item("old", -60))
    clock.later(1)
    desk.channel.problem = AlertError("The channel is busy.", 7)
    desk.check(item("new"))
    assert desk.alerts.step() == 7
    assert desk.alerts.state == "The channel is busy."
    assert stored()["new"][2] == "waiting"

    restarted = Desk(tmp_path, clock)
    restarted.alerts.resume()
    restarted.check(item("new"))
    assert len(restarted.channel.sent) == 1
    assert stored()["new"][2] == "sent"
    assert restarted.alerts.state == "on"

    last = Desk(tmp_path, clock)
    last.alerts.resume()
    last.check(item("new"))
    assert last.channel.sent == []


def test_a_sent_alert_isnt_repeated_when_the_database_misses_it(
    desk: Desk, monkeypatch: pytest.MonkeyPatch
) -> None:
    desk.check(item("old", -60))
    desk.clock.later(1)
    desk.channel.problem = AlertError("Busy.")
    desk.check(item("new"))
    desk.channel.problem = None

    def away(_: object) -> psycopg.Connection:
        raise psycopg.OperationalError("away")

    with monkeypatch.context() as patch:
        patch.setattr(news_watch, "connect", away)
        desk.alerts.step()
        desk.alerts.step()
    assert stored()["new"][2] == "waiting"
    desk.alerts.step()
    assert stored()["new"][2] == "sent"
    assert len(desk.channel.sent) == 1


def test_two_collectors_send_one_alert(tmp_path: Path) -> None:
    clock = Clock()
    first = Desk(tmp_path / "1", clock)
    first.check(item("old", -60))
    second = Desk(tmp_path / "2", clock)
    second.check(item("old", -60))
    clock.later(1)
    first.check(item("old", -60), item("new"))
    second.check(item("old", -60), item("new"))
    assert len(first.channel.sent + second.channel.sent) == 1


def test_speed_only_counts_news_that_arrived_while_checking(database: psycopg.Connection) -> None:
    news = [
        seen("a", late=1, before=0.5),
        seen("b", late=3, before=2),
        seen("asleep", late=600, before=0),
        seen("first", late=900, before=None),
    ]
    save(database, "all", news, ())
    [speed] = speeds(database)
    assert (speed.items, speed.median_seconds, speed.slowest_seconds) == (2, 120, 180)
    assert [each.item.id for each in latest(database, 2)] == ["a", "asleep"]


def test_the_database_refuses_news_seen_before_it_came_out(database: psycopg.Connection) -> None:
    with pytest.raises(psycopg.errors.CheckViolation, match="seen_only_after_it_came_out"):
        save(database, "all", [seen("a", late=-1, before=None)], ())


def test_the_whole_collector_runs_and_reports(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(news_watch, "_WRITE_EVERY", 0.05)
    monkeypatch.setattr(news_watch, "_WORTH_AN_ALERT", timedelta(days=9999))
    channel, stop, said = FakeChannel(), threading.Event(), list[str]()
    thread = threading.Thread(
        target=watch, args=(ENV, [FakeNews], channel, said.append, stop), daemon=True
    )
    thread.start()
    try:
        until(lambda: "Alerts are on. Press Ctrl and C to stop." in said)
        FakeNews.items = [item("old", -60)]
        until(lambda: "old" in stored())
        FakeNews.items = [item("old", -60), item("new")]
        until(lambda: len(channel.sent) == 1)
        until(lambda: (status := read_status(ENV)) is not None and status.saved_at is not None)
    finally:
        stop.set()
        thread.join(5)
    status = read_status(ENV)
    assert status is not None
    assert [(each.publisher, each.problem) for each in status.sources] == [("Made-up News", None)]
    assert status.alerts == "on"


def until(ready: object) -> None:
    assert callable(ready)
    deadline = time.monotonic() + 10
    while not ready():
        assert time.monotonic() < deadline, "It never happened."
        time.sleep(0.02)
