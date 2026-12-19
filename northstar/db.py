"""SQLAlchemy models. The schema is created by Alembic (migrations/), not by this file."""

from __future__ import annotations

from sqlalchemy import JSON, Boolean, CheckConstraint, Float, ForeignKey, Index, Integer, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

Json = JSON().with_variant(JSONB(), "postgresql")
Stamp = String(40)  # ISO-8601 UTC text, the same form the JSON backend stores


class Base(DeclarativeBase):
    pass


class User(Base):
    __tablename__ = "users"
    id: Mapped[str] = mapped_column(String(80), primary_key=True)
    role: Mapped[str] = mapped_column(String(20))
    key_hash: Mapped[str] = mapped_column(String(64), unique=True)  # SHA-256 of the API key; the key is never stored
    created_at: Mapped[str] = mapped_column(Stamp)
    __table_args__ = (CheckConstraint("role in ('viewer','operator','admin')", name="ck_users_role"),)


class Agent(Base):
    __tablename__ = "agents"
    address: Mapped[str] = mapped_column(String(120), primary_key=True)
    name: Mapped[str] = mapped_column(String(80), unique=True)
    creator: Mapped[str] = mapped_column(String(80), default="")
    capability: Mapped[str] = mapped_column(String(500), default="")
    price: Mapped[int] = mapped_column(Integer, default=0)
    test_prompt: Mapped[str] = mapped_column(Text, default="")
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    updated_at: Mapped[str] = mapped_column(Stamp, default="")
    __table_args__ = (CheckConstraint("price >= 0", name="ck_agents_price_nonneg"),)


class Scorecard(Base):
    __tablename__ = "scorecards"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    address: Mapped[str] = mapped_column(String(120), index=True)
    total: Mapped[float] = mapped_column(Float)
    graded: Mapped[bool] = mapped_column(Boolean)
    latest: Mapped[bool] = mapped_column(Boolean, default=True)  # False for incomplete runs kept only as history
    created_at: Mapped[str] = mapped_column(Stamp, index=True)
    correlation_id: Mapped[str] = mapped_column(String(40), default="")
    data: Mapped[dict] = mapped_column(Json)


class Execution(Base):
    __tablename__ = "executions"
    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    correlation_id: Mapped[str] = mapped_column(String(40), index=True)
    agent: Mapped[str] = mapped_column(String(80))
    kind: Mapped[str] = mapped_column(String(40))
    owner: Mapped[str] = mapped_column(String(120), index=True)
    sender: Mapped[str] = mapped_column(String(120), default="")
    state: Mapped[str] = mapped_column(String(24), index=True)
    idempotency_key: Mapped[str] = mapped_column(String(160), default="")  # agent:sender:message id, or web:owner:key
    summary: Mapped[str] = mapped_column(String(200), default="")
    error: Mapped[str] = mapped_column(String(500), default="")
    input: Mapped[str] = mapped_column(Text, default="")  # what was asked, in full
    result: Mapped[str] = mapped_column(Text, default="")  # the reply, so it can be read again later
    created_at: Mapped[str] = mapped_column(Stamp)
    updated_at: Mapped[str] = mapped_column(Stamp)


class ExecutionEvent(Base):
    __tablename__ = "execution_events"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    execution_id: Mapped[str] = mapped_column(String(40), ForeignKey("executions.id", ondelete="CASCADE"), index=True)
    at: Mapped[str] = mapped_column(Stamp)
    kind: Mapped[str] = mapped_column(String(40))
    data: Mapped[dict] = mapped_column(Json, default=dict)


class Job(Base):
    __tablename__ = "jobs"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    owner: Mapped[str] = mapped_column(String(120), index=True, default="")
    created_at: Mapped[str] = mapped_column(Stamp)
    data: Mapped[dict] = mapped_column(Json)


class ListingVersion(Base):
    __tablename__ = "listing_versions"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    listing_key: Mapped[str] = mapped_column(String(160), index=True)
    owner: Mapped[str] = mapped_column(String(120), default="")
    version: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[str] = mapped_column(Stamp)
    data: Mapped[dict] = mapped_column(Json)
    __table_args__ = (UniqueConstraint("listing_key", "version", name="uq_listing_version"),)


class LedgerEntry(Base):
    """Append-only credit ledger. A hire is `reserve`d, then `commit`ted or `release`d."""

    __tablename__ = "credit_ledger"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    execution_id: Mapped[str] = mapped_column(String(40), index=True)
    owner: Mapped[str] = mapped_column(String(120), index=True)
    agent_address: Mapped[str] = mapped_column(String(120))
    kind: Mapped[str] = mapped_column(String(12))
    amount: Mapped[int] = mapped_column(Integer)
    at: Mapped[str] = mapped_column(Stamp)
    __table_args__ = (
        CheckConstraint("kind in ('reserve','commit','release')", name="ck_ledger_kind"),
        CheckConstraint("amount >= 0", name="ck_ledger_amount_nonneg"),
    )


class AuditEvent(Base):
    __tablename__ = "audit_events"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    at: Mapped[str] = mapped_column(Stamp, index=True)
    actor: Mapped[str] = mapped_column(String(120), default="")
    action: Mapped[str] = mapped_column(String(60))
    target: Mapped[str] = mapped_column(String(160), default="")
    outcome: Mapped[str] = mapped_column(String(40), default="")
    correlation_id: Mapped[str] = mapped_column(String(40), default="")
    data: Mapped[dict] = mapped_column(Json, default=dict)


class DeadLetter(Base):
    __tablename__ = "dead_letters"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    at: Mapped[str] = mapped_column(Stamp)
    execution_id: Mapped[str] = mapped_column(String(40), default="")
    correlation_id: Mapped[str] = mapped_column(String(40), default="")
    agent: Mapped[str] = mapped_column(String(80), default="")
    reason: Mapped[str] = mapped_column(String(500), default="")
    summary: Mapped[str] = mapped_column(String(200), default="")


class IdempotencyKey(Base):
    __tablename__ = "idempotency_keys"
    key: Mapped[str] = mapped_column(String(160), primary_key=True)
    state: Mapped[str] = mapped_column(String(12))
    reply: Mapped[str | None] = mapped_column(Text, nullable=True)
    at: Mapped[float] = mapped_column(Float)


Index("ix_ledger_owner_kind", LedgerEntry.owner, LedgerEntry.kind)
