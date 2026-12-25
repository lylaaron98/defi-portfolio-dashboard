"""Balances on Ethereum from PublicNode, and prices from the Chainlink contracts there.

PublicNode is a free public node that needs no account. Everything is one `eth_call`, which runs
contract code on the node without a transaction, so it can't sign or change anything. One contract,
Multicall3, passes on every question, so every answer is from the same block.
"""

import json
from collections.abc import Mapping, Sequence
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import ClassVar

from trade_engine.adapters.public_web import PublicWeb
from trade_engine.price_source import SourceError
from trade_engine.wallets import Coin, Holdings, Token, WalletSource

NODE = "https://ethereum-rpc.publicnode.com"
MULTICALL = "0xcA11bde05977b3631167028862bE2a173976CA11"

# The first four bytes of each function's hash, which is how a contract is asked for it.
AGGREGATE = "82ad56cb"  # aggregate3((address,bool,bytes)[])
BLOCK_NUMBER = "42cbb15c"  # getBlockNumber()
BLOCK_TIME = "0f28c97d"  # getCurrentBlockTimestamp()
ETHER_OF = "4d2301cc"  # getEthBalance(address)
BALANCE_OF = "70a08231"  # balanceOf(address)
DECIMALS = "313ce567"  # decimals()
DESCRIPTION = "7284e416"  # description()
LATEST = "feaf968c"  # latestRoundData()
STETH_IN_WSTETH = "035faf82"  # stEthPerToken()

# Chainlink's price contracts. Each one's own description has to agree before its price is used.
FEEDS: Mapping[str, str] = {
    "ETH / USD": "0x5f4eC3Df9cbd43714FE2740f5E3616155c5b8419",
    "BTC / USD": "0xF4030086522a5bEEa4988F8cA5B36dbC97BeE88c",
    "WBTC / BTC": "0xfdFD9C85aD200c506Cf9e21F1FD8dd01932FBB23",
    "STETH / USD": "0xCfE54B5cD566aB89272946F602D76Ea879CAb4a8",
    "USDC / USD": "0x8fFfFfd4AfB6115b954Bd326cbe7B4BA576818f6",
    "USDT / USD": "0x3E7d1eAB13ad0104d2750B8863b489D65364e32D",
    "DAI / USD": "0xAed0c38402a5d19df6E4c03F4E2DceD6e29c1ee9",
    "LINK / USD": "0x2c1d072e956AFFC0D435Cb7AC38EF18d24d9127c",
    "UNI / USD": "0x553303d460EE0afB37EdFf9bE42922D8FF63220e",
    "AAVE / USD": "0x547a514d5e3769680Ce22B2361c10Ea13619e8a9",
}
_WSTETH = "0x7f39c581f595b53c5cb19bd0b3f8da6c935e2ca0"
# By the token's contract, never its name. More than one means they're multiplied.
PRICED_BY: Mapping[str | None, Sequence[str]] = {
    None: ["ETH / USD"],
    "0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2": ["ETH / USD"],
    "0xae7ab96520de3a18e5e111b5eaab095312d7fe84": ["STETH / USD"],
    _WSTETH: ["STETH / USD"],
    "0x2260fac5e5542a773aa44fbcfedf7c193bc2c599": ["WBTC / BTC", "BTC / USD"],
    "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48": ["USDC / USD"],
    "0xdac17f958d2ee523a2206206994597c13d831ec7": ["USDT / USD"],
    "0x6b175474e89094c44da98b954eedeac495271d0f": ["DAI / USD"],
    "0x514910771af9ca656af840dff83e8264ecf986ca": ["LINK / USD"],
    "0x1f9840a85d5af5bf1d1762f925bdaddc4201f984": ["UNI / USD"],
    "0x7fc66500c84a76ad7e9c93437bfc5ac33e2ddae9": ["AAVE / USD"],
}
# The slowest of these contracts is updated at least once a day.
_OLDEST_PRICE = timedelta(hours=26)
_OLDEST_BLOCK = timedelta(minutes=10)
_MOST_DECIMALS = 36
_WORD = 32


class PublicNode(WalletSource):
    name: ClassVar[str] = "publicnode"
    publisher: ClassVar[str] = "PublicNode"
    prices_from: ClassVar[str] = "Chainlink"

    def __init__(self, node: str = NODE) -> None:
        self._node = node
        self._web = PublicWeb(self.name, self.publisher, agent="personal-wallet-reader")

    def read(self, addresses: Sequence[str], tokens: Sequence[Token]) -> Holdings:
        questions = _Questions()
        block = questions.ask(MULTICALL, BLOCK_NUMBER)
        time = questions.ask(MULTICALL, BLOCK_TIME)
        ether = [questions.ask(MULTICALL, ETHER_OF + _word(each)) for each in addresses]
        held = [
            (
                questions.ask(token.address, DECIMALS),
                [questions.ask(token.address, BALANCE_OF + _word(each)) for each in addresses],
            )
            for token in tokens
        ]
        feeds = {
            pair: [questions.ask(feed, each) for each in (DESCRIPTION, DECIMALS, LATEST)]
            for pair, feed in FEEDS.items()
        }
        rate = questions.ask(_WSTETH, STETH_IN_WSTETH)

        answers = self._answers(questions)
        at = datetime.fromtimestamp(_needed(answers[time]), UTC)
        if datetime.now(UTC) - at > _OLDEST_BLOCK:
            raise SourceError("PublicNode is behind, so its balances may be old. Try again later.")
        prices = {
            pair: _feed_price(at, pair, *(answers[each] for each in asked))
            for pair, asked in feeds.items()
        }
        coins = [
            Coin(
                "ETH",
                None,
                [_scaled(_needed(answers[each]), 18) for each in ether],
                _price(None, prices),
            )
        ]
        for token, (decimals, balances) in zip(tokens, held, strict=True):
            digits = _number(answers[decimals])
            amounts = [_number(answers[each]) for each in balances]
            if digits is None or digits > _MOST_DECIMALS or None in amounts:
                raise SourceError(
                    f"{token.name} doesn't answer like a token on Ethereum. Check its address in"
                    " wallets.toml."
                )
            price = _price(token.address, prices)
            if price is not None and token.address.lower() == _WSTETH:
                per = _number(answers[rate])
                price = price * _scaled(per, 18) if per else None
            coins.append(
                Coin(
                    token.name,
                    token.address,
                    [_scaled(each, digits) for each in amounts if each is not None],
                    price,
                )
            )
        return Holdings(_needed(answers[block]), at, coins)

    def _answers(self, questions: "_Questions") -> list[bytes | None]:
        call = {"to": MULTICALL, "data": "0x" + questions.encoded()}
        asked = {"jsonrpc": "2.0", "id": 1, "method": "eth_call", "params": [call, "latest"]}
        answer = self._web.post(self._node, json.dumps(asked).encode()).body
        try:
            content = json.loads(answer)
            if "error" in content:
                # Its message can repeat what was asked, so only the number is passed on.
                code = int(content["error"]["code"])
                raise SourceError(f"PublicNode couldn't answer (error {code}).")
            found = _decoded(bytes.fromhex(content["result"].removeprefix("0x")))
        except (ValueError, KeyError, TypeError, AttributeError):
            raise SourceError("PublicNode sent something that can't be read.") from None
        if len(found) != len(questions):
            raise SourceError("PublicNode left some answers out.")
        return found


class _Questions:
    """Questions for contracts, written the way Ethereum's contracts read them."""

    def __init__(self) -> None:
        self._asked: list[str] = []

    def __len__(self) -> int:
        return len(self._asked)

    def ask(self, contract: str, data: str) -> int:
        """Add one, and give the place its answer will have."""
        length = len(data) // 2
        # The contract, that it's allowed to fail, where its data starts, then the data itself.
        words = [_word(contract), _word(1), _word(3 * _WORD), _word(length)]
        padding = "00" * (-length % _WORD)
        self._asked.append("".join(words) + data + padding)
        return len(self._asked) - 1

    def encoded(self) -> str:
        places, place = [], len(self._asked) * _WORD
        for each in self._asked:
            places.append(_word(place))
            place += len(each) // 2
        return "".join([AGGREGATE, _word(_WORD), _word(len(self._asked)), *places, *self._asked])


def _decoded(body: bytes) -> list[bytes | None]:
    """Each answer in order, with None for one that failed. Raises ValueError."""

    def part(start: int, length: int) -> bytes:
        if start + length > len(body):
            raise ValueError("It ends too early.")
        return body[start : start + length]

    def number(start: int) -> int:
        return int.from_bytes(part(start, _WORD))

    start = number(0)
    first = start + _WORD
    found: list[bytes | None] = []
    for index in range(min(number(start), len(body) // _WORD)):
        place = first + number(first + index * _WORD)
        data = place + number(place + _WORD)
        answer = part(data + _WORD, number(data))
        found.append(answer if number(place) else None)
    return found


def _word(value: str | int) -> str:
    """A number or an address as 32 bytes."""
    number = int(value, 16) if isinstance(value, str) else value
    return f"{number:064x}"


def _number(answer: bytes | None) -> int | None:
    # An address with no contract behind it gives an empty answer instead of failing.
    return int.from_bytes(answer) if answer is not None and len(answer) == _WORD else None


def _needed(answer: bytes | None) -> int:
    number = _number(answer)
    if number is None:
        raise SourceError("PublicNode left some answers out.")
    return number


def _scaled(number: int, digits: int) -> Decimal:
    # Built from its digits, because dividing would round a long one.
    return Decimal((0, tuple(map(int, str(number))), -digits))


def _feed_price(
    now: datetime,
    pair: str,
    description: bytes | None,
    decimals: bytes | None,
    latest: bytes | None,
) -> Decimal | None:
    digits = _number(decimals)
    if description is None or digits is None or digits > _MOST_DECIMALS:
        return None
    # A text is where it starts, how long it is, then its letters.
    length = int.from_bytes(description[_WORD : 2 * _WORD])
    if description[2 * _WORD :][:length] != pair.encode():
        return None
    if latest is None or len(latest) != 5 * _WORD:
        return None
    answer = int.from_bytes(latest[_WORD : 2 * _WORD], signed=True)
    updated = int.from_bytes(latest[3 * _WORD : 4 * _WORD])
    if answer <= 0 or now.timestamp() - updated > _OLDEST_PRICE.total_seconds():
        return None
    return _scaled(answer, digits)


def _price(token: str | None, prices: Mapping[str, Decimal | None]) -> Decimal | None:
    pairs = PRICED_BY.get(token.lower() if token else None)
    if pairs is None:
        return None
    price = Decimal(1)
    for pair in pairs:
        part = prices[pair]
        if part is None:
            return None
        price *= part
    return price
