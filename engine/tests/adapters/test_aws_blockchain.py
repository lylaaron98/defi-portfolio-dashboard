"""Pool prices, from the records to the database. SYNTHETIC: every trade is made up.

The hosted database is a stand-in on this computer. See `hosted_and_local` in conftest.py.
"""

import json
import os
from collections.abc import Iterator
from dataclasses import replace
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

import psycopg
import pytest
from aws_blockchain_server import (
    BTC_USDC,
    ETH_USDT,
    SIMPLE_USDC,
    SIMPLE_USDT,
    USDC_ETH,
    USDC_ETH_DEAR,
    Row,
    SyntheticBlockchain,
    data,
    parquet,
    rows,
    simple_trade,
    trade,
    usual,
)
from test_server import get, running

from trade_engine import __main__ as commands
from trade_engine.adapters.aws_blockchain import AwsBlockchainSource
from trade_engine.data_check import Kind, check_prices
from trade_engine.instruments import Pool
from trade_engine.pools import PoolMinute
from trade_engine.price_source import SourceError
from trade_engine.prices import Price, PriceError
from trade_engine.settings import SettingsError

type Pair = tuple[psycopg.Connection, psycopg.Connection]

DAY = timedelta(days=1)
JAN_1 = datetime(2026, 1, 1, tzinfo=UTC)
NOON = datetime(2026, 1, 1, 12)  # noqa: DTZ001 (the files' own times have no zone)
POOLS = {USDC_ETH, USDC_ETH_DEAR, ETH_USDT, BTC_USDC, SIMPLE_USDC, SIMPLE_USDT}


def with_only(*trades: tuple[Pool, datetime, int, str]) -> SyntheticBlockchain:
    """A day with these trades alone: the pool, time, place in the block and data."""
    others = [row for row in rows(JAN_1.date()) if row[2] == 0]
    block = {row[3]: row[1] for row in others}
    mine: list[Row] = [(p.address, block[at], place, at, d) for p, at, place, d in trades]
    return SyntheticBlockchain(lambda _: parquet(others + mine))


def fetch(server: SyntheticBlockchain, pool: Pool = USDC_ETH) -> list[Price]:
    source = server.source()
    return [p for original in source.fetch(pool, JAN_1, JAN_1 + DAY) for p in source.read(original)]


@pytest.mark.parametrize("pool", [USDC_ETH, ETH_USDT, BTC_USDC])
def test_a_minute_is_made_from_its_trades_in_order(pool: Pool) -> None:
    """Whichever token the pool puts first, prices are in dollars for one coin."""
    later = NOON + timedelta(seconds=48)
    server = with_only(
        (pool, later, 3, trade(pool, 104, 1)),
        (pool, NOON, 9, trade(pool, 107, 2, bought=False)),
        (pool, NOON, 4, trade(pool, 101, 3)),
        (pool, NOON + timedelta(minutes=1), 1, trade(pool, 150, 1)),
    )
    price, _ = fetch(server, pool)
    assert price.starts_at == NOON.replace(tzinfo=UTC)
    found = [round(value, 4) for value in (price.open, price.high, price.low, price.close) if value]
    assert found == [101, 107, 101, 104]
    assert price.trades == 3
    # The one who sold also paid the pool's fee, in coins.
    fee = Decimal("0.003") if pool == BTC_USDC else Decimal("0.0005")
    assert price.volume is not None
    assert abs(price.volume - (4 + 2 / (1 - fee))) < Decimal("0.000001")
    assert price.average is not None
    assert abs(price.average - Decimal(3 * 101 + 2 * 107 + 104) / 6) < Decimal("0.0001")


def test_the_last_block_can_arrive_just_after_the_minute() -> None:
    [price] = fetch(with_only((USDC_ETH, NOON, 1, trade(USDC_ETH, 100, 1))))
    assert price.known_at == price.starts_at + timedelta(seconds=72)


def test_dust_that_rounds_to_nothing_is_left_out() -> None:
    root = 10**30
    server = with_only((USDC_ETH, NOON, 1, data(1, 0, root, 1, 1)))
    assert fetch(server) == []


def test_amounts_that_go_the_same_way_are_refused() -> None:
    with pytest.raises(PriceError, match="opposite"):
        fetch(with_only((USDC_ETH, NOON, 1, data(5, 5, 10**30, 1, 1))))


def test_the_same_trade_twice_is_refused() -> None:
    one = (USDC_ETH, NOON, 1, trade(USDC_ETH, 100, 1))
    with pytest.raises(PriceError, match="twice"):
        fetch(with_only(one, one))


SOLD = simple_trade(SIMPLE_USDC, 100, -10)


def with_simple(*records: tuple[int, str], at: datetime = NOON) -> SyntheticBlockchain:
    return with_only(*((SIMPLE_USDC, at, place, content) for place, content in records))


def held(server: SyntheticBlockchain, pool: Pool = SIMPLE_USDC) -> list[PoolMinute]:
    [original] = server.source().fetch(pool, JAN_1, JAN_1 + DAY)
    return list(AwsBlockchainSource.read_pools(original))


@pytest.mark.parametrize("pool", [SIMPLE_USDC, SIMPLE_USDT])
@pytest.mark.parametrize("coins", [10, -10])
def test_a_simple_pools_minute_says_what_it_holds(pool: Pool, coins: int) -> None:
    after, swap = simple_trade(pool, 100, coins)
    server = with_only((pool, NOON, 5, after), (pool, NOON, 6, swap))
    [minute], [price] = held(server, pool), fetch(server, pool)
    assert minute.starts_at == price.starts_at == NOON.replace(tzinfo=UTC)
    assert minute.base_held == 1000 - coins
    # Both amounts multiplied only grow by the fee: 0.3% of what came in.
    if coins < 0:
        assert minute.quote_held == pytest.approx(Decimal(100_000_000) / Decimal("1009.97"))
        assert price.volume == 10
    else:
        paid = Decimal(100_000 * 10) / 990 / Decimal("0.997")
        assert minute.quote_held == pytest.approx(100_000 + paid)
    assert price.close == pytest.approx(minute.price)
    # These are after Uniswap started to keep a sixth of the growth.
    whole = (minute.base_held * minute.quote_held / 100_000_000).sqrt()
    assert float(minute.growth - 1) == pytest.approx(float(whole - 1) * 5 / 6, rel=1e-6)


def test_providers_got_every_fee_until_uniswap_kept_a_part() -> None:
    [original] = (
        with_simple((5, SOLD[0]), (6, SOLD[1])).source().fetch(SIMPLE_USDC, JAN_1, JAN_1 + DAY)
    )
    [after] = AwsBlockchainSource.read_pools(original)
    content = json.loads(original.body)
    earlier = 7 * 86400
    content["trades"] = [[b, place, at - earlier, d] for b, place, at, d in content["trades"]]
    request = original.request.replace("2026-01-01", "2025-12-25").replace(
        "2026-01-02", "2025-12-26"
    )
    [before] = AwsBlockchainSource.read_pools(
        replace(original, body=json.dumps(content).encode(), request=request)
    )
    assert float(after.growth - 1) == pytest.approx(float(before.growth - 1) * 5 / 6)


def test_a_loan_that_is_paid_back_earns_a_fee_and_makes_no_price() -> None:
    coin, dollars = 10**20, 10**11
    lent = data(dollars + 300, coin), data(1300, 0, 1000, 0)
    server = with_simple((5, lent[0]), (6, lent[1]))
    assert fetch(server, SIMPLE_USDC) == []
    [minute] = held(server)
    assert minute.growth > 1


@pytest.mark.parametrize(
    ("records", "problem"),
    [
        ([(6, SOLD[1])], "no record of what the pool held"),
        ([(4, SOLD[0]), (6, SOLD[1])], "no record of what the pool held"),
        ([(5, data(10**9, 10**9)), (6, data(0, 10, 500, 0))], "more out"),
        ([(5, data(5, 5)), (6, data(9, 0, 0, 1))], "empty"),
    ],
)
def test_a_simple_pools_records_have_to_agree(records: list[tuple[int, str]], problem: str) -> None:
    with pytest.raises(PriceError, match=problem):
        held(with_simple(*records))


def test_only_simple_pools_say_what_they_hold() -> None:
    assert held(SyntheticBlockchain(), USDC_ETH) == []


def test_the_original_keeps_each_record_as_published() -> None:
    sent = trade(USDC_ETH, 100, 1)
    source = with_only((USDC_ETH, NOON, 7, sent)).source()
    [original] = source.fetch(USDC_ETH, JAN_1, JAN_1 + DAY)
    content = json.loads(original.body)
    [[block, place, seconds, kept]] = content["trades"]
    assert (place, seconds, kept) == (7, int(JAN_1.timestamp()) + 43200, sent)
    assert block > 0
    [[name, version]] = content["files"]
    assert name.startswith("v1.0/eth/logs/date=2026-01-01/")
    assert version


def test_an_original_for_another_pool_is_refused() -> None:
    source = SyntheticBlockchain().source()
    [original] = source.fetch(USDC_ETH, JAN_1, JAN_1 + DAY)
    other = original.request.replace(USDC_ETH.id, ETH_USDT.id)
    with pytest.raises(PriceError, match="asked for"):
        list(source.read(replace(original, request=other)))


def test_each_day_is_fetched_once_for_every_pool() -> None:
    server = SyntheticBlockchain()
    source = server.source()
    for pool in sorted(POOLS, key=lambda each: each.id):
        assert list(source.fetch(pool, JAN_1, JAN_1 + DAY))
    assert server.lists == ["2026-01-01"]


def _broken(day: date) -> bytes:
    return usual(day)[:-4] + b"nope"


def _half(day: date) -> bytes:
    return parquet([row for row in rows(day) if row[3].hour < 12])


def _hole(day: date) -> bytes:
    return parquet([row for row in rows(day) if row[3].hour != 12])


def _other_day(day: date) -> bytes:
    return usual(day - DAY)


@pytest.mark.parametrize(
    ("server", "problem"),
    [
        (SyntheticBlockchain(lambda _: None), "aren't published yet"),
        (SyntheticBlockchain(_half), "aren't all there"),
        (SyntheticBlockchain(_hole), "aren't all there"),
        (SyntheticBlockchain(_other_day), "aren't all there"),
        (SyntheticBlockchain(_broken), "can't be read"),
        (SyntheticBlockchain(change=lambda *_: (200, b"<x")), "list of files"),
        (SyntheticBlockchain(change=lambda *_: (403, b"")), "error 403"),
        (SyntheticBlockchain(change=lambda *_: (302, b"")), "error 302"),
        (SyntheticBlockchain(change=lambda n, _: (412, b"") if n == 3 else None), "changed while"),
    ],
)
def test_a_day_that_cannot_be_trusted_stops_the_download(
    server: SyntheticBlockchain, problem: str
) -> None:
    with pytest.raises(SourceError, match=problem):
        fetch(server)
    assert server.waits == []


def test_a_busy_or_cut_off_answer_is_tried_again() -> None:
    bad = {1: (503, b""), 3: (206, b"short")}
    server = SyntheticBlockchain(change=lambda number, _: bad.get(number))
    assert fetch(server) == fetch(SyntheticBlockchain())
    assert server.waits == [5, 5]


def test_how_many_days_it_goes_back() -> None:
    now = datetime(2026, 1, 20, 5, 59, tzinfo=UTC)
    source = AwsBlockchainSource.from_settings({"POOL_DAYS": "3"})
    # Until 06:00, the day before might not be out yet.
    assert source.available(now) == (JAN_1 + 15 * DAY, JAN_1 + 18 * DAY)
    assert source.available(now + timedelta(minutes=1))[1] == JAN_1 + 19 * DAY
    everything = AwsBlockchainSource.from_settings({"POOL_DAYS": "5000"})
    assert everything.available(now)[0] == datetime(2021, 5, 5, tzinfo=UTC)
    for wrong in ("0", "-1", "5001", "a month"):
        with pytest.raises(SettingsError, match="POOL_DAYS"):
            AwsBlockchainSource.from_settings({"POOL_DAYS": wrong})


@pytest.fixture
def downloading(hosted_and_local: Pair, monkeypatch: pytest.MonkeyPatch) -> Iterator[Pair]:
    monkeypatch.setenv("PRICE_SOURCE", "sample")
    end = JAN_1 + 3 * DAY
    monkeypatch.setattr(AwsBlockchainSource, "available", lambda *_: (end - 3 * DAY, end))
    yield hosted_and_local


def use(server: SyntheticBlockchain, monkeypatch: pytest.MonkeyPatch) -> None:
    source = server.source()
    monkeypatch.setattr(AwsBlockchainSource, "from_settings", lambda _: source)


def download() -> int:
    return commands.main(["download", "--source", "aws_blockchain"])


def test_a_download_goes_a_day_at_a_time_and_carries_on(
    downloading: Pair, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    hosted, local = downloading
    use(SyntheticBlockchain(lambda day: None if day.day == 2 else usual(day)), monkeypatch)
    assert download() == 1
    shown = capsys.readouterr()
    assert "3 days to do, about 0.7 GB to fetch" in shown.out
    assert "What was finished is kept" in shown.err

    server = SyntheticBlockchain()
    use(server, monkeypatch)
    assert download() == 0
    assert server.lists == ["2026-01-02", "2026-01-03"]
    shown = capsys.readouterr()
    assert "2 days to do" in shown.out
    assert "from 2026-01-01 00:" in shown.out
    assert download() == 0
    assert "GB" not in capsys.readouterr().out

    rows = local.execute(
        "SELECT name, base_name, quote_name, exchange, type, fee, count(price)"
        " FROM engine.pool JOIN engine.instrument ON id = pool.instrument_id"
        " JOIN engine.price USING (instrument_id) GROUP BY 1, 2, 3, 4, 5, 6"
    ).fetchall()
    assert {(name, base, quote, fee) for name, base, quote, *_, fee, _ in rows} == {
        (USDC_ETH.id, "ETH", "USDC", Decimal("0.0005")),
        (USDC_ETH_DEAR.id, "ETH", "USDC", Decimal("0.003")),
        (ETH_USDT.id, "ETH", "USDT", Decimal("0.0005")),
        (BTC_USDC.id, "WBTC", "USDC", Decimal("0.003")),
        (SIMPLE_USDC.id, "ETH", "USDC", Decimal("0.003")),
        (SIMPLE_USDT.id, "ETH", "USDT", Decimal("0.003")),
    }
    assert {row[3:5] for row in rows} == {
        ("Uniswap v3", "concentrated liquidity"),
        ("Uniswap v2", "liquidity across all prices"),
    }
    assert len({row[-1] for row in rows}) == 1
    # Nothing about pools goes in the hosted database.
    assert hosted.execute("SELECT count(*) FROM engine.price").fetchone() == (0,)
    assert hosted.execute("SELECT count(*) FROM engine.pool").fetchone() == (0,)

    reports = list(check_prices(local, "aws_blockchain"))
    assert len(reports) == 3 * len(POOLS)
    assert not any(report.skip for report in reports)
    assert {finding.kind for report in reports for finding in report.findings} >= {Kind.NO_TRADES}


def test_a_rebuild_brings_back_the_details_too(
    downloading: Pair, monkeypatch: pytest.MonkeyPatch
) -> None:
    _, local = downloading
    use(SyntheticBlockchain(), monkeypatch)
    assert download() == 0

    def everything() -> list[tuple[object, ...]]:
        return local.execute(
            "SELECT name, p.*, starts_at, close FROM engine.pool p"
            " JOIN engine.instrument ON id = p.instrument_id"
            " JOIN engine.price USING (instrument_id) ORDER BY name, starts_at"
        ).fetchall()

    def held() -> list[tuple[object, ...]]:
        return local.execute(
            "SELECT * FROM engine.pool_minute ORDER BY instrument_id, starts_at"
        ).fetchall()

    before, held_before = everything(), held()
    assert before
    assert held_before
    local.execute("DELETE FROM engine.pool")
    local.execute("DELETE FROM engine.price")
    local.execute("DELETE FROM engine.pool_minute")
    assert commands.main(["rebuild"]) == 0
    assert everything() == before
    assert held() == held_before
    monkeypatch.setattr("builtins.input", lambda _: "aws_blockchain")
    assert commands.main(["delete-source", "aws_blockchain"]) == 0
    assert local.execute("SELECT count(*) FROM engine.pool").fetchone() == (0,)
    assert held() == []


def test_the_app_gets_each_pool_with_its_source(
    downloading: Pair, monkeypatch: pytest.MonkeyPatch
) -> None:
    with running(os.environ) as server:
        status, content, _ = get(server, "/pools")
        assert status == 503
        assert "No pool prices are stored" in content["problem"]
        use(SyntheticBlockchain(), monkeypatch)
        assert download() == 0
        status, content, _ = get(server, "/pools")
        assert get(server, "/pools", "pools.example.com")[0] == 403
    assert status == 200
    [credit] = content["credits"]
    assert "AWS Public Blockchain Data" in credit
    assert [(pool["tokens"], pool["fee"]) for pool in content["pools"]] == [
        (["ETH", "USDC"], 0.05),
        (["ETH", "USDC"], 0.3),
        (["ETH", "USDC"], 0.3),
        (["ETH", "USDT"], 0.05),
        (["ETH", "USDT"], 0.3),
        (["WBTC", "USDC"], 0.3),
    ]
    pool = content["pools"][0]
    # 3 January is quiet, and its last trade is on the 2nd.
    assert [day["day"] for day in pool["days"]] == ["2026-01-01", "2026-01-02"]
    assert pool["last"].startswith("2026-01-02T")
    day = pool["days"][1]
    assert 100 <= day["price"] < 107
    assert day["volume"] == pytest.approx(day["trades"] * 2 * 103, rel=0.02)
