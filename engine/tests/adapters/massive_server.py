"""A stand-in for Massive on this computer, giving SYNTHETIC prices near 100.

It follows the public documentation: the key in a header, both ends of the range included, pages
linked by `next_url`, expired options listed only when asked for, and no prices outside the free
plan's two years.
"""

import json
import threading
from collections.abc import Callable
from datetime import UTC, date, datetime, timedelta
from functools import partial
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlencode, urlsplit

from trade_engine.adapters.massive import MassiveSource
from trade_engine.adapters.massive.client import Client

KEY = "SYNTHETIC-key-1234567890"
MINUTE = 60_000


def bar(at: int) -> dict[str, object]:
    price = 100 + at // MINUTE % 700 / 100
    return {
        "v": 1000.5,
        "vw": price,
        "o": price,
        "c": price,
        "h": price + 0.25,
        "l": price - 0.25,
        "t": at,
        "n": 12,
    }


def has_trades(at: int) -> bool:
    """One minute in 17, on weekdays only."""
    return at // MINUTE % 17 == 0 and datetime.fromtimestamp(at / 1000, UTC).weekday() < 5


def contract(name: str, expiry: date, kind: str, strike: int) -> dict[str, object]:
    return {
        "ticker": f"O:{name}{expiry:%y%m%d}{kind[0].upper()}{strike * 1000:08d}",
        "underlying_ticker": name,
        "contract_type": kind,
        "expiration_date": expiry.isoformat(),
        "strike_price": strike,
        "shares_per_contract": 100,
        "exercise_style": "american",
    }


STRIKES = range(90, 116)


class SyntheticMassive:
    """`fail` can give an error code for a request, by its number from 1."""

    def __init__(self, page: int = 100, fail: Callable[[int], int | None] = lambda _: None) -> None:
        self.page = page
        self.fail = fail
        self.paths: list[str] = []
        self.keys: list[str | None] = []
        self.waits: list[float] = []
        outer = self

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self) -> None:
                outer.paths.append(self.path)
                outer.keys.append(self.headers["Authorization"])
                code, answer = outer.answer(self.path, self.headers["Authorization"])
                body = json.dumps(answer).encode()
                self.send_response(code)
                if code == 302:
                    self.send_header("Location", f"{outer.address}/elsewhere")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def log_message(self, *_: object) -> None:
                pass

        self._server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.address = f"http://127.0.0.1:{self._server.server_port}"
        threading.Thread(target=self._server.serve_forever, daemon=True).start()

    @property
    def client(self) -> Callable[[str], Client]:
        return partial(Client, base=self.address, wait=self.waits.append)

    def source(self) -> MassiveSource:
        return MassiveSource(self.client(KEY))

    def answer(self, path: str, key: str | None) -> tuple[int, dict[str, object]]:
        if code := self.fail(len(self.paths)):
            return code, {"status": "ERROR"}
        if key != f"Bearer {KEY}":
            return 401, {"status": "ERROR"}
        parts = urlsplit(path)
        if parts.path == "/v3/reference/options/contracts":
            return self.list_options(parse_qs(parts.query))
        ticker, _, multiplier, timespan, first, last = parts.path.split("/")[4:]
        asked = parse_qs(parts.query)
        assert (multiplier, timespan) == ("1", "minute")
        assert (asked["adjusted"], asked["sort"], asked["limit"]) == (["false"], ["asc"], ["50000"])
        now = datetime.now(UTC)
        oldest = int((now - timedelta(days=730)).timestamp() * 1000)
        if int(last) > now.timestamp() * 1000 or int(last) < oldest:
            return 403, {"status": "NOT_AUTHORIZED"}
        minutes = range(-(-int(first) // MINUTE) * MINUTE, int(last) + 1, MINUTE)
        times = [at for at in minutes if at >= oldest and has_trades(at)]
        answer: dict[str, object] = {
            "ticker": ticker,
            "status": "OK",
            "adjusted": False,
            "queryCount": len(times[: self.page]),
            "resultsCount": len(times[: self.page]),
        }
        if times:
            answer["results"] = [bar(at) for at in times[: self.page]]
        if len(times) > self.page:
            rest = f"{parts.path.rpartition('/')[0].rpartition('/')[0]}/{times[self.page]}/{last}"
            answer["next_url"] = f"https://api.massive.com{rest}?{parts.query}"
        return 200, answer

    def list_options(self, asked: dict[str, list[str]]) -> tuple[int, dict[str, object]]:
        """In pages of 30, so that every list needs two."""
        [name], [day] = asked["underlying_ticker"], asked["expiration_date"]
        assert asked["limit"] == ["1000"]
        expiry = date.fromisoformat(day)
        found = []
        past = expiry < datetime.now(UTC).date()
        if name in ("QQQ", "SPY") and asked["expired"] == [str(past).lower()]:
            found = [contract(name, expiry, kind, at) for kind in ("call", "put") for at in STRIKES]
        start = int(asked.get("cursor", ["0"])[0])
        answer: dict[str, object] = {"status": "OK", "results": found[start : start + 30]}
        if start + 30 < len(found):
            first = {name: values[0] for name, values in asked.items()}
            query = urlencode(first | {"cursor": str(start + 30)})
            answer["next_url"] = f"https://api.massive.com/v3/reference/options/contracts?{query}"
        return 200, answer
