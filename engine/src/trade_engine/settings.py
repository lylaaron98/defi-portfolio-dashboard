"""Settings read from the environment.

The engine has one mode, paper. Any other value stops it at start-up, so a typo or an
old settings file can't switch on something this project doesn't do.
"""

from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

PAPER: Literal["paper"] = "paper"

PRIVATE_DIR = "PRIVATE_DIR"

REPOSITORY = Path(__file__).resolve().parents[3]


class SettingsError(ValueError):
    """A setting is missing or not allowed."""


@dataclass(frozen=True, slots=True)
class Settings:
    trading_mode: Literal["paper"]
    private_folder: Path | None = None
    """The owner's own rules and account settings. With None, the made-up examples are used."""


def load_settings(env: Mapping[str, str]) -> Settings:
    """Read settings from `env`, using paper mode when none is given."""
    mode = env.get("TRADING_MODE", PAPER)
    if mode != PAPER:
        # The value isn't repeated, in case something private was pasted here by mistake.
        raise SettingsError("TRADING_MODE must be 'paper'. The engine has no other mode.")
    return Settings(trading_mode=PAPER, private_folder=_private_folder(env))


def folder_setting(env: Mapping[str, str], name: str) -> Path | None:
    """The folder a setting names, or None when it's empty. It may not exist yet."""
    if not env.get(name):
        return None
    folder = Path(env[name]).expanduser()
    if not folder.is_absolute():
        raise SettingsError(f"{name} in .env needs the full path of a folder.")
    return folder.resolve()


def outside_repository(folder: Path, name: str) -> Path:
    if folder.is_relative_to(REPOSITORY):
        raise SettingsError(
            f"{name} in .env is inside the repository, which is public. Choose a folder outside it."
        )
    return folder


def _private_folder(env: Mapping[str, str]) -> Path | None:
    folder = folder_setting(env, PRIVATE_DIR)
    if folder is None:
        return None
    if REPOSITORY.is_relative_to(folder):
        raise SettingsError(
            f"{PRIVATE_DIR} in .env holds the whole repository. Choose a folder of its own."
        )
    return outside_repository(folder, PRIVATE_DIR)
