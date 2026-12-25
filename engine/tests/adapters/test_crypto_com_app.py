"""Reading balances from a made-up app account. Every key, balance and price is SYNTHETIC.

The answers follow the field names in Crypto.com's own example. What a key's permissions look like
isn't published, so those are a guess, and anything else has to be refused.
"""

import base64
import hashlib
import hmac
import json
import threading
from collections.abc import Iterator
from datetime import UTC, datetime
from decimal import Decimal
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any
from urllib.parse import parse_qs, urlsplit

import pytest

from trade_engine.adapters.crypto_com_app import KEY, SECRET, CryptoComApp
from trade_engine.exchanges import HeldCoin, Money
from trade_engine.price_source import SourceError
from trade_engine.settings import SettingsError

MADE_UP_KEY, MADE_UP_SECRET = "SYNTHETIC-key-1", "SYNTHETIC-secret-2"
AT = datetime(2028, 1, 4, 15, 0, tzinfo=UTC)


def wallet(currency: str, amount: str) -> dict[str, Any]:
    held = {"amount": amount, "currency": currency}
    return {"currency": currency, "balance": held, "available": {**held, "amount": "0"}}


class MadeUpApp(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self) -> None:
        super().__init__(("127.0.0.1", 0), _Handler)
        self.asked: list[tuple[str, str]] = []
        self.codes: dict[str, int] = {}
        self.scopes: object = ["portfolio:read", "market_data:read"]
        self.answers: dict[str, Any] = {
            "/v1/api-keys/current": {},
            "/v1/crypto-account": {
                "ok": True,
                "account": {
                    "wallets": [wallet("ETH", "1.5"), wallet("ODD", "7"), wallet("BTC", "0.0")]
                },
            },
            "/v1/fiat-account": {
                "ok": True,
                "account": {
                    "balances": [
                        {"amount": {"amount": "20.50", "currency": "SGD"}},
                        {"currency": "USD", "amount": {"amount": "0"}},
                    ]
                },
            },
            "/v1/portfolio": {
                "ok": True,
                "products": [
                    {"name": "Crypto Wallet", "price_native": {"amount": "9.1", "currency": "SGD"}},
                    {"name": "Staking", "price_native": {"amount": "0", "currency": "SGD"}},
                ],
            },
        }

    def open(self) -> CryptoComApp:
        site = f"http://127.0.0.1:{self.server_port}"
        return CryptoComApp(MADE_UP_KEY, MADE_UP_SECRET, site, now=lambda: AT)


class _Handler(BaseHTTPRequestHandler):
    server: MadeUpApp

    def do_GET(self) -> None:
        address = urlsplit(self.path)
        self.server.asked.append((self.command, address.path))
        content: Any
        if address.path == "/v1/crypto/coins":
            coin = parse_qs(address.query)["keyword"][0]
            content = {"ok": True, "coins": [{"rails_id": f"{coin}X", "price_usd": "5"}]}
            if coin == "ETH":
                content["coins"].append({"rails_id": "ETH", "price_usd": {"amount": "2000.5"}})
        elif address.path == "/v1/api-keys/current":
            content = {"ok": True, "api_key": {"id": "private", "scopes": self.server.scopes}}
        else:
            content = self.server.answers[address.path]
        signed = f"{self.headers['Cdc-Api-Timestamp']}GET{address.path}".encode()
        right = base64.b64encode(hmac.digest(MADE_UP_SECRET.encode(), signed, hashlib.sha256))
        known = self.headers["Cdc-Api-Key"] == MADE_UP_KEY
        good = known and self.headers["Cdc-Api-Signature"] == right.decode()
        body = json.dumps(content).encode()
        self.send_response(self.server.codes.get(address.path, 200) if good else 401)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, format: str, *args: Any) -> None:
        pass


@pytest.fixture
def app() -> Iterator[MadeUpApp]:
    with MadeUpApp() as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        yield server
        server.shutdown()


def test_what_is_held_is_read_and_nothing_empty_is_shown(app: MadeUpApp) -> None:
    account = app.open().read()
    assert account.at == AT
    # A coin whose letters only start the same way doesn't lend its price.
    assert account.coins == [
        HeldCoin("ETH", Decimal("1.5"), Decimal("2000.5")),
        HeldCoin("ODD", Decimal(7), None),
    ]
    assert account.cash == [Money("SGD", Decimal("20.50"))]
    assert account.split == [Money("SGD", Decimal("9.1"), "Crypto Wallet")]
    assert {method for method, _ in app.asked} == {"GET"}


@pytest.mark.parametrize(
    "scopes",
    [
        ["portfolio:read", "trade"],
        ["portfolio:read", "execute_trades"],
        ["portfolio:read", "withdrawal:read"],
        ["read_write"],
        ["portfolio:read", "something_new"],
        ["*"],
    ],
)
def test_a_key_that_can_do_more_is_refused_before_anything_else_is_asked(
    app: MadeUpApp, scopes: list[str]
) -> None:
    app.scopes = scopes
    with pytest.raises(SourceError, match="can do more than read balances"):
        app.open().read()
    assert app.asked == [("GET", "/v1/api-keys/current")]


@pytest.mark.parametrize("scopes", [None, [], "portfolio:read", [1], {"trade": False}])
def test_a_key_that_doesnt_say_what_it_can_do_is_refused(app: MadeUpApp, scopes: object) -> None:
    app.scopes = scopes
    with pytest.raises(SourceError, match="these parts: id, scopes") as caught:
        app.open().read()
    assert "private" not in str(caught.value)
    assert len(app.asked) == 1


def test_a_refused_key_says_what_to_do_and_never_shows_itself(app: MadeUpApp) -> None:
    app.codes["/v1/api-keys/current"] = 401
    with pytest.raises(SourceError, match="Make a new Agent Key") as caught:
        app.open().read()
    for secret in (MADE_UP_KEY, MADE_UP_SECRET):
        assert secret not in str(caught.value)


@pytest.mark.parametrize(
    ("path", "answer"),
    [
        ("/v1/crypto-account", {"ok": True, "account": {}}),
        ("/v1/crypto-account", {"ok": True, "account": {"wallets": [{"currency": "ETH"}]}}),
        ("/v1/crypto-account", {"ok": False, "error": "x"}),
        ("/v1/fiat-account", {"ok": True, "account": {"balances": [{"amount": {"amount": "x"}}]}}),
        ("/v1/fiat-account", {"ok": True, "account": {"balances": [{"amount": {"amount": "1"}}]}}),
        ("/v1/portfolio", []),
    ],
)
def test_an_answer_that_cant_be_read_is_a_failure_and_not_an_empty_account(
    app: MadeUpApp, path: str, answer: object
) -> None:
    app.answers[path] = answer
    with pytest.raises(SourceError, match=r"Crypto\.com s"):
        app.open().read()


def test_balances_still_show_when_prices_fail(app: MadeUpApp) -> None:
    app.codes["/v1/crypto/coins"] = 429
    assert [coin.price for coin in app.open().read().coins] == [None, None]
    assert [path for _, path in app.asked].count("/v1/crypto/coins") == 1


def test_both_parts_of_the_key_are_needed() -> None:
    assert CryptoComApp.from_settings({}) is None
    assert CryptoComApp.from_settings({KEY: "", SECRET: " "}) is None
    assert CryptoComApp.from_settings({KEY: MADE_UP_KEY, SECRET: MADE_UP_SECRET})
    for env in ({KEY: MADE_UP_KEY}, {KEY: MADE_UP_KEY, SECRET: "two SYNTHETIC words"}):
        with pytest.raises(SettingsError, match=SECRET) as caught:
            CryptoComApp.from_settings(env)
        assert "SYNTHETIC" not in str(caught.value)
