"""The sample source's made-up prices, all the way from the database to the app's address."""

import os

import psycopg
import pytest
from test_server import get, running

from trade_engine.__main__ import main
from trade_engine.database import connect


@pytest.fixture
def sample_prices(database: psycopg.Connection, monkeypatch: pytest.MonkeyPatch) -> None:
    """Saved for real, because the server has a connection of its own."""
    monkeypatch.setenv("PRICE_SOURCE", "sample")
    assert main(["download"]) == 0


def test_a_chart_reaches_the_app(sample_prices: None) -> None:
    try:
        with running(os.environ) as server:
            status, content, _ = get(server, "/chart?symbol=SPY&range=1d")
            assert status == 200
            assert content["source"] == "sample"
            assert content["minutes"] == 1
            assert len(content["bars"][0]) == 5
            assert [close["day"] for close in content["closes"]] == ["2026-01-07", "2026-01-06"]
            status, latest, _ = get(server, "/candles?symbol=SPY&size=1")
            assert (status, latest["source"], latest["minutes"]) == (200, "sample", 1)
            assert latest["bars"][0][5] > 0
            first = latest["bars"][0][0]
            status, older, _ = get(server, f"/candles?symbol=SPY&size=1&before={first}")
            assert status == 200
            assert latest["more"] == bool(older["bars"])
            assert all(bar[0] < first for bar in older["bars"])
            status, content, _ = get(server, "/candles?symbol=QQQ&size=1")
            assert status == 503
            status, content, _ = get(server, "/chart?symbol=QQQ&range=1d")
            assert status == 503
            assert "No QQQ prices from sample" in content["problem"]
    finally:
        with connect(os.environ) as connection:
            connection.execute("TRUNCATE engine.instrument CASCADE")
