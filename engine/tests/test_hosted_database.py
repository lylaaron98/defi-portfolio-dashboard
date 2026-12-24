"""The hosted connection. Every address here is SYNTHETIC, and no test leaves this computer."""

import os
import subprocess
import sys
from pathlib import Path

import psycopg
import pytest
from alembic import command
from alembic.config import Config
from psycopg.conninfo import conninfo_to_dict

from trade_engine.database import HOSTED_URL, connect, connection_string, uses_hosted
from trade_engine.settings import SettingsError

ADDRESS = "postgresql://someone:SYNTHETIC-pw@ep-made-up.example.invalid/trade"


def _hosted(url: str) -> dict[str, object]:
    return dict(conninfo_to_dict(connection_string({HOSTED_URL: url})))


def test_the_hosted_address_is_used_when_there_is_one() -> None:
    parts = _hosted(f"{ADDRESS}?sslmode=require&channel_binding=require")
    assert parts["host"] == "ep-made-up.example.invalid"
    assert parts["password"] == "SYNTHETIC-pw"  # noqa: S105
    assert parts["channel_binding"] == "require"
    assert parts["options"] == "-c timezone=UTC"


def test_an_empty_address_means_the_local_database() -> None:
    env = {"POSTGRES_USER": "a", "POSTGRES_PASSWORD": "b", "POSTGRES_DB": "c", HOSTED_URL: ""}
    assert not uses_hosted(env)
    assert conninfo_to_dict(connection_string(env))["host"] == "127.0.0.1"


@pytest.mark.parametrize("asked", ["", "?sslmode=disable", "?sslmode=prefer", "?sslmode=require"])
def test_the_address_cannot_weaken_the_encryption(asked: str) -> None:
    parts = _hosted(ADDRESS + asked)
    assert parts["sslmode"] == "verify-full"
    assert parts["gssencmode"] == "disable"
    assert Path(str(parts["sslrootcert"])).is_file()


def test_a_server_without_encryption_is_refused(empty_database: str) -> None:
    """The local database has no encryption, so it stands in for a server that offers none."""
    with connect(os.environ) as local:
        info = local.info
        assert not info.pgconn.ssl_in_use
        url = (
            f"postgresql://{info.user}@{info.host}:{info.port}/{empty_database}"
            f"?password={os.environ['POSTGRES_PASSWORD']}&sslmode=disable"
        )
    with pytest.raises(psycopg.OperationalError, match="does not support SSL"):
        connect({HOSTED_URL: url})


@pytest.mark.parametrize(
    "url",
    [
        "SYNTHETIC-pw",
        f"psql '{ADDRESS}'",
        "postgresql://someone:SYNTHETIC-pw@/trade",
        "postgresql://someone@ep-made-up.example.invalid/trade?SYNTHETIC-pw=1",
    ],
)
def test_a_bad_address_is_refused_without_repeating_it(url: str) -> None:
    with pytest.raises(SettingsError, match=HOSTED_URL) as caught:
        connection_string({HOSTED_URL: url})
    assert "SYNTHETIC-pw" not in str(caught.value)


def test_a_pooled_address_is_refused_with_the_way_to_fix_it() -> None:
    with pytest.raises(SettingsError, match="turn off Connection pooling") as caught:
        connection_string({HOSTED_URL: ADDRESS.replace("made-up", "made-up-pooler")})
    assert "SYNTHETIC-pw" not in str(caught.value)


def test_updating_tables_stops_with_a_short_message_on_a_bad_address(
    alembic_config: Config, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv(HOSTED_URL, "SYNTHETIC-pw")
    with pytest.raises(SystemExit, match="isn't a full connection string"):
        command.upgrade(alembic_config, "head")


def test_tests_cannot_find_the_hosted_database() -> None:
    result = subprocess.run(
        [sys.executable, "-c", "import os, conftest; print(os.environ.get('HOSTED_DATABASE_URL'))"],
        cwd=Path(__file__).parent,
        env={**os.environ, HOSTED_URL: ADDRESS},
        capture_output=True,
        text=True,
        check=True,
    )
    assert result.stdout.strip() == "None"
