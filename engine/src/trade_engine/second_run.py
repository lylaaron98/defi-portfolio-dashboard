"""Runs a rule a second time where later prices don't exist, and compares every answer.

The second run is a separate Python process. It's sent one minute at a time, and never a later one
than the rule should know. A rule that found a way to read ahead answers differently there, or
stops. So does one that gives different answers to the same prices.
"""

from multiprocessing import get_context
from multiprocessing.connection import Connection
from pathlib import Path
from types import TracebackType
from typing import Self

from trade_engine.prices import Price
from trade_engine.rule import Action
from trade_engine.rule_files import RuleError, RuleFile, read_rule

_WAIT_SECONDS = 60


class PeekingError(RuleError):
    """The rule's answers depended on something other than the prices known by then."""


class SecondRun:
    """Use it in a `with` block. Only `finish`, at the end, makes sure that every answer matched."""

    def __init__(self, rule: RuleFile) -> None:
        self._rule = rule
        # A new process, not a copy of this one, which would hold every price that this one does.
        context = get_context("spawn")
        self._ours, theirs = context.Pipe()
        self._process = context.Process(
            target=_answer_again, args=(theirs, rule.path, rule.version), daemon=True
        )
        self._process.start()
        theirs.close()

    def __enter__(self) -> Self:
        return self

    def __exit__(
        self,
        kind: type[BaseException] | None,
        error: BaseException | None,
        trace: TracebackType | None,
    ) -> None:
        self._ours.close()
        self._process.join(1)
        if self._process.is_alive():
            self._process.kill()
            self._process.join()

    def check(self, price: Price, holding: bool, answer: Action) -> None:
        """Ask the same again. A difference can come to light a few minutes later."""
        try:
            self._ours.send((price, holding))
            self._ours.send(answer)
        except OSError:
            self._problem()
        if self._ours.poll():
            self._problem()

    def finish(self) -> None:
        try:
            self._ours.send(None)
        except OSError:
            self._problem()
        self._problem()

    def _problem(self) -> None:
        """Waits for what the second run has to say, and raises it if anything was wrong."""
        try:
            if not self._ours.poll(_WAIT_SECONDS):
                raise RuleError(f"The second run of {self._rule.name} stopped answering.")
            problem = self._ours.recv()
        except (EOFError, OSError) as error:
            raise RuleError(f"The second run of {self._rule.name} ended early.") from error
        if problem:
            raise PeekingError(
                f"The rule {self._rule.name} can't be trusted. {problem} It either reads later"
                " prices, or gives different answers to the same ones."
            )


def _answer_again(pipe: Connection, path: Path, version: str) -> None:
    """The second process. It says nothing until the end, or until an answer differs."""
    try:
        pipe.send(_first_difference(pipe, path, version))
    except (EOFError, OSError):
        pass  # The first run stopped, and says why itself.


def _first_difference(pipe: Connection, path: Path, version: str) -> str | None:
    rule = read_rule(path)
    if rule.version != version:
        return "Its file changed during the test."
    run = rule.start()
    while (asked := pipe.recv()) is not None:
        price, holding = asked
        when = f"{price.known_at:%Y-%m-%d %H:%M} UTC"
        try:
            answer = run.decide(price, holding=holding)
        except RuleError as error:
            return f"Run again without later prices, it stopped. {error}"
        # Only sent once the rule has answered.
        first = pipe.recv()
        if answer is not first:
            return f"At {when} it said {first}, and {answer} when later prices were out of reach."
    return None
