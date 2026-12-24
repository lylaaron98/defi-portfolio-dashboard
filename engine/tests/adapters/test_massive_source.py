"""Massive's format, pace and key handling, against a stand-in with SYNTHETIC prices."""

import json
from datetime import UTC, datetime, timedelta
from decimal import Decimal

import pytest
from massive_server import KEY, SyntheticMassive, bar

from trade_engine.adapters.massive import MassiveSource
from trade_engine.adapters.massive.client import Client
from trade_engine.instruments import Share
from trade_engine.originals import Original
from trade_engine.price_source import SourceError
from trade_engine.prices import Price, PriceError
from trade_engine.settings import SettingsError

QQQ = Share("QQQ")
START = datetime(2026, 1, 5, 15, 0, tzinfo=UTC)
AT = int(START.timestamp() * 1000)


def answer(received_at: datetime = START + timedelta(days=1), **changes: object) -> Original:
    body = {
        "ticker": "QQQ",
        "status": "OK",
        "adjusted": False,
        "resultsCount": 1,
        "results": [bar(AT)],
    }
    return Original(
        source="massive",
        request="/",
        received_at=received_at,
        body=json.dumps(body | changes).encode(),
    )


def read(original: Original) -> list[Price]:
    return list(MassiveSource.read(original))


def fetch_all(server: SyntheticMassive, days: int = 1) -> list[Original]:
    return list(server.source().fetch(QQQ, START, START + timedelta(days=days)))


def test_a_bar_is_known_when_its_minute_ends() -> None:
    [price] = read(answer())
    assert price.starts_at == START
    assert price.known_at == START + timedelta(minutes=1)
    assert (price.volume, price.trades) == (Decimal("1000.5"), 12)


def test_figures_keep_every_digit() -> None:
    text = answer().body.replace(b"1000.5", b"0.1234567890123456789")
    original = Original(source="massive", request="/", received_at=datetime.now(UTC), body=text)
    assert read(original)[0].volume == Decimal("0.1234567890123456789")


def test_a_minute_still_under_way_is_left_out() -> None:
    assert read(answer(received_at=START + timedelta(seconds=59))) == []
    assert len(read(answer(received_at=START + timedelta(seconds=60)))) == 1


def test_an_answer_with_no_trades_gives_no_prices() -> None:
    empty = json.loads(answer(resultsCount=0).body)
    del empty["results"]
    original = Original(
        source="massive", request="/", received_at=START, body=json.dumps(empty).encode()
    )
    assert read(original) == []


@pytest.mark.parametrize(
    "changes",
    [
        {"status": "ERROR"},
        {"adjusted": True},
        {"resultsCount": 2},
        {"ticker": None},
        {"results": [{"t": AT}]},
        {"results": [bar(AT) | {"o": "x"}]},
        {"results": [bar(AT) | {"t": 10**30}]},
        {"results": 5},
    ],
)
def test_an_answer_that_is_not_what_was_wanted_is_refused(changes: dict[str, object]) -> None:
    with pytest.raises(PriceError):
        read(answer(START + timedelta(days=1), **changes))


def test_part_minutes_at_the_ends_are_rounded_up() -> None:
    server = SyntheticMassive()
    second = timedelta(seconds=1)
    list(server.source().fetch(QQQ, START - second, START + timedelta(minutes=2) + second))
    assert f"/{AT}/{AT + 2 * 60_000}?" in server.paths[0]
    assert list(server.source().fetch(QQQ, START + second, START + 2 * second)) == []


def test_every_page_is_asked_for_with_the_key_only_in_the_header() -> None:
    server = SyntheticMassive(page=20)
    originals = fetch_all(server)
    assert len(originals) == 5
    assert [original.request for original in originals] == server.paths
    assert set(server.keys) == {f"Bearer {KEY}"}
    for original in originals:
        assert KEY not in original.request
        assert KEY.encode() not in original.body


@pytest.mark.parametrize(
    ("now", "end"),
    [
        # 20:14 and 20:15 in New York, in winter and then in summer.
        (datetime(2026, 12, 16, 1, 14, tzinfo=UTC), datetime(2026, 12, 15, 1, tzinfo=UTC)),
        (datetime(2026, 12, 16, 1, 15, tzinfo=UTC), datetime(2026, 12, 16, 1, tzinfo=UTC)),
        (datetime(2026, 7, 15, 0, 14, tzinfo=UTC), datetime(2026, 7, 14, 0, tzinfo=UTC)),
        (datetime(2026, 7, 15, 0, 15, tzinfo=UTC), datetime(2026, 7, 15, 0, tzinfo=UTC)),
        # The night session after 21:00 belongs to the next day.
        (datetime(2026, 12, 16, 4, 0, tzinfo=UTC), datetime(2026, 12, 16, 1, tzinfo=UTC)),
    ],
)
def test_a_day_is_asked_for_once_the_free_plan_has_it(now: datetime, end: datetime) -> None:
    start, latest = SyntheticMassive().source().available(now)
    assert latest == end
    assert now - timedelta(days=730) <= start <= now - timedelta(days=728)


def test_no_minute_ever_holds_a_sixth_request() -> None:
    server = SyntheticMassive()
    time = 0.0
    sent = []

    def wait(seconds: float) -> None:
        nonlocal time
        time += seconds

    client = Client(KEY, base=server.address, wait=wait, clock=lambda: time)
    path = f"/v2/aggs/ticker/QQQ/range/1/minute/{AT}/{AT}?adjusted=false&sort=asc&limit=50000"
    for _ in range(12):
        client.get(path)
        sent.append(time)
    assert all(later - first > 60 for first, later in zip(sent, sent[5:], strict=False))


@pytest.mark.parametrize("code", [429, 500, 503])
def test_a_busy_service_is_tried_again(code: int) -> None:
    server = SyntheticMassive(fail=lambda number: code if number < 3 else None)
    assert len(fetch_all(server)) == 1
    assert len(server.paths) == 3
    assert max(server.waits) >= (60 if code == 429 else 30)


def test_it_gives_up_after_five_tries() -> None:
    server = SyntheticMassive(fail=lambda _: 429)
    with pytest.raises(SourceError, match=r"too many requests.*5 times"):
        fetch_all(server)
    assert len(server.paths) == 5


@pytest.mark.parametrize(
    ("code", "message"), [(401, "refused the key"), (403, "plan"), (404, "404"), (302, "302")]
)
def test_a_refusal_is_not_repeated_or_followed(code: int, message: str) -> None:
    server = SyntheticMassive(fail=lambda _: code)
    with pytest.raises(SourceError, match=message) as caught:
        fetch_all(server)
    assert len(server.paths) == 1
    assert KEY not in str(caught.value)


def test_a_lost_connection_is_tried_again_without_showing_the_key() -> None:
    waits: list[float] = []
    client = Client(KEY, base="http://127.0.0.1:1", wait=waits.append)
    with pytest.raises(SourceError, match="connection") as caught:
        client.get("/")
    assert waits
    assert KEY not in repr(caught.value)


def test_an_answer_that_repeats_the_key_is_not_kept(monkeypatch: pytest.MonkeyPatch) -> None:
    server = SyntheticMassive()
    monkeypatch.setattr(server, "answer", lambda *_: (200, {"next_url": f"/?apiKey={KEY}"}))
    with pytest.raises(SourceError, match="wasn't kept") as caught:
        fetch_all(server)
    assert KEY not in str(caught.value)


@pytest.mark.parametrize("key", [None, "", "SYNTHETIC key", "SYNTHETIC\n", "'SYNTHETIC'"])
def test_a_missing_or_mistyped_key_is_refused_without_repeating_it(key: str | None) -> None:
    env = {} if key is None else {"MASSIVE_API_KEY": key}
    with pytest.raises(SettingsError, match="MASSIVE_API_KEY") as caught:
        MassiveSource.from_settings(env)
    assert "SYNTHETIC" not in str(caught.value)
