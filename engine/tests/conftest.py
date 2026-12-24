"""A real, empty database for the tests that need one.

Each test run makes its own database and removes it afterwards, so stored prices are never
touched. Only the local database is ever used. If its server isn't running, these tests fail and
don't get skipped.
"""

import os
import secrets
from collections.abc import Iterator
from pathlib import Path

import psycopg
import pytest
from alembic import command
from alembic.config import Config
from psycopg import sql

from trade_engine.database import HOSTED_URL, connect
from trade_engine.originals import DATA_DIR

# Tests create and delete databases, so they can't be allowed to find the hosted one.
os.environ.pop(HOSTED_URL, None)


@pytest.fixture(autouse=True)
def data_folder(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """An empty folder for originals, so that no test can reach the real ones."""
    monkeypatch.setenv(DATA_DIR, str(tmp_path / "data"))
    return tmp_path / "data"


ENGINE_FOLDER = Path(__file__).resolve().parents[1]


@pytest.fixture(scope="session")
def alembic_config() -> Config:
    return Config(ENGINE_FOLDER / "alembic.ini")


@pytest.fixture(scope="session")
def empty_database() -> Iterator[str]:
    """Creates a database, and points the settings at it for the whole test run."""
    try:
        admin = connect(os.environ)
    except (psycopg.OperationalError, ValueError) as error:
        pytest.fail(f"These tests need the local database. Run `make up` first. {error}")
    admin.autocommit = True
    name = f"engine_test_{secrets.token_hex(6)}"
    admin.execute(sql.SQL("CREATE DATABASE {}").format(sql.Identifier(name)))
    try:
        with pytest.MonkeyPatch.context() as patch:
            patch.setenv("POSTGRES_DB", name)
            yield name
    finally:
        admin.execute(sql.SQL("DROP DATABASE {} WITH (FORCE)").format(sql.Identifier(name)))
        admin.close()


@pytest.fixture
def database(empty_database: str, alembic_config: Config) -> Iterator[psycopg.Connection]:
    """A connection whose changes are undone after each test."""
    command.upgrade(alembic_config, "head")
    with connect(os.environ) as connection:
        assert connection.info.dbname == empty_database
        with connection.transaction(force_rollback=True):
            yield connection
