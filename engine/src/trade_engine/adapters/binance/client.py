"""Downloads files from Binance's public archive. It needs no account or key."""

import hashlib
import http.client
import re
import ssl
import urllib.error
import urllib.request
from collections.abc import Callable
from time import sleep
from typing import Any

import certifi

from trade_engine.price_source import SourceError

BASE = "https://data.binance.vision"

_ATTEMPTS = 4
_BIGGEST = 50_000_000
_CHECKSUM = re.compile(rb"([0-9a-f]{64})  (\S+)\s*")


class NotThereError(SourceError):
    """The archive has no file by this name, or not yet."""


class _NoRedirects(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *_: Any) -> None:
        return None


class Client:
    def __init__(self, base: str = BASE, *, wait: Callable[[float], None] = sleep) -> None:
        self._base = base
        self._wait = wait
        self._opener = urllib.request.build_opener(
            urllib.request.HTTPSHandler(context=ssl.create_default_context(cafile=certifi.where())),
            _NoRedirects,
        )

    def get(self, path: str, checksum: str | None = None) -> bytes:
        """The file at `path`. A busy or broken connection is tried a few times first, and so is a
        file that doesn't match its checksum."""
        problem = ""
        for attempt in range(1, _ATTEMPTS + 1):
            try:
                body = self._send(path)
            except urllib.error.HTTPError as error:
                error.close()
                if error.code == 404:
                    raise NotThereError(f"Binance's archive has no {_name(path)}.") from None
                problem = f"Binance's archive answered with error {error.code}."
                if error.code != 429 and error.code < 500:
                    raise SourceError(problem) from None
            except (OSError, http.client.HTTPException) as error:
                problem = f"The connection to Binance's archive failed ({type(error).__name__})."
            else:
                if len(body) > _BIGGEST:
                    raise SourceError(f"{_name(path)} is far bigger than expected.")
                if checksum is None or hashlib.sha256(body).hexdigest() == checksum:
                    return body
                problem = f"{_name(path)} doesn't match its checksum, so it wasn't kept."
            if attempt < _ATTEMPTS:
                self._wait(5 * attempt)
        raise SourceError(f"{problem} It was tried {_ATTEMPTS} times.")

    def _send(self, path: str) -> bytes:
        request = urllib.request.Request(  # noqa: S310
            self._base + path, headers={"User-Agent": "trade-engine"}
        )
        with self._opener.open(request, timeout=60) as answer:
            body: bytes = answer.read(_BIGGEST + 1)
        return body


def read_checksum(body: bytes, path: str) -> str | None:
    """The checksum in a `.CHECKSUM` file, or None if it isn't one for the file at `path`."""
    match = _CHECKSUM.fullmatch(body)
    if match is None or match[2] != _name(path).encode():
        return None
    return match[1].decode()


def _name(path: str) -> str:
    return path.rpartition("/")[2]
