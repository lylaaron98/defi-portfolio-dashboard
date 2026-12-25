"""Balances in the main Crypto.com app, read with an Agent Key that has trading switched off.

Crypto.com publishes no reference for this. The addresses, the signature and the field names come
from its own example, https://github.com/crypto-com/crypto-agent-trading, which leaves out what an
answer about the key looks like. So anything unexpected stops the read and says which part it was,
and a key counts as able to trade until its permissions say otherwise.

Only the five addresses below are ever asked for, and all of them only read.
"""

import base64
import hashlib
import hmac
import json
import re
from collections.abc import Callable, Mapping
from datetime import UTC, datetime
from decimal import Decimal, InvalidOperation
from typing import Any, ClassVar, Self
from urllib.parse import urlencode

from trade_engine.adapters.public_web import AnsweredWithError, PublicWeb
from trade_engine.exchanges import Account, ExchangeSource, HeldCoin, Money
from trade_engine.price_source import SourceError
from trade_engine.settings import SettingsError

KEY = "CRYPTO_COM_APP_KEY"
SECRET = "CRYPTO_COM_APP_SECRET"  # noqa: S105
SITE = "https://wapi.crypto.com"

THIS_KEY = "/v1/api-keys/current"
COINS = "/v1/crypto-account"
CASH = "/v1/fiat-account"
SPLIT = "/v1/portfolio"
PRICES = "/v1/crypto/coins"

_TYPED = re.compile(r"[!-~]{8,500}", re.ASCII)
_WORD = re.compile(r"[a-z]+")
# A permission needs one of the first and none of the second.
_LOOKS = {"read", "view", "balance", "balances", "portfolio", "market", "insights", "insight"}
_ACTS = {
    "all",
    "admin",
    "buy",
    "create",
    "deposit",
    "edit",
    "execute",
    "exchange",
    "full",
    "manage",
    "order",
    "orders",
    "payment",
    "payments",
    "purchase",
    "sell",
    "send",
    "swap",
    "trade",
    "trades",
    "trading",
    "transfer",
    "transfers",
    "update",
    "withdraw",
    "withdrawal",
    "withdrawals",
    "write",
}
_NEW_KEY = (
    f"Make a new Agent Key with only the balance permission on, and put it in {KEY} and {SECRET}."
)


class CryptoComApp(ExchangeSource):
    name: ClassVar[str] = "crypto_com_app"
    publisher: ClassVar[str] = "Crypto.com app"

    def __init__(
        self,
        key: str,
        secret: str,
        site: str = SITE,
        now: Callable[[], datetime] = lambda: datetime.now(UTC),
    ) -> None:
        self._key = key
        self._secret = secret
        self._site = site
        self._now = now
        self._web = PublicWeb(self.name, "Crypto.com", agent="personal-balance-reader")

    @classmethod
    def from_settings(cls, env: Mapping[str, str]) -> Self | None:
        key, secret = env.get(KEY, "").strip(), env.get(SECRET, "").strip()
        if not key and not secret:
            return None
        if not (_TYPED.fullmatch(key) and _TYPED.fullmatch(secret)):
            raise SettingsError(f"{KEY} and {SECRET} in .env both need to be filled in, in full.")
        return cls(key, secret)

    def read(self) -> Account:
        _refuse_more_than_reading(self._ask(THIS_KEY))
        at = self._now()
        held = [
            (_text(wallet, "currency"), _amount(wallet, "balance"))
            for wallet in _list(self._ask(COINS), "account", "wallets")
        ]
        cash = [_money(each, "amount") for each in _list(self._ask(CASH), "account", "balances")]
        split = [
            _money(each, "price_native", _text(each, "name"))
            for each in _list(self._ask(SPLIT), "products")
        ]
        coins = []
        prices_work = True
        for name, amount in held:
            if not amount:
                continue
            price = None
            if prices_work:
                try:
                    price = self._price(name)
                except SourceError:
                    # Balances are still worth showing. The rest would fail in the same way.
                    prices_work = False
            coins.append(HeldCoin(name, amount, price))
        return Account(
            at,
            coins,
            [each for each in cash if each.amount],
            [each for each in split if each.amount],
        )

    def _price(self, coin: str) -> Decimal | None:
        asked = {
            "keyword": coin,
            "sort_by": "rank",
            "sort_direction": "asc",
            "native_currency": "USD",
            "page_size": 50,
        }
        # Another coin can have this one's letters in its name, so the whole code has to match.
        for found in _list(self._ask(PRICES, asked), "coins"):
            if isinstance(found, dict) and found.get("rails_id") == coin:
                price = found.get("price_usd")
                number = _decimal(price.get("amount") if isinstance(price, dict) else price)
                return number if number else None
        return None

    def _ask(self, path: str, asked: Mapping[str, object] | None = None) -> dict[str, Any]:
        sent_at = str(int(self._now().timestamp() * 1000))
        # What comes after a question mark isn't part of what's signed.
        signed = hmac.digest(self._secret.encode(), f"{sent_at}GET{path}".encode(), hashlib.sha256)
        headers = {
            "Cdc-Api-Key": self._key,
            "Cdc-Api-Timestamp": sent_at,
            "Cdc-Api-Signature": base64.b64encode(signed).decode(),
        }
        address = f"{self._site}{path}" + (f"?{urlencode(asked)}" if asked else "")
        try:
            answer = self._web.get(address, headers).body
        except AnsweredWithError as error:
            if error.code in (400, 401, 403, 404):
                raise SourceError(
                    f"Crypto.com refused the key (error {error.code}). It may have expired, been"
                    " replaced or have too few permissions. This computer's clock also has to be"
                    f" right. {_NEW_KEY}"
                ) from None
            raise
        try:
            content = json.loads(answer, parse_float=Decimal)
        except ValueError:
            content = None
        if not isinstance(content, dict):
            raise _unreadable(path)
        # Its message could repeat something private, so it isn't passed on.
        if content.get("ok") is False:
            raise SourceError("Crypto.com said that it couldn't answer. Try again later.")
        return content


def _refuse_more_than_reading(content: Mapping[str, Any]) -> None:
    key = content.get("api_key")
    if not isinstance(key, dict):
        raise _unreadable("api_key")
    given = key.get("scopes", key.get("permissions"))
    if not isinstance(given, list) or not given or not all(isinstance(each, str) for each in given):
        # Only the names of the parts, so nothing about the key itself is shown.
        parts = ", ".join(sorted(str(each) for each in key))
        raise SourceError(
            "Crypto.com didn't say what this key can do in a way that's understood, so it isn't"
            f" used. Its answer has these parts: {parts}."
        )
    wider = [each for each in given if not _only_looks(each)]
    if wider:
        raise SourceError(
            f"This key can do more than read balances ({', '.join(wider)}), so it isn't used."
            f" {_NEW_KEY}"
        )


def _only_looks(permission: str) -> bool:
    words = set(_WORD.findall(permission.lower()))
    return bool(words & _LOOKS) and not words & _ACTS


def _list(content: Mapping[str, Any], *path: str) -> list[Any]:
    found: Any = content
    for part in path:
        found = found.get(part) if isinstance(found, dict) else None
    if not isinstance(found, list):
        raise _unreadable(path[-1])
    return found


def _text(content: object, part: str) -> str:
    found = content.get(part) if isinstance(content, dict) else None
    if not isinstance(found, str) or not found:
        raise _unreadable(part)
    return found


def _amount(content: object, part: str) -> Decimal:
    found = content.get(part) if isinstance(content, dict) else None
    number = _decimal(found.get("amount")) if isinstance(found, dict) else None
    if number is None:
        raise _unreadable(part)
    return number


def _money(content: object, part: str, name: str = "") -> Money:
    amount = _amount(content, part)
    assert isinstance(content, dict)  # noqa: S101
    currency = content[part].get("currency") or content.get("currency")
    if not isinstance(currency, str):
        raise _unreadable("currency")
    return Money(currency, amount, name)


def _decimal(value: object) -> Decimal | None:
    if isinstance(value, bool) or not isinstance(value, str | int | Decimal):
        return None
    try:
        number = Decimal(value)
    except InvalidOperation:
        return None
    return number if number.is_finite() else None


def _unreadable(part: str) -> SourceError:
    return SourceError(f"Crypto.com sent something that can't be read, at {part}.")
