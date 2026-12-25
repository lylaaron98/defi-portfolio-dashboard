"""Where the owner's own files are found. The folders here are made up."""

from pathlib import Path

import pytest

from trade_engine.__main__ import main
from trade_engine.private import EXAMPLES, private_file
from trade_engine.settings import PRIVATE_DIR, REPOSITORY, SettingsError, load_settings

FILES = [
    "account.toml",
    "costs.toml",
    "network.toml",
    "wallets.toml",
    "rules/example.py",
    "rules/example_options.py",
]


@pytest.mark.parametrize("inside", ["", "private", "docs/../data/private"])
def test_the_engine_wont_start_with_a_private_folder_in_the_repository(
    inside: str, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setenv(PRIVATE_DIR, str(REPOSITORY / inside))
    assert main() == 1
    shown = capsys.readouterr()
    assert PRIVATE_DIR in shown.err
    assert "ready" not in shown.out


def test_a_link_into_the_repository_is_refused_too(tmp_path: Path) -> None:
    link = tmp_path / "link"
    try:
        link.symlink_to(REPOSITORY / "docs", target_is_directory=True)
    except OSError:
        pytest.skip("This Windows account can't make links.")
    with pytest.raises(SettingsError, match="inside the repository"):
        load_settings({PRIVATE_DIR: str(link)})


def test_a_folder_around_the_repository_is_refused() -> None:
    with pytest.raises(SettingsError, match="whole repository"):
        load_settings({PRIVATE_DIR: str(REPOSITORY.parent)})


def test_part_of_a_path_is_refused() -> None:
    with pytest.raises(SettingsError, match="full path"):
        load_settings({PRIVATE_DIR: "private"})


@pytest.mark.parametrize("name", FILES)
def test_with_no_private_folder_the_examples_are_used(name: str) -> None:
    path = private_file(load_settings({}), name)
    assert path == EXAMPLES / name
    assert "SYNTHETIC" in path.read_text(encoding="utf-8")


def test_there_are_no_other_examples() -> None:
    found = {p.relative_to(EXAMPLES).as_posix() for p in EXAMPLES.rglob("*.*") if p.is_file()}
    assert {name for name in found if not name.endswith(".pyc")} == set(FILES)


def test_the_owners_own_file_is_used_and_an_example_never_stands_in(tmp_path: Path) -> None:
    settings = load_settings({PRIVATE_DIR: str(tmp_path)})
    with pytest.raises(SettingsError, match=r"no account\.toml"):
        private_file(settings, "account.toml")
    (tmp_path / "account.toml").write_text("# SYNTHETIC")
    assert private_file(settings, "account.toml") == tmp_path / "account.toml"
