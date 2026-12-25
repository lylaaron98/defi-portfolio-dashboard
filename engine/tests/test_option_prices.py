"""Stored option prices, as a test of a rule gets them. SYNTHETIC: every price here is made up."""

import os
import re
from collections.abc import Iterator
from datetime import UTC, date, datetime, timedelta

import psycopg
import pytest

from trade_engine.__main__ import main
from trade_engine.adapters import PRICE_SOURCE
from trade_engine.adapters.sample import SampleSource
from trade_engine.data_check import checked_days
from trade_engine.database import open_databases
from trade_engine.downloads import download, start_downloading
from trade_engine.instruments import Instrument, Share
from trade_engine.market_hours import session_on
from trade_engine.option_prices import StoredOptions
from trade_engine.originals import open_store

type Pair = tuple[psycopg.Connection, psycopg.Connection]

SPY = Share("SPY")
FIRST, LAST = date(2026, 1, 5), date(2026, 1, 7)


@pytest.fixture
def filled(hosted_and_local: Pair, monkeypatch: pytest.MonkeyPatch) -> Iterator[Pair]:
    """The sample's share in one database and its options in the other, properly downloaded."""
    monkeypatch.setenv(PRICE_SOURCE, "sample")
    source, store = SampleSource(), open_store(os.environ)
    stretch = source.available(datetime.now(UTC))
    options = [
        option
        for day in (6, 7)
        for original in source.list_options(SPY, date(2026, 1, day))
        for option in source.read_options(original)
    ]
    wanted: list[Instrument] = [SPY, *options]
    with open_databases(os.environ) as databases:
        for _, connection in databases.each:
            start_downloading(connection, source)
        for instrument in wanted:
            download(databases.holding(instrument), store, source, instrument, stretch)
    yield hosted_and_local


def test_a_day_has_every_trade_in_its_main_session(filled: Pair) -> None:
    _, local = filled
    with open_databases(os.environ) as databases:
        options = StoredOptions(databases, "sample", SPY)
        assert options.days() == (FIRST, LAST)
        found = {
            (moment, contract.id, price.close)
            for day in (5, 6, 7)
            for moment, traded in options.on(date(2026, 1, day)).items()
            for contract, price in traded.items()
        }
        assert not options.left_out
        assert options.on(date(2026, 1, 10)) == {}
    rows = local.execute(
        "SELECT starts_at, name, close FROM engine.price"
        " JOIN engine.instrument ON instrument.id = instrument_id"
    ).fetchall()
    main_session = set()
    for moment, name, close in rows:
        session = session_on(SPY, moment.date())
        assert session
        if session.opens <= moment < session.closes:
            main_session.add((moment, name, close))
    assert found == main_session
    assert found


def test_a_contracts_day_with_a_mistake_is_left_out(filled: Pair) -> None:
    _, local = filled
    local.execute(
        "UPDATE engine.price SET low = 0 WHERE (instrument_id, starts_at) = ("
        " SELECT instrument_id, min(starts_at) FROM engine.price"
        " JOIN engine.instrument ON instrument.id = instrument_id"
        " WHERE name = 'option:US:SPY:2026-01-07:C:101' AND starts_at >= '2026-01-06'"
        " GROUP BY instrument_id)"
    )
    with open_databases(os.environ) as databases:
        options = StoredOptions(databases, "sample", SPY)
        traded = {name.id for found in options.on(date(2026, 1, 6)).values() for name in found}
        ((contract, day),) = options.left_out
        assert (contract.id, day) == ("option:US:SPY:2026-01-07:C:101", date(2026, 1, 6))
        assert contract.id not in traded
        assert traded
        later = options.on(date(2026, 1, 7)).values()
        assert any(contract in found for found in later)


def test_another_shares_options_arent_mixed_in(filled: Pair) -> None:
    with open_databases(os.environ) as databases:
        assert StoredOptions(databases, "sample", Share("SPYG")).days() is None


def test_only_the_days_asked_for_are_read(filled: Pair) -> None:
    hosted, _ = filled
    every = list(checked_days(hosted, "sample", SPY))
    some = list(checked_days(hosted, "sample", SPY, only=(FIRST + timedelta(days=1), LAST)))
    assert [report.day for report, _ in some] == [date(2026, 1, 6), LAST]
    assert [prices for _, prices in some] == [prices for _, prices in every[1:]]
    outside = date(2026, 2, 2)
    assert list(checked_days(hosted, "sample", SPY, only=(outside, outside))) == []


def test_the_command_tests_an_option_rule_with_both_gaps(
    filled: Pair, capsys: pytest.CaptureFixture[str]
) -> None:
    shown = []
    for _ in range(2):
        assert main(["simulate", "example_options"]) == 0
        # Only the result's number differs.
        shown.append(re.sub(r"Result \d+", "Result", capsys.readouterr().out))
    assert shown[0] == shown[1]
    assert "Both are estimates" in shown[0]
    assert re.search(r"Narrow gap +Wide gap\n", shown[0])
    assert re.search(r"Finished trades +[1-9]\d* +[1-9]\d*\n", shown[0])
    assert "These prices are made up" in shown[0]
    # Nothing that shows how much is in the account.
    assert "10,000" not in shown[0]


def test_the_command_says_when_there_are_no_options(
    filled: Pair, capsys: pytest.CaptureFixture[str]
) -> None:
    _, local = filled
    local.execute("TRUNCATE engine.instrument CASCADE")
    assert main(["simulate", "example_options"]) == 1
    assert "Run `make download-options` first" in capsys.readouterr().out
