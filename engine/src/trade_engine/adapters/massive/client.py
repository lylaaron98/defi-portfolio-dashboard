"""Asks Massive for one response at a time, at the free plan's pace and without showing the key."""

import http.client
import re
import ssl
import urllib.error
import urllib.request
from collections.abc import Callable, Mapping
from time import monotonic, sleep
from typing import Any

import certifi

from trade_engine.price_source import SourceError
from trade_engine.settings import SettingsError

KEY = "MASSIVE_API_KEY"
BASE = "https://api.massive.com"

# The free plan allows 5 requests in a minute. This far apart, no minute ever holds a sixth.
SECONDS_APART = 12.5
_ATTEMPTS = 5
_USABLE_KEY = re.compile(r"[A-Za-z0-9_-]+")


class _NoRedirects(urllib.request.HTTPRedirectHandler):
    """Following a redirect would send the key wherever it points."""

    def redirect_request(self, *_: Any) -> None:
        return None


class Client:
    def __init__(
        self,
        key: str,
        *,
        base: str = BASE,
        wait: Callable[[float], None] = sleep,
        clock: Callable[[], float] = monotonic,
    ) -> None:
        # A key with a stray space or line break would be repeated in Python's own error.
        if not _USABLE_KEY.fullmatch(key):
            raise SettingsError(f"Set {KEY} in .env to your key, with no spaces.")
        self._key = key
        self._base = base
        self._wait = wait
        self._clock = clock
        self._next_at = clock()
        self._opener = urllib.request.build_opener(
            urllib.request.HTTPSHandler(context=ssl.create_default_context(cafile=certifi.where())),
            _NoRedirects,
        )

    @classmethod
    def from_settings(cls, env: Mapping[str, str]) -> "Client":
        return cls(env.get(KEY, ""))

    def get(self, path: str) -> bytes:
        """The body of a good answer. A busy or broken connection is tried a few times first."""
        for attempt in range(1, _ATTEMPTS + 1):
            self._keep_pace()
            try:
                body = self._send(path)
            except urllib.error.HTTPError as error:
                error.close()
                problem = _refusal(error.code)
                if error.code != 429 and error.code < 500:
                    raise SourceError(problem) from None
                pause = 60 if error.code == 429 else 15 * attempt
            except (OSError, http.client.HTTPException) as error:
                problem = f"The connection to Massive failed ({type(error).__name__})."
                pause = 15 * attempt
            else:
                if self._key.encode() in body:
                    raise SourceError("Massive's answer has your key in it, so it wasn't kept.")
                return body
            if attempt < _ATTEMPTS:
                self._wait(pause)
        raise SourceError(f"{problem} It was tried {_ATTEMPTS} times.")

    def _send(self, path: str) -> bytes:
        # The key goes in a header, so that it's never part of an address.
        request = urllib.request.Request(  # noqa: S310
            self._base + path,
            headers={"Authorization": f"Bearer {self._key}", "User-Agent": "trade-engine"},
        )
        with self._opener.open(request, timeout=60) as answer:
            body: bytes = answer.read()
        return body

    def _keep_pace(self) -> None:
        early = self._next_at - self._clock()
        if early > 0:
            self._wait(early)
        self._next_at = self._clock() + SECONDS_APART


def _refusal(code: int) -> str:
    match code:
        case 401:
            return f"Massive refused the key. Check {KEY} in .env."
        case 403:
            return "Massive says your plan doesn't include these prices or dates."
        case 429:
            return "Massive says there were too many requests."
        case _:
            return f"Massive answered with error {code}."
