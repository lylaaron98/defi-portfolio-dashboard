import os

import psycopg
import pytest
from alembic import command
from alembic.config import Config

from trade_engine.database import connect, connection_string
from trade_engine.settings import SettingsError

TABLES = [*"download instrument news_item pool pool_minute price run".split()]
TABLES += ["run_day", "run_note", "run_settlement", "run_trade"]


def _engine_tables() -> list[str]:
    with connect(os.environ) as connection:
        rows = connection.execute(
            "SELECT table_name FROM information_schema.tables"
            " WHERE table_schema = 'engine' AND table_name <> 'alembic_version' ORDER BY 1"
        ).fetchall()
    return [name for (name,) in rows]


@pytest.mark.usefixtures("empty_database")
def test_changes_run_forwards_backwards_and_forwards_again(alembic_config: Config) -> None:
    command.upgrade(alembic_config, "head")
    assert _engine_tables() == TABLES
    command.downgrade(alembic_config, "base")
    assert _engine_tables() == []
    command.upgrade(alembic_config, "head")
    assert _engine_tables() == TABLES


@pytest.mark.usefixtures("empty_database")
def test_the_web_apps_tables_are_left_alone(alembic_config: Config) -> None:
    with connect(os.environ) as connection:
        connection.execute('CREATE TABLE public."Wallet" (address text)')
        connection.execute("""INSERT INTO public."Wallet" VALUES ('SYNTHETIC')""")
    command.upgrade(alembic_config, "head")
    command.downgrade(alembic_config, "base")
    with connect(os.environ) as connection:
        rows = connection.execute('SELECT address FROM public."Wallet"').fetchall()
        connection.execute('DROP TABLE public."Wallet"')
    assert rows == [("SYNTHETIC",)]


def test_a_missing_password_is_named_without_showing_the_rest() -> None:
    with pytest.raises(SettingsError, match="POSTGRES_PASSWORD") as caught:
        connection_string({"POSTGRES_USER": "someone", "POSTGRES_DB": "trade"})
    assert "someone" not in str(caught.value)


def test_a_password_with_symbols_reaches_the_database_whole() -> None:
    text = connection_string(
        {"POSTGRES_USER": "a", "POSTGRES_PASSWORD": "p @'\\/:%", "POSTGRES_DB": "b"}
    )
    assert psycopg.conninfo.conninfo_to_dict(text)["password"] == "p @'\\/:%"  # noqa: S105


def test_filled_before_the_decision_is_refused(database: psycopg.Connection) -> None:
    database.execute("INSERT INTO engine.instrument (name) VALUES ('share:US:SPY')")
    database.execute(
        "INSERT INTO engine.run (rule, rule_version, simulator, simulator_version, source,"
        " price_kind, gap, covers_from, covers_to, settings, instrument_id, part, final_from,"
        " final_to, fingerprint, trades, won, lost, gains, losses, fees, gap_cost, largest_fall,"
        " worst_day, worst_day_change) SELECT 'test', '1', 'none', '1', 'sample', 'trade', 'wide',"
        " '2028-01-03Z', '2028-01-04Z', '{}', id, 'practice', '2028-01-04', '2028-01-04', 'x',"
        " 0, 0, 0, 0, 0, 0, 0, 0, '2028-01-03', 0 FROM engine.instrument"
    )
    with pytest.raises(psycopg.errors.CheckViolation, match="filled_only_after_the_decision"):
        database.execute(
            "INSERT INTO engine.run_trade (run_id, instrument_id, side, quantity, decided_at,"
            " filled_at, last_trade, price, gap_cost, fee) SELECT run.id, instrument.id, 'buy', 1,"
            " '2028-01-03 15:01Z', '2028-01-03 15:00Z', 10, 10, 0, 0"
            " FROM engine.run, engine.instrument"
        )


def test_a_finished_download_needs_its_finish_time(database: psycopg.Connection) -> None:
    database.execute("INSERT INTO engine.instrument (name) VALUES ('share:US:SPY')")
    with pytest.raises(psycopg.errors.CheckViolation, match="finished_when_not_running"):
        database.execute(
            "INSERT INTO engine.download (source, instrument_id, seconds, covers_from, covers_to,"
            " status) SELECT 'sample', id, 60, '2028-01-03Z', '2028-01-04Z', 'done'"
            " FROM engine.instrument"
        )
