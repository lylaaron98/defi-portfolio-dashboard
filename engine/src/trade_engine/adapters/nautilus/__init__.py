"""Runs tests with NautilusTrader, an open-source trading simulator (LGPL-3.0).

It's large, so it's only installed where tests run: in the project's container, and for the checks.
https://nautilustrader.io/docs/latest/concepts/backtesting/
"""

from importlib.metadata import PackageNotFoundError, version
from typing import ClassVar

from trade_engine.simulator import Balance, Simulator, SimulatorError, Test, Trader


class NautilusSimulator(Simulator):
    name: ClassVar[str] = "nautilus"

    def version(self) -> str:
        try:
            return version("nautilus_trader")
        except PackageNotFoundError as error:
            raise SimulatorError(
                "The simulator isn't installed here. `make simulate` runs it in the project's"
                " container."
            ) from error

    def run(self, test: Test, trader: Trader) -> Balance:
        self.version()
        # Loading it takes a second and a lot of memory, and most commands don't need it.
        from trade_engine.adapters.nautilus.backtest import run

        return run(test, trader)
