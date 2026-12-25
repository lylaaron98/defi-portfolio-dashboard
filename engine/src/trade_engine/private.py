"""Finds the owner's own files, such as real trading rules, or the made-up examples of them.

The owner's files are in the folder `PRIVATE_DIR` names, outside the repository. The examples in
`engine/private-example` have the same names and are marked SYNTHETIC.
"""

from pathlib import Path

from trade_engine.settings import PRIVATE_DIR, REPOSITORY, Settings, SettingsError

EXAMPLES = REPOSITORY / "engine" / "private-example"


def private_file(settings: Settings, name: str) -> Path:
    """The owner's own file, such as `account.toml`, or the example when there's no private folder.

    A missing file is an error when there is one, so an example can never pass for the real thing.
    """
    path = (settings.private_folder or EXAMPLES) / name
    if not path.is_file():
        raise SettingsError(
            f"There's no {name} in the folder {PRIVATE_DIR} names. Copy the example from"
            f" {EXAMPLES} and change it."
        )
    return path
