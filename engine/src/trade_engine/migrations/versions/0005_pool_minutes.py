"""What each simple pool held after its trades, so that a position in it can be worked out."""

from alembic import op

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
    CREATE TABLE engine.pool_minute (
        instrument_id bigint NOT NULL REFERENCES engine.instrument,
        source engine.source_name NOT NULL,
        starts_at timestamptz NOT NULL,
        base_held engine.amount NOT NULL CHECK (base_held > 0),
        quote_held engine.amount NOT NULL CHECK (quote_held > 0),
        growth engine.amount NOT NULL CHECK (growth >= 1),
        PRIMARY KEY (instrument_id, source, starts_at)
    );
    COMMENT ON COLUMN engine.pool_minute.starts_at IS 'A minute with no trades has no row';
    COMMENT ON COLUMN engine.pool_minute.base_held IS 'In the pool after the last trade';
    COMMENT ON COLUMN engine.pool_minute.growth IS
        'What the minute''s fees multiplied each provider''s part of the pool by';
    """)


def downgrade() -> None:
    op.execute("DROP TABLE engine.pool_minute")
