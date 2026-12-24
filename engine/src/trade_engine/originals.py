"""Keeps every provider response exactly as it arrived, as files on this computer.

Each source has its own folder, and each response is one zip file in it, numbered in the order
they arrived. The zip holds two files: `response`, which is the provider's bytes unchanged, and
`about.json`, which says what was asked for and when the answer came.
"""

import json
import os
import re
import shutil
import zipfile
import zlib
from collections.abc import Iterator, Mapping
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

from trade_engine.prices import check_source
from trade_engine.settings import SettingsError

DATA_DIR = "DATA_DIR"

_REPOSITORY = Path(__file__).resolve().parents[3]
_NUMBERED = re.compile(r"(\d+)\.(?:zip|partial)")


class OriginalError(Exception):
    """A stored original can't be read back."""


@dataclass(frozen=True, slots=True, kw_only=True)
class Original:
    """One response. `request` says what was asked for, and must never include a key."""

    source: str
    request: str
    received_at: datetime
    body: bytes

    def __post_init__(self) -> None:
        check_source(self.source)
        if self.received_at.utcoffset() is None:
            raise ValueError("received_at has no time zone.")
        object.__setattr__(self, "received_at", self.received_at.astimezone(UTC))


@dataclass(frozen=True, slots=True)
class Size:
    files: int
    bytes: int


class OriginalStore:
    def __init__(self, folder: Path) -> None:
        self._folder = folder

    def folder(self, source: str) -> Path:
        check_source(source)
        return self._folder / source

    def save(self, original: Original) -> Path:
        """Store one response as a new file. A file already there is never written over."""
        folder = self.folder(original.source)
        folder.mkdir(parents=True, exist_ok=True)
        partial, final = _claim_number(folder)
        about = {"request": original.request, "received_at": original.received_at.isoformat()}
        # It only gets its real name once it's complete, so a crash can't leave half an original.
        with partial.open("wb") as file:
            with zipfile.ZipFile(file, "w", zipfile.ZIP_DEFLATED) as archive:
                archive.writestr("about.json", json.dumps(about))
                archive.writestr("response", original.body)
            file.flush()
            os.fsync(file.fileno())
        partial.rename(final)
        return final

    def sources(self) -> list[str]:
        """Every source with at least one original."""
        if not self._folder.is_dir():
            return []
        return sorted(path.name for path in self._folder.iterdir() if any(path.glob("*.zip")))

    def load(self, source: str) -> Iterator[tuple[Path, Original]]:
        """Every original from one source, in the order they were saved."""
        for path in sorted(self.folder(source).glob("*.zip"), key=lambda path: int(path.stem)):
            yield path, _read(path, source)

    def size(self, source: str) -> Size:
        sizes = [path.stat().st_size for path in self.folder(source).glob("*.zip")]
        return Size(files=len(sizes), bytes=sum(sizes))

    def delete(self, source: str) -> None:
        """Remove the source's whole folder."""
        folder = self.folder(source)
        if folder.exists():
            shutil.rmtree(folder)


def open_store(env: Mapping[str, str]) -> OriginalStore:
    return OriginalStore(data_folder(env) / "originals")


def data_folder(env: Mapping[str, str]) -> Path:
    """`DATA_DIR`, or the repository's own `data` folder, which git ignores."""
    ignored = _REPOSITORY / "data"
    if not env.get(DATA_DIR):
        return ignored
    folder = Path(env[DATA_DIR]).expanduser()
    if not folder.is_absolute():
        raise SettingsError(f"{DATA_DIR} in .env needs the full path of a folder.")
    folder = folder.resolve()
    if folder.is_relative_to(_REPOSITORY) and not folder.is_relative_to(ignored):
        raise SettingsError(
            f"{DATA_DIR} in .env is inside the repository, which is public."
            " Choose a folder outside it, or leave it empty."
        )
    return folder


def _claim_number(folder: Path) -> tuple[Path, Path]:
    """Reserve the next number, even if another download is saving at the same moment."""
    while True:
        matches = (_NUMBERED.fullmatch(path.name) for path in folder.iterdir())
        used = [int(match[1]) for match in matches if match]
        name = f"{max(used, default=0) + 1:08d}"
        partial, final = folder / f"{name}.partial", folder / f"{name}.zip"
        try:
            partial.touch(exist_ok=False)
        except FileExistsError:
            continue
        if not final.exists():
            return partial, final
        partial.unlink()


def _read(path: Path, source: str) -> Original:
    try:
        with zipfile.ZipFile(path) as archive:
            about = json.loads(archive.read("about.json"))
            return Original(
                source=source,
                request=about["request"],
                received_at=datetime.fromisoformat(about["received_at"]),
                body=archive.read("response"),
            )
    except (zipfile.BadZipFile, zlib.error, KeyError, ValueError, EOFError) as error:
        raise OriginalError(f"{path} is damaged and can't be read.") from error
