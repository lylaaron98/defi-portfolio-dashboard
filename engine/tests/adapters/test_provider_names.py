"""Fails if engine code outside an `adapters` folder mentions a provider.

That's what keeps a source swappable. Each adapter's folder name is checked without being listed.
"""

from collections.abc import Iterable
from pathlib import Path

import pytest

from trade_engine import adapters

ENGINE = Path(__file__).resolve().parents[2]
# Providers that have another name, or no adapter yet.
OTHERS = {"polygon", "binance", "coingecko", "geckoterminal"}
# The made-up source isn't a provider, and "sample" is an ordinary word.
MADE_UP = {"sample"}


def provider_names() -> set[str]:
    folders = {path.parent.name for path in Path(adapters.__file__).parent.glob("*/__init__.py")}
    return (folders - MADE_UP) | OTHERS


def mentions(root: Path, names: Iterable[str]) -> list[str]:
    found = []
    for folder in (root / "src", root / "tests", root / "private-example"):
        for path in sorted(folder.rglob("*.py")):
            place = path.relative_to(root)
            if "adapters" in place.parts:
                continue
            lines = [str(place), *path.read_text(encoding="utf-8").splitlines()]
            for number, line in enumerate(lines):
                found += [f"{place}:{number} {name}" for name in names if name in line.lower()]
    return found


def test_only_the_adapters_mention_a_provider() -> None:
    assert "massive" in provider_names()
    assert mentions(ENGINE, provider_names()) == []


@pytest.mark.parametrize(
    ("place", "text", "caught"),
    [
        ("src/engine/download.py", "from engine.adapters.acme import x", True),
        ("src/engine/download.py", 'URL = "https://api.ACME.example"', True),
        ("src/engine/acme_client.py", "", True),
        ("private-example/rules/mine.py", "from engine.adapters.acme import x", True),
        ("tests/test_download.py", "# Acme sends these", True),
        ("src/engine/download.py", "from engine.adapters import open_source", False),
        ("src/engine/adapters/acme/codes.py", "acme = 1", False),
        ("tests/adapters/test_acme.py", "acme = 1", False),
    ],
)
def test_the_check_catches_a_mention(tmp_path: Path, place: str, text: str, caught: bool) -> None:
    file = tmp_path / place
    file.parent.mkdir(parents=True)
    file.write_text(text)
    assert bool(mentions(tmp_path, {"acme"})) == caught
