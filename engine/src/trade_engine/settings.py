"""Settings read from the environment.

The engine has one mode, paper. Any other value stops it at start-up, so a typo or an
old settings file can't switch on something this project doesn't do.
"""

from collections.abc import Mapping
from dataclasses import dataclass
from typing import Literal

PAPER: Literal["paper"] = "paper"


class SettingsError(ValueError):
    """A setting is missing or not allowed."""


@dataclass(frozen=True, slots=True)
class Settings:
    trading_mode: Literal["paper"]


def load_settings(env: Mapping[str, str]) -> Settings:
    """Read settings from `env`, using paper mode when none is given."""
    mode = env.get("TRADING_MODE", PAPER)
    if mode != PAPER:
        # The value isn't repeated, in case something private was pasted here by mistake.
        raise SettingsError("TRADING_MODE must be 'paper'. The engine has no other mode.")
    return Settings(trading_mode=PAPER)
