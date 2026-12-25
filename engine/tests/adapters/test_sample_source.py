"""The made-up prices themselves, and choosing a source by its setting."""

from datetime import UTC, date, datetime, timedelta
from importlib import resources

import pytest

from trade_engine.__main__ import main
from trade_engine.adapters import SOURCES, chosen_source, open_source
from trade_engine.adapters.sample import SampleSource
from trade_engine.instruments import Share
from trade_engine.settings import SettingsError

SPY = Share("SPY")
DAYS = [date(2026, 1, day) for day in (5, 6, 7)]


def test_the_file_says_it_is_made_up() -> None:
    file = resources.files("trade_engine.adapters.sample").joinpath("prices.csv")
    assert file.read_text().startswith("# SYNTHETIC")


def test_the_share_has_every_minute_of_three_days() -> None:
    source = SampleSource()
    start, end = datetime(2026, 1, 1, tzinfo=UTC), datetime(2026, 2, 1, tzinfo=UTC)
    responses = source.fetch(SPY, start, end)
    prices = [price for response in responses for price in source.read(response)]
    opens = [datetime(day.year, day.month, day.day, 14, 30, tzinfo=UTC) for day in DAYS]
    expected = [first + timedelta(minutes=minute) for first in opens for minute in range(390)]
    assert [price.starts_at for price in prices] == expected


def test_no_option_trades_after_it_expires() -> None:
    source = SampleSource()
    start, end = datetime(2026, 1, 1, tzinfo=UTC), datetime(2026, 2, 1, tzinfo=UTC)
    options = [
        option
        for day in DAYS
        for response in source.list_options(SPY, day)
        for option in source.read_options(response)
    ]
    assert len(options) == 8
    for option in options:
        for response in source.fetch(option, start, end):
            days = [price.starts_at.date() for price in source.read(response)]
            assert days
            assert max(days) <= option.expiry


def test_the_setting_picks_the_source() -> None:
    for name, source in SOURCES.items():
        assert chosen_source({"PRICE_SOURCE": name}) is source
    assert isinstance(open_source({"PRICE_SOURCE": "sample"}), SampleSource)


@pytest.mark.parametrize("env", [{}, {"PRICE_SOURCE": ""}, {"PRICE_SOURCE": "SYNTHETIC-key"}])
def test_a_missing_or_unknown_source_is_refused(env: dict[str, str]) -> None:
    with pytest.raises(SettingsError, match=r"one of: .*sample") as caught:
        open_source(env)
    assert "SYNTHETIC-key" not in str(caught.value)


@pytest.mark.parametrize(
    ("value", "code", "message"),
    [
        ("sample", 0, "Prices come from sample."),
        ("", 0, "No price source is chosen."),
        ("smaple", 1, "to one of: "),
    ],
)
def test_the_command_shows_the_source(
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
    value: str,
    code: int,
    message: str,
) -> None:
    monkeypatch.setenv("PRICE_SOURCE", value)
    assert main() == code
    shown = capsys.readouterr()
    assert message in shown.out + shown.err
