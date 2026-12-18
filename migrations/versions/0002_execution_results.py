"""Executions keep the request and its result, so a page can be reloaded or reopened.

Revision ID: 0002
Revises: 0001
"""
import sqlalchemy as sa
from alembic import op

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("executions", sa.Column("input", sa.Text, nullable=False, server_default=""))
    op.add_column("executions", sa.Column("result", sa.Text, nullable=False, server_default=""))


def downgrade() -> None:
    op.drop_column("executions", "result")
    op.drop_column("executions", "input")
