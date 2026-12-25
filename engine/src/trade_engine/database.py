"""Connects to the engine's databases, using the settings in the environment.

The main one holds share prices and results. It's the hosted database when `HOSTED_DATABASE_URL` is
set, and the local one when it isn't. Option prices are too big for a free hosted database, so they
always go in the local one.
"""

from collections.abc import Iterator, Mapping
from contextlib import contextmanager
from dataclasses import dataclass
from typing import Any

import certifi
import psycopg
from psycopg.conninfo import conninfo_to_dict, make_conninfo

from trade_engine.instruments import Instrument, Option
from trade_engine.settings import SettingsError

# The engine's tables live in their own schema, apart from the web app's.
SCHEMA = "engine"

HOSTED_URL = "HOSTED_DATABASE_URL"

_LOCAL = ("POSTGRES_USER", "POSTGRES_PASSWORD", "POSTGRES_DB")

# Times always come back in UTC, whatever the computer's own time zone is.
_OPTIONS = "-c timezone=UTC"


def uses_hosted(env: Mapping[str, str]) -> bool:
    return bool(env.get(HOSTED_URL))


def place(env: Mapping[str, str]) -> str:
    """Which database is the main one, in a word to show the owner."""
    return "hosted" if uses_hosted(env) else "local"


def has_local(env: Mapping[str, str]) -> bool:
    """Whether the local database's settings are filled in. It may still not be running."""
    return all(env.get(name) for name in _LOCAL)


def connection_string(env: Mapping[str, str]) -> str:
    return _hosted(env[HOSTED_URL]) if uses_hosted(env) else _local(env)


def connect(env: Mapping[str, str]) -> psycopg.Connection:
    """Connect to the main database."""
    return psycopg.connect(connection_string(env))


def connect_local(env: Mapping[str, str]) -> psycopg.Connection:
    """Connect to the local database, where option prices always are."""
    return psycopg.connect(_local(env))


@dataclass(frozen=True, slots=True)
class Databases:
    """Every database in use. With no hosted one, `main` and `options` are the same connection."""

    main: psycopg.Connection
    options: psycopg.Connection | None
    """None when shares are hosted and the local database isn't set up."""
    main_place: str = "local"

    @property
    def each(self) -> tuple[tuple[str, psycopg.Connection], ...]:
        """Each separate database, after a word for where it is."""
        main = (self.main_place, self.main)
        if self.options is None or self.options is self.main:
            return (main,)
        return (main, ("local", self.options))

    def holding(self, instrument: Instrument) -> psycopg.Connection:
        """The database that holds this instrument's prices."""
        if not isinstance(instrument, Option):
            return self.main
        if self.options is None:
            raise SettingsError(
                "Option prices are kept in the local database, which isn't set up."
                f" Set {', '.join(_LOCAL)} in .env."
            )
        return self.options


@contextmanager
def open_databases(env: Mapping[str, str]) -> Iterator[Databases]:
    """Connect to every database in use, saving each change as it's made."""
    with connect(env) as main:
        main.autocommit = True
        if not uses_hosted(env):
            yield Databases(main, main)
        elif not has_local(env):
            yield Databases(main, None, place(env))
        else:
            with connect_local(env) as options:
                options.autocommit = True
                yield Databases(main, options, place(env))


def _local(env: Mapping[str, str]) -> str:
    missing = [name for name in _LOCAL if not env.get(name)]
    if missing:
        raise SettingsError(f"Set {', '.join(missing)} in .env. See .env.example.")
    return make_conninfo(
        host=env.get("POSTGRES_HOST", "127.0.0.1"),
        port=env.get("POSTGRES_PORT", "5432"),
        user=env["POSTGRES_USER"],
        password=env["POSTGRES_PASSWORD"],
        dbname=env["POSTGRES_DB"],
        connect_timeout=5,
        options=_OPTIONS,
    )


def _hosted(url: str) -> str:
    # The messages never repeat any of the value, because it holds the password.
    try:
        parts = conninfo_to_dict(url)
    except psycopg.Error:
        parts = {}
    if not all(parts.get(name) for name in ("host", "user", "password", "dbname")):
        raise SettingsError(
            f"{HOSTED_URL} in .env isn't a full connection string. Copy it again from Neon,"
            " from postgresql:// to the end."
        )
    if "-pooler." in str(parts["host"]):
        raise SettingsError(
            f"{HOSTED_URL} in .env is Neon's pooled address, which can't change tables."
            " In Neon, choose Connect, turn off Connection pooling and copy it again."
        )
    # These win over anything in the address, so it can't ask for a weaker connection.
    secure: dict[str, Any] = {
        "sslmode": "verify-full",  # Encrypted, and the server has to prove who it is.
        "gssencmode": "disable",  # The other kind of encryption would skip that proof.
        "options": _OPTIONS,
        "connect_timeout": 15,  # A free database sleeps when idle and takes a moment to wake.
    }
    return make_conninfo("", **({"sslrootcert": certifi.where()} | parts | secure))
