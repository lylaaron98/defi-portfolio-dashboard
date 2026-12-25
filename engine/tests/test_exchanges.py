"""What the app is told about exchange balances. Every amount is SYNTHETIC."""

from collections.abc import Mapping
from datetime import UTC, datetime
from decimal import Decimal
from typing import ClassVar, Self

from test_server import get, running

from trade_engine.exchanges import Account, ExchangeSource, HeldCoin, Money
from trade_engine.price_source import SourceError

AT = datetime(2028, 1, 4, 15, 0, tzinfo=UTC)


class Fake(ExchangeSource):
    name: ClassVar[str] = "fake"
    publisher: ClassVar[str] = "Fake exchange"

    @classmethod
    def from_settings(cls, env: Mapping[str, str]) -> Self | None:
        return cls() if "FAKE_KEY" in env else None

    def read(self) -> Account:
        coins = [HeldCoin("ETH", Decimal("1.5"), Decimal(2000)), HeldCoin("ODD", Decimal(7), None)]
        return Account(AT, coins, [Money("SGD", Decimal("20.5"))], [Money("USD", Decimal(9), "E")])


class Broken(Fake):
    publisher: ClassVar[str] = "Broken exchange"

    def read(self) -> Account:
        raise SourceError("It's away.")


def test_balances_reach_the_app_and_one_failure_doesnt_hide_the_others() -> None:
    with running({"FAKE_KEY": "x"}) as server:
        server.exchanges = (Fake, Broken)
        status, content, headers = get(server, "/exchanges")
    assert (status, headers["Cache-Control"]) == (200, "no-store")
    assert content == {
        "possible": ["Fake exchange", "Broken exchange"],
        "accounts": [
            {
                "name": "Fake exchange",
                "problem": None,
                "held": {
                    "at": AT.isoformat(),
                    "coins": [
                        {"name": "ETH", "amount": 1.5, "price": 2000.0},
                        {"name": "ODD", "amount": 7.0, "price": None},
                    ],
                    "cash": [{"name": "", "currency": "SGD", "amount": 20.5}],
                    "split": [{"name": "E", "currency": "USD", "amount": 9.0}],
                },
            },
            {"name": "Broken exchange", "problem": "It's away.", "held": None},
        ],
    }


def test_an_exchange_with_no_key_is_left_out() -> None:
    with running({}) as server:
        server.exchanges = (Fake,)
        assert get(server, "/exchanges")[1] == {"accounts": [], "possible": ["Fake exchange"]}
