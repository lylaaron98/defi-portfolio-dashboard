"""The connection to OpenD: which messages exist, and how each one is wrapped.

moomoo publishes a Python package for this, but it brings its trading code with it. OpenD also
speaks JSON over a plain connection, so the engine uses that and can only send what `Request` lists.
See https://openapi.moomoo.com/moomoo-api-doc/en/ftapi/protocol.html
"""

import hashlib
import json
import socket
import struct
import time
from collections.abc import Iterator, Mapping
from decimal import Decimal
from enum import IntEnum
from typing import Any

from trade_engine.live import LiveError

# Only this computer. OpenD holds a signed-in account, so it shouldn't be reachable from others.
_HOST = "127.0.0.1"
_HEADER = struct.Struct("<2sIBBII20s8s")
_JSON = 1
_NOT_ENCRYPTED = -1
_CLIENT_VERSION = 1013
_LONGEST_BODY = 16 * 1024 * 1024
_START_SECONDS = 10.0


class Request(IntEnum):
    """Everything the engine can send. Accounts and orders are numbers 2000 to 2999, so nothing
    from that range belongs here, and a test checks it."""

    START = 1001
    STILL_HERE = 1004
    SUBSCRIBE = 3001


class Push(IntEnum):
    """What OpenD sends without being asked each time."""

    NOTICE = 1003
    TRADES = 3011
    ORDER_BOOK = 3013


class Connection:
    def __init__(self, port: int) -> None:
        try:
            self._socket = socket.create_connection((_HOST, port), timeout=_START_SECONDS)
        except OSError as error:
            raise LiveError(
                f"Can't reach OpenD on port {port}. Open it on this computer and sign in first."
            ) from error
        self._socket.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        self._serial = 0
        self._received = bytearray()
        try:
            self._beat = self._start()
        except BaseException:
            self.close()
            raise

    def close(self) -> None:
        self._socket.close()

    def subscribe(self, content: Mapping[str, Any]) -> None:
        """Ask for prices. If OpenD refuses, `pushes` raises its reason."""
        self._send(Request.SUBSCRIBE, content)

    def pushes(self) -> Iterator[tuple[Push, dict[str, Any]]]:
        """Everything OpenD sends from now on. Raises LiveError if it goes quiet."""
        heard = beaten = time.monotonic()
        while True:
            now = time.monotonic()
            if now - beaten >= self._beat:
                self._send(Request.STILL_HERE, {"time": int(time.time())})
                beaten = now
            # OpenD answers each of those, so silence means it has stopped and not that the
            # market is quiet.
            if now - heard >= 3 * self._beat:
                raise LiveError("OpenD stopped answering, so prices may be out of date.")
            # Never waits long, because Windows can't stop the command in the middle of a wait.
            message = self._receive(min(1.0, self._beat - (now - beaten)))
            if message is None:
                continue
            heard = time.monotonic()
            number, content = message
            if number in Push:
                yield Push(number), content

    def _start(self) -> float:
        self._send(
            Request.START,
            {
                "clientVer": _CLIENT_VERSION,
                "clientID": "trade-engine",
                "recvNotify": True,
                "packetEncAlgo": _NOT_ENCRYPTED,
                "pushProtoFmt": _JSON,
            },
        )
        deadline = time.monotonic() + _START_SECONDS
        while (left := deadline - time.monotonic()) > 0:
            message = self._receive(left)
            if message and message[0] == Request.START:
                # A little early, so that a late one still counts.
                return max(1.0, float(message[1].get("keepAliveInterval", 10)) * 0.8)
        raise LiveError("OpenD didn't answer. Check it's signed in and has no encryption key set.")

    def _send(self, request: Request, content: Mapping[str, Any]) -> None:
        self._serial += 1
        body = json.dumps({"c2s": content}).encode()
        digest = hashlib.sha1(body, usedforsecurity=False).digest()
        header = _HEADER.pack(
            b"FT", Request(request), _JSON, 0, self._serial, len(body), digest, bytes(8)
        )
        try:
            self._socket.settimeout(_START_SECONDS)
            self._socket.sendall(header + body)
        except OSError as error:
            raise _closed() from error

    def _receive(self, seconds: float) -> tuple[int, dict[str, Any]] | None:
        """The next whole message, or None if it doesn't arrive in time."""
        deadline = time.monotonic() + seconds
        while (message := self._unwrap()) is None:
            left = deadline - time.monotonic()
            if left <= 0:
                return None
            self._socket.settimeout(left)
            try:
                received = self._socket.recv(65536)
            except TimeoutError:
                return None
            except OSError as error:
                raise _closed() from error
            if not received:
                raise _closed()
            self._received += received
        return message

    def _unwrap(self) -> tuple[int, dict[str, Any]] | None:
        if len(self._received) < _HEADER.size:
            return None
        mark, number, form, _, _, length, digest, _ = _HEADER.unpack_from(self._received)
        if mark != b"FT" or form != _JSON or length > _LONGEST_BODY:
            raise LiveError("Something other than OpenD answered. Check the port number.")
        end = _HEADER.size + length
        if len(self._received) < end:
            return None
        body = bytes(self._received[_HEADER.size : end])
        del self._received[:end]
        if hashlib.sha1(body, usedforsecurity=False).digest() != digest:
            raise LiveError("OpenD sent a damaged message. Check it has no encryption key set.")
        try:
            answer = json.loads(body, parse_float=Decimal)
            if answer.get("retType") != 0:
                raise LiveError(f"OpenD refused: {answer.get('retMsg') or 'it gave no reason'}")
            return number, answer.get("s2c") or {}
        except (ValueError, AttributeError) as error:
            raise LiveError("OpenD sent a message that can't be read.") from error


def _closed() -> LiveError:
    return LiveError("OpenD closed the connection. Check it's still open and signed in.")
