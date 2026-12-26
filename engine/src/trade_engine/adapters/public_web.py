"""Asks public websites for pages, politely, and reads the two feed formats they use."""

import gzip
import http.client
import io
import re
import ssl
import urllib.error
import urllib.request
import zlib
from collections.abc import Callable, Iterable, Mapping
from dataclasses import dataclass
from datetime import UTC, datetime
from email.utils import parsedate_to_datetime
from typing import Any
from xml.etree import ElementTree

import certifi

from trade_engine.news import NewsError
from trade_engine.originals import Original
from trade_engine.price_source import SourceError
from trade_engine.settings import SettingsError

CONTACT = "NEWS_CONTACT"
_ADDRESS = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+")
_BIGGEST = 30_000_000
_ATOM = "{http://www.w3.org/2005/Atom}"


def contact(env: Mapping[str, str], publisher: str) -> str:
    """The owner's address for a publisher that asks for one. It's never repeated in a message."""
    given = env.get(CONTACT, "")
    if not _ADDRESS.fullmatch(given):
        raise SettingsError(
            f"{publisher} asks programs for a contact email. Set {CONTACT} in .env to an email"
            " address you're happy to share with them."
        )
    return given


class AnsweredWithError(SourceError):
    """It answered, but with an error."""

    def __init__(self, message: str, code: int) -> None:
        super().__init__(message)
        self.code = code


class _NoRedirects(urllib.request.HTTPRedirectHandler):
    """A redirect could send a contact address or a key somewhere it wasn't meant for."""

    def redirect_request(self, *_: Any) -> None:
        return None


class PublicWeb:
    def __init__(
        self,
        source: str,
        publisher: str,
        contact: str | None = None,
        agent: str = "personal-news-reader",
    ) -> None:
        self._source = source
        self._publisher = publisher
        # Only sent where it's asked for.
        self._agent = f"{agent} {contact}" if contact else agent
        self._opener = urllib.request.build_opener(
            urllib.request.HTTPSHandler(context=ssl.create_default_context(cafile=certifi.where())),
            _NoRedirects,
        )

    def get(self, address: str, headers: Mapping[str, str] | None = None) -> Original:
        """The page as it is now. Raises SourceError."""
        return self._ask(address, None, headers)

    def post(self, address: str, question: bytes) -> Original:
        """The answer to a question written in JSON. Raises SourceError."""
        return self._ask(address, question)

    def _ask(
        self, address: str, question: bytes | None, extra: Mapping[str, str] | None = None
    ) -> Original:
        headers = {"User-Agent": self._agent, "Accept-Encoding": "gzip", **(extra or {})}
        if question is not None:
            headers["Content-Type"] = "application/json"
        request = urllib.request.Request(  # noqa: S310
            address, data=question, headers=headers
        )
        try:
            with self._opener.open(request, timeout=20) as answer:
                body: bytes = answer.read(_BIGGEST + 1)
                received_at = datetime.now(UTC)
                if answer.headers.get("Content-Encoding") == "gzip":
                    with gzip.open(io.BytesIO(body)) as file:
                        body = file.read(_BIGGEST + 1)
        except urllib.error.HTTPError as error:
            error.close()
            message = _refusal(self._publisher, error.code)
            raise AnsweredWithError(message, error.code) from None
        except (OSError, EOFError, zlib.error, http.client.HTTPException) as error:
            raise SourceError(
                f"The connection to {self._publisher} failed ({type(error).__name__})."
            ) from None
        if len(body) > _BIGGEST:
            raise SourceError(f"{self._publisher} sent far more than expected.")
        return Original(source=self._source, request=address, received_at=received_at, body=body)


@dataclass(frozen=True, slots=True)
class Entry:
    id: str
    title: str
    summary: str
    link: str
    published_at: datetime


def read_feed(body: bytes, skip_bad: bool = False) -> list[Entry]:
    """The entries of an RSS or Atom feed. `skip_bad` leaves out one that can't be read."""
    # These feeds never define their own shorthand, which is how a small file can be made huge.
    if b"<!DOCTYPE" in body or b"<!ENTITY" in body:
        raise NewsError("A feed has something in it that isn't safe to read.")
    try:
        root = ElementTree.fromstring(body)  # noqa: S314
        if root.tag == f"{_ATOM}feed":
            return _entries(root.iter(f"{_ATOM}entry"), _atom, skip_bad)
        if root.tag == "rss":
            return _entries(root.iter("item"), _rss, skip_bad)
    except (ElementTree.ParseError, ValueError, TypeError) as error:
        raise NewsError(f"A feed can't be read ({type(error).__name__}).") from None
    raise NewsError("A page came instead of a feed.")


def _entries(
    found: Iterable[ElementTree.Element],
    read: Callable[[ElementTree.Element], Entry],
    skip_bad: bool,
) -> list[Entry]:
    entries = []
    for each in found:
        try:
            entries.append(read(each))
        except (ValueError, TypeError):
            if not skip_bad:
                raise
    return entries


def _rss(item: ElementTree.Element) -> Entry:
    link = _text(item, "link")
    return Entry(
        id=_text(item, "guid") or link,
        title=_text(item, "title"),
        summary=_text(item, "description"),
        link=link,
        published_at=parsedate_to_datetime(_text(item, "pubDate")),
    )


def _atom(entry: ElementTree.Element) -> Entry:
    link = entry.find(f"{_ATOM}link")
    return Entry(
        id=_text(entry, f"{_ATOM}id"),
        title=_text(entry, f"{_ATOM}title"),
        summary=_text(entry, f"{_ATOM}content") or _text(entry, f"{_ATOM}summary"),
        link="" if link is None else link.get("href", ""),
        published_at=datetime.fromisoformat(_text(entry, f"{_ATOM}published")),
    )


def _text(element: ElementTree.Element, name: str) -> str:
    found = element.find(name)
    return "" if found is None else "".join(found.itertext()).strip()


def _refusal(publisher: str, code: int) -> str:
    if code in (403, 429):
        return f"{publisher} is refusing requests for now (error {code})."
    return f"{publisher} answered with error {code}."
