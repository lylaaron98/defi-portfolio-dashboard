"""News for the app, from a real database. All news here is SYNTHETIC."""

import os
from collections.abc import Iterator
from contextlib import closing
from datetime import UTC, datetime, timedelta

import psycopg
import pytest
from alembic import command
from alembic.config import Config
from news_fakes import START, seen
from test_server import get, running

from trade_engine import server as engine_server
from trade_engine.adapters import HEADLINE_SOURCES
from trade_engine.database import connect
from trade_engine.headlines import Headline, HeadlineStore, SeenHeadline
from trade_engine.news_status import SourceStatus, Status, write_status
from trade_engine.news_store import save


@pytest.fixture
def stored(empty_database: str, alembic_config: Config) -> Iterator[psycopg.Connection]:
    command.upgrade(alembic_config, "head")
    with closing(connect(os.environ)) as connection:
        connection.autocommit = True
        save(connection, "all", [seen("a")], ())
        yield connection
        connection.execute("TRUNCATE engine.news_item")


def test_it_gives_news_with_both_times(stored: psycopg.Connection) -> None:
    with running(os.environ) as server:
        status, content, _ = get(server, "/news")
        assert get(server, "/news", "news.example.com")[0] == 403
    assert status == 200
    [item] = content["items"]
    assert item["title"] == "SYNTHETIC a"
    assert item["publishedAt"] == "2028-01-04T19:00:00+00:00"
    assert item["seenAt"] == "2028-01-04T19:01:00+00:00"
    assert item["steady"] is True
    assert content["speeds"] == [
        {"source": "made-up", "items": 1, "medianSeconds": 60, "slowestSeconds": 60}
    ]
    assert content["running"] is False


def test_headlines_come_with_who_published_them(stored: psycopg.Connection) -> None:
    def add(source: str) -> SeenHeadline:
        item = Headline(
            source=source,
            id="h",
            title="SYNTHETIC headline",
            link="https://example.com/h",
            published_at=START,
        )
        before = START + timedelta(seconds=5)
        return SeenHeadline(item=item, seen_at=START + timedelta(seconds=20), checked_before=before)

    known = HEADLINE_SOURCES[-1]
    HeadlineStore(os.environ).save([add(known.name), add("taken-out")], START)
    with running(os.environ) as server:
        content = get(server, "/news")[1]
    [headline] = content["headlines"]
    assert (headline["publisher"], headline["official"]) == (known.publisher, False)
    assert headline["publishedAt"] == "2028-01-04T19:00:00+00:00"
    assert headline["steady"] is True
    speeds = {speed["source"]: speed["medianSeconds"] for speed in content["speeds"]}
    assert speeds["made-up"] == 60
    assert speeds[known.name] == 20


def test_the_database_is_only_read_again_when_something_new_is_stored(
    stored: psycopg.Connection, monkeypatch: pytest.MonkeyPatch
) -> None:
    opened = []

    def counting(env: dict[str, str]) -> psycopg.Connection:
        opened.append(1)
        return connect(env)

    monkeypatch.setattr(engine_server, "connect", counting)
    now = datetime.now(UTC)
    with running(os.environ) as server:
        for _ in range(3):
            get(server, "/news")
        assert len(opened) == 1
        save(stored, "all", [seen("b")], ())
        write_status(os.environ, Status(written_at=now.isoformat(), saved_at=now.isoformat()))
        content = get(server, "/news")[1]
    assert len(opened) == 2
    assert len(content["items"]) == 2
    assert content["running"] is True


def test_it_says_how_the_collector_is_doing_and_what_is_due_soon(
    stored: psycopg.Connection,
) -> None:
    now = datetime.now(UTC)

    def event(id_: str, days: int) -> dict[str, str]:
        at = (now + timedelta(days=days)).isoformat()
        return {"id": id_, "title": "SYNTHETIC", "kind": "jobs", "at": at}

    write_status(
        os.environ,
        Status(
            written_at=(now - timedelta(minutes=5)).isoformat(),
            sources=[SourceStatus("made-up", "Made-up News", None, "It's away.")],
            alerts="on",
            events=[event("past", -1), event("soon", 1), event("far", 300)],
        ),
    )
    with running(os.environ) as server:
        content = get(server, "/news")[1]
    assert content["running"] is False
    assert content["sources"][0]["problem"] == "It's away."
    assert [each["id"] for each in content["events"]] == ["soon"]
    assert content["events"][0]["topic"] == "Economy"


def test_a_missing_table_is_explained(empty_database: str, alembic_config: Config) -> None:
    command.downgrade(alembic_config, "0001")
    try:
        with running(os.environ) as server:
            status, content, _ = get(server, "/news")
    finally:
        command.upgrade(alembic_config, "head")
    assert status == 503
    assert "make migrate" in content["problem"]
