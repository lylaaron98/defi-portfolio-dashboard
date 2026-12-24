"""Connects to the engine's database, using the settings in the environment.

That's the hosted database when `HOSTED_DATABASE_URL` is set, and the local one when it isn't.
"""

from collections.abc import Mapping
from typing import Any

import certifi
import psycopg
from psycopg.conninfo import conninfo_to_dict, make_conninfo

from trade_engine.settings import SettingsError

# The engine's tables live in their own schema, apart from the web app's.
SCHEMA = "engine"

HOSTED_URL = "HOSTED_DATABASE_URL"

# Times always come back in UTC, whatever the computer's own time zone is.
_OPTIONS = "-c timezone=UTC"


def uses_hosted(env: Mapping[str, str]) -> bool:
    return bool(env.get(HOSTED_URL))


def place(env: Mapping[str, str]) -> str:
    """Which database is in use, in a word to show the owner."""
    return "hosted" if uses_hosted(env) else "local"


def connection_string(env: Mapping[str, str]) -> str:
    return _hosted(env[HOSTED_URL]) if uses_hosted(env) else _local(env)


def connect(env: Mapping[str, str]) -> psycopg.Connection:
    return psycopg.connect(connection_string(env))


def _local(env: Mapping[str, str]) -> str:
    missing = [
        name for name in ("POSTGRES_USER", "POSTGRES_PASSWORD", "POSTGRES_DB") if not env.get(name)
    ]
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
