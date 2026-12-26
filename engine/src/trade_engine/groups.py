"""Messages from chat groups the owner is in and picks by name, for the News page on their computer.

They're other people's words in a private place. So they're only held in memory while the app runs,
and never stored, logged, sent anywhere, or used by a rule, a test or an alert.
"""

import threading
from abc import ABC, abstractmethod
from collections.abc import Callable, Collection, Iterable, Mapping, Sequence
from dataclasses import dataclass, replace
from datetime import UTC, datetime
from time import sleep
from typing import ClassVar, Self

from trade_engine.settings import SettingsError

MOST_GROUPS = 10
KEPT_EACH = 50
_LONGEST_PAUSE = 600.0


class GroupError(Exception):
    """The groups can't be read. `wait` is for how long. `final` means until a new sign-in."""

    def __init__(self, problem: str, *, wait: float = 0, final: bool = False) -> None:
        super().__init__(problem)
        self.wait, self.final = wait, final


@dataclass(frozen=True, slots=True)
class Group:
    id: int
    name: str


@dataclass(frozen=True, slots=True, kw_only=True)
class GroupMessage:
    group: Group
    id: int
    writer: str
    """Empty when the group doesn't say."""
    text: str
    sent_at: datetime
    link: str | None = None
    """Where the message is, for someone in the group."""
    page: str | None = None
    """The page it links to."""
    page_title: str = ""
    seen_at: datetime | None = None
    """When it arrived, for one that came while this was listening."""


class GroupFeed:
    """The latest messages, and how reading them is going. Safe to use from several threads."""

    def __init__(
        self,
        open_source: Callable[[], "GroupSource"],
        clock: Callable[[], datetime] = lambda: datetime.now(UTC),
        rest: Callable[[float], object] = sleep,
    ) -> None:
        self.state = "off"
        """`off`, `starting`, `on` or `problem`."""
        self.problem: str | None = None
        self.names: Sequence[str] = ()
        self.lost: set[str] = set()
        """Groups that no longer let the owner in."""
        self.number = 0
        """Goes up whenever anything changes."""
        self._open = open_source
        self._clock = clock
        self._rest = rest
        self._lock = threading.Lock()
        self._running: threading.Thread | None = None
        self._messages: dict[int, dict[int, GroupMessage]] = {}
        self._filled: set[int] = set()

    def start(self) -> None:
        """Start reading, unless it already is. Until there's a sign-in, each call looks again."""
        with self._lock:
            if self._running or self.state == "problem":
                return
            try:
                source = self._open()
            except SettingsError as error:
                self._say("off", str(error))
                return
            self.names = [group.name for group in source.groups]
            self._say("starting")
            self._running = threading.Thread(target=self._run, args=(source,), daemon=True)
            self._running.start()

    def latest(self) -> list[GroupMessage]:
        with self._lock:
            found = [each for messages in self._messages.values() for each in messages.values()]
        return sorted(found, key=lambda each: (each.sent_at, each.id), reverse=True)

    def working(self) -> None:
        with self._lock:
            self._say("on")

    def fill(self, group: Group, messages: Iterable[GroupMessage]) -> None:
        """The latest of one group, newest first. What's gone from it goes from here too."""
        with self._lock:
            before = self._messages.get(group.id, {})
            # Nobody was here to see the first ones arrive.
            now = self._clock() if group.id in self._filled else None
            self._filled.add(group.id)
            after = {each.id: self._seen(before, each, now) for each in messages}
            # One can arrive while the answer with the rest is on its way.
            newest = max(after, default=0)
            after |= {id_: each for id_, each in before.items() if id_ > newest}
            self.lost.discard(group.name)
            self._keep(group.id, after)

    def put(self, message: GroupMessage) -> None:
        """One that has just arrived, or a newer version of one that's here."""
        with self._lock:
            before = self._messages.get(message.group.id, {})
            new = self._seen(before, message, self._clock())
            self._keep(message.group.id, before | {message.id: new})

    def change(self, message: GroupMessage) -> None:
        """A newer version. Someone can change a message from long ago, which isn't news."""
        if message.id in self._messages.get(message.group.id, {}):
            self.put(message)

    def remove(self, groups: Collection[int], ids: Collection[int]) -> None:
        with self._lock:
            for group in groups:
                before = self._messages.get(group, {})
                self._keep(group, {id_: each for id_, each in before.items() if id_ not in ids})

    def lose(self, group: Group) -> None:
        with self._lock:
            self.lost.add(group.name)
            self._keep(group.id, {})

    def _run(self, source: "GroupSource") -> None:
        failures = 0
        while True:
            wait = 0.0
            try:
                source.follow(self)
                problem = "The connection ended. It will be tried again."
            except GroupError as error:
                problem, wait = str(error), error.wait
                if error.final:
                    with self._lock:
                        self._messages = {}
                        self._say("problem", problem)
                    return
            except Exception as error:
                # The error itself can hold someone's message, so it isn't passed on.
                problem = f"An unexpected problem ({type(error).__name__}). It will be tried again."
            with self._lock:
                failures = 0 if self.state == "on" else failures + 1
                self._say("starting", problem)
            self._rest(max(wait, min(_LONGEST_PAUSE, 5.0 * 2**failures)))

    def _say(self, state: str, problem: str | None = None) -> None:
        if (state, problem) != (self.state, self.problem):
            self.state, self.problem = state, problem
            self.number += 1

    def _keep(self, group: int, messages: Mapping[int, GroupMessage]) -> None:
        kept = {id_: messages[id_] for id_ in sorted(messages)[-KEPT_EACH:]}
        if kept != self._messages.get(group):
            self._messages[group] = kept
            self.number += 1

    @staticmethod
    def _seen(
        before: Mapping[int, GroupMessage], message: GroupMessage, now: datetime | None
    ) -> GroupMessage:
        known = before.get(message.id)
        return replace(message, seen_at=known.seen_at if known else now)


class GroupSource(ABC):
    """An app whose groups can be read. Each one is built in `adapters`.

    It only ever reads: it can't send, mark as read, join or leave, and has to refuse to if asked.
    """

    name: ClassVar[str]
    groups: Sequence[Group]
    """The ones the owner picked."""

    @classmethod
    @abstractmethod
    def from_settings(cls, env: Mapping[str, str]) -> Self:
        """Get ready. Raises SettingsError, with what to do, until the owner has picked some."""

    @classmethod
    @abstractmethod
    def set_up(
        cls,
        env: Mapping[str, str],
        ask: Callable[[str], str],
        ask_hidden: Callable[[str], str],
        say: Callable[[str], None],
    ) -> None:
        """Sign the owner in, then let them pick. Raises SettingsError or GroupError."""

    @classmethod
    @abstractmethod
    def sign_out(cls, env: Mapping[str, str], say: Callable[[str], None]) -> None:
        """End the sign-in there and forget it here."""

    @abstractmethod
    def follow(self, feed: GroupFeed) -> None:
        """Fill the feed and keep it up to date, until the connection ends. Raises GroupError."""
