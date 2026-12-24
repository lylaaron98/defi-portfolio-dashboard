import pytest

from trade_engine.__main__ import main
from trade_engine.settings import SettingsError, load_settings


def test_mode_is_paper_when_nothing_is_set() -> None:
    assert load_settings({}).trading_mode == "paper"


def test_paper_is_accepted() -> None:
    assert load_settings({"TRADING_MODE": "paper"}).trading_mode == "paper"


@pytest.mark.parametrize("mode", ["live", "LIVE", "Paper", " paper", "", "paper,live"])
def test_any_other_mode_is_refused(mode: str) -> None:
    with pytest.raises(SettingsError):
        load_settings({"TRADING_MODE": mode})


def test_a_refused_value_is_not_repeated_in_the_message() -> None:
    with pytest.raises(SettingsError) as caught:
        load_settings({"TRADING_MODE": "pasted-secret"})
    assert "pasted-secret" not in str(caught.value)


def test_the_command_stops_with_an_error_in_another_mode(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setenv("TRADING_MODE", "live")
    assert main() == 1
    assert "paper" in capsys.readouterr().err


def test_the_command_reports_paper_mode(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.delenv("TRADING_MODE", raising=False)
    assert main() == 0
    assert "paper mode" in capsys.readouterr().out
