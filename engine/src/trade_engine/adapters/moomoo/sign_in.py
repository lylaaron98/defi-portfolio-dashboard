"""Signs in to moomoo with permission to read prices, and keeps that permission.

The owner approves it on moomoo's own page, so the engine never sees a password. What moomoo gives
back is a refresh token, which lasts 14 days unless moomoo says otherwise. It's saved outside the
repository, in the data folder, and swapped for a two-hour access token each time it's needed.
"""

import base64
import hashlib
import http.client
import json
import os
import secrets
import ssl
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from time import monotonic
from typing import Any

import certifi

from trade_engine.live import LiveError
from trade_engine.originals import data_folder
from trade_engine.settings import SettingsError

BASE = "https://webapi.moomoo.com"
PRICES_ONLY = "quote:read"
# moomoo sends the browser back here. Only this computer can reach it.
CALLBACK_PORT = 60355
_WAIT_SECONDS = 300.0
_SIGN_IN_AGAIN = "Run `make live-sign-in` to sign in to moomoo again."


class _NoRedirects(urllib.request.HTTPRedirectHandler):
    """Following a redirect would send the token wherever it points."""

    def redirect_request(self, *_: Any) -> None:
        return None


@dataclass(frozen=True, slots=True)
class Access:
    token: str
    ends_at: float
    """On the `monotonic` clock."""

    def __repr__(self) -> str:
        return "Access(hidden)"


class SignIn:
    """A saved approval. Its tokens never appear in a message or an error."""

    def __init__(self, client: str, refresh: str, base: str = BASE) -> None:
        self._client, self._refresh, self._base = client, refresh, base

    @classmethod
    def load(cls, file: Path) -> "SignIn":
        try:
            saved = json.loads(file.read_text(encoding="utf-8"))
            return cls(str(saved["client_id"]), str(saved["refresh_token"]))
        except FileNotFoundError:
            raise SettingsError("Run `make live-sign-in` first, to sign in to moomoo.") from None
        except (ValueError, KeyError, TypeError):
            raise SettingsError(f"The saved moomoo sign-in is damaged. {_SIGN_IN_AGAIN}") from None

    def access(self) -> Access:
        """A new access token. The refresh token stays the same."""
        asked_at = monotonic()
        answer = _post_form(
            self._base,
            {
                "grant_type": "refresh_token",
                "refresh_token": self._refresh,
                "client_id": self._client,
            },
        )
        # moomoo leaves this out when nothing changed since the sign-in, which was checked then.
        if "scope" in answer:
            _check_prices_only(answer["scope"])
        try:
            return Access(str(answer["access_token"]), asked_at + float(answer["expires_in"]))
        except (KeyError, TypeError, ValueError):
            raise LiveError("moomoo's answer to the sign-in can't be read.") from None


def sign_in_file(env: Mapping[str, str]) -> Path:
    return data_folder(env) / "sign-ins" / "moomoo.json"


def sign_in(
    file: Path,
    say: Callable[[str], None],
    *,
    base: str = BASE,
    port: int = CALLBACK_PORT,
    wait: float = _WAIT_SECONDS,
) -> None:
    """Ask the owner to approve reading prices in a browser, then save the approval."""
    try:
        server = _Callback(port)
    except OSError as error:
        raise LiveError(f"Port {port} is in use. Close the program using it first.") from error
    with server:
        back = f"http://localhost:{server.server_port}/callback"
        client = _register(base, back)
        verifier, state = secrets.token_urlsafe(48), secrets.token_urlsafe(24)
        challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest())
        question = {
            "client_id": client,
            "code_challenge": challenge.decode().rstrip("="),
            "code_challenge_method": "S256",
            "redirect_uri": back,
            "response_type": "code",
            "state": state,
        }
        say("Open this address in a browser on this computer, and sign in to moomoo:")
        say("")
        say(f"{base}/oauth2/authorize/confirm?{urllib.parse.urlencode(question)}")
        say("")
        say(f"Tick only the permission to read quotes ({PRICES_ONLY}). Leave trading unticked.")
        code = server.wait_for_code(state, wait)
    answer = _post_form(
        base,
        {
            "grant_type": "authorization_code",
            "code": code,
            "client_id": client,
            "redirect_uri": back,
            "code_verifier": verifier,
        },
    )
    _check_prices_only(answer.get("scope"))
    refresh = answer.get("refresh_token")
    if not refresh or not isinstance(refresh, str):
        raise LiveError("moomoo didn't give a sign-in that can be kept. Nothing was saved.")
    _save(file, {"client_id": client, "refresh_token": refresh})
    say("Signed in, with permission to read prices only. Now run `make live`.")


def _check_prices_only(scope: Any) -> None:
    granted = set(scope.split()) if isinstance(scope, str) else set()
    # `accid` only says which accounts another permission covers, so it does nothing alone.
    wider = {name for name in granted - {PRICES_ONLY} if not name.startswith("accid:")}
    if wider:
        raise LiveError(
            f"That approval allows more than reading prices ({', '.join(sorted(wider))}), so it"
            f" wasn't used. Run `make live-sign-in` again and tick only {PRICES_ONLY}."
        )
    if PRICES_ONLY not in granted:
        raise LiveError(f"That approval doesn't include {PRICES_ONLY}. {_SIGN_IN_AGAIN}")


class _Callback(HTTPServer):
    """Waits for moomoo to send the browser back with a code."""

    def __init__(self, port: int) -> None:
        super().__init__(("127.0.0.1", port), _Page)
        self.answer: dict[str, str] | None = None
        self.state = ""

    def wait_for_code(self, state: str, seconds: float) -> str:
        self.state = state
        deadline = monotonic() + seconds
        while self.answer is None:
            left = deadline - monotonic()
            if left <= 0:
                raise LiveError("Nobody finished signing in, so nothing was saved.")
            # Never waits long, because Windows can't stop the command in the middle of a wait.
            self.timeout = min(1.0, left)
            self.handle_request()
        code = self.answer.get("code")
        if not code:
            raise LiveError("moomoo says it wasn't approved, so nothing was saved.")
        return code

    def handle_error(self, *_: Any) -> None:
        """A browser that hangs up early isn't worth a page of error text."""


class _Page(BaseHTTPRequestHandler):
    server: _Callback
    # A connection that sends nothing can't hold everything up.
    timeout = 5

    def do_GET(self) -> None:
        address = urllib.parse.urlsplit(self.path)
        answer = dict(urllib.parse.parse_qsl(address.query))
        # Another page could send a browser here, but it wouldn't know the state.
        known = secrets.compare_digest(answer.get("state", "").encode(), self.server.state.encode())
        if address.path != "/callback" or not known:
            self.send_error(404)
            return
        self.server.answer = answer
        self.send_response(200)
        self.send_header("Content-Type", "text/plain; charset=utf-8")
        self.end_headers()
        self.wfile.write(b"Done. You can close this page and go back to the terminal.")

    def log_message(self, *_: Any) -> None:
        """Says nothing, because the address holds the code."""


def _register(base: str, back: str) -> str:
    answer = _post(
        f"{base}/oauth2/register",
        json.dumps(
            {
                "redirect_uris": [back],
                "token_endpoint_auth_method": "none",
                "grant_types": ["authorization_code", "refresh_token"],
                "response_types": ["code"],
                "client_name": "Price viewer",
            }
        ).encode(),
        "application/json",
    )
    client = answer.get("client_id")
    if not client or not isinstance(client, str):
        raise LiveError("moomoo's answer to the sign-in can't be read.")
    return client


def _post_form(base: str, form: Mapping[str, str]) -> dict[str, Any]:
    body = urllib.parse.urlencode(form).encode()
    return _post(f"{base}/oauth2/token", body, "application/x-www-form-urlencoded")


def _post(address: str, body: bytes, kind: str) -> dict[str, Any]:
    opener = urllib.request.build_opener(
        urllib.request.HTTPSHandler(context=ssl.create_default_context(cafile=certifi.where())),
        _NoRedirects,
    )
    request = urllib.request.Request(  # noqa: S310
        address, body, headers={"Content-Type": kind, "User-Agent": "trade-engine"}
    )
    try:
        with opener.open(request, timeout=30) as reply:
            answer = json.loads(reply.read())
    except urllib.error.HTTPError as error:
        error.close()
        if error.code in (400, 401):
            raise LiveError(f"moomoo no longer accepts this sign-in. {_SIGN_IN_AGAIN}") from None
        raise LiveError(f"moomoo answered the sign-in with error {error.code}.") from None
    except (OSError, http.client.HTTPException) as error:
        raise LiveError(f"Can't reach moomoo ({type(error).__name__}).") from None
    except ValueError:
        raise LiveError("moomoo's answer to the sign-in can't be read.") from None
    if not isinstance(answer, dict):
        raise LiveError("moomoo's answer to the sign-in can't be read.")
    return answer


def _save(file: Path, content: Mapping[str, str]) -> None:
    file.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    partial = file.with_suffix(".partial")
    partial.unlink(missing_ok=True)
    # Created so that only this computer's user can read it, before anything is in it.
    with os.fdopen(os.open(partial, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w") as opened:
        json.dump(content, opened)
    partial.replace(file)
