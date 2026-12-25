"""What the app's Price data page is told, from mistakes planted in made-up prices. SYNTHETIC."""

import os
from collections.abc import Callable
from datetime import timedelta
from decimal import Decimal
from typing import Any

import psycopg
import pytest
from test_data_check import (
    CALL,
    PUT,
    SPY,
    START,
    Plant,
    at,
    committed,
    fetch,
    plant,
    row,
    without_a_minute,
)
from test_server import get, running

from trade_engine.database import Databases
from trade_engine.instruments import CryptoPair, Pool, Token
from trade_engine.pools import PoolDetails, save_pools
from trade_engine.price_store import save_prices
from trade_engine.prices import Price, PriceKind
from trade_engine.stored_content import stored_content

__all__ = ["committed", "plant"]


def content(connection: psycopg.Connection) -> dict[str, Any]:
    return stored_content(Databases(connection, connection), {"sample": "Made-up prices"})


def test_a_clean_share_has_no_gaps_and_no_price_is_passed_on(
    committed: psycopg.Connection,
) -> None:
    fetch(committed, SPY)
    found = content(committed)
    (share,) = found["coverage"]
    assert (share["name"], share["source"], share["zone"]) == ("SPY", "Made-up prices", "New York")
    assert (share["prices"], share["first"], share["last"]) == (1170, "2026-01-05", "2026-01-07")
    assert share["months"] == [{"month": "2026-01", "prices": 1170}]
    # Early and late hours were quiet, which is normal for a share and so isn't a gap.
    assert [(day["day"], day["state"]) for day in share["days"]] == [
        ("2026-01-05", "complete"),
        ("2026-01-06", "complete"),
        ("2026-01-07", "complete"),
    ]
    assert found["gaps"] == []
    assert not {"high", "low", "close", "price"} & set(share["days"][0])


def test_a_missing_minute_and_an_odd_price_are_named_with_their_reason(
    committed: psycopg.Connection, plant: Callable[[Plant], None]
) -> None:
    def change(rows: dict[str, str]) -> None:
        without_a_minute(rows)
        rows[at("06T16:00")] = row("100", "103")

    plant(change)
    fetch(committed, SPY)
    found = content(committed)
    assert [day["state"] for day in found["coverage"][0]["days"]] == [
        "skipped",
        "complete",
        "complete",
    ]
    (gap,) = found["gaps"]
    assert (gap["day"], gap["from"], gap["to"]) == ("2026-01-05", "11:00", "11:01")
    assert (gap["minutes"], gap["times"], gap["skip"]) == (1, 1, True)
    assert gap["what"] == "missing, unexplained"
    odd = [each for each in found["odd"] if each["what"] == "worth a look"]
    assert odd
    assert all(each["day"] == "2026-01-06" and not each["skip"] for each in odd)


def test_options_are_counted_together_and_not_checked(committed: psycopg.Connection) -> None:
    fetch(committed, SPY, CALL, PUT)
    share, options = content(committed)["coverage"]
    assert share["contracts"] == 0
    assert (options["name"], options["contracts"], options["days"]) == ("SPY options", 2, [])
    assert options["prices"] == 109


def test_a_quiet_pool_isnt_a_fault_and_a_silent_pair_is(committed: psycopg.Connection) -> None:
    pool = Pool(1, f"0x{'a' * 40}")
    pair = CryptoPair("ETH", "USDT")
    save_pools(
        committed,
        [
            PoolDetails(
                pool=pool,
                source="sample",
                base=Token(1, f"0x{'b' * 40}"),
                base_name="ETH",
                quote=Token(1, f"0x{'c' * 40}"),
                quote_name="USDC",
                exchange="Made up",
                type="made up",
                fee=Decimal("0.003"),
            )
        ],
    )
    save_prices(
        committed,
        [
            Price(
                instrument=each,
                source="sample",
                kind=PriceKind.TRADE,
                starts_at=START,
                known_at=START + timedelta(minutes=1),
                open=Decimal(100),
                high=Decimal(100),
                low=Decimal(100),
                close=Decimal(100),
                volume=Decimal(1),
            )
            for each in (pool, pair)
        ],
    )
    committed.execute(
        "INSERT INTO engine.download (instrument_id, source, seconds, covers_from, covers_to,"
        " status, finished_at) SELECT id, 'sample', 60, %s, %s, 'done', now()"
        " FROM engine.instrument",
        (START, START + timedelta(days=2)),
    )
    found = content(committed)
    silent, quiet = found["coverage"]
    assert (silent["name"], silent["zone"]) == ("ETH/USDT", "UTC")
    assert {day["state"] for day in silent["days"]} == {"skipped"}
    assert quiet["name"] == "ETH/USDC 0.30%"
    assert {day["state"] for day in quiet["days"]} == {"quiet"}
    assert {gap["skip"] for gap in found["gaps"] if gap["name"] == quiet["name"]} == {False}


def test_a_failed_download_shows_with_nothing_stored(committed: psycopg.Connection) -> None:
    fetch(committed, SPY)
    committed.execute("DELETE FROM engine.price")
    committed.execute("UPDATE engine.download SET status = 'failed', problem = 'It stopped.'")
    found = content(committed)
    (share,) = found["coverage"]
    assert (share["prices"], share["first"], share["months"]) == (0, None, [])
    assert found["gaps"][0]["reason"] == "The download failed. It stopped."


@pytest.mark.usefixtures("committed")
def test_the_app_gets_it_all_from_one_address(committed: psycopg.Connection) -> None:
    fetch(committed, SPY)
    with running(os.environ) as server:
        status, found, headers = get(server, "/stored")
        # Another download shows straight away, even though the last answer is kept for a while.
        assert get(server, "/stored")[1] == found
        fetch(committed, CALL)
        later = get(server, "/stored")[1]
    assert [each["name"] for each in later["coverage"]] == ["SPY", "SPY options"]
    assert (status, headers["Cache-Control"]) == (200, "no-store")
    assert [each["name"] for each in found["coverage"]] == ["SPY"]


def test_a_missing_database_is_a_clear_answer() -> None:
    with running({"POSTGRES_USER": "SYNTHETIC"}) as server:
        status, found, _ = get(server, "/stored")
    assert status == 503
    assert "POSTGRES_PASSWORD" in found["problem"]
