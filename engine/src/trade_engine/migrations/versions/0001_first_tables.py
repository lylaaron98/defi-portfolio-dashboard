"""Instruments, prices, download history and simulation results."""

from alembic import op

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
    -- PostgreSQL sorts NaN above infinity, so this refuses both.
    CREATE DOMAIN engine.amount AS numeric CHECK (VALUE >= 0 AND VALUE < 'Infinity');
    CREATE DOMAIN engine.source_name AS text CHECK (VALUE ~ '^[a-z][a-z0-9_-]*$');

    CREATE TABLE engine.instrument (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        name text NOT NULL UNIQUE CHECK (name <> '')
    );
    COMMENT ON COLUMN engine.instrument.name IS 'The id from trade_engine.instruments';

    CREATE TABLE engine.price (
        instrument_id bigint NOT NULL REFERENCES engine.instrument,
        seconds integer NOT NULL CHECK (seconds > 0),
        starts_at timestamptz NOT NULL,
        source engine.source_name NOT NULL,
        kind text NOT NULL CHECK (kind IN ('trade', 'quote', 'indicative', 'calculated')),
        known_at timestamptz NOT NULL,
        open engine.amount,
        high engine.amount,
        low engine.amount,
        close engine.amount,
        volume engine.amount,
        average engine.amount,
        trades bigint CHECK (trades >= 0),
        bid engine.amount,
        ask engine.amount,
        bid_size engine.amount,
        ask_size engine.amount,
        PRIMARY KEY (instrument_id, seconds, starts_at, source, kind),
        CONSTRAINT known_only_after_it_ends
            CHECK (known_at >= starts_at + seconds * interval '1 second'),
        CONSTRAINT open_high_low_close_together
            CHECK (num_nulls(open, high, low, close) IN (0, 4)),
        CONSTRAINT high_and_low_hold_the_rest
            CHECK (high >= greatest(open, low, close) AND low <= least(open, close)),
        CONSTRAINT has_a_price CHECK (num_nonnulls(open, bid, ask) > 0),
        CONSTRAINT a_trade_has_trade_prices CHECK (kind <> 'trade' OR open IS NOT NULL)
    );
    COMMENT ON COLUMN engine.price.seconds IS 'How long the bar covers, 60 for a minute';
    COMMENT ON COLUMN engine.price.known_at IS 'The first moment a trading rule may see it';

    CREATE TABLE engine.download (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        source engine.source_name NOT NULL,
        instrument_id bigint NOT NULL REFERENCES engine.instrument,
        seconds integer NOT NULL CHECK (seconds > 0),
        covers_from timestamptz NOT NULL,
        covers_to timestamptz NOT NULL CHECK (covers_to > covers_from),
        status text NOT NULL CHECK (status IN ('running', 'done', 'failed')),
        started_at timestamptz NOT NULL DEFAULT now(),
        finished_at timestamptz CHECK (finished_at >= started_at),
        prices_received bigint CHECK (prices_received >= 0),
        problem text,
        CONSTRAINT finished_when_not_running CHECK ((status = 'running') = (finished_at IS NULL))
    );
    CREATE INDEX ON engine.download (source, instrument_id, covers_from);

    CREATE TABLE engine.run (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        rule text NOT NULL,
        rule_version text NOT NULL,
        simulator text NOT NULL,
        simulator_version text NOT NULL,
        source engine.source_name NOT NULL,
        price_kind text NOT NULL
            CHECK (price_kind IN ('trade', 'quote', 'indicative', 'calculated')),
        gap text NOT NULL,
        covers_from timestamptz NOT NULL,
        covers_to timestamptz NOT NULL CHECK (covers_to > covers_from),
        settings jsonb NOT NULL,
        started_at timestamptz NOT NULL DEFAULT now(),
        finished_at timestamptz CHECK (finished_at >= started_at)
    );
    COMMENT ON COLUMN engine.run.gap IS 'The assumed bid and ask gap, such as narrow or wide';

    CREATE TABLE engine.run_trade (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        run_id bigint NOT NULL REFERENCES engine.run ON DELETE CASCADE,
        instrument_id bigint NOT NULL REFERENCES engine.instrument,
        side text NOT NULL CHECK (side IN ('buy', 'sell')),
        quantity engine.amount NOT NULL CHECK (quantity > 0),
        decided_at timestamptz NOT NULL,
        filled_at timestamptz NOT NULL,
        price engine.amount NOT NULL,
        gap_cost engine.amount NOT NULL,
        fee engine.amount NOT NULL,
        CONSTRAINT filled_only_after_the_decision CHECK (filled_at >= decided_at)
    );
    CREATE INDEX ON engine.run_trade (run_id);
    """)


def downgrade() -> None:
    op.execute("""
    DROP TABLE engine.run_trade, engine.run, engine.download, engine.price, engine.instrument;
    DROP DOMAIN engine.source_name, engine.amount;
    """)
