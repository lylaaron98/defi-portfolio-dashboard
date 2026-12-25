"""Sends alerts through the owner's own Telegram bot, which only sees messages sent to it.

Telegram puts the bot's token in the address, so no address is ever shown.
"""

import http.client
import json
import re
import ssl
import urllib.error
import urllib.request
from collections.abc import Mapping
from typing import Any, ClassVar, Self

import certifi

from trade_engine.alerts import AlertChannel, AlertError
from trade_engine.settings import SettingsError

TOKEN = "TELEGRAM_BOT_TOKEN"  # noqa: S105
CHAT = "TELEGRAM_CHAT_ID"
BASE = "https://api.telegram.org"
_TOKEN = re.compile(r"\d+:[A-Za-z0-9_-]{20,}")
_CHAT = re.compile(r"-?\d+")
_LONGEST = 4096


class Telegram(AlertChannel):
    name: ClassVar[str] = "Telegram"

    def __init__(self, token: str, chat: str, base: str = BASE) -> None:
        self._chat = chat
        self._base = f"{base}/bot{token}/"
        self._opener = urllib.request.build_opener(
            urllib.request.HTTPSHandler(context=ssl.create_default_context(cafile=certifi.where()))
        )

    @classmethod
    def from_settings(cls, env: Mapping[str, str]) -> Self | None:
        token, chat = env.get(TOKEN, ""), env.get(CHAT, "")
        if not token and not chat:
            return None
        cls._check_token(token)
        if not _CHAT.fullmatch(chat):
            raise SettingsError(
                f"Set {CHAT} in .env. `npm run news:test`, in web, shows the number."
            )
        return cls(token, chat)

    @classmethod
    def check(cls, env: Mapping[str, str]) -> str:
        cls._check_token(env.get(TOKEN, ""))
        if channel := cls.from_settings(env) if env.get(CHAT) else None:
            channel.send("Test: news alerts will arrive here.")
            return "Sent a test message. Check Telegram."
        chats = cls(env[TOKEN], "").chats()
        if not chats:
            return "Open your bot in Telegram, send it any message, then run this again."
        lines = [f"  {number}  {name}" for number, name in chats.items()]
        return "\n".join(
            ["These have written to your bot:", *lines, f"Put your own number in {CHAT} in .env."]
        )

    def send(self, text: str) -> None:
        if len(text) > _LONGEST:
            text = f"{text[: _LONGEST - 1]}…"
        # No formatting is asked for, so nothing in a headline can act as code.
        self._ask(
            "sendMessage",
            {"chat_id": self._chat, "text": text, "link_preview_options": {"is_disabled": True}},
        )

    def chats(self) -> dict[int, str]:
        """Who has written to the bot lately."""
        found = {}
        for update in self._ask("getUpdates", {"allowed_updates": ["message"]}):
            chat = update.get("message", {}).get("chat", {})
            if chat.get("type") == "private":
                found[int(chat["id"])] = str(chat.get("first_name", ""))
        return found

    def _ask(self, method: str, content: Mapping[str, Any]) -> Any:
        request = urllib.request.Request(  # noqa: S310
            self._base + method,
            data=json.dumps(content).encode(),
            headers={"Content-Type": "application/json"},
        )
        try:
            with self._opener.open(request, timeout=20) as answer:
                return json.load(answer)["result"]
        except urllib.error.HTTPError as error:
            raise _refusal(error) from None
        except (OSError, ValueError, KeyError, http.client.HTTPException) as error:
            raise AlertError(f"Telegram can't be reached ({type(error).__name__}).") from None

    @staticmethod
    def _check_token(token: str) -> None:
        if not _TOKEN.fullmatch(token):
            raise SettingsError(f"Set {TOKEN} in .env to the token BotFather gave you.")


def _refusal(error: urllib.error.HTTPError) -> AlertError:
    with error:
        try:
            wait = float(json.load(error)["parameters"]["retry_after"])
        except (OSError, ValueError, KeyError, TypeError):
            wait = None
    match error.code:
        case 401 | 404:
            return AlertError(f"Telegram refused the bot's token. Check {TOKEN} in .env.", 600)
        case 400 | 403:
            return AlertError(
                f"Telegram won't deliver to that chat. Check {CHAT} in .env, and that you've sent"
                " your bot a message.",
                600,
            )
        case 429:
            return AlertError("Telegram asked for fewer messages.", wait or 60)
        case code:
            return AlertError(f"Telegram answered with error {code}.", wait)
