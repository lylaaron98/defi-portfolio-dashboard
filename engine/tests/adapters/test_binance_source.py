"""Binance's archive: which files are asked for, and what's refused. SYNTHETIC: all made up."""

import hashlib
from datetime import UTC, datetime, timedelta
from decimal import Decimal

import pytest
from binance_server import DAY, STEP, SyntheticBinance, has_trades, made, row, zipped

from trade_engine.adapters.binance import BinanceSource
from trade_engine.instruments import CryptoPair, InstrumentError
from trade_engine.originals import Original
from trade_engine.price_source import SourceError
from trade_engine.prices import Price, PriceError

ETH = CryptoPair("ETH", "USDT")
NEW_YEAR = datetime(2025, 1, 1, tzinfo=UTC)
MINUTE = timedelta(minutes=1)


def minute(moment: datetime) -> int:
    return int(moment.timestamp()) // 60


def fetch(server: SyntheticBinance, start: datetime, end: datetime) -> list[Price]:
    source = server.source()
    return [price for each in source.fetch(ETH, start, end) for price in source.read(each)]


def day_file(body: bytes, dates: str = "2025-01-01") -> Original:
    start = datetime.fromisoformat(dates).replace(tzinfo=UTC)
    return Original(
        source="binance",
        request=f"/data/spot/daily/klines/ETHUSDT/1m/ETHUSDT-1m-{dates}.zip"
        f" from {start.isoformat()} to {(start + DAY).isoformat()}",
        received_at=datetime(2026, 1, 1, tzinfo=UTC),
        body=body,
    )


def day_of(*rows: str, dates: str = "2025-01-01") -> Original:
    return day_file(zipped(f"ETHUSDT-1m-{dates}.csv", "".join(f"{each}\n" for each in rows)), dates)


def test_a_row_is_read_exactly() -> None:
    # The start, four prices, volume, end, value, trades, and three columns nobody uses.
    line = (
        "1735689600000000,3300.10000000,3301.50000000,3299.00000000,3300.00000000,2.00000000,"
        "1735689659999999,6601.00000000,42,1.00000000,3300.00000000,0"
    )
    [price] = BinanceSource.read(day_of(line))
    assert price.instrument == ETH
    assert (price.starts_at, price.known_at) == (NEW_YEAR, NEW_YEAR + MINUTE)
    assert (price.open, price.high, price.low, price.close) == (
        Decimal("3300.1"),
        Decimal("3301.5"),
        Decimal(3299),
        Decimal(3300),
    )
    assert (price.volume, price.average, price.trades) == (Decimal(2), Decimal("3300.5"), 42)
    assert str(price.close) == "3300"


def test_the_time_format_changes_at_new_year_2025_without_a_gap_or_a_jump() -> None:
    before = made("ETHUSDT", "2024-12-31")
    after = made("ETHUSDT", "2025-01-01")
    old, new = row(minute(NEW_YEAR) - 1), row(minute(NEW_YEAR))
    assert (len(old.split(",")[0]), len(new.split(",")[0])) == (13, 16)
    prices = [
        *BinanceSource.read(day_file(before, "2024-12-31")),
        *BinanceSource.read(day_file(after)),
    ]
    first, last = minute(NEW_YEAR - DAY), minute(NEW_YEAR + DAY)
    assert [minute(price.starts_at) for price in prices] == [
        at for at in range(first, last) if at % STEP == 0
    ]


def test_whole_months_come_as_one_file_and_the_rest_by_the_day() -> None:
    server = SyntheticBinance()
    fetch(server, datetime(2025, 1, 30, tzinfo=UTC), datetime(2025, 4, 3, tzinfo=UTC))
    assert server.files == [
        "2025-01-30",
        "2025-01-31",
        "2025-02",
        "2025-03",
        "2025-04-01",
        "2025-04-02",
    ]
    checksums = [path for path in server.paths if path.endswith(".CHECKSUM")]
    assert len(checksums) == len(server.files) == len(server.paths) / 2


def test_a_month_that_isnt_out_yet_comes_by_the_day() -> None:
    server = SyntheticBinance(
        lambda _, path: (404, b"NoSuchKey") if "monthly" in path and "2025-02" in path else None
    )
    start, end = datetime(2025, 1, 1, tzinfo=UTC), datetime(2025, 3, 1, tzinfo=UTC)
    prices = fetch(server, start, end)
    assert server.files == ["2025-01", *(f"2025-02-{day:02d}" for day in range(1, 29))]
    assert len(prices) == sum(has_trades(at) for at in range(minute(start), minute(end)))


def test_two_years_start_with_a_whole_month_and_end_with_a_day_that_is_out() -> None:
    source = SyntheticBinance().source()
    assert source.available(datetime(2026, 12, 25, 11, 59, tzinfo=UTC)) == (
        datetime(2024, 12, 1, tzinfo=UTC),
        datetime(2026, 12, 24, tzinfo=UTC),
    )
    _, end = source.available(datetime(2026, 12, 25, 12, 0, tzinfo=UTC))
    assert end == datetime(2026, 12, 25, tzinfo=UTC)
    start, _ = source.available(datetime(2028, 2, 29, 12, 0, tzinfo=UTC))
    assert start == datetime(2026, 2, 1, tzinfo=UTC)


def test_a_file_that_doesnt_match_its_checksum_is_tried_again_and_never_given() -> None:
    def spoil(_: int, path: str) -> tuple[int, bytes] | None:
        return (200, made("ETHUSDT", "2025-01-02")) if path.endswith("01-01.zip") else None

    server = SyntheticBinance(spoil)
    given: list[Original] = []
    with pytest.raises(SourceError, match="doesn't match its checksum, so it wasn't kept"):
        given.extend(server.source().fetch(ETH, NEW_YEAR, NEW_YEAR + DAY))
    assert [each.request[-9:] for each in given] == [".CHECKSUM"]
    assert server.files == ["2025-01-01"] * 4
    # Spoilt once, it's fine the second time.
    server = SyntheticBinance(lambda number, _: (200, b"half a file") if number == 2 else None)
    assert fetch(server, NEW_YEAR, NEW_YEAR + DAY)


@pytest.mark.parametrize(
    "body",
    [
        b"",
        b"<html>",
        b"0" * 64,
        hashlib.sha256(b"").hexdigest().encode() + b"  ETHUSDT-1m-2025-01-02.zip\n",
    ],
)
def test_a_checksum_that_isnt_for_the_file_stops_the_download(body: bytes) -> None:
    server = SyntheticBinance(lambda *_: (200, body))
    with pytest.raises(SourceError, match="checksum for ETHUSDT 2025-01-01 can't be read"):
        fetch(server, NEW_YEAR, NEW_YEAR + DAY)


@pytest.mark.parametrize(
    ("code", "tries", "message"),
    [
        (404, 1, "has no ETHUSDT-1m-2025-01-01.zip"),
        (403, 1, "error 403"),
        (302, 1, "error 302"),
        (429, 4, "error 429. It was tried 4 times"),
        (503, 4, "error 503. It was tried 4 times"),
    ],
)
def test_a_refusal_is_explained(code: int, tries: int, message: str) -> None:
    server = SyntheticBinance(lambda *_: (code, b""))
    with pytest.raises(SourceError, match=message):
        fetch(server, NEW_YEAR, NEW_YEAR + DAY)
    assert len(server.paths) == tries


def test_another_pair_is_refused_before_anything_is_asked_for() -> None:
    server = SyntheticBinance()
    with pytest.raises(InstrumentError, match="isn't set up for pair:DOGE:USDT"):
        list(server.source().fetch(CryptoPair("DOGE", "USDT"), NEW_YEAR, NEW_YEAR + DAY))
    assert server.paths == []


def test_a_minute_with_no_trades_is_left_out() -> None:
    quiet = datetime(2026, 1, 3, 12, 0, tzinfo=UTC)
    rows = [row(at) for at in range(minute(quiet), minute(quiet) + 20)]
    assert list(BinanceSource.read(day_of(*rows, dates="2026-01-03"))) == []


def test_the_good_row_below_is_good() -> None:
    assert len(list(BinanceSource.read(day_of(GOOD)))) == 1


GOOD = row(minute(NEW_YEAR), True)


@pytest.mark.parametrize(
    "rows",
    [
        pytest.param([GOOD, GOOD], id="the same minute twice"),
        pytest.param([row(minute(NEW_YEAR) + 7, True), GOOD], id="out of order"),
        pytest.param([row(minute(NEW_YEAR) + 1440, True)], id="another day"),
        pytest.param(
            [row(minute(NEW_YEAR) - 7, True)], id="the day before, in the older time format"
        ),
        pytest.param([GOOD.rsplit(",", 1)[0]], id="a column missing"),
        pytest.param([GOOD.replace("59999999", "59999")], id="times in two formats"),
        pytest.param([GOOD.replace("59999999", "119999999")], id="two minutes long"),
        pytest.param([GOOD.replace(",12,", ",twelve,")], id="not a number"),
        pytest.param(["open_time,open,high,low,close,a,b,c,d,e,f,g"], id="a heading"),
    ],
)
def test_a_file_with_a_mistake_is_refused(rows: list[str]) -> None:
    with pytest.raises(PriceError):
        list(BinanceSource.read(day_of(*rows)))


@pytest.mark.parametrize(
    "body",
    [
        pytest.param(zipped("ETHUSDT-1m-2025-01-02.csv", GOOD), id="another file inside"),
        pytest.param(made("ETHUSDT", "2025-01-01")[:-100], id="cut short"),
        pytest.param(zipped("ETHUSDT-1m-2025-01-01.csv", "\u00e9"), id="not plain text"),
    ],
)
def test_a_zip_that_isnt_right_is_refused(body: bytes) -> None:
    with pytest.raises(PriceError):
        list(BinanceSource.read(day_file(body)))
