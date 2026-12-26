"""Headlines from news sites, from a site to the app. Everything here is SYNTHETIC."""

import http.client
import os
import threading
import time
from collections.abc import Sequence
from datetime import datetime, timedelta

import pytest
from news_fakes import START, Clock
from test_server import get, running

from trade_engine import server as engine_server
from trade_engine.headlines import (
    Headline,
    HeadlineFollower,
    HeadlineSource,
    HeadlineStore,
    SeenHeadline,
    chosen,
)
from trade_engine.news import NewsError
from trade_engine.originals import Original
from trade_engine.settings import SettingsError


def headline(id_: str, minutes: float = 0, source: str = "made-up-site") -> Headline:
    return Headline(
        source=source,
        id=id_,
        title=f"SYNTHETIC <b>{id_}</b>",
        link=f"https://example.com/{id_}",
        published_at=START + timedelta(minutes=minutes),
    )


class FakeSite(HeadlineSource):
    seconds_between = 0.01

    def __init__(self, clock: Clock, name: str = "made-up-site", official: bool = False) -> None:
        self.name, self.publisher, self.official = name, "Made-up Site", official
        self.clock = clock
        self.items: list[Headline] = []
        self.broken = False

    def fetch(self) -> Original:
        body = ",".join(each.id for each in self.items).encode()
        return Original(
            source=self.name, request="list", received_at=self.clock(), body=body or b"none"
        )

    def read(self, original: Original) -> Sequence[Headline]:
        if self.broken:
            raise NewsError("That isn't a list.")
        return self.items


@pytest.fixture
def clock() -> Clock:
    return Clock()


@pytest.fixture
def site(clock: Clock) -> FakeSite:
    return FakeSite(clock)


@pytest.fixture
def store() -> HeadlineStore:
    return HeadlineStore(os.environ)


@pytest.fixture
def follower(site: FakeSite, store: HeadlineStore) -> HeadlineFollower:
    return HeadlineFollower(site, store, lambda _: None)


def test_only_official_lists_are_on_until_a_site_is_named(clock: Clock) -> None:
    sources = [FakeSite(clock, "bank", official=True), FakeSite(clock, "a"), FakeSite(clock, "b")]

    def names(choice: str) -> list[str]:
        return [each.name for each in chosen({"NEWS_SITES": choice}, sources)]

    assert names("") == ["bank"]
    assert names(" B ") == ["bank", "b"]
    assert names("all") == ["bank", "a", "b"]
    with pytest.raises(SettingsError, match="all, a, b") as caught:
        names("SYNTHETIC-secret")
    assert "SYNTHETIC" not in str(caught.value)


def test_a_new_headline_keeps_its_real_wait(
    site: FakeSite, clock: Clock, store: HeadlineStore, follower: HeadlineFollower
) -> None:
    site.items = [headline("old", -60)]
    follower.check()
    clock.later(1)
    follower.check()
    site.items = [headline("old", -60), headline("new", 0.75)]
    clock.later(0.25)
    follower.check()
    new, old = store.latest(10)
    assert (new.item.title, new.seen_at - new.item.published_at, new.steady) == (
        "SYNTHETIC new",
        timedelta(seconds=30),
        True,
    )
    assert old.steady is False
    [speed] = store.speeds()
    assert (speed.source, speed.items, speed.median_seconds) == ("made-up-site", 1, 30)


def test_the_first_copy_stays_as_it_was_and_a_week_is_kept(store: HeadlineStore) -> None:
    def save(now: datetime, *items: Headline) -> int:
        found = [SeenHeadline(item=each, seen_at=now, checked_before=None) for each in items]
        return store.save(found, now)

    assert store.latest(10) == []
    assert store.newest() == 0
    assert save(START, headline("a"), headline("ancient", -60 * 24 * 8)) == 1
    first = store.newest()
    assert save(START + timedelta(hours=1), headline("a", 30)) == 0
    assert [each.seen_at for each in store.latest(10)] == [START]
    assert store.newest() == first
    assert save(START + timedelta(days=8), headline("b", 60 * 24 * 8)) == 1
    assert [each.item.id for each in store.latest(10)] == ["b"]
    assert store.newest() > first


def test_a_headline_stamped_ahead_counts_as_seen_at_once(
    site: FakeSite, store: HeadlineStore, follower: HeadlineFollower
) -> None:
    site.items = [headline("early", 3)]
    follower.check()
    assert store.latest(1)[0].item.published_at == START


def test_one_that_cant_be_read_is_tried_again_and_explained(
    site: FakeSite, store: HeadlineStore, follower: HeadlineFollower
) -> None:
    site.items, site.broken = [headline("a")], True
    stop = threading.Event()
    assert follower._attempt() == "That isn't a list."
    site.broken = False
    thread = threading.Thread(target=follower.run, args=(stop,), daemon=True)
    thread.start()
    try:
        until(lambda: len(store.latest(10)) == 1 and follower.status.problem is None)
    finally:
        stop.set()
        thread.join(5)
    assert not thread.is_alive()


def test_an_unsafe_link_is_refused() -> None:
    with pytest.raises(NewsError):
        Headline(source="s", id="a", title="SYNTHETIC", link="javascript:x", published_at=START)


def test_the_app_is_told_at_once_when_something_new_is_stored(
    monkeypatch: pytest.MonkeyPatch, clock: Clock, store: HeadlineStore
) -> None:
    monkeypatch.setattr(engine_server, "_NEWS_LOOK_EVERY", 0.02)
    with running(os.environ) as server:
        assert get(server, "/news/live", "news.example.com")[0] == 403
        connection = http.client.HTTPConnection("127.0.0.1", server.server_port, timeout=5)
        connection.request("GET", "/news/live")
        answer = connection.getresponse()
        assert answer.readline() == b"event: quiet\n"
        seen = SeenHeadline(item=headline("a"), seen_at=START, checked_before=None)
        store.save([seen], START)
        lines = [answer.readline() for _ in range(3)]
        connection.close()
    assert b"event: changed\n" in lines


def until(ready: object) -> None:
    assert callable(ready)
    deadline = time.monotonic() + 10
    while not ready():
        assert time.monotonic() < deadline, "It never happened."
        time.sleep(0.02)
