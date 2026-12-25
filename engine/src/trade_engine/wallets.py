"""The owner's public wallet addresses, and the one interface for reading what they hold.

Addresses are only kept in `wallets.toml` in the private folder. Nothing here can sign, send or move
anything: a public address only lets anyone look. What an address holds is shown and never stored,
so no trading rule or test uses it.
"""

import json
import os
import re
import threading
import tomllib
from abc import ABC, abstractmethod
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from datetime import datetime
from decimal import Decimal
from pathlib import Path
from typing import Any, ClassVar

from trade_engine.settings import PRIVATE_DIR, Settings, SettingsError

FILE = "wallets.toml"
MOST_WALLETS = 10
MOST_TOKENS = 40
_LONGEST_NAME = 40
_ADDRESS = re.compile(r"0x[0-9a-fA-F]{40}", re.ASCII)
# 64 letters and digits are a private key. Twelve or more words are a recovery phrase.
_SECRET = re.compile(r"(0x)?[0-9a-fA-F]{64}|\S+(\s+\S+){11,}", re.ASCII)
_CENT = Decimal("0.01")
_saving = threading.Lock()

_HEAD = """\
# Your public wallet addresses. The Wallet page writes this file again when you add or remove one,
# so notes you type here are lost. Never add a private key or recovery phrase.
"""


class WalletError(ValueError):
    """Something the owner entered can't be used. The message never repeats it."""


def _name(text: object) -> str:
    name = text.strip() if isinstance(text, str) else ""
    _refuse_secret(name)
    if not name or len(name) > _LONGEST_NAME or not name.isprintable():
        raise WalletError(f"A name needs 1 to {_LONGEST_NAME} letters.")
    return name


def _address(text: object) -> str:
    address = text.strip() if isinstance(text, str) else ""
    _refuse_secret(address)
    if not _ADDRESS.fullmatch(address):
        raise WalletError("An address starts with 0x and has 40 letters and digits after it.")
    return address


def _refuse_secret(text: str) -> None:
    if _SECRET.fullmatch(text):
        raise WalletError(
            "That looks like a private key or recovery phrase, so nothing was saved. Never enter"
            " one here. Only the public address is needed."
        )


@dataclass(frozen=True, slots=True)
class Wallet:
    name: str
    address: str

    def __post_init__(self) -> None:
        object.__setattr__(self, "name", _name(self.name))
        object.__setattr__(self, "address", _address(self.address))


@dataclass(frozen=True, slots=True)
class Token:
    """A token to look for. `address` is its contract's, because anyone can copy a name."""

    name: str
    address: str

    def __post_init__(self) -> None:
        object.__setattr__(self, "name", _name(self.name))
        object.__setattr__(self, "address", _address(self.address))


# Always looked for, on Ethereum. The owner adds others in `wallets.toml`.
USUAL_TOKENS = (
    Token("USDC", "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48"),
    Token("USDT", "0xdAC17F958D2ee523a2206206994597C13D831ec7"),
    Token("DAI", "0x6B175474E89094C44Da98b954EedeAC495271d0F"),
    Token("WETH", "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2"),
    Token("stETH", "0xae7ab96520DE3A18E5e111B5EaAb095312D7fE84"),
    Token("wstETH", "0x7f39C581F595B53c5cb19bD0b3f8dA6c935E2Ca0"),
    Token("WBTC", "0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599"),
    Token("LINK", "0x514910771AF9Ca656af840dff83E8264EcF986CA"),
    Token("UNI", "0x1f9840a85d5aF5bf1D1762F925BDADdC4201F984"),
    Token("AAVE", "0x7Fc66500c84A76Ad7e9c93437bFc5Ac33E2DDaE9"),
)


@dataclass(frozen=True, slots=True)
class Book:
    """What's in `wallets.toml`."""

    wallets: tuple[Wallet, ...] = ()
    extra: tuple[Token, ...] = ()

    def __post_init__(self) -> None:
        if len(self.wallets) > MOST_WALLETS:
            raise WalletError(f"There can be {MOST_WALLETS} addresses at most.")
        if len(self.extra) > MOST_TOKENS:
            raise WalletError(f"There can be {MOST_TOKENS} tokens of your own at most.")
        if _repeated([wallet.address for wallet in self.wallets]):
            raise WalletError("That address is already there.")
        if _repeated([token.address for token in self.tokens]):
            raise WalletError(f"A token is listed twice in {FILE}, or is already looked for.")

    @property
    def tokens(self) -> tuple[Token, ...]:
        return USUAL_TOKENS + self.extra


@dataclass(frozen=True, slots=True)
class Coin:
    """Ether when `address` is None, or a token."""

    name: str
    address: str | None
    amounts: Sequence[Decimal]
    """How much each wallet holds, in the order they were asked for."""
    price: Decimal | None
    """In US dollars, or None when nobody gives a price for it that can be trusted."""


@dataclass(frozen=True, slots=True)
class Holdings:
    """Every balance and price is from the same block."""

    block: int
    at: datetime
    coins: Sequence[Coin] = field(default_factory=tuple)


class WalletSource(ABC):
    name: ClassVar[str]
    publisher: ClassVar[str]
    """The name to show."""
    prices_from: ClassVar[str]

    @abstractmethod
    def read(self, addresses: Sequence[str], tokens: Sequence[Token]) -> Holdings:
        """What they hold now. Raises SourceError, with no address in its message."""


def read_book(settings: Settings) -> Book | None:
    """The owner's addresses, or None when there's no private folder to keep them in."""
    path = _path(settings)
    if path is None:
        return None
    if not path.is_file():
        return Book()
    try:
        content = tomllib.loads(path.read_text(encoding="utf-8"))
        if content.keys() - {"wallet", "token"}:
            raise WalletError("It has a part that isn't a wallet or a token.")
        return Book(
            tuple(Wallet(**each) for each in content.get("wallet", [])),
            tuple(Token(**each) for each in content.get("token", [])),
        )
    except WalletError as error:
        raise SettingsError(f"{FILE} in your private folder can't be used. {error}") from None
    except (OSError, ValueError, TypeError, AttributeError):
        # The error itself can repeat what's in the file.
        raise SettingsError(f"{FILE} in your private folder can't be read.") from None


def add_wallet(settings: Settings, name: str, address: str) -> None:
    with _saving:
        book = _writable(settings)
        named = name.strip() or f"Wallet {len(book.wallets) + 1}"
        _save(settings, Book((*book.wallets, Wallet(named, address)), book.extra))


def remove_wallet(settings: Settings, address: str) -> None:
    """Forget an address. Removing one that's already gone changes nothing."""
    with _saving:
        book = _writable(settings)
        kept = tuple(each for each in book.wallets if each.address.lower() != address.lower())
        if kept != book.wallets:
            _save(settings, Book(kept, book.extra))


def wallet_content(book: Book | None, source: WalletSource) -> dict[str, Any]:
    """What the Wallet page shows. The source is only asked when there's an address."""
    if book is None or not book.wallets:
        return {"ready": book is not None, "wallets": [], "holdings": None}
    held = source.read([wallet.address for wallet in book.wallets], book.tokens)
    # Rounding to a binary number is fine here, because these are only shown.
    return {
        "ready": True,
        "wallets": [
            {
                "name": wallet.name,
                "address": wallet.address,
                "value": float(sum(_worth(coin.amounts[index], coin.price) for coin in held.coins)),
            }
            for index, wallet in enumerate(book.wallets)
        ],
        "holdings": {
            "source": source.publisher,
            "pricesFrom": source.prices_from,
            "block": held.block,
            "at": held.at.isoformat(),
            "lookedFor": [coin.name for coin in held.coins],
            "coins": [
                {
                    "name": coin.name,
                    "address": coin.address,
                    "amount": float(sum(coin.amounts)),
                    "price": None if coin.price is None else float(coin.price),
                    # Added up from what each wallet shows, so that every total agrees.
                    "value": None
                    if coin.price is None
                    else float(sum(_worth(amount, coin.price) for amount in coin.amounts)),
                }
                for coin in held.coins
                if any(coin.amounts)
            ],
        },
    }


def _worth(amount: Decimal, price: Decimal | None) -> Decimal:
    """To the cent. A coin with no price adds nothing, and the page says it was left out."""
    return Decimal(0) if price is None else (amount * price).quantize(_CENT)


def _path(settings: Settings) -> Path | None:
    return settings.private_folder / FILE if settings.private_folder else None


def _writable(settings: Settings) -> Book:
    book = read_book(settings)
    if book is None:
        raise SettingsError(f"Set {PRIVATE_DIR} in .env first, so there's a private place for it.")
    return book


def _save(settings: Settings, book: Book) -> None:
    path = _path(settings)
    assert path is not None  # noqa: S101
    parts: list[tuple[str, Mapping[str, str]]] = [
        *(("wallet", {"name": each.name, "address": each.address}) for each in book.wallets),
        *(("token", {"name": each.name, "address": each.address}) for each in book.extra),
    ]
    text = _HEAD + "".join(
        f"\n[[{kind}]]\n"
        + "".join(f"{key} = {json.dumps(value, ensure_ascii=False)}\n" for key, value in it.items())
        for kind, it in parts
    )
    partial = path.with_suffix(".partial")
    try:
        # It only takes the old file's place once it's complete.
        with partial.open("w", encoding="utf-8") as file:
            file.write(text)
            file.flush()
            os.fsync(file.fileno())
        partial.replace(path)
    except OSError:
        raise SettingsError(f"Can't save {FILE} in the folder {PRIVATE_DIR} names.") from None


def _repeated(addresses: Sequence[str]) -> bool:
    return len({address.lower() for address in addresses}) != len(addresses)
