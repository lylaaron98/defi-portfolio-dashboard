"""Official news, with when it came out and when the engine saw it."""

from alembic import op

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
    CREATE TABLE engine.news_item (
        source engine.source_name NOT NULL,
        id text NOT NULL CHECK (id <> ''),
        feed text NOT NULL CHECK (feed <> ''),
        kind text NOT NULL
            CHECK (kind IN ('rates', 'speeches', 'inflation', 'jobs', 'filings')),
        title text NOT NULL CHECK (title <> ''),
        summary text NOT NULL,
        link text NOT NULL CHECK (link LIKE 'https://%'),
        published_at timestamptz NOT NULL,
        seen_at timestamptz NOT NULL,
        checked_before timestamptz CHECK (checked_before <= seen_at),
        alert text CHECK (alert IN ('waiting', 'sent')),
        PRIMARY KEY (source, id),
        CONSTRAINT seen_only_after_it_came_out CHECK (seen_at >= published_at)
    );
    CREATE INDEX ON engine.news_item (published_at DESC);
    CREATE INDEX ON engine.news_item (seen_at) WHERE alert = 'waiting';
    COMMENT ON COLUMN engine.news_item.seen_at IS 'The first moment a trading rule may use it';
    COMMENT ON COLUMN engine.news_item.checked_before IS
        'The check before, which did not have it. Empty if there was none since starting';
    """)


def downgrade() -> None:
    op.execute("DROP TABLE engine.news_item")
