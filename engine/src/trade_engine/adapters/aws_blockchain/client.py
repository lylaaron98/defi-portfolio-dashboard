"""Reads parts of files from AWS's public blockchain data. It needs no account or key.

A day's file is over a gigabyte, but it's laid out in columns, so only the ones the engine needs are
fetched. Nobody can be charged for this, because the requests aren't signed by any account.
"""

import http.client
import io
import re
import ssl
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from collections.abc import Callable
from dataclasses import dataclass
from datetime import date
from time import sleep
from typing import Any

import certifi

from trade_engine.price_source import SourceError

BASE = "https://aws-public-blockchain.s3.us-east-2.amazonaws.com"

_ATTEMPTS = 4
_BIGGEST_LIST = 5_000_000
# One column of one part of a file. The biggest seen is about 25 MB.
_BIGGEST_PART = 200_000_000
_NAMES = "{http://s3.amazonaws.com/doc/2006-03-01/}"
_KEY = re.compile(r"[A-Za-z0-9_./=-]+\.parquet")
_VERSION = re.compile(r'"[0-9a-f]{32}(-\d+)?"')


@dataclass(frozen=True, slots=True)
class RemoteFile:
    key: str
    version: str
    """Changes if the file does, so that parts of two versions are never mixed."""
    size: int


class _NoRedirects(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *_: Any) -> None:
        return None


class Client:
    def __init__(self, base: str = BASE, *, wait: Callable[[float], None] = sleep) -> None:
        self._base = base
        self._wait = wait
        self._opener = urllib.request.build_opener(
            urllib.request.HTTPSHandler(context=ssl.create_default_context(cafile=certifi.where())),
            _NoRedirects,
        )

    def files(self, day: date) -> list[RemoteFile]:
        """The files with one day's records. There are none until the day is published."""
        query = urllib.parse.urlencode(
            {"list-type": "2", "prefix": f"v1.0/eth/logs/date={day.isoformat()}/"}
        )
        body = self._get(f"/?{query}", {}, _BIGGEST_LIST)
        try:
            listed = ET.fromstring(body)  # noqa: S314 (Python's parser refuses oversized entities)
            if listed.findtext(f"{_NAMES}IsTruncated") != "false":
                raise ValueError
            files = [
                RemoteFile(
                    key=each.findtext(f"{_NAMES}Key") or "",
                    version=each.findtext(f"{_NAMES}ETag") or "",
                    size=int(each.findtext(f"{_NAMES}Size") or ""),
                )
                for each in listed.iter(f"{_NAMES}Contents")
            ]
        except (ET.ParseError, ValueError):
            raise SourceError(f"The list of files for {day} can't be read.") from None
        files = [file for file in files if file.size]
        if any(not _KEY.fullmatch(f.key) or not _VERSION.fullmatch(f.version) for f in files):
            raise SourceError(f"The files for {day} aren't named as expected.")
        return sorted(files, key=lambda file: file.key)

    def open(self, file: RemoteFile) -> io.RawIOBase:
        return _Parts(self, file)

    def part(self, file: RemoteFile, start: int, size: int) -> bytes:
        headers = {"Range": f"bytes={start}-{start + size - 1}", "If-Match": file.version}
        return self._get(f"/{file.key}", headers, _BIGGEST_PART, size)

    def _get(
        self, path: str, headers: dict[str, str], biggest: int, expected: int | None = None
    ) -> bytes:
        """A busy or broken connection is tried a few times first, and so is a short answer."""
        if expected is not None and expected > biggest:
            raise SourceError("A part of a file is far bigger than expected.")
        problem = ""
        for attempt in range(1, _ATTEMPTS + 1):
            try:
                body = self._send(path, headers, biggest)
            except urllib.error.HTTPError as error:
                error.close()
                if error.code == 412:
                    raise SourceError("A file changed while it was being read.") from None
                problem = f"AWS's public data answered with error {error.code}."
                if error.code != 429 and error.code < 500:
                    raise SourceError(problem) from None
            except (OSError, http.client.HTTPException) as error:
                problem = f"The connection to AWS's public data failed ({type(error).__name__})."
            else:
                if len(body) > biggest:
                    raise SourceError("An answer is far bigger than expected.")
                if expected is None or len(body) == expected:
                    return body
                problem = "Part of a file came back with the wrong length."
            if attempt < _ATTEMPTS:
                self._wait(5 * attempt)
        raise SourceError(f"{problem} It was tried {_ATTEMPTS} times.")

    def _send(self, path: str, headers: dict[str, str], biggest: int) -> bytes:
        request = urllib.request.Request(  # noqa: S310
            self._base + path, headers={"User-Agent": "trade-engine", **headers}
        )
        with self._opener.open(request, timeout=60) as answer:
            body: bytes = answer.read(biggest + 1)
        return body


class _Parts(io.RawIOBase):
    """A remote file that can be read from anywhere in it, fetching only what's read."""

    def __init__(self, client: Client, file: RemoteFile) -> None:
        self._client = client
        self._file = file
        self._at = 0

    def readable(self) -> bool:
        return True

    def seekable(self) -> bool:
        return True

    def tell(self) -> int:
        return self._at

    def seek(self, offset: int, whence: int = io.SEEK_SET) -> int:
        start = {io.SEEK_SET: 0, io.SEEK_CUR: self._at, io.SEEK_END: self._file.size}[whence]
        self._at = max(0, start + offset)
        return self._at

    def read(self, size: int | None = -1) -> bytes:
        left = max(0, self._file.size - self._at)
        size = left if size is None or size < 0 else min(size, left)
        if not size:
            return b""
        body = self._client.part(self._file, self._at, size)
        self._at += size
        return body
