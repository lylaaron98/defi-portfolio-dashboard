"""SYNTHETIC responses only."""

import zipfile
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from pathlib import Path

import pytest

from trade_engine.originals import (
    DATA_DIR,
    Original,
    OriginalError,
    OriginalStore,
    open_store,
)
from trade_engine.prices import PriceError
from trade_engine.settings import SettingsError

ROOT = Path(__file__).resolve().parents[2]


def response(body: bytes = b"SYNTHETIC", source: str = "sample") -> Original:
    return Original(
        source=source,
        request="/bars/SPY",
        received_at=datetime(2028, 1, 3, 15, 0, 1, 250, tzinfo=UTC),
        body=body,
    )


def bodies(store: OriginalStore, source: str = "sample") -> list[bytes]:
    return [original.body for _, original in store.load(source)]


@pytest.mark.parametrize("body", [b"", b'{"a": 1.10}\r\n', bytes(range(256)) * 50])
def test_a_response_comes_back_unchanged(tmp_path: Path, body: bytes) -> None:
    store = OriginalStore(tmp_path)
    path = store.save(response(body))
    assert list(store.load("sample")) == [(path, response(body))]


def test_the_same_response_twice_is_kept_twice_and_in_order(tmp_path: Path) -> None:
    store = OriginalStore(tmp_path)
    sent = [b"first", b"second", b"first"]
    for body in sent:
        store.save(response(body))
    assert bodies(store) == sent


def test_each_source_has_its_own_folder(tmp_path: Path) -> None:
    store = OriginalStore(tmp_path)
    store.save(response(b"one", "sample"))
    store.save(response(b"two", "other"))
    assert store.sources() == ["other", "sample"]
    assert (bodies(store, "sample"), bodies(store, "other")) == ([b"one"], [b"two"])
    store.delete("sample")
    assert store.sources() == ["other"]
    assert bodies(store, "other") == [b"two"]


def test_saving_at_the_same_moment_loses_nothing(tmp_path: Path) -> None:
    sent = [str(number).encode() for number in range(100)]
    with ThreadPoolExecutor(8) as pool:
        list(pool.map(lambda body: OriginalStore(tmp_path).save(response(body)), sent))
    assert sorted(bodies(OriginalStore(tmp_path))) == sorted(sent)


def test_a_half_written_file_is_ignored_and_its_number_not_reused(tmp_path: Path) -> None:
    store = OriginalStore(tmp_path)
    store.folder("sample").mkdir()
    (store.folder("sample") / "00000001.partial").write_bytes(b"cut off")
    assert store.sources() == []
    assert store.save(response()).name == "00000002.zip"
    assert bodies(store) == [b"SYNTHETIC"]


def test_a_damaged_original_is_named(tmp_path: Path) -> None:
    store = OriginalStore(tmp_path)
    path = store.save(response(b"SYNTHETIC" * 100))
    with zipfile.ZipFile(path) as archive:
        start = archive.getinfo("response").header_offset + 30 + len("response")
    damaged = bytearray(path.read_bytes())
    damaged[start + 2] ^= 0xFF
    path.write_bytes(damaged)
    with pytest.raises(OriginalError, match=r"00000001\.zip is damaged"):
        list(store.load("sample"))


@pytest.mark.parametrize("source", ["", "..", "../other", "a/b", "/tmp", "Sample"])  # noqa: S108
def test_a_source_name_cannot_point_outside_its_folder(tmp_path: Path, source: str) -> None:
    with pytest.raises(PriceError, match="valid source name"):
        OriginalStore(tmp_path).delete(source)


def test_originals_go_in_the_ignored_folder_unless_told_otherwise(tmp_path: Path) -> None:
    assert open_store({}).folder("sample") == ROOT / "data" / "originals" / "sample"
    chosen = open_store({DATA_DIR: str(tmp_path)})
    assert chosen.folder("sample") == tmp_path / "originals" / "sample"


@pytest.mark.parametrize("folder", ["relative/folder", str(ROOT), str(ROOT / "docs")])
def test_a_folder_that_could_be_committed_is_refused(folder: str) -> None:
    with pytest.raises(SettingsError, match=DATA_DIR):
        open_store({DATA_DIR: folder})
