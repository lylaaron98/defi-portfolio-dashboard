"""Which option expiries are finished, so a later download can pass over them."""

from alembic import op

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
    ALTER TABLE engine.download
        ADD COLUMN all_strikes integer CHECK (all_strikes > 0),
        ADD COLUMN all_sessions integer CHECK (all_sessions > 0),
        ADD CONSTRAINT all_finished_together CHECK (
            num_nulls(all_strikes, all_sessions) = 2
            OR (num_nulls(all_strikes, all_sessions) = 0 AND status = 'done')
        );
    COMMENT ON COLUMN engine.download.all_strikes IS
        'Set on one contract once every contract with its expiry is finished: the strikes each day';
    COMMENT ON COLUMN engine.download.all_sessions IS
        'Set with all_strikes: the trading days before the expiry';
    """)


def downgrade() -> None:
    op.execute("ALTER TABLE engine.download DROP COLUMN all_strikes, DROP COLUMN all_sessions")
