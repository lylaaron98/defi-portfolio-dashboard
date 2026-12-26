"""The owner's addresses and what the page is told. Every address and amount is SYNTHETIC."""

import http.client
import json
import socket
from collections.abc import Sequence
from contextlib import closing
from datetime import UTC, datetime
from decimal import Decimal
from pathlib import Path
from typing import Any, ClassVar

import pytest
from test_server import get, running

from trade_engine.price_source import SourceError
from trade_engine.private import EXAMPLES
from trade_engine.server import PriceServer
from trade_engine.settings import PRIVATE_DIR, SettingsError, load_settings
from trade_engine.wallets import (
    USUAL_TOKENS,
    Book,
    Coin,
    Holdings,
    Token,
    Wallet,
    WalletError,
    WalletSource,
    add_wallet,
    read_book,
    remove_wallet,
    wallet_content,
)

ONE, TWO, TOKEN = ("0x" + digit * 40 for digit in "abc")
AT = datetime(2028, 1, 4, 15, 0, tzinfo=UTC)


class FakeSource(WalletSource):
    name: ClassVar[str] = "fake"
    publisher: ClassVar[str] = "Fake node"
    prices_from: ClassVar[str] = "Fake prices"
    asked: ClassVar[list[Sequence[str]]] = []

    def read(self, addresses: Sequence[str], tokens: Sequence[Token]) -> Holdings:
        self.asked.append(addresses)
        some = [Decimal("1.5"), Decimal("0.001")][: len(addresses)]
        none = [Decimal(0)] * len(addresses)
        coins = [
            Coin("ETH", None, some, Decimal("2000.005")),
            Coin("SAMPLE", TOKEN, some, None),
            Coin("USDC", USUAL_TOKENS[0].address, none, Decimal(1)),
        ]
        return Holdings(123, AT, coins)


class Broken(FakeSource):
    def read(self, addresses: Sequence[str], tokens: Sequence[Token]) -> Holdings:
        raise SourceError("The node is away.")


@pytest.fixture(autouse=True)
def _nothing_asked() -> None:
    FakeSource.asked.clear()


def test_the_example_reads_and_so_does_its_token(tmp_path: Path) -> None:
    text = (EXAMPLES / "wallets.toml").read_text(encoding="utf-8")
    start = text.index("# [[token]]")
    text = text[:start] + text[start:].replace("# ", "")
    (tmp_path / "wallets.toml").write_text(text, encoding="utf-8")
    book = read_book(load_settings({PRIVATE_DIR: str(tmp_path)}))
    assert book == Book((Wallet("Example", "0x" + "1" * 40),), (Token("SAMPLE", "0x" + "2" * 40),))


def test_addresses_are_kept_in_the_private_folder_and_your_own_tokens_stay(tmp_path: Path) -> None:
    settings = load_settings({PRIVATE_DIR: str(tmp_path)})
    assert read_book(settings) == Book()
    file = tmp_path / "wallets.toml"
    file.write_text(f'[[token]]\nname = "SAMPLE"\naddress = "{TOKEN}"\n')
    add_wallet(settings, 'Main "one" ü \\', f" {ONE} ")
    add_wallet(settings, "", TWO)
    book = read_book(settings)
    assert book == Book(
        (Wallet('Main "one" ü \\', ONE), Wallet("Wallet 2", TWO)), (Token("SAMPLE", TOKEN),)
    )
    remove_wallet(settings, ONE.upper().replace("0X", "0x"))
    remove_wallet(settings, ONE)
    book = read_book(settings)
    assert book and [wallet.name for wallet in book.wallets] == ["Wallet 2"]
    assert book.extra
    assert [path.name for path in tmp_path.iterdir()] == ["wallets.toml"]


@pytest.mark.parametrize("secret", ["f" * 64, "0x" + "0" * 64, " ".join(["word"] * 12)])
def test_a_private_key_or_recovery_phrase_is_never_saved(tmp_path: Path, secret: str) -> None:
    settings = load_settings({PRIVATE_DIR: str(tmp_path)})
    for name, address in (("Main", secret), (secret, ONE)):
        with pytest.raises(WalletError, match="private key or recovery phrase") as caught:
            add_wallet(settings, name, address)
        assert secret not in str(caught.value)
    assert not list(tmp_path.iterdir())


@pytest.mark.parametrize("address", ["", "0x12", "a" * 40, ONE + "a", "name.eth", "0x" + "g" * 40])
def test_something_that_isnt_an_address_is_refused(tmp_path: Path, address: str) -> None:
    with pytest.raises(WalletError, match="starts with 0x"):
        add_wallet(load_settings({PRIVATE_DIR: str(tmp_path)}), "Main", address)


def test_the_same_address_cant_be_added_twice(tmp_path: Path) -> None:
    settings = load_settings({PRIVATE_DIR: str(tmp_path)})
    add_wallet(settings, "Main", ONE)
    with pytest.raises(WalletError, match="already there"):
        add_wallet(settings, "Again", "0x" + "A" * 40)


@pytest.mark.parametrize(
    "text",
    [
        "not toml " + ONE,
        'wallet = "x"',
        f'[[wallet]]\nname = "Main"\naddress = "{ONE}"\nkey = "x"',
        f'[[wallet]]\naddress = "{ONE}"',
        f'[[walet]]\nname = "Main"\naddress = "{ONE}"',
        f'[[token]]\nname = "Fake"\naddress = "{USUAL_TOKENS[0].address}"',
    ],
)
def test_a_file_that_cant_be_used_is_left_alone_and_not_repeated(tmp_path: Path, text: str) -> None:
    file = tmp_path / "wallets.toml"
    file.write_text(text)
    settings = load_settings({PRIVATE_DIR: str(tmp_path)})
    with pytest.raises(SettingsError) as caught:
        add_wallet(settings, "Main", TWO)
    assert ONE not in str(caught.value)
    assert file.read_text() == text


def test_no_price_is_said_and_every_total_agrees() -> None:
    content = wallet_content(Book((Wallet("One", ONE), Wallet("Two", TWO))), FakeSource())
    ether, sample = content["holdings"]["coins"]
    # 1.5 of them is 3000.0075 and 0.001 is 2.000005, each rounded before they're added.
    assert [wallet["value"] for wallet in content["wallets"]] == [3000.01, 2.0]
    assert (ether["amount"], ether["value"]) == (1.501, 3002.01)
    assert (sample["amount"], sample["price"], sample["value"]) == (1.501, None, None)
    # One that nobody holds is left out, but the page can still say it was looked for.
    assert content["holdings"]["lookedFor"] == ["ETH", "SAMPLE", "USDC"]


def change(server: PriceServer, method: str, content: object, **headers: str) -> tuple[int, Any]:
    sent = {"Host": "localhost", "Content-Type": "application/json"} | {
        name.replace("_", "-"): value for name, value in headers.items()
    }
    with closing(http.client.HTTPConnection("127.0.0.1", server.server_port, timeout=5)) as client:
        client.request(method, "/wallets", json.dumps(content), sent)
        answer = client.getresponse()
        return answer.status, json.loads(answer.read())


def test_the_app_adds_reads_and_removes_an_address(tmp_path: Path) -> None:
    with running({PRIVATE_DIR: str(tmp_path)}) as server:
        server.wallet_source = FakeSource
        status, content, headers = get(server, "/wallets")
        assert (status, content) == (200, {"ready": True, "wallets": [], "holdings": None})
        assert not FakeSource.asked
        assert change(server, "POST", {"name": "Main", "address": ONE})[0] == 200
        status, content, headers = get(server, "/wallets")
        assert content["wallets"] == [{"name": "Main", "address": ONE, "value": 3000.01}]
        assert headers["Cache-Control"] == "no-store"
        assert change(server, "DELETE", {"address": ONE})[0] == 200
        assert get(server, "/wallets")[1]["wallets"] == []


def test_without_a_private_folder_nothing_is_kept_or_asked() -> None:
    with running({}) as server:
        server.wallet_source = FakeSource
        assert get(server, "/wallets")[1] == {"ready": False, "wallets": [], "holdings": None}
        status, content = change(server, "POST", {"name": "Main", "address": ONE})
    assert (status, PRIVATE_DIR in content["problem"]) == (503, True)
    assert not FakeSource.asked


def test_another_page_cant_change_anything(tmp_path: Path) -> None:
    with running({PRIVATE_DIR: str(tmp_path)}) as server:
        for headers in (
            {"Origin": "https://example.com"},
            {"Content_Type": "text/plain"},
            {"Host": "wallets.example.com"},
        ):
            for method in ("POST", "DELETE"):
                asked = {"name": "Main", "address": ONE}
                assert change(server, method, asked, **headers)[0] == 403
    assert not list(tmp_path.iterdir())


@pytest.mark.parametrize("asked", [[], {}, {"name": "x"}, {"name": 1, "address": ONE}, "x" * 3000])
def test_a_change_that_makes_no_sense_is_refused(tmp_path: Path, asked: object) -> None:
    with running({PRIVATE_DIR: str(tmp_path)}) as server:
        assert change(server, "POST", asked)[0] == 400


@pytest.mark.parametrize("type_", ["application/json", "text/plain"])
def test_a_refusal_waits_for_everything_sent(tmp_path: Path, type_: str) -> None:
    # Windows loses the answer if the connection is closed with something still unread.
    head = f"POST /wallets HTTP/1.1\r\nHost: localhost\r\nContent-Type: {type_}\r\n"
    with (
        running({PRIVATE_DIR: str(tmp_path)}) as server,
        socket.create_connection(("127.0.0.1", server.server_port), timeout=0.3) as page,
    ):
        page.sendall(f"{head}Content-Length: 3000\r\n\r\n".encode() + b"x" * 2999)
        with pytest.raises(TimeoutError):
            page.recv(1)
        page.settimeout(10)
        page.sendall(b"x")
        assert page.recv(12) in (b"HTTP/1.0 400", b"HTTP/1.0 403")


def test_a_failure_is_shown_as_one(tmp_path: Path) -> None:
    add_wallet(load_settings({PRIVATE_DIR: str(tmp_path)}), "Main", ONE)
    with running({PRIVATE_DIR: str(tmp_path)}) as server:
        server.wallet_source = Broken
        assert get(server, "/wallets")[:2] == (503, {"problem": "The node is away."})
