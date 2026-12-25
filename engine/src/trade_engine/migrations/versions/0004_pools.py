"""What each liquidity pool holds and charges, beside its prices."""

from alembic import op

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
    CREATE TABLE engine.pool (
        instrument_id bigint NOT NULL REFERENCES engine.instrument,
        source engine.source_name NOT NULL,
        base text NOT NULL,
        base_name text NOT NULL CHECK (base_name <> ''),
        quote text NOT NULL,
        quote_name text NOT NULL CHECK (quote_name <> ''),
        exchange text NOT NULL CHECK (exchange <> ''),
        type text NOT NULL CHECK (type <> ''),
        fee engine.amount NOT NULL CHECK (fee < 1),
        PRIMARY KEY (instrument_id, source),
        CONSTRAINT two_different_tokens CHECK (base <> quote)
    );
    COMMENT ON COLUMN engine.pool.base IS
        'The token id from trade_engine.instruments. Prices say what one of these is worth';
    COMMENT ON COLUMN engine.pool.type IS 'How the pool sets its price';
    COMMENT ON COLUMN engine.pool.fee IS 'What a trader pays, as a share: 0.003 is 0.3%';
    """)


def downgrade() -> None:
    op.execute("DROP TABLE engine.pool")
