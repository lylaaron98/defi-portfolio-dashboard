"""Keeping messages from chat groups in memory. Everything here is SYNTHETIC."""

import threading
from collections.abc import Callable, Sequence
from datetime import UTC, datetime, timedelta
from typing import Any

from trade_engine.groups import KEPT_EACH, Group, GroupError, GroupFeed, GroupMessage, GroupSource
from trade_engine.settings import SettingsError

NOW = datetime(2028, 1, 4, 19, tzinfo=UTC)
FIRST, SECOND = Group(-1, "SYNTHETIC first"), Group(-2, "SYNTHETIC second")


def message(id_: int, text: str = "SYNTHETIC", group: Group = FIRST) -> GroupMessage:
    sent = NOW - timedelta(minutes=100 - id_)
    return GroupMessage(group=group, id=id_, writer="", text=text, sent_at=sent)


class Source(GroupSource):
    name = "made-up"
    groups: Sequence[Group] = (FIRST, SECOND)

    def __init__(self, *turns: Callable[[GroupFeed], None]) -> None:
        self.turns = list(turns)

    @classmethod
    def from_settings(cls, env: Any) -> "Source":
        return cls()

    @classmethod
    def set_up(cls, *_: Any) -> None: ...

    @classmethod
    def sign_out(cls, *_: Any) -> None: ...

    def follow(self, feed: GroupFeed) -> None:
        self.turns.pop(0)(feed)


def feed() -> GroupFeed:
    return GroupFeed(Source, clock=lambda: NOW)


def run(*turns: Callable[[GroupFeed], None]) -> tuple[GroupFeed, list[float], list[str | None]]:
    """Follow until the turns run out, and give the waits between them and what was said then."""
    waits: list[float] = []
    said: list[str | None] = []

    def rest(seconds: float) -> None:
        waits.append(seconds)
        said.append(found.problem)

    def over(_: GroupFeed) -> None:
        raise GroupError("SYNTHETIC end", final=True)

    found = GroupFeed(lambda: Source(*turns, over), clock=lambda: NOW, rest=rest)
    found.start()
    assert found._running
    found._running.join(5)
    return found, waits, said


def test_the_newest_come_first_across_groups() -> None:
    found = feed()
    found.fill(FIRST, [message(3), message(1)])
    found.fill(SECOND, [message(2, group=SECOND)])
    assert [each.id for each in found.latest()] == [3, 2, 1]


def test_only_what_arrives_while_listening_says_when() -> None:
    found = feed()
    found.fill(FIRST, [message(1)])
    found.put(message(2))
    # A later look finds one that never arrived by itself.
    found.fill(FIRST, [message(3), message(2), message(1)])
    assert [each.seen_at for each in found.latest()] == [NOW, NOW, None]


def test_one_that_arrives_before_the_first_look_doesnt_date_the_rest() -> None:
    found = feed()
    found.put(message(3))
    found.fill(FIRST, [message(2), message(1)])
    assert [(each.id, each.seen_at) for each in found.latest()] == [(3, NOW), (2, None), (1, None)]


def test_a_look_drops_what_was_deleted() -> None:
    found = feed()
    found.fill(FIRST, [message(3), message(2), message(1)])
    found.fill(FIRST, [message(3), message(1)])
    assert [each.id for each in found.latest()] == [3, 1]


def test_changes_and_deletions() -> None:
    found = feed()
    found.fill(FIRST, [message(1)])
    found.put(message(2))
    found.change(message(2, "SYNTHETIC better"))
    found.change(message(-9, "SYNTHETIC from long ago"))
    assert [(each.text, each.seen_at) for each in found.latest()] == [
        ("SYNTHETIC better", NOW),
        ("SYNTHETIC", None),
    ]
    found.remove([FIRST.id, SECOND.id], [1, 7])
    assert [each.id for each in found.latest()] == [2]


def test_each_group_keeps_its_latest_few() -> None:
    found = feed()
    found.fill(SECOND, [message(1, group=SECOND)])
    for id_ in range(1, KEPT_EACH + 11):
        found.put(message(id_))
    ids = [each.id for each in found.latest() if each.group == FIRST]
    assert (max(ids), min(ids), len(ids)) == (KEPT_EACH + 10, 11, KEPT_EACH)
    assert [each for each in found.latest() if each.group == SECOND]


def test_the_number_only_changes_with_the_messages() -> None:
    found = feed()
    found.fill(FIRST, [message(1)])
    before = found.number
    found.fill(FIRST, [message(1)])
    found.remove([FIRST.id], [5])
    assert found.number == before
    found.put(message(2))
    assert found.number > before


def test_a_group_that_shuts_the_owner_out_is_named_and_emptied() -> None:
    found = feed()
    found.fill(FIRST, [message(1)])
    found.lose(FIRST)
    assert found.lost == {FIRST.name}
    assert found.latest() == []
    found.fill(FIRST, [message(1)])
    assert found.lost == set()


def test_it_waits_for_a_sign_in_and_then_starts_by_itself() -> None:
    ready: list[Source] = []

    def opened() -> Source:
        if not ready:
            raise SettingsError("SYNTHETIC: sign in first")
        return ready[0]

    found = GroupFeed(opened)
    found.start()
    assert (found.state, found.problem) == ("off", "SYNTHETIC: sign in first")
    going = threading.Event()
    done = threading.Event()

    def turn(feed: GroupFeed) -> None:
        feed.working()
        going.set()
        done.wait(5)

    ready.append(Source(turn))
    found.start()
    found.start()
    assert going.wait(5)
    assert (found.state, found.problem) == ("on", None)
    assert found.names == [FIRST.name, SECOND.name]
    done.set()


def test_it_tries_again_later_each_time_and_as_late_as_its_told() -> None:
    def refuse(_: GroupFeed) -> None:
        raise GroupError("SYNTHETIC break", wait=90)

    def work(feed: GroupFeed) -> None:
        feed.working()

    def break_down(_: GroupFeed) -> None:
        raise ValueError("SYNTHETIC private words")

    found, waits, said = run(work, break_down, break_down, refuse)
    assert waits == [5, 10, 20, 90]
    assert said[0] == "The connection ended. It will be tried again."
    assert said[1] == "An unexpected problem (ValueError). It will be tried again."
    assert said[3] == "SYNTHETIC break"
    assert found.state == "problem"


def test_a_lost_sign_in_ends_it_and_empties_the_feed() -> None:
    def work(feed: GroupFeed) -> None:
        feed.fill(FIRST, [message(1)])

    found, _, _ = run(work)
    assert (found.state, found.problem) == ("problem", "SYNTHETIC end")
    assert found.latest() == []
    found.start()
    assert found.state == "problem"
