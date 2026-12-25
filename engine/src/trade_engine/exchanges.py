"""What the owner holds at an exchange, and the one interface for reading it.

An exchange's key can usually do more than look, so every source has to check what its key allows
before it asks for anything else, and refuse one that could trade or move money. Nothing here can
place an order. Balances are shown and never stored, so no trading rule or test uses them.
"""

from abc import ABC, abstractmethod
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal
from typing import Any, ClassVar, Self

from trade_engine.price_source import SourceError
from trade_engine.settings import SettingsError


@dataclass(frozen=True, slots=True)
class HeldCoin:
    name: str
    amount: Decimal
    price: Decimal | None
    """In US dollars, or None when the exchange gives none for it."""


@dataclass(frozen=True, slots=True)
class Money:
    """An amount in a currency such as SGD. `name` says what it's for, if it isn't plain cash."""

    currency: str
    amount: Decimal
    name: str = ""


@dataclass(frozen=True, slots=True)
class Account:
    at: datetime
    coins: Sequence[HeldCoin]
    cash: Sequence[Money]
    split: Sequence[Money]
    """The exchange's own figures for each of its products, which can include more than `coins`."""


class ExchangeSource(ABC):
    name: ClassVar[str]
    publisher: ClassVar[str]
    """The name to show."""

    @classmethod
    @abstractmethod
    def from_settings(cls, env: Mapping[str, str]) -> Self | None:
        """None when the owner hasn't set a key. Raises SettingsError for half of one."""

    @abstractmethod
    def read(self) -> Account:
        """What's held now. Raises SourceError, and also when the key can do more than read."""


def exchanges_content(
    env: Mapping[str, str], sources: Sequence[type[ExchangeSource]]
) -> dict[str, Any]:
    """What the Wallet page shows. One that fails says so, and is never shown as empty."""
    accounts: list[dict[str, Any]] = []
    for source in sources:
        try:
            opened = source.from_settings(env)
            if opened is None:
                continue
            content = _account(opened.read())
        except (SettingsError, SourceError) as error:
            accounts.append({"name": source.publisher, "problem": str(error), "held": None})
        else:
            accounts.append({"name": source.publisher, "problem": None, "held": content})
    return {"accounts": accounts, "possible": [source.publisher for source in sources]}


def _account(account: Account) -> dict[str, Any]:
    # Rounding to a binary number is fine here, because these are only shown.
    return {
        "at": account.at.isoformat(),
        "coins": [
            {
                "name": coin.name,
                "amount": float(coin.amount),
                "price": None if coin.price is None else float(coin.price),
            }
            for coin in account.coins
        ],
        "cash": [_money(each) for each in account.cash],
        "split": [_money(each) for each in account.split],
    }


def _money(money: Money) -> dict[str, Any]:
    return {"name": money.name, "currency": money.currency, "amount": float(money.amount)}
