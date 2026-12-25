"""Run by Alembic to apply database changes."""

import os
import sys
from functools import partial

from alembic import context
from sqlalchemy import create_engine, text
from sqlalchemy.pool import NullPool

from trade_engine.database import (
    SCHEMA,
    connect,
    connect_local,
    connection_string,
    has_local,
    place,
    uses_hosted,
)
from trade_engine.settings import SettingsError

if context.is_offline_mode():
    raise SystemExit("Database changes run against a real database only.")

try:
    connection_string(os.environ)
except SettingsError as error:
    raise SystemExit(str(error)) from None

# Every database has the same tables, though each only fills the ones it needs.
databases = [(place(os.environ), connect)]
if uses_hosted(os.environ) and has_local(os.environ):
    databases.append(("local", connect_local))

for where, opener in databases:
    sys.stdout.write(f"Updating the tables in the {where} database.\n")
    engine = create_engine(
        "postgresql+psycopg://", creator=partial(opener, os.environ), poolclass=NullPool
    )
    with engine.begin() as connection:
        connection.execute(text(f"CREATE SCHEMA IF NOT EXISTS {SCHEMA}"))
        context.configure(connection=connection, version_table_schema=SCHEMA)
        with context.begin_transaction():
            context.run_migrations()
sys.stdout.write("Done.\n")
