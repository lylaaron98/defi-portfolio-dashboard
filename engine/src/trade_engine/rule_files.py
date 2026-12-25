"""Finds a trading rule by name, and gives it prices one at a time.

A rule is one Python file, in `rules` in the owner's private folder. Its version comes from the
file's own text, so it changes whenever the rule does. The file runs from where it is, and nothing
is copied or written next to it.
"""

import ast
import hashlib
import re
from collections.abc import Iterable, Iterator
from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal
from pathlib import Path
from types import CodeType, ModuleType
from typing import cast

from trade_engine.levels import LevelTracker
from trade_engine.prices import Price
from trade_engine.private import EXAMPLES, private_file
from trade_engine.rule import Action, Answer, BuyOption, Minute, Rule
from trade_engine.rule_check import problems
from trade_engine.settings import PRIVATE_DIR, Settings

TEST_RULE = "example"
OPTIONS_TEST_RULE = "example_options"
_NAME = re.compile(r"[a-z][a-z0-9_]*")


class RuleError(ValueError):
    """A rule can't be used, or stopped with a mistake."""


@dataclass(frozen=True, slots=True)
class RuleFile:
    name: str
    version: str
    """The start of a SHA-256 of the file's text. Any change gives a new one, even to a comment."""
    path: Path
    _code: CodeType

    def start(self) -> "RuleRun":
        """The rule as new. The file runs again, so nothing is left over from an earlier run."""
        module = ModuleType(f"rule_{self.name}")
        try:
            exec(self._code, module.__dict__)  # noqa: S102
        except Exception as error:
            raise RuleError(f"The rule {self.name} can't start. {_describe(error)}") from error
        found = {
            value
            for value in vars(module).values()
            if isinstance(value, type)
            and issubclass(value, Rule)
            and value.__module__ == module.__name__
        }
        if len(found) != 1:
            raise RuleError(f"{self.name}.py needs one class based on Rule. It has {len(found)}.")
        try:
            return RuleRun(self.name, found.pop()())
        except Exception as error:
            raise RuleError(f"The rule {self.name} can't start. {_describe(error)}") from error


class RuleRun:
    """One rule going through one instrument's prices, oldest first."""

    def __init__(self, name: str, rule: Rule) -> None:
        self._name = name
        self._rule = rule
        self._levels = LevelTracker(rule.opening_range)
        self.trades_options = rule.trades_options

    def decide(self, price: Price, *, holding: bool) -> Answer:
        """What the rule wants once this price is known. Outside the main session it isn't asked."""
        levels = self._levels.add(price)
        if levels is None:
            return Action.WAIT
        minute = Minute(
            instrument=price.instrument,
            starts_at=price.starts_at,
            known_at=price.known_at,
            open=_known(price.open),
            high=_known(price.high),
            low=_known(price.low),
            close=_known(price.close),
            volume=price.volume,
            levels=levels,
            holding=holding,
        )
        try:
            answer: object = self._rule.decide(minute)
        except Exception as error:
            raise RuleError(
                f"The rule {self._name} stopped at {price.known_at:%Y-%m-%d %H:%M} UTC."
                f" {_describe(error)}"
            ) from error
        if self.trades_options:
            if type(answer) is BuyOption or answer in (Action.SELL, Action.WAIT):
                return cast(Answer, answer)
            raise RuleError(
                f"The rule {self._name} trades options, so it has to answer BuyOption, SELL or WAIT"
                " every time."
            )
        if type(answer) is BuyOption:
            raise RuleError(f"The rule {self._name} needs `trades_options = True` to buy options.")
        if not isinstance(answer, Action):
            raise RuleError(f"The rule {self._name} has to answer BUY, SELL or WAIT every time.")
        return answer


@dataclass(frozen=True, slots=True)
class Decision:
    decided_at: datetime
    action: Answer


def decisions(rule: RuleFile, prices: Iterable[Price]) -> Iterator[Decision]:
    """Each time the rule would buy or sell, if every answer were carried out at once.

    It only shows what a rule asks for. It has no fills, fees or profit, so it isn't a result.
    """
    run = rule.start()
    holding = False
    for price in prices:
        action = run.decide(price, holding=holding)
        buys = action is Action.BUY or isinstance(action, BuyOption)
        if action is Action.SELL if holding else buys:
            holding = not holding
            yield Decision(price.known_at, action)


def load_rule(settings: Settings, name: str) -> RuleFile:
    """A rule from the private folder. The test rules are always there, for checking the engine."""
    if not _NAME.fullmatch(name):
        raise RuleError("A rule's name is its file name without .py: small letters, digits and _.")
    file = f"rules/{name}.py"
    own = settings.private_folder / file if settings.private_folder else None
    if name in (TEST_RULE, OPTIONS_TEST_RULE) and not (own and own.is_file()):
        return read_rule(EXAMPLES / file)
    if own is None:
        raise RuleError(f"Your own rules need a private folder. Set {PRIVATE_DIR} in .env first.")
    return read_rule(private_file(settings, file))


def read_rule(path: Path) -> RuleFile:
    """Read and check a rule's file, without running it."""
    try:
        # Windows can add a mark at the start and its own line endings. Neither changes the rule.
        text = path.read_text(encoding="utf-8-sig")
        tree = ast.parse(text)
        found = problems(tree)
        code = compile(tree, str(path), "exec", dont_inherit=True)
    except SyntaxError as error:
        raise RuleError(f"{path.name} isn't valid Python, at line {error.lineno}.") from error
    except ValueError as error:
        raise RuleError(f"{path.name} can't be read as text.") from error
    if found:
        raise RuleError(f"{path.name} can't be used. " + "; ".join(found) + ".")
    version = hashlib.sha256(text.encode()).hexdigest()[:12]
    return RuleFile(path.stem, version, path, code)


def _describe(error: Exception) -> str:
    return f"{type(error).__name__}: {error}"


def _known(amount: Decimal | None) -> Decimal:
    assert amount is not None  # noqa: S101 - the levels already refused a price without these
    return amount
