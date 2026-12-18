"""Shared fixtures. Every test gets its own empty data directory and clean metrics."""

from __future__ import annotations

import os

import pytest

from northstar import config, observability, repo as repo_module
from northstar.repo import JsonRepository, SqlRepository

ADDR_A = "agent1q" + "a" * 58
ADDR_B = "agent1q" + "b" * 58
ADDR_C = "agent1q" + "c" * 58
ADDR_D = "agent1q" + "d" * 58


@pytest.fixture(autouse=True)
def isolated(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "DATA_DIR", tmp_path / "data")
    monkeypatch.delenv("NORTHSTAR_DATABASE_URL", raising=False)
    repo_module._repo = None
    observability.metrics.reset()
    yield
    repo_module._repo = None


def _backends() -> list[str]:
    return ["json", "sqlite"] + (["postgres"] if os.environ.get("NORTHSTAR_TEST_DATABASE_URL") else [])


@pytest.fixture(params=_backends())
def repo(request, tmp_path):
    """The same tests run against every storage backend. PostgreSQL runs when
    NORTHSTAR_TEST_DATABASE_URL points at a database that Alembic has migrated."""
    if request.param == "json":
        yield JsonRepository(tmp_path / "json")
    elif request.param == "sqlite":
        yield SqlRepository(f"sqlite:///{tmp_path / 'test.db'}", create=True)
    else:
        from sqlalchemy import text

        r = SqlRepository(os.environ["NORTHSTAR_TEST_DATABASE_URL"])
        tables = "idempotency_keys, dead_letters, audit_events, credit_ledger, listing_versions, jobs, execution_events, executions, scorecards, agents, users"
        with r.engine.begin() as conn:
            conn.execute(text(f"TRUNCATE {tables} RESTART IDENTITY CASCADE"))
        yield r
        r.engine.dispose()
