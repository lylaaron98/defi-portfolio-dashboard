"""Alerts through a stand-in for Telegram on this computer. Everything is SYNTHETIC."""

import json
import threading
from collections.abc import Iterator
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any

import pytest

from trade_engine.adapters import telegram
from trade_engine.adapters.telegram import Telegram
from trade_engine.alerts import AlertError
from trade_engine.settings import SettingsError

TOKEN = "123:SYNTHETIC-token-1234567890"  # noqa: S105
ENV = {"TELEGRAM_BOT_TOKEN": TOKEN, "TELEGRAM_CHAT_ID": "42"}


class Bot:
    def __init__(self) -> None:
        self.code = 200
        self.answer: dict[str, Any] = {"ok": True, "result": {}}
        self.asked: list[tuple[str, dict[str, Any]]] = []


@pytest.fixture
def bot(monkeypatch: pytest.MonkeyPatch) -> Iterator[Bot]:
    bot = Bot()

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self) -> None:
            content = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            bot.asked.append((self.path, content))
            body = json.dumps(bot.answer).encode()
            self.send_response(bot.code)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *_: object) -> None:
            pass

    with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
        threading.Thread(target=server.serve_forever, args=(0.01,), daemon=True).start()
        address = f"http://127.0.0.1:{server.server_port}"
        monkeypatch.setattr(telegram.Telegram.__init__, "__defaults__", (address,))
        yield bot
        server.shutdown()


def channel() -> Telegram:
    found = Telegram.from_settings(ENV)
    assert found is not None
    return found


def test_a_message_goes_to_the_owners_chat_as_plain_text(bot: Bot) -> None:
    channel().send("SYNTHETIC <b>news</b> " + "x" * 5000)
    [(path, content)] = bot.asked
    assert path == f"/bot{TOKEN}/sendMessage"
    assert (content["chat_id"], len(content["text"])) == ("42", 4096)
    assert "parse_mode" not in content


@pytest.mark.parametrize(
    ("code", "answer", "problem", "wait"),
    [
        (401, {}, "TELEGRAM_BOT_TOKEN", 600),
        (400, {}, "TELEGRAM_CHAT_ID", 600),
        (429, {"parameters": {"retry_after": 17}}, "fewer messages", 17),
        (502, {}, "error 502", None),
    ],
)
def test_a_refusal_is_explained_without_the_token(
    bot: Bot, code: int, answer: dict[str, Any], problem: str, wait: float | None
) -> None:
    bot.code, bot.answer = code, answer
    with pytest.raises(AlertError, match=problem) as caught:
        channel().send("SYNTHETIC")
    assert caught.value.wait == wait
    assert TOKEN not in str(caught.value)
    assert caught.value.__cause__ is None


def test_its_off_until_both_settings_are_there() -> None:
    assert Telegram.from_settings({}) is None
    with pytest.raises(SettingsError, match="TELEGRAM_CHAT_ID"):
        Telegram.from_settings({"TELEGRAM_BOT_TOKEN": TOKEN})
    with pytest.raises(SettingsError, match="TELEGRAM_BOT_TOKEN") as caught:
        Telegram.from_settings(ENV | {"TELEGRAM_BOT_TOKEN": "SYNTHETIC wrong"})
    assert "SYNTHETIC" not in str(caught.value)


def test_setting_up_shows_the_chat_number_then_sends_a_test(bot: Bot) -> None:
    only_token = {"TELEGRAM_BOT_TOKEN": TOKEN}
    bot.answer = {"ok": True, "result": []}
    assert "send it any message" in Telegram.check(only_token)
    chat = {"id": 42, "type": "private", "first_name": "SYNTHETIC"}
    group = {"id": -7, "type": "group", "title": "SYNTHETIC group"}
    bot.answer = {"ok": True, "result": [{"message": {"chat": c}} for c in (chat, group)] + [{}]}
    text = Telegram.check(only_token)
    assert "42  SYNTHETIC" in text
    assert "-7" not in text
    bot.answer = {"ok": True, "result": {}}
    assert "Sent" in Telegram.check(ENV)
    assert bot.asked[-1][0].endswith("sendMessage")
