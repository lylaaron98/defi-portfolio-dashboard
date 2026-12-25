"""Trading rules: loading them, their versions, and what they may use and know. SYNTHETIC only."""

import os
import subprocess
import sys
from collections.abc import Iterable, Sequence
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from pathlib import Path

import pytest
from hypothesis import given
from hypothesis import strategies as st

from trade_engine.__main__ import main
from trade_engine.instruments import CryptoPair, Instrument, Share
from trade_engine.prices import Price, PriceKind
from trade_engine.private import EXAMPLES
from trade_engine.rule import Action
from trade_engine.rule_check import ENGINE_PARTS, PYTHON_PARTS
from trade_engine.rule_files import (
    TEST_RULE,
    Decision,
    RuleError,
    RuleFile,
    decisions,
    load_rule,
    read_rule,
)
from trade_engine.settings import PRIVATE_DIR, SettingsError, load_settings

BUY, SELL = Action.BUY, Action.SELL
QQQ = Share("QQQ")
MINUTE = timedelta(minutes=1)
OPENS = datetime(2026, 1, 5, 14, 30, tzinfo=UTC)
# The day after Thanksgiving closes at 13:00 in New York.
EARLY_DAY_OPENS = datetime(2026, 11, 27, 14, 30, tzinfo=UTC)

RULE = """
from trade_engine.rule import Action, Minute, Rule

class Mine(Rule):
    def decide(self, minute: Minute) -> Action:
        return {answer}
"""
ALWAYS_BUYS = RULE.format(answer="Action.BUY")


def bar(starts_at: datetime, close: int, instrument: Instrument = QQQ) -> Price:
    amount = Decimal(close)
    return Price(
        instrument=instrument,
        source="sample",
        kind=PriceKind.TRADE,
        starts_at=starts_at,
        known_at=starts_at + MINUTE,
        open=amount,
        high=amount,
        low=amount,
        close=amount,
        volume=Decimal(100),
    )


def bars(
    closes: Iterable[int], first: datetime = OPENS, instrument: Instrument = QQQ
) -> list[Price]:
    return [bar(first + n * MINUTE, close, instrument) for n, close in enumerate(closes)]


def at(minutes: int, action: Action, first: datetime = OPENS) -> Decision:
    """A decision made once this many minutes of the session are over."""
    return Decision(first + minutes * MINUTE, action)


def written(folder: Path, text: str, name: str = "mine") -> Path:
    path = folder / "rules" / f"{name}.py"
    path.parent.mkdir(exist_ok=True)
    path.write_text(text, encoding="utf-8", newline="")
    return path


def example() -> RuleFile:
    return load_rule(load_settings({}), TEST_RULE)


# The test rule


def test_the_test_rule_matches_the_example_worked_out_by_hand() -> None:
    # Each minute trades 100, so VWAP is the plain average of the prices so far.
    #   price   VWAP     holding   answer
    #   100     100      no        wait, as it isn't above
    #   104     102      no        buy
    #   102     102      yes       wait, as it isn't below
    #   98      101      yes       sell
    #   100     100.8    no        wait
    #   108     102      no        buy
    prices = bars([100, 104, 102, 98, 100, 108])
    assert list(decisions(example(), prices)) == [at(2, BUY), at(4, SELL), at(6, BUY)]


@pytest.mark.parametrize(("first", "length"), [(OPENS, 390), (EARLY_DAY_OPENS, 210)])
def test_the_test_rule_ends_the_day_with_nothing_held(first: datetime, length: int) -> None:
    prices = bars(range(100, 100 + length), first)
    assert list(decisions(example(), prices)) == [at(2, BUY, first), at(length - 5, SELL, first)]


def test_the_test_rule_runs_on_crypto_with_no_change() -> None:
    midnight = datetime(2026, 1, 3, tzinfo=UTC)
    prices = bars([100, 104, 98], midnight, CryptoPair("ETH", "USDT"))
    assert list(decisions(example(), prices)) == [at(2, BUY, midnight), at(3, SELL, midnight)]


# The same prices, and only the ones known by then

_closes = st.lists(st.integers(90, 110), min_size=2, max_size=60)


@given(_closes, _closes, st.data())
def test_later_prices_never_change_an_earlier_decision(
    closes: Sequence[int], others: Sequence[int], data: st.DataObject
) -> None:
    cut = data.draw(st.integers(1, len(closes)))
    known = list(decisions(example(), bars(closes[:cut])))
    changed = decisions(example(), bars([*closes[:cut], *others]))
    end = OPENS + cut * MINUTE
    assert [decision for decision in changed if decision.decided_at <= end] == known


def test_a_rule_starts_afresh_every_time(tmp_path: Path) -> None:
    # Both ways of remembering something: on the rule itself, and in the file around it.
    text = """
from trade_engine.rule import Action, Minute, Rule

SEEN = []

class Mine(Rule):
    def __init__(self) -> None:
        self.count = 0

    def decide(self, minute: Minute) -> Action:
        self.count += 1
        SEEN.append(minute)
        return Action.BUY if self.count == len(SEEN) == 2 else Action.WAIT
"""
    rule = read_rule(written(tmp_path, text))
    prices = bars([100, 101, 102])
    assert [list(decisions(rule, prices)) for _ in range(3)] == [[at(2, BUY)]] * 3


def test_a_new_python_gives_the_same_decisions() -> None:
    def shown(seed: str) -> str:
        return subprocess.run(  # noqa: S603
            [sys.executable, "-c", _SHOW],
            env={**os.environ, "PYTHONHASHSEED": seed},
            capture_output=True,
            text=True,
            check=True,
        ).stdout

    first = shown("1")
    assert "buy" in first
    assert "sell" in first
    assert shown("2") == first


_SHOW = """
from datetime import UTC, datetime
from trade_engine.adapters.sample import SampleSource
from trade_engine.rule_files import decisions, load_rule
from trade_engine.settings import load_settings
source = SampleSource()
share = next(iter(source.list_instruments()))
originals = source.fetch(share, *source.available(datetime.now(UTC)))
prices = [price for original in originals for price in source.read(original)]
for decision in decisions(load_rule(load_settings({}), "example"), prices):
    print(decision.decided_at, decision.action)
"""


def test_a_rule_only_knows_the_minute_and_the_levels(tmp_path: Path) -> None:
    text = """
from trade_engine.rule import Action, Minute, Rule

class Mine(Rule):
    def decide(self, minute: Minute) -> Action:
        raise ValueError(", ".join(sorted(minute.__dataclass_fields__)))
"""
    names = "close, high, holding, instrument, known_at, levels, low, open, starts_at, volume"
    with pytest.raises(RuleError, match=f"14:31 UTC. ValueError: {names}$"):
        list(decisions(read_rule(written(tmp_path, text)), bars([100])))


# What a rule may use


@pytest.mark.parametrize(
    "line",
    [
        "import trade_engine.adapters.sample",
        "from trade_engine.adapters.sample import SampleSource",
        "from trade_engine.adapters import open_source",
        "from trade_engine import adapters",
        "from trade_engine.price_store import load_prices",
        "from .adapters import open_source",
        "from . import other",
        "import nautilus_trader",
        "from nautilus_trader.model import Bar",
        "import psycopg",
        "import os",
        "import urllib.request",
        "from random import random",
        "import time",
        "x = open('prices.csv')",
        "x = __import__('os')",
        "x = eval('1')",
        "x = hash('QQQ')",
        "from datetime import datetime; x = datetime.now()",
        "import datetime; x = datetime.date.today()",
        "import decimal; decimal.getcontext().prec = 3",
        "def later():\n    import os",
    ],
)
def test_a_rule_that_uses_anything_else_is_refused(tmp_path: Path, line: str) -> None:
    with pytest.raises(RuleError, match=r"mine\.py can't be used\. line \d+: "):
        read_rule(written(tmp_path, f"{line}\n{ALWAYS_BUYS}"))


def test_every_rule_in_the_repository_passes_the_same_check() -> None:
    files = sorted((EXAMPLES / "rules").glob("*.py"))
    assert [path.stem for path in files] == [TEST_RULE]
    for path in files:
        read_rule(path).start()


def test_what_a_rule_may_use_brings_no_provider_or_database_with_it() -> None:
    lines = [f"import trade_engine.{part}" for part in sorted(ENGINE_PARTS)]
    script = "\n".join([*lines, "import sys", "print(*sys.modules)"])
    loaded = subprocess.run(  # noqa: S603
        [sys.executable, "-c", script], capture_output=True, text=True, check=True
    ).stdout.split()
    assert "trade_engine.rule" in loaded
    engine = {name.split(".")[1] for name in loaded if name.startswith("trade_engine.")}
    assert engine == ENGINE_PARTS | {"prices"}
    assert "psycopg" not in loaded


def test_ordinary_python_is_allowed(tmp_path: Path) -> None:
    imports = "\n".join(f"import {part}" for part in sorted(PYTHON_PARTS))
    text = f"""
{imports}
from dataclasses import dataclass, field
from trade_engine.levels import DayLevels
from trade_engine.rule import Action, Minute, Rule

@dataclass(slots=True)
class Memory:
    closes: list[decimal.Decimal] = field(default_factory=list)

class Mine(Rule):
    opening_range = datetime.timedelta(minutes=2)

    def __init__(self) -> None:
        self.memory = Memory()

    def decide(self, minute: Minute) -> Action:
        open, id = minute.open, minute.instrument.id
        self.memory.closes.append(minute.close)
        found = minute.levels.opening_range
        return Action.BUY if found and minute.close > found.high else Action.WAIT
"""
    rule = read_rule(written(tmp_path, text))
    # The first two minutes reach 102, and the fourth is the first to close above that.
    assert list(decisions(rule, bars([100, 102, 101, 103]))) == [at(4, BUY)]


# Versions


def test_the_version_changes_with_the_rule_and_only_with_it(tmp_path: Path) -> None:
    before = read_rule(written(tmp_path, ALWAYS_BUYS))
    assert read_rule(written(tmp_path, ALWAYS_BUYS)).version == before.version
    # The same rule saved by another editor, or moved.
    windows = "\ufeff" + ALWAYS_BUYS.replace("\n", "\r\n")
    assert read_rule(written(tmp_path, windows)).version == before.version
    assert read_rule(written(tmp_path, ALWAYS_BUYS, "moved")).version == before.version

    changed = read_rule(written(tmp_path, RULE.format(answer="Action.SELL")))
    assert changed.version != before.version
    # What was read is what runs, even if the file has changed since.
    assert before.start().decide(bar(OPENS, 100), holding=False) is BUY


# Loading


def test_a_rule_in_the_private_folder_runs_from_there(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    path = written(tmp_path, ALWAYS_BUYS)
    monkeypatch.setenv(PRIVATE_DIR, str(tmp_path))
    assert main(["check-rule", "mine"]) == 0
    shown = capsys.readouterr().out
    assert str(path) in shown
    assert read_rule(path).version in shown
    assert "BUY 1, SELL 0" in shown
    # Nothing was written, there or in the repository.
    assert [found for found in tmp_path.rglob("*") if found.is_file()] == [path]
    assert not (EXAMPLES / "rules" / "mine.py").exists()


def test_the_test_rule_is_there_with_or_without_a_private_folder(tmp_path: Path) -> None:
    settings = load_settings({PRIVATE_DIR: str(tmp_path)})
    assert load_rule(settings, TEST_RULE).path == EXAMPLES / "rules" / "example.py"
    own = written(tmp_path, ALWAYS_BUYS, TEST_RULE)
    assert load_rule(settings, TEST_RULE).path == own
    with pytest.raises(SettingsError, match=r"no rules/mine\.py"):
        load_rule(settings, "mine")
    with pytest.raises(RuleError, match=f"Set {PRIVATE_DIR}"):
        load_rule(load_settings({}), "mine")


@pytest.mark.parametrize("name", ["", "../account", "rules/mine", "mine.py", "Mine", "C:mine"])
def test_a_name_cant_lead_anywhere_else(name: str) -> None:
    with pytest.raises(RuleError, match="file name without"):
        load_rule(load_settings({}), name)


@pytest.mark.parametrize(
    ("text", "problem"),
    [
        ("def broken(:", "isn't valid Python, at line 1"),
        ("", "needs one class based on Rule. It has 0"),
        (ALWAYS_BUYS + ALWAYS_BUYS.replace("Mine", "Other"), "It has 2"),
        ("from trade_engine.rule import Rule\nclass Mine(Rule): pass", "can't start. TypeError"),
        ("1 / 0", "can't start. ZeroDivisionError"),
        (RULE.format(answer="None"), "answer BUY, SELL or WAIT"),
        (RULE.format(answer="'buy'"), "answer BUY, SELL or WAIT"),
        (RULE.format(answer="1 / 0"), "stopped at 2026-01-05 14:31 UTC. ZeroDivisionError"),
    ],
)
def test_a_rule_that_doesnt_work_says_why(tmp_path: Path, text: str, problem: str) -> None:
    with pytest.raises(RuleError, match=problem):
        list(decisions(read_rule(written(tmp_path, text)), bars([100])))


def test_a_file_that_isnt_text_is_refused(tmp_path: Path) -> None:
    path = tmp_path / "mine.py"
    path.write_bytes(b"\xff\xfe\x00")
    with pytest.raises(RuleError, match="can't be read as text"):
        read_rule(path)


def test_a_rule_isnt_asked_outside_the_session(tmp_path: Path) -> None:
    rule = read_rule(written(tmp_path, ALWAYS_BUYS))
    early = [bar(OPENS - MINUTE, 100), bar(OPENS, 100)]
    assert list(decisions(rule, early)) == [at(1, BUY)]


def test_a_buy_while_holding_or_a_sell_with_nothing_held_does_nothing(tmp_path: Path) -> None:
    prices = bars([100, 101, 102])
    for answer, expected in (("BUY", [at(1, BUY)]), ("SELL", [])):
        rule = read_rule(written(tmp_path, RULE.format(answer=f"Action.{answer}")))
        assert list(decisions(rule, prices)) == expected
