"""Run by Alembic to apply database changes."""

import os

from alembic import context
from sqlalchemy import create_engine, text
from sqlalchemy.pool import NullPool

from trade_engine.database import SCHEMA, connect

if context.is_offline_mode():
    raise SystemExit("Database changes run against a real database only.")

engine = create_engine(
    "postgresql+psycopg://", creator=lambda: connect(os.environ), poolclass=NullPool
)
with engine.begin() as connection:
    connection.execute(text(f"CREATE SCHEMA IF NOT EXISTS {SCHEMA}"))
    context.configure(connection=connection, version_table_schema=SCHEMA)
    with context.begin_transaction():
        context.run_migrations()
