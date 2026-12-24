"""Signing in to moomoo, against a stand-in. Every token and code here is SYNTHETIC."""

import base64
import hashlib
import json
import os
import re
import threading
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Iterator
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from typing import Any

import pytest

from trade_engine.adapters.moomoo.sign_in import Access, SignIn, sign_in
from trade_engine.live import LiveError
from trade_engine.settings import SettingsError

REFRESH = "made-up-refresh-token"


class FakeMoomoo(HTTPServer):
    def __init__(self) -> None:
        super().__init__(("127.0.0.1", 0), _Answers)
        self.asked: list[tuple[str, dict[str, Any]]] = []
        self.scope: str | None = "quote:read"
        self.error = 0
        self.base = f"http://127.0.0.1:{self.server_port}"


class _Answers(BaseHTTPRequestHandler):
    server: FakeMoomoo

    def do_POST(self) -> None:
        body = self.rfile.read(int(self.headers["Content-Length"])).decode()
        registering = self.path == "/oauth2/register"
        asked = json.loads(body) if registering else dict(urllib.parse.parse_qsl(body))
        self.server.asked.append((self.path, asked))
        if self.server.error:
            self.send_error(self.server.error)
            return
        answer: dict[str, Any] = {"client_id": "made-up-client"}
        if not registering:
            answer = {"access_token": "made-up-access", "expires_in": 7200}
            if asked["grant_type"] == "authorization_code":
                answer["refresh_token"] = REFRESH
            if self.server.scope is not None:
                answer["scope"] = self.server.scope
        self.send_response(200)
        self.end_headers()
        self.wfile.write(json.dumps(answer).encode())

    def log_message(self, *_: Any) -> None:
        pass


@pytest.fixture
def moomoo() -> Iterator[FakeMoomoo]:
    server = FakeMoomoo()
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    yield server
    server.shutdown()
    server.server_close()


class Owner:
    """Opens the address it's told, as a browser would, and is sent back with `answer`."""

    def __init__(self, answer: dict[str, str]) -> None:
        self.said: list[str] = []
        self.question: dict[str, str] = {}
        self._answer = answer

    def __call__(self, line: str) -> None:
        self.said.append(line)
        if re.match("https?://", line):
            self.question = dict(urllib.parse.parse_qsl(urllib.parse.urlsplit(line).query))
            threading.Thread(target=self._go_back, daemon=True).start()

    def _go_back(self) -> None:
        back = self.question["redirect_uri"].replace("localhost", "127.0.0.1")
        for state in ("someone-else", self.question["state"]):
            answer = urllib.parse.urlencode({**self._answer, "state": state})
            try:
                urllib.request.urlopen(f"{back}?{answer}", timeout=5).close()  # noqa: S310
            except urllib.error.HTTPError as error:
                error.close()


def test_it_saves_an_approval_to_read_prices(moomoo: FakeMoomoo, tmp_path: Path) -> None:
    file = tmp_path / "sign-ins" / "moomoo.json"
    owner = Owner({"code": "made-up-code"})
    sign_in(file, owner, base=moomoo.base, port=0, wait=10)

    asked = moomoo.asked[-1][1]
    assert asked["code"] == "made-up-code"
    challenge = hashlib.sha256(asked["code_verifier"].encode()).digest()
    sent = base64.urlsafe_b64encode(challenge).decode().rstrip("=")
    assert owner.question["code_challenge"] == sent
    assert moomoo.asked[0][1]["redirect_uris"] == [asked["redirect_uri"]]

    assert json.loads(file.read_text())["refresh_token"] == REFRESH
    if os.name != "nt":
        assert file.stat().st_mode & 0o077 == 0
    assert [path.name for path in file.parent.iterdir()] == ["moomoo.json"]
    assert "made-up-access" not in "".join(owner.said)
    assert REFRESH not in "".join(owner.said)


@pytest.mark.parametrize(
    "scope",
    [
        "quote:read trade:write",
        "quote:read trade:read accid:*",
        "quote:read quote:write",
        "quote:read something:new",
        "trade:read",
        "",
        None,
    ],
)
def test_anything_but_reading_prices_is_refused(
    moomoo: FakeMoomoo, tmp_path: Path, scope: str | None
) -> None:
    moomoo.scope = scope
    file = tmp_path / "moomoo.json"
    with pytest.raises(LiveError, match="quote:read"):
        sign_in(file, Owner({"code": "made-up"}), base=moomoo.base, port=0, wait=10)
    assert not file.exists()


def test_saying_no_saves_nothing(moomoo: FakeMoomoo, tmp_path: Path) -> None:
    file = tmp_path / "moomoo.json"
    with pytest.raises(LiveError, match="wasn't approved"):
        sign_in(file, Owner({"error": "access_denied"}), base=moomoo.base, port=0, wait=10)
    assert not file.exists()


def test_it_gives_up_when_nobody_answers(moomoo: FakeMoomoo, tmp_path: Path) -> None:
    with pytest.raises(LiveError, match="Nobody finished"):
        sign_in(tmp_path / "moomoo.json", lambda _: None, base=moomoo.base, port=0, wait=0.2)


def test_each_access_token_comes_from_the_saved_sign_in(moomoo: FakeMoomoo) -> None:
    moomoo.scope = None
    access = SignIn("made-up-client", REFRESH, moomoo.base).access()
    assert access == Access("made-up-access", access.ends_at)
    assert moomoo.asked[-1][1]["grant_type"] == "refresh_token"
    assert "made-up" not in repr(access)
    assert "made-up" not in str(Access("made-up", 1))


def test_a_sign_in_that_has_grown_is_refused(moomoo: FakeMoomoo) -> None:
    moomoo.scope = "quote:read trade:write"
    with pytest.raises(LiveError, match="trade:write"):
        SignIn("made-up-client", REFRESH, moomoo.base).access()


@pytest.mark.parametrize(("error", "message"), [(400, "live-sign-in"), (503, "error 503")])
def test_a_refusal_says_what_to_do_without_the_token(
    moomoo: FakeMoomoo, error: int, message: str
) -> None:
    moomoo.error = error
    with pytest.raises(LiveError, match=message) as refused:
        SignIn("made-up-client", REFRESH, moomoo.base).access()
    assert REFRESH not in str(refused.value)


def test_a_damaged_file_says_to_sign_in_again(tmp_path: Path) -> None:
    file = tmp_path / "moomoo.json"
    for content in ("", "{}", "[]"):
        file.write_text(content)
        with pytest.raises(SettingsError, match="live-sign-in"):
            SignIn.load(file)
