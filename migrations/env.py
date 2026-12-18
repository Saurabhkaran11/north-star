"""Alembic environment. The database URL comes from NORTHSTAR_DATABASE_URL only."""

from __future__ import annotations

import os
from logging.config import fileConfig

from alembic import context
from sqlalchemy import create_engine, pool

from northstar.db import Base

if context.config.config_file_name:
    fileConfig(context.config.config_file_name)

target_metadata = Base.metadata


def _url() -> str:
    url = os.environ.get("NORTHSTAR_DATABASE_URL")
    if not url:
        raise RuntimeError("Set NORTHSTAR_DATABASE_URL, e.g. postgresql+psycopg://user@host/northstar")
    return url


def run_offline() -> None:
    context.configure(url=_url(), target_metadata=target_metadata, literal_binds=True)
    with context.begin_transaction():
        context.run_migrations()


def run_online() -> None:
    engine = create_engine(_url(), poolclass=pool.NullPool)
    with engine.connect() as connection:
        context.configure(connection=connection, target_metadata=target_metadata, compare_type=True)
        with context.begin_transaction():
            context.run_migrations()


run_offline() if context.is_offline_mode() else run_online()
