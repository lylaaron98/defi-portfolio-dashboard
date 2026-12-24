"""Shares one live connection between every page that's watching.

It connects when the first page starts watching and stops after the last one leaves, because a
provider may only send live prices to one device at a time.
"""

import threading
from collections.abc import Callable, Generator, Sequence
from contextlib import closing

from trade_engine.instruments import Instrument
from trade_engine.live import LiveError, LiveSource, Quote


class _Connection:
    def __init__(self) -> None:
        self.latest: dict[Instrument, tuple[int, Quote]] = {}
        self.changes = 0
        self.watchers = 0
        self.ended: str | None = None


class LiveFeed:
    def __init__(self, source: Callable[[], LiveSource], instruments: Sequence[Instrument]) -> None:
        self._source = source
        self._instruments = instruments
        self._changed = threading.Condition()
        self._connection: _Connection | None = None

    def follow(self, quiet_seconds: float) -> Generator[Quote | None]:
        """Give each quote as it changes, starting with the latest known.

        Gives None after a quiet spell, so the caller can check someone is still watching. Raises
        LiveError when prices stop.
        """
        with self._changed:
            if self._connection is None or self._connection.ended is not None:
                # Raises SettingsError here, in the caller, if no live source is chosen.
                source = self._source()
                self._connection = _Connection()
                threading.Thread(
                    target=self._run, args=(source, self._connection), daemon=True
                ).start()
            connection = self._connection
            connection.watchers += 1
        seen = 0
        try:
            while True:
                with self._changed:
                    if connection.changes == seen and connection.ended is None:
                        self._changed.wait(quiet_seconds)
                    if connection.ended is not None:
                        raise LiveError(connection.ended)
                    new = [quote for at, quote in connection.latest.values() if at > seen]
                    seen = connection.changes
                if new:
                    yield from new
                else:
                    yield None
        finally:
            with self._changed:
                connection.watchers -= 1

    def _run(self, source: LiveSource, connection: _Connection) -> None:
        ended = "Live prices stopped."
        try:
            with closing(source.watch(self._instruments)) as quotes:
                for quote in quotes:
                    with self._changed:
                        if connection.watchers == 0:
                            # Set while locked, so nobody can join a connection that's closing.
                            connection.ended = ended
                            return
                        connection.changes += 1
                        connection.latest[quote.instrument] = (connection.changes, quote)
                        self._changed.notify_all()
        except LiveError as error:
            ended = str(error)
        finally:
            with self._changed:
                connection.ended = ended
                self._changed.notify_all()
