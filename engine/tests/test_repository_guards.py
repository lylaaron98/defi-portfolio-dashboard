"""Checks on the repository itself: what git ignores and what agents may not do."""

import json
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
SECRET_ENDINGS = ("_KEY", "_TOKEN", "_SECRET", "_PASSWORD", "_URL", "_HASH")


@pytest.mark.parametrize(
    "path",
    [
        ".env",
        ".env.local",
        "engine/.env",
        "web/.env.local",
        "data/originals/sample/00000001.zip",
        "data/sign-ins/any.json",
        "engine/data/prices.parquet",
        "backups/2026-12-24.dump",
        "private/rules/my_rule.py",
    ],
)
def test_private_files_are_ignored_by_git(path: str) -> None:
    result = subprocess.run(  # noqa: S603
        ["git", "check-ignore", "--quiet", "--no-index", path],  # noqa: S607
        cwd=ROOT,
        check=False,
    )
    assert result.returncode == 0, f"{path} could be committed by accident"


def test_the_example_settings_can_be_committed() -> None:
    result = subprocess.run(
        ["git", "check-ignore", "--quiet", "--no-index", ".env.example"],  # noqa: S607
        cwd=ROOT,
        check=False,
    )
    assert result.returncode == 1


def test_the_example_settings_hold_no_values_that_look_like_keys() -> None:
    for line in (ROOT / ".env.example").read_text().splitlines():
        name, separator, value = line.partition("=")
        if separator and not name.startswith("#") and name.endswith(SECRET_ENDINGS):
            assert value == "", f"{name} should be empty in .env.example"


@pytest.mark.parametrize(
    "rule",
    [
        "Bash(git push origin main:*)",
        "Bash(git push --force:*)",
        "Bash(gh pr merge:*)",
        "Read(./.env)",
        "Read(./data/sign-ins/**)",
    ],
)
def test_agents_are_denied_risky_commands(rule: str) -> None:
    settings = json.loads((ROOT / ".claude" / "settings.json").read_text())
    assert rule in settings["permissions"]["deny"]
