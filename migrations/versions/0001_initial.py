"""Initial schema: users, agent registry, scorecard history, executions, jobs, listing
versions, credit ledger, audit events, dead letters, idempotency keys.

Revision ID: 0001
Revises:
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None

Json = sa.JSON().with_variant(JSONB(), "postgresql")
Stamp = sa.String(40)


def upgrade() -> None:
    op.create_table(
        "users",
        sa.Column("id", sa.String(80), primary_key=True),
        sa.Column("role", sa.String(20), nullable=False),
        sa.Column("key_hash", sa.String(64), nullable=False, unique=True),
        sa.Column("created_at", Stamp, nullable=False),
        sa.CheckConstraint("role in ('viewer','operator','admin')", name="ck_users_role"),
    )
    op.create_table(
        "agents",
        sa.Column("address", sa.String(120), primary_key=True),
        sa.Column("name", sa.String(80), nullable=False, unique=True),
        sa.Column("creator", sa.String(80), nullable=False, server_default=""),
        sa.Column("capability", sa.String(500), nullable=False, server_default=""),
        sa.Column("price", sa.Integer, nullable=False, server_default="0"),
        sa.Column("test_prompt", sa.Text, nullable=False, server_default=""),
        sa.Column("active", sa.Boolean, nullable=False, server_default=sa.true()),
        sa.Column("updated_at", Stamp, nullable=False, server_default=""),
        sa.CheckConstraint("price >= 0", name="ck_agents_price_nonneg"),
    )
    op.create_table(
        "scorecards",
        sa.Column("id", sa.Integer, primary_key=True, autoincrement=True),
        sa.Column("address", sa.String(120), nullable=False),
        sa.Column("total", sa.Float, nullable=False),
        sa.Column("graded", sa.Boolean, nullable=False),
        sa.Column("latest", sa.Boolean, nullable=False, server_default=sa.true()),
        sa.Column("created_at", Stamp, nullable=False),
        sa.Column("correlation_id", sa.String(40), nullable=False, server_default=""),
        sa.Column("data", Json, nullable=False),
    )
    op.create_index("ix_scorecards_address", "scorecards", ["address"])
    op.create_index("ix_scorecards_created_at", "scorecards", ["created_at"])
    op.create_table(
        "executions",
        sa.Column("id", sa.String(40), primary_key=True),
        sa.Column("correlation_id", sa.String(40), nullable=False),
        sa.Column("agent", sa.String(80), nullable=False),
        sa.Column("kind", sa.String(40), nullable=False),
        sa.Column("owner", sa.String(120), nullable=False),
        sa.Column("sender", sa.String(120), nullable=False, server_default=""),
        sa.Column("state", sa.String(24), nullable=False),
        sa.Column("idempotency_key", sa.String(120), nullable=False, server_default=""),
        sa.Column("summary", sa.String(200), nullable=False, server_default=""),
        sa.Column("error", sa.String(500), nullable=False, server_default=""),
        sa.Column("created_at", Stamp, nullable=False),
        sa.Column("updated_at", Stamp, nullable=False),
    )
    op.create_index("ix_executions_correlation_id", "executions", ["correlation_id"])
    op.create_index("ix_executions_owner", "executions", ["owner"])
    op.create_index("ix_executions_state", "executions", ["state"])
    op.create_table(
        "execution_events",
        sa.Column("id", sa.Integer, primary_key=True, autoincrement=True),
        sa.Column("execution_id", sa.String(40), sa.ForeignKey("executions.id", ondelete="CASCADE"), nullable=False),
        sa.Column("at", Stamp, nullable=False),
        sa.Column("kind", sa.String(40), nullable=False),
        sa.Column("data", Json, nullable=False),
    )
    op.create_index("ix_execution_events_execution_id", "execution_events", ["execution_id"])
    op.create_table(
        "jobs",
        sa.Column("id", sa.Integer, primary_key=True, autoincrement=True),
        sa.Column("owner", sa.String(120), nullable=False, server_default=""),
        sa.Column("created_at", Stamp, nullable=False),
        sa.Column("data", Json, nullable=False),
    )
    op.create_index("ix_jobs_owner", "jobs", ["owner"])
    op.create_table(
        "listing_versions",
        sa.Column("id", sa.Integer, primary_key=True, autoincrement=True),
        sa.Column("listing_key", sa.String(160), nullable=False),
        sa.Column("owner", sa.String(120), nullable=False, server_default=""),
        sa.Column("version", sa.Integer, nullable=False),
        sa.Column("created_at", Stamp, nullable=False),
        sa.Column("data", Json, nullable=False),
        sa.UniqueConstraint("listing_key", "version", name="uq_listing_version"),
    )
    op.create_index("ix_listing_versions_listing_key", "listing_versions", ["listing_key"])
    op.create_table(
        "credit_ledger",
        sa.Column("id", sa.Integer, primary_key=True, autoincrement=True),
        sa.Column("execution_id", sa.String(40), nullable=False),
        sa.Column("owner", sa.String(120), nullable=False),
        sa.Column("agent_address", sa.String(120), nullable=False),
        sa.Column("kind", sa.String(12), nullable=False),
        sa.Column("amount", sa.Integer, nullable=False),
        sa.Column("at", Stamp, nullable=False),
        sa.CheckConstraint("kind in ('reserve','commit','release')", name="ck_ledger_kind"),
        sa.CheckConstraint("amount >= 0", name="ck_ledger_amount_nonneg"),
    )
    op.create_index("ix_credit_ledger_execution_id", "credit_ledger", ["execution_id"])
    op.create_index("ix_credit_ledger_owner", "credit_ledger", ["owner"])
    op.create_index("ix_ledger_owner_kind", "credit_ledger", ["owner", "kind"])
    op.create_table(
        "audit_events",
        sa.Column("id", sa.Integer, primary_key=True, autoincrement=True),
        sa.Column("at", Stamp, nullable=False),
        sa.Column("actor", sa.String(120), nullable=False, server_default=""),
        sa.Column("action", sa.String(60), nullable=False),
        sa.Column("target", sa.String(160), nullable=False, server_default=""),
        sa.Column("outcome", sa.String(40), nullable=False, server_default=""),
        sa.Column("correlation_id", sa.String(40), nullable=False, server_default=""),
        sa.Column("data", Json, nullable=False),
    )
    op.create_index("ix_audit_events_at", "audit_events", ["at"])
    op.create_table(
        "dead_letters",
        sa.Column("id", sa.Integer, primary_key=True, autoincrement=True),
        sa.Column("at", Stamp, nullable=False),
        sa.Column("execution_id", sa.String(40), nullable=False, server_default=""),
        sa.Column("correlation_id", sa.String(40), nullable=False, server_default=""),
        sa.Column("agent", sa.String(80), nullable=False, server_default=""),
        sa.Column("reason", sa.String(500), nullable=False, server_default=""),
        sa.Column("summary", sa.String(200), nullable=False, server_default=""),
    )
    op.create_table(
        "idempotency_keys",
        sa.Column("key", sa.String(160), primary_key=True),
        sa.Column("state", sa.String(12), nullable=False),
        sa.Column("reply", sa.Text, nullable=True),
        sa.Column("at", sa.Float, nullable=False),
    )


def downgrade() -> None:
    for table in ("idempotency_keys", "dead_letters", "audit_events", "credit_ledger", "listing_versions",
                  "jobs", "execution_events", "executions", "scorecards", "agents", "users"):
        op.drop_table(table)
