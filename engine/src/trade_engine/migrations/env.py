"""Run by Alembic to apply database changes."""

import os
import sys

from alembic import context
from sqlalchemy import create_engine, text
from sqlalchemy.pool import NullPool

from trade_engine.database import SCHEMA, connect, connection_string, uses_hosted
from trade_engine.settings import SettingsError

if context.is_offline_mode():
    raise SystemExit("Database changes run against a real database only.")

try:
    connection_string(os.environ)
except SettingsError as error:
    raise SystemExit(str(error)) from None

place = "hosted" if uses_hosted(os.environ) else "local"
sys.stdout.write(f"Updating the tables in the {place} database.\n")

engine = create_engine(
    "postgresql+psycopg://", creator=lambda: connect(os.environ), poolclass=NullPool
)
with engine.begin() as connection:
    connection.execute(text(f"CREATE SCHEMA IF NOT EXISTS {SCHEMA}"))
    context.configure(connection=connection, version_table_schema=SCHEMA)
    with context.begin_transaction():
        context.run_migrations()
sys.stdout.write("Done.\n")
