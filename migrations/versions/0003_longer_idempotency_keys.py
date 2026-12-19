"""Room for a whole idempotency key on an execution. It is agent:sender:message id, up to 127
characters with our agent names; 120 made PostgreSQL refuse every chat request to two agents.

Revision ID: 0003
Revises: 0002
"""
import sqlalchemy as sa
from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("executions") as table:
        table.alter_column("idempotency_key", type_=sa.String(160), existing_type=sa.String(120), existing_nullable=False, existing_server_default="")


def downgrade() -> None:
    # PostgreSQL refuses this while a longer key is stored, rather than cutting it.
    with op.batch_alter_table("executions") as table:
        table.alter_column("idempotency_key", type_=sa.String(120), existing_type=sa.String(160), existing_nullable=False, existing_server_default="")
