"""Connects to the engine's databases, using the settings in the environment.

The main one holds share prices and results. It's the hosted database when `HOSTED_DATABASE_URL` is
set, and the local one when it isn't. Option, crypto and pool prices are too big for a free
hosted database, so they always go in the local one.
"""

from collections.abc import Iterable, Iterator, Mapping
from contextlib import contextmanager
from dataclasses import dataclass
from typing import Any

import certifi
import psycopg
from psycopg.conninfo import conninfo_to_dict, make_conninfo

from trade_engine.instruments import CryptoPair, Instrument, Option, Pool
from trade_engine.settings import SettingsError

# The engine's tables live in their own schema, apart from the web app's.
SCHEMA = "engine"

HOSTED_URL = "HOSTED_DATABASE_URL"

# Crypto trades all day and night, so two years of one pair is over twice the size of one share.
ALWAYS_LOCAL: frozenset[type[Instrument]] = frozenset({Option, CryptoPair, Pool})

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
    """Connect to the local database, where option and crypto prices always are."""
    return psycopg.connect(_local(env))


@contextmanager
def connect_for(
    env: Mapping[str, str], kinds: Iterable[type[Instrument]]
) -> Iterator[tuple[str, psycopg.Connection]]:
    """The one database that holds these kinds of instrument, after a word for where it is.

    The other one isn't touched, so it needn't be running.
    """
    if uses_hosted(env) and ALWAYS_LOCAL.issuperset(kinds):
        with connect_local(env) as connection:
            yield "local", connection
        return
    if uses_hosted(env) and not ALWAYS_LOCAL.isdisjoint(kinds):
        raise ValueError("These kinds are kept in different databases, so ask for each alone.")
    with connect(env) as connection:
        yield place(env), connection


@dataclass(frozen=True, slots=True)
class Databases:
    """Every database in use. With no hosted one, `main` and `local` are the same connection."""

    main: psycopg.Connection
    local: psycopg.Connection | None
    """None when shares are hosted and the local database isn't set up."""
    main_place: str = "local"

    @property
    def each(self) -> tuple[tuple[str, psycopg.Connection], ...]:
        """Each separate database, after a word for where it is."""
        main = (self.main_place, self.main)
        if self.local is None or self.local is self.main:
            return (main,)
        return (main, ("local", self.local))

    def holding(self, instrument: Instrument) -> psycopg.Connection:
        """The database that holds this instrument's prices."""
        if type(instrument) not in ALWAYS_LOCAL:
            return self.main
        if self.local is None:
            what = {Option: "Option", Pool: "Pool"}.get(type(instrument), "Crypto")
            raise SettingsError(
                f"{what} prices are kept in the local database, which isn't set up."
                f" Set {', '.join(_LOCAL)} in .env."
            )
        return self.local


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
            with connect_local(env) as local:
                local.autocommit = True
                yield Databases(main, local, place(env))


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
