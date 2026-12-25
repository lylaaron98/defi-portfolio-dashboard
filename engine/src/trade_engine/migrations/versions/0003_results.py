"""Results that can be compared, with everything needed to work each total out again."""

from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Nothing saved a result before this, so there are no rows to fill in.
    op.execute("""
    ALTER TABLE engine.run
        ADD first_run_id bigint REFERENCES engine.run ON DELETE CASCADE,
        ADD instrument_id bigint NOT NULL REFERENCES engine.instrument,
        ADD part text NOT NULL CHECK (part IN ('practice', 'final')),
        ADD final_from date NOT NULL,
        ADD final_to date NOT NULL CHECK (final_to >= final_from),
        ADD last_price engine.amount,
        ADD fingerprint text NOT NULL,
        ADD profit numeric,
        ADD trades integer NOT NULL CHECK (trades >= 0),
        ADD won integer NOT NULL CHECK (won >= 0),
        ADD lost integer NOT NULL CHECK (lost >= 0),
        ADD gains engine.amount NOT NULL,
        ADD losses engine.amount NOT NULL,
        ADD fees engine.amount NOT NULL,
        ADD gap_cost engine.amount NOT NULL,
        ADD largest_fall engine.amount NOT NULL,
        ADD worst_day date NOT NULL,
        ADD worst_day_change numeric NOT NULL,
        ADD CONSTRAINT each_trade_won_or_lost_once CHECK (won + lost <= trades);
    CREATE INDEX ON engine.run (instrument_id, source);
    COMMENT ON COLUMN engine.run.first_run_id IS
        'The same test with the narrow gap, on the run with the wide one';
    COMMENT ON COLUMN engine.run.instrument_id IS 'What the rule watched';
    COMMENT ON COLUMN engine.run.final_from IS
        'The first date kept for the final check, when this ran';
    COMMENT ON COLUMN engine.run.last_price IS
        'What is still held counts at this. Empty if nothing is, or its price is not known';
    COMMENT ON COLUMN engine.run.profit IS 'Empty if it is not known';
    COMMENT ON COLUMN engine.run.trades IS 'Finished ones: bought, then sold or expired';

    ALTER TABLE engine.run_trade ADD last_trade engine.amount NOT NULL;
    COMMENT ON COLUMN engine.run_trade.last_trade IS
        'The stored price it was worked out from, for the minute that began at filled_at';

    CREATE TABLE engine.run_settlement (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        run_id bigint NOT NULL REFERENCES engine.run ON DELETE CASCADE,
        instrument_id bigint NOT NULL REFERENCES engine.instrument,
        quantity engine.amount NOT NULL CHECK (quantity > 0),
        settled_at timestamptz NOT NULL,
        share_price engine.amount NOT NULL,
        price engine.amount NOT NULL
    );
    CREATE INDEX ON engine.run_settlement (run_id);
    COMMENT ON TABLE engine.run_settlement IS 'Options that were held until they expired';

    CREATE TABLE engine.run_day (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        run_id bigint NOT NULL REFERENCES engine.run ON DELETE CASCADE,
        day date NOT NULL,
        worth numeric NOT NULL,
        fall engine.amount NOT NULL,
        stopped boolean NOT NULL,
        UNIQUE (run_id, day)
    );
    COMMENT ON COLUMN engine.run_day.worth IS 'The whole account when the session ended';
    COMMENT ON COLUMN engine.run_day.fall IS
        'The furthest below its highest point so far, at the end of any minute that day';
    COMMENT ON COLUMN engine.run_day.stopped IS 'Whether the daily loss limit was reached';

    CREATE TABLE engine.run_note (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        run_id bigint NOT NULL REFERENCES engine.run ON DELETE CASCADE,
        instrument_id bigint NOT NULL REFERENCES engine.instrument,
        kind text NOT NULL CHECK (kind IN ('missed', 'refused', 'left out', 'check')),
        noted_at timestamptz NOT NULL,
        side text CHECK (side IN ('buy', 'sell')),
        quantity engine.amount CHECK (quantity > 0),
        reason text NOT NULL CHECK (reason <> ''),
        CONSTRAINT a_missed_order_says_what_it_was
            CHECK (num_nonnulls(side, quantity) = CASE kind WHEN 'missed' THEN 2 ELSE 0 END)
    );
    CREATE INDEX ON engine.run_note (run_id);
    COMMENT ON TABLE engine.run_note IS
        'Trades that did not happen, days left out, and anything that makes a result less certain';
    """)


def downgrade() -> None:
    op.execute("""
    DROP TABLE engine.run_note, engine.run_day, engine.run_settlement;
    ALTER TABLE engine.run_trade DROP last_trade;
    ALTER TABLE engine.run
        DROP CONSTRAINT each_trade_won_or_lost_once,
        DROP first_run_id, DROP instrument_id, DROP part, DROP final_from, DROP final_to,
        DROP last_price, DROP fingerprint, DROP profit, DROP trades, DROP won, DROP lost,
        DROP gains, DROP losses, DROP fees, DROP gap_cost, DROP largest_fall, DROP worst_day,
        DROP worst_day_change;
    """)
