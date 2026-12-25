"""The whole option download, against a stand-in for Massive with SYNTHETIC prices."""

import json
from datetime import UTC, date, datetime, time, timedelta
from zoneinfo import ZoneInfo

import psycopg
import pytest
from massive_server import KEY, MINUTE, SyntheticMassive, bar, contract, has_trades
from massive_server import STRIKES as LISTED

from trade_engine import __main__ as commands
from trade_engine.adapters.massive import MassiveSource, client
from trade_engine.instruments import Share
from trade_engine.option_downloads import _full_months
from trade_engine.originals import Original
from trade_engine.prices import PriceError

NEW_YORK = ZoneInfo("America/New_York")
STRIKES, SESSIONS = 2, 3
type Pair = tuple[psycopg.Connection, psycopg.Connection]


@pytest.fixture(autouse=True)
def choice(monkeypatch: pytest.MonkeyPatch) -> None:
    """Fewer than usual, so the tests stay quick."""
    monkeypatch.setenv("OPTION_STRIKES", str(STRIKES))
    monkeypatch.setenv("OPTION_SESSIONS", str(SESSIONS))


def use(server: SyntheticMassive, monkeypatch: pytest.MonkeyPatch) -> SyntheticMassive:
    monkeypatch.setenv("PRICE_SOURCE", "massive")
    monkeypatch.setenv("MASSIVE_API_KEY", KEY)
    monkeypatch.setattr(client.Client, "from_settings", lambda env: server.client(env[client.KEY]))
    return server


def stored(connection: psycopg.Connection) -> dict[str, list[int]]:
    rows = connection.execute(
        "SELECT name, array_agg(starts_at ORDER BY starts_at) FROM engine.price"
        " JOIN engine.instrument ON id = instrument_id GROUP BY name"
    ).fetchall()
    return {name: [int(at.timestamp() * 1000) for at in times] for name, times in rows}


def trading_days() -> list[date]:
    """The stand-in trades every weekday. These are the last full month's, and some before it."""
    first, last = _full_months(datetime.now(UTC), 1)
    days = [first - timedelta(days=10) + timedelta(days=number) for number in range(45)]
    return [day for day in days if day.weekday() < 5 and day < last]


def minutes(first: date, last: date) -> list[int]:
    start = datetime.combine(first, time(), NEW_YORK)
    end = datetime.combine(last + timedelta(days=1), time(), NEW_YORK)
    span = range(int(start.timestamp() * 1000), int(end.timestamp() * 1000), MINUTE)
    return [at for at in span if has_trades(at)]


def expected_names(share: str, day: date) -> set[str]:
    """The strikes nearest the first price of the main session."""
    opens = int(datetime.combine(day, time(9, 30), NEW_YORK).timestamp() * 1000)
    price = bar(next(at for at in range(opens, opens + 60 * MINUTE, MINUTE) if has_trades(at)))["o"]
    assert isinstance(price, float)
    strikes = sorted(LISTED, key=lambda strike: abs(strike - price))[:STRIKES]
    return {f"option:US:{share}:{day}:{type_}:{strike}" for type_ in "CP" for strike in strikes}


def test_one_month_is_stored_and_a_stop_leaves_no_gaps_or_repeats(
    hosted_and_local: Pair, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    hosted, local = hosted_and_local
    use(SyntheticMassive(page=50_000), monkeypatch)
    assert commands.main(["download"]) == 0
    capsys.readouterr()

    first = _full_months(datetime.now(UTC), 1)[0]
    days = trading_days()
    expiries = [day for day in days if day >= first]

    use(SyntheticMassive(page=50_000, fail=lambda n: 403 if n > 30 else None), monkeypatch)
    assert commands.main(["download-options"]) == 1
    halfway = len(stored(local))
    assert 0 < halfway < len(expiries) * STRIKES * 2
    shown = capsys.readouterr().out
    # The size of the job comes before the first request's result.
    most = len(expiries) * (1 + STRIKES * 2)
    size = f"QQQ: {len(expiries)} expiry days to do. Up to {most:,} requests, about "
    assert shown.index(size) < shown.index("QQQ options expiring")

    working = use(SyntheticMassive(page=50_000), monkeypatch)
    assert commands.main(["download-options"]) == 0
    found = stored(local)
    assert set(found) == {
        name for share in ("QQQ", "SPY") for day in expiries for name in expected_names(share, day)
    }
    assert len(found) == 2 * len(expiries) * STRIKES * 2  # QQQ and SPY, calls and puts.
    for day in expiries:
        since = days[days.index(day) - SESSIONS + 1]
        chosen = [times for name, times in found.items() if f":{day}:" in name]
        assert len(chosen) == 2 * STRIKES * 2
        # Exactly the minutes with trades, so a quiet minute stays empty.
        assert all(times == minutes(since, day) for times in chosen)
    # QQQ is finished before SPY starts, and what was finished before the stop isn't repeated.
    prices = [path for path in working.paths if "/v2/aggs/" in path]
    names = ["QQQ" if "O:QQQ" in path else "SPY" for path in prices]
    assert names == sorted(names)
    assert len(prices) == len(found) - halfway

    assert set(stored(hosted)) == {"share:US:QQQ", "share:US:SPY"}

    asked = len(working.paths)
    assert commands.main(["download-options"]) == 0
    assert len(working.paths) == asked
    shown = capsys.readouterr().out
    assert f"all {len(expiries)} expiry days are finished" in shown
    assert "in the LOCAL database" in shown
    assert KEY not in shown

    # More sessions only asks for the days that are missing.
    monkeypatch.setenv("OPTION_SESSIONS", str(SESSIONS + 1))
    assert commands.main(["download-options"]) == 0
    day = expiries[-1]
    since = days[days.index(day) - SESSIONS]
    longer = [times for name, times in stored(local).items() if f":{day}:" in name]
    assert all(times == minutes(since, day) for times in longer)

    before = stored(hosted), stored(local)
    local.execute("DELETE FROM engine.price")
    assert commands.main(["rebuild"]) == 0
    assert (stored(hosted), stored(local)) == before
    assert "Skipped" not in capsys.readouterr().out


@pytest.mark.usefixtures("hosted_and_local")
def test_the_share_prices_have_to_be_there_first(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    server = use(SyntheticMassive(), monkeypatch)
    assert commands.main(["download-options"]) == 1
    assert "Run `make download` first" in capsys.readouterr().err
    assert server.paths == []


def listing(*contracts: dict[str, object], **changes: object) -> Original:
    body = {"status": "OK", "results": list(contracts)} | changes
    return Original(
        source="massive",
        request="/v3/reference/options/contracts?",
        received_at=datetime(2028, 1, 1, tzinfo=UTC),
        body=json.dumps(body).encode(),
    )


CALL = contract("QQQ", date(2026, 1, 7), "call", 100)


def test_contracts_changed_by_a_split_are_left_out() -> None:
    odd = [
        CALL | {"shares_per_contract": 50},
        CALL | {"additional_underlyings": [{"type": "currency"}]},
        CALL | {"ticker": "O:QQQ1260107C00100000"},
    ]
    [option] = MassiveSource.read_options(listing(CALL, *odd))
    assert option.id == "option:US:QQQ:2026-01-07:C:100"


@pytest.mark.parametrize(
    "changes",
    [
        {"strike_price": 101},
        {"contract_type": "put"},
        {"contract_type": "other"},
        {"expiration_date": "2026-01-08"},
        {"underlying_ticker": "SPY"},
        {"ticker": "O:QQQ"},
    ],
)
def test_a_contract_that_contradicts_its_code_is_refused(changes: dict[str, object]) -> None:
    with pytest.raises(PriceError):
        MassiveSource.read_options(listing(CALL | changes))


def test_a_failed_list_is_refused() -> None:
    with pytest.raises(PriceError):
        MassiveSource.read_options(listing(status="ERROR"))


def test_expired_options_are_asked_for_by_name() -> None:
    server = SyntheticMassive()
    today = datetime.now(NEW_YORK).date()
    for day in (today - timedelta(days=7), today + timedelta(days=7)):
        pages = list(server.source().list_options(Share("QQQ"), day))
        assert len(pages) == 2
        assert all(MassiveSource.read(page) == [] for page in pages)
    assert [
        f"expired={answer}" in path
        for path, answer in zip(server.paths, ["true", "true", "false", "false"], strict=True)
    ] == [True] * 4
