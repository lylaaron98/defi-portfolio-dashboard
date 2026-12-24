"""Connects to the local database, using the settings in the environment."""

from collections.abc import Mapping

import psycopg
from psycopg.conninfo import make_conninfo

from trade_engine.settings import SettingsError

# The engine's tables live in their own schema, apart from the web app's.
SCHEMA = "engine"


def connection_string(env: Mapping[str, str]) -> str:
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
        # Times always come back in UTC, whatever the computer's own time zone is.
        options="-c timezone=UTC",
    )


def connect(env: Mapping[str, str]) -> psycopg.Connection:
    return psycopg.connect(connection_string(env))
