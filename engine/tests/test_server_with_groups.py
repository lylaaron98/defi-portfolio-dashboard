"""Messages from chat groups on their way to the News page. Everything here is SYNTHETIC."""

import http.client
import os
from datetime import UTC, datetime

from alembic import command
from alembic.config import Config
from test_server import get, running

from trade_engine.groups import Group, GroupFeed, GroupMessage
from trade_engine.server import PriceServer
from trade_engine.settings import SettingsError

SENT = datetime(2028, 1, 4, 19, tzinfo=UTC)
GROUP = Group(-7, "SYNTHETIC group")
MESSAGE = GroupMessage(group=GROUP, id=3, writer="SYNTHETIC writer", text="Words", sent_at=SENT)


def filled(server: PriceServer) -> GroupFeed:
    feed = server.groups
    feed.start = lambda: None  # type: ignore[method-assign]
    feed.names = [GROUP.name]
    feed.fill(GROUP, [MESSAGE])
    feed.working()
    return feed


def test_the_news_page_gets_them(empty_database: str, alembic_config: Config) -> None:
    command.upgrade(alembic_config, "head")
    with running(os.environ) as server:
        filled(server)
        groups = get(server, "/news")[1]["groups"]
        # Another site in the same browser can't have them.
        assert get(server, "/news", "news.example.com")[0] == 403
    assert groups == {
        "state": "on",
        "problem": None,
        "names": ["SYNTHETIC group"],
        "lost": [],
        "messages": [
            {
                "id": "-7/3",
                "group": "SYNTHETIC group",
                "writer": "SYNTHETIC writer",
                "text": "Words",
                "link": None,
                "page": None,
                "pageTitle": "",
                "sentAt": "2028-01-04T19:00:00+00:00",
                "seenAt": None,
            }
        ],
    }


def test_without_a_sign_in_the_news_still_comes(
    empty_database: str, alembic_config: Config
) -> None:
    command.upgrade(alembic_config, "head")

    def opened() -> None:
        raise SettingsError("SYNTHETIC: sign in first")

    with running(os.environ) as server:
        server.groups = GroupFeed(opened)  # type: ignore[arg-type]
        status, content, _ = get(server, "/news")
    assert status == 200
    assert content["groups"]["state"] == "off"
    assert content["groups"]["problem"] == "SYNTHETIC: sign in first"


def test_an_open_page_is_told_when_one_arrives() -> None:
    with running(os.environ) as server:
        feed = filled(server)
        connection = http.client.HTTPConnection("127.0.0.1", server.server_port, timeout=5)
        connection.request("GET", "/news/live")
        answer = connection.getresponse()
        assert answer.readline() == b"event: quiet\n"
        feed.put(MESSAGE)
        feed.remove([GROUP.id], [MESSAGE.id])
        while (line := answer.readline()) != b"event: changed\n":
            assert line
        connection.close()
