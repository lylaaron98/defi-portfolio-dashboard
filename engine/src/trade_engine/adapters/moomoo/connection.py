"""The connection to moomoo's online price service, and the few messages the engine sends it.

It can sign in, renew the sign-in and subscribe to prices. See
https://open.moomoo.com/api/quote/push/overview
"""

import json
import ssl
from collections.abc import Iterator, Mapping, Sequence
from dataclasses import dataclass
from decimal import Decimal
from time import monotonic
from typing import Any

import certifi
from websockets.exceptions import ConnectionClosed, WebSocketException
from websockets.sync.client import connect

from trade_engine.adapters.moomoo.sign_in import SignIn
from trade_engine.live import LiveError

_ANSWER_SECONDS = 15.0
_NOT_AVAILABLE = {-8, -9}


@dataclass(frozen=True, slots=True, kw_only=True)
class Address:
    """Where the service is. Only tests use anything but moomoo's own."""

    url: str = "wss://webapi-quote.moomoo.com/ws"
    ping_seconds: float = 10.0
    renew_seconds: float = 300.0
    """moomoo closes the connection after 10 minutes without a renewal, and suggests 5."""


class Connection:
    def __init__(self, sign_in: SignIn, address: Address) -> None:
        self._sign_in, self._address = sign_in, address
        self._access = sign_in.access()
        secure = address.url.startswith("wss:")
        try:
            self._socket = connect(
                address.url,
                ssl=ssl.create_default_context(cafile=certifi.where()) if secure else None,
                user_agent_header="trade-engine",
                # Gives the connection itself, which `close` ends.
                legacy=True,
                open_timeout=_ANSWER_SECONDS,
                close_timeout=1,
                # A quiet market and a dead connection look the same without these.
                ping_interval=address.ping_seconds,
                ping_timeout=address.ping_seconds,
            )
        except (OSError, WebSocketException) as error:
            raise LiveError(f"Can't reach moomoo's live prices ({type(error).__name__}).") from None
        try:
            self._authenticate()
        except BaseException:
            self.close()
            raise

    def close(self) -> None:
        self._socket.close()

    def pushes(self, codes: Sequence[str]) -> Iterator[dict[str, Any]]:
        """Subscribe to these, then give every price message as it arrives."""
        # One at a time, because a refusal doesn't say which request it answers. Bids and asks are
        # essential. Some options may have no trades to follow, which is no reason to stop.
        waiting = ["order_book", "quote", "ticker"]
        asked = self._subscribe(waiting.pop(0), codes)
        answer_by: float | None = monotonic() + _ANSWER_SECONDS
        renew_at = monotonic() + self._address.renew_seconds
        while True:
            now = monotonic()
            if now >= renew_at:
                self._renew()
                renew_at = now + self._address.renew_seconds
            if answer_by is not None and now >= answer_by:
                raise LiveError("moomoo didn't answer when asked for prices.")
            message = self._receive(1.0)
            if message is None:
                continue
            if "ret_code" in message:
                _check_subscribed(message, essential=asked == "order_book")
                answer_by = None
                if waiting:
                    asked = self._subscribe(waiting.pop(0), codes)
                    answer_by = monotonic() + _ANSWER_SECONDS
            elif "symbol" in message:
                yield message

    def _authenticate(self) -> None:
        authorization = f"Bearer {self._access.token}"
        self._send(
            {"action": "auth", "data": {"auth_type": "oauth2", "authorization": authorization}}
        )
        deadline = monotonic() + _ANSWER_SECONDS
        while monotonic() < deadline:
            message = self._receive(1.0)
            if message and "session_id" in message:
                return
        raise LiveError("moomoo didn't answer the sign-in.")

    def _renew(self) -> None:
        if self._access.ends_at - monotonic() < 3 * self._address.renew_seconds:
            self._access = self._sign_in.access()
        authorization = f"Bearer {self._access.token}"
        self._send(
            {"action": "refresh", "data": {"auth_type": "oauth2", "authorization": authorization}}
        )

    def _subscribe(self, kind: str, codes: Sequence[str]) -> str:
        self._send({"id": kind, "action": "subscribe", kind: list(codes)})
        return kind

    def _send(self, message: Mapping[str, Any]) -> None:
        try:
            self._socket.send(json.dumps(message))
        except (ConnectionClosed, OSError):
            raise _closed() from None

    def _receive(self, seconds: float) -> dict[str, Any] | None:
        """The next message, or None if none comes in time."""
        try:
            text = self._socket.recv(timeout=seconds)
        except TimeoutError:
            return None
        except (ConnectionClosed, OSError):
            raise _closed() from None
        try:
            message = json.loads(text, parse_float=Decimal)
        except ValueError:
            message = None
        if not isinstance(message, dict):
            raise LiveError("moomoo sent a message that can't be read.")
        if "code" in message and "ret_code" not in message:
            raise LiveError(f"moomoo refused: {message.get('msg') or message['code']}")
        return message


def _check_subscribed(answer: Mapping[str, Any], *, essential: bool) -> None:
    result = answer["ret_code"]
    if result == 0:
        skipped = answer.get("skipped") or []
        if skipped and essential:
            named = ", ".join(f"{each.get('code')} ({each.get('reason')})" for each in skipped)
            raise LiveError(f"moomoo has no live prices here for {named}.")
    elif essential or result not in _NOT_AVAILABLE:
        error = answer.get("error") or {}
        reason = error.get("message") or error.get("code") or answer.get("ret_msg") or result
        raise LiveError(f"moomoo refused: {reason}")


def _closed() -> LiveError:
    return LiveError("The connection to moomoo was lost, so prices may be out of date.")
