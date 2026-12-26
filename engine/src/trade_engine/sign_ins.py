"""Sign-ins the owner has approved, each in its own file in the data folder.

Whoever has one can use it, so only this computer's user can open the files, and backups leave them
out.
"""

import json
import os
from collections.abc import Mapping
from pathlib import Path
from typing import Any

from trade_engine.originals import data_folder


def sign_in_file(env: Mapping[str, str], name: str) -> Path:
    return data_folder(env) / "sign-ins" / f"{name}.json"


def save_sign_in(file: Path, content: Mapping[str, Any]) -> None:
    file.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    partial = file.with_suffix(".partial")
    partial.unlink(missing_ok=True)
    # Created so that only this computer's user can read it, before anything is in it.
    with os.fdopen(os.open(partial, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w") as opened:
        json.dump(content, opened)
    partial.replace(file)
