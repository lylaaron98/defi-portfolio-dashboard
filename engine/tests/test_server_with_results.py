"""Saved results for the app, from a real database. SYNTHETIC only."""

import os
from pathlib import Path

import psycopg
import pytest
from test_results import TWO_DAYS, option_runs, share_run, stored
from test_server import get, running

from trade_engine.price_store import save_prices
from trade_engine.result_store import save_test

__all__ = ["stored"]


def test_the_app_gets_the_list_and_one_result_with_its_trades(
    stored: psycopg.Connection, tmp_path: Path
) -> None:
    options, option_prices = option_runs(tmp_path)
    save_prices(stored, [*TWO_DAYS, *option_prices[3:]])
    share = save_test(stored, [share_run(tmp_path, TWO_DAYS)])
    option = save_test(stored, options)
    with running(os.environ) as server:
        status, content, headers = get(server, "/results")
        assert (status, headers["Cache-Control"]) == (200, "no-store")
        newest, oldest = content["tests"]
        assert [newest["number"], oldest["number"]] == [option, share]
        assert newest["group"] != oldest["group"]
        assert [run["gap"] for run in newest["runs"]] == ["narrow", "wide"]
        assert [run["profit"] for run in newest["runs"]] == [121.27, 116.27]
        assert "10000" not in str(content)

        status, found, _ = get(server, f"/result?number={share}")
        assert status == 200
        assert found["problems"] == []
        assert found["uses"] == {"final": 0, "byRule": 0, "practice": 0}
        (detail,) = found["details"]
        assert [trade["gain"] for trade in detail["trades"]] == [-4.75, -64.74, 215.25]
        assert detail["trades"][2]["bought"] == {
            "at": "2026-01-05T14:31:00+00:00",
            "lastTrade": 101.0,
            "price": 101.01,
        }
        assert [day["total"] for day in detail["days"]] == [150.51, 145.76]
        assert "starting_cash" not in str(found)

        # The option's share prices were never stored, so the page has to say so.
        status, found, _ = get(server, f"/result?number={option}")
        assert status == 200
        assert found["details"][0]["trades"][0]["end"]["how"] == "expired"
        assert found["details"][0]["trades"][0]["name"] == "QQQ 500 call, 2026-01-05"
        assert "aren't stored now" in found["problems"][0]


@pytest.mark.usefixtures("stored")
def test_a_result_that_isnt_there_is_a_clear_answer() -> None:
    with running(os.environ) as server:
        assert get(server, "/results")[1] == {"tests": []}
        assert get(server, "/result?number=99")[0] == 404
        for number in ("", "0", "x", "1x", "9" * 30, "%D9%A1"):
            assert get(server, f"/result?number={number}")[0] == 400


def test_a_database_that_isnt_running_is_a_clear_answer() -> None:
    env = {**os.environ, "POSTGRES_PORT": "1", "POSTGRES_PASSWORD": "SYNTHETIC-pw"}
    with running(env) as server:
        status, content, _ = get(server, "/results")
    assert status == 503
    assert "Check that each one is running" in content["problem"]
    assert "SYNTHETIC-pw" not in str(content)
