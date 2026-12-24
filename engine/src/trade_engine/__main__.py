"""`python -m trade_engine` checks the settings and says what mode the engine is in."""

import os
import sys

from trade_engine.settings import SettingsError, load_settings


def main() -> int:
    try:
        settings = load_settings(os.environ)
    except SettingsError as error:
        sys.stderr.write(f"{error}\n")
        return 1
    sys.stdout.write(f"Engine ready in {settings.trading_mode} mode.\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
