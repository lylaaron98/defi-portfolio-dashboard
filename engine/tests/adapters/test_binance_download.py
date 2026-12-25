"""The whole of crypto, from the download to a test of a rule. SYNTHETIC: every price is made up.

The hosted database is a stand-in on this computer. See `hosted_and_local` in conftest.py.
"""

import re
from datetime import UTC, date, datetime

import psycopg
import pytest
from binance_server import DAY, STEP, SyntheticBinance

from trade_engine import __main__ as commands
from trade_engine.adapters.binance import BinanceSource
from trade_engine.adapters.binance.client import Client

type Pair = tuple[psycopg.Connection, psycopg.Connection]

PAIRS = {"pair:BTC:USDT", "pair:ETH:USDT"}


def use(server: SyntheticBinance, monkeypatch: pytest.MonkeyPatch, days: int | None = None) -> None:
    """Point the source at the stand-in. `days` makes the download shorter than two years."""
    client = Client(server.address, wait=server.waits.append)
    monkeypatch.setattr(BinanceSource, "from_settings", lambda _: BinanceSource(client))
    # Shares come from somewhere else, and that setting stays as it is.
    monkeypatch.setenv("PRICE_SOURCE", "sample")
    if days:
        end = datetime(2026, 1, 3, tzinfo=UTC)
        monkeypatch.setattr(BinanceSource, "available", lambda *_: (end - days * DAY, end))


def stored(connection: psycopg.Connection) -> dict[str, list[datetime]]:
    found: dict[str, list[datetime]] = {}
    for name, starts_at in connection.execute(
        "SELECT name, starts_at FROM engine.price JOIN engine.instrument ON id = instrument_id"
        " ORDER BY 1, 2"
    ):
        found.setdefault(name, []).append(starts_at)
    return found


def test_two_years_go_in_the_local_database_and_carry_on_after_a_stop(
    hosted_and_local: Pair, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    hosted, local = hosted_and_local
    use(SyntheticBinance(lambda number, _: (403, b"") if number > 30 else None), monkeypatch)
    assert commands.main(["download", "--source", "binance"]) == 1
    assert "What was finished is kept" in capsys.readouterr().err
    halfway = stored(local)
    assert halfway.keys() == {"pair:BTC:USDT"}

    working = SyntheticBinance()
    use(working, monkeypatch)
    assert commands.main(["download", "--source", "binance"]) == 0
    assert "from binance into the LOCAL database" in capsys.readouterr().out
    # The months that had finished aren't asked for again.
    finished = {f"{at:%Y-%m}" for at in halfway["pair:BTC:USDT"]}
    assert finished
    assert not [path for path in working.paths if "BTC" in path and path[-11:-4] in finished]
    first, last = working.source().available(datetime.now(UTC))
    # Two days have no trades. See `has_trades` in binance_server.py.
    every = {
        datetime.fromtimestamp(at, UTC)
        for at in range(int(first.timestamp()), int(last.timestamp()), 60)
        if at // 60 % STEP == 0
    }
    expected = sorted(at for at in every if at.date() not in {date(2026, 1, 3), date(2026, 1, 4)})
    assert stored(local) == dict.fromkeys(sorted(PAIRS), expected)
    assert stored(hosted) == {}

    asked = len(working.paths)
    assert commands.main(["download", "--source", "binance"]) == 0
    assert "nothing new to download" in capsys.readouterr().out
    assert len(working.paths) == asked


def test_gaps_are_listed_and_the_test_rule_runs_on_the_days_without_one(
    hosted_and_local: Pair, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    gap = frozenset(datetime(2025, 12, 31, 5, minute, tzinfo=UTC) for minute in range(10, 13))
    use(SyntheticBinance(missing=gap), monkeypatch, days=5)
    hosted, local = hosted_and_local
    # Prices need the local database only, so the hosted one can sleep.
    with monkeypatch.context() as sleeping:
        sleeping.setattr("trade_engine.database.connect", refuse)
        sleeping.setattr(commands, "connect", refuse)
        download_and_check(capsys)

    # The last two of the five days are kept for a final check.
    assert commands.main(["simulate", "example", "--source", "binance"]) == 0
    shown = capsys.readouterr().out
    assert "pair:BTC:USDT, practice dates 2025-12-29 to 2025-12-30, 2 days" in shown
    assert "2025-12-31: The data check found a gap or mistake." in shown
    # Results are saved with the others, and the prices stay where they were.
    saved = hosted.execute("SELECT id, trades FROM engine.run ORDER BY id").fetchall()
    assert len(saved) == 2
    assert all(trades for _, trades in saved)
    assert local.execute("SELECT count(*) FROM engine.run").fetchone() == (0,)
    assert stored(hosted) == {}

    # Each one still adds up from its trades here and its prices there, fractions of a coin too.
    for number, _ in saved:
        assert commands.main(["result", str(number), "--trades"]) == 0
        shown = capsys.readouterr().out
        assert "every price it used is still stored and the same" in shown
        assert re.search(r"^1\. \d+\.\d+ of pair:(BTC|ETH):USDT:", shown, re.MULTILINE)
    local.execute("UPDATE engine.price SET close = close + 1, high = high + 1")
    assert commands.main(["result", str(saved[0][0])]) == 1
    assert "This result no longer adds up" in capsys.readouterr().out


def download_and_check(capsys: pytest.CaptureFixture[str]) -> None:
    assert commands.main(["download", "--source", "binance"]) == 0
    capsys.readouterr()

    assert commands.main(["check-prices", "--source", "binance"]) == 0
    shown = capsys.readouterr().out
    assert "pair:ETH:USDT: 2025-12-29 to 2026-01-02, 5 days checked." in shown
    assert "7,197 minutes stored, of 7,200 the market was open for." in shown
    assert "2025-12-31: 3 missing, unexplained" in shown


def refuse(*_: object) -> None:
    raise AssertionError("The hosted database was asked for.")


def test_a_rebuild_and_a_delete_find_crypto_in_the_local_database(
    hosted_and_local: Pair, monkeypatch: pytest.MonkeyPatch
) -> None:
    hosted, local = hosted_and_local
    use(SyntheticBinance(), monkeypatch, days=2)
    assert commands.main(["download", "--source", "binance"]) == 0
    before = stored(local)
    assert before.keys() == PAIRS
    local.execute("DELETE FROM engine.price")
    assert commands.main(["rebuild"]) == 0
    assert (stored(hosted), stored(local)) == ({}, before)
    monkeypatch.setattr("builtins.input", lambda _: "binance")
    assert commands.main(["delete-source", "binance"]) == 0
    assert stored(local) == {}


def test_crypto_is_never_hosted_when_there_is_no_local_database(
    hosted_and_local: Pair, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    hosted, _ = hosted_and_local
    server = SyntheticBinance()
    use(server, monkeypatch, days=2)
    monkeypatch.delenv("POSTGRES_PASSWORD")
    assert commands.main(["download", "--source", "binance"]) == 1
    assert "POSTGRES_PASSWORD" in capsys.readouterr().err
    assert server.paths == []
    assert stored(hosted) == {}
