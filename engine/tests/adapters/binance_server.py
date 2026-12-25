"""A stand-in for Binance's archive on this computer, giving SYNTHETIC prices near 100.

It follows the public documentation: a zip file for each day, one for each finished month that comes
out later, a checksum beside each, and times in millionths of a second from January 2025.
"""

import hashlib
import io
import re
import threading
import zipfile
from collections.abc import Callable
from datetime import UTC, date, datetime, timedelta
from functools import cache
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from trade_engine.adapters.binance import BinanceSource
from trade_engine.adapters.binance.client import Client

DAY = timedelta(days=1)
_PATH = re.compile(
    r"/data/spot/(daily|monthly)/klines/(BTCUSDT|ETHUSDT)/1m/\2-1m-(\d{4}-\d{2}(?:-\d{2})?)\.zip"
)
# One minute in 37 is there. A real file has every minute, but that would make these tests slow.
STEP = 37


def has_trades(minute: int) -> bool:
    """No trades at all on 3 and 4 January 2026, as if the exchange was closed for repairs."""
    day = datetime.fromtimestamp(minute * 60, UTC).date()
    return minute % STEP == 0 and day not in (date(2026, 1, 3), date(2026, 1, 4))


def row(minute: int, traded: bool | None = None) -> str:
    """The start, four prices, volume, end, value, trades, and three columns nobody uses."""
    price = 100 + minute % 700 / 100
    traded = has_trades(minute) if traded is None else traded
    unit = 1_000_000 if minute * 60 >= datetime(2025, 1, 1, tzinfo=UTC).timestamp() else 1_000
    volume = 2.5 if traded else 0
    amounts = [price, price + 0.25, price - 0.25, price, volume]
    return ",".join(
        [
            str(minute * 60 * unit),
            *(f"{amount:.8f}" for amount in amounts),
            str((minute + 1) * 60 * unit - 1),
            f"{volume * price:.8f}",
            "12" if traded else "0",
            "1.00000000",
            "100.00000000",
            "0",
        ]
    )


def zipped(name: str, text: str) -> bytes:
    file = io.BytesIO()
    with zipfile.ZipFile(file, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr(name, text)
    return file.getvalue()


@cache
def made(code: str, dates: str, missing: frozenset[datetime] | None = None) -> bytes:
    """The zip file for one day or month. With `missing`, every other minute is in it."""
    whole_month = len(dates) == 7
    start = datetime.fromisoformat(dates + "-01" if whole_month else dates).replace(tzinfo=UTC)
    end = (start + 31 * DAY).replace(day=1) if whole_month else start + DAY
    first, last = (int(moment.timestamp()) // 60 for moment in (start, end))
    if missing is None:
        rows = [row(minute) for minute in range(-(-first // STEP) * STEP, last, STEP)]
    else:
        left_out = {int(moment.timestamp()) // 60 for moment in missing}
        rows = [row(minute, True) for minute in range(first, last) if minute not in left_out]
    return zipped(f"{code}-1m-{dates}.csv", "".join(f"{each}\n" for each in rows))


class SyntheticBinance:
    """`change` can swap the answer to a request, given its number from 1 and its path. `missing`
    is for `made`."""

    def __init__(
        self,
        change: Callable[[int, str], tuple[int, bytes] | None] = lambda *_: None,
        missing: frozenset[datetime] | None = None,
    ) -> None:
        self.missing = missing
        self.paths: list[str] = []
        self.waits: list[float] = []
        outer = self

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self) -> None:
                outer.paths.append(self.path)
                changed = change(len(outer.paths), self.path)
                code, body = outer.answer(self.path) if changed is None else changed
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

    def source(self) -> BinanceSource:
        return BinanceSource(Client(self.address, wait=self.waits.append))

    @property
    def files(self) -> list[str]:
        """The dates of each zip file asked for."""
        found = (_PATH.fullmatch(path) for path in self.paths)
        return [match[3] for match in found if match]

    def answer(self, path: str) -> tuple[int, bytes]:
        match = _PATH.fullmatch(path.removesuffix(".CHECKSUM"))
        if match is None:
            return 404, b"NoSuchKey"
        folder, code, dates = match.groups()
        whole_month = len(dates) == 7
        assert whole_month == (folder == "monthly")
        today = datetime.now(UTC).date()
        if whole_month:
            following = (date.fromisoformat(f"{dates}-01") + 31 * DAY).replace(day=1)
            ready = following + 6 * DAY <= today
        else:
            ready = date.fromisoformat(dates) < today
        if not ready:
            return 404, b"NoSuchKey"
        body = made(code, dates, self.missing)
        if path.endswith(".CHECKSUM"):
            name = f"{code}-1m-{dates}.zip"
            return 200, f"{hashlib.sha256(body).hexdigest()}  {name}\n".encode()
        return 200, body
