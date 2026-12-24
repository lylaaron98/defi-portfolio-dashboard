"""The live price table. Every price here is SYNTHETIC."""

import io
from datetime import UTC, datetime
from decimal import Decimal

import pytest

from trade_engine.__main__ import main
from trade_engine.instruments import InstrumentError, Share, parse_id
from trade_engine.live import Quote
from trade_engine.live_screen import instrument_named, show

SPY, QQQ = Share("SPY"), Share("QQQ")
QUOTE = Quote(
    instrument=SPY,
    last=Decimal("100.0150"),
    last_at=datetime(2026, 1, 5, 14, 30, 1, tzinfo=UTC),
    bid=Decimal("100.0100"),
    bid_size=Decimal(1300),
)


class Terminal(io.StringIO):
    def isatty(self) -> bool:
        return True


def test_each_change_is_a_line_when_it_is_not_a_terminal() -> None:
    screen = io.StringIO()
    show(iter([QUOTE]), [QQQ, SPY], screen)
    heading, row = screen.getvalue().splitlines()
    assert heading.split()[:3] == ["Name", "Last", "Bid"]
    assert row.split() == ["SPY", "100.015", "100.01", "-", "1,300", "-", "05", "Jan", "09:30:01"]


def test_a_terminal_updates_in_place() -> None:
    screen = Terminal()
    show(iter([QUOTE, QUOTE]), [QQQ, SPY], screen)
    assert screen.getvalue().count("\x1b[2A") == 2


def test_names() -> None:
    assert instrument_named("spy") == SPY
    option = "option:US:SPY:2028-01-21:C:750"
    assert instrument_named(option) == parse_id(option)
    with pytest.raises(InstrumentError):
        instrument_named("S P Y")


def test_the_command_says_what_is_missing(
    capsys: pytest.CaptureFixture[str], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delenv("LIVE_SOURCE", raising=False)
    assert main(["live", "SPY"]) == 1
    assert "LIVE_SOURCE" in capsys.readouterr().err
