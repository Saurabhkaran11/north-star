"""The Alembic migration builds the schema the models expect, and JSON data moves across."""

from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path

import pytest
from sqlalchemy import create_engine, inspect

from northstar import db
from northstar.repo import JsonRepository, RegistryEntry, SqlRepository

from .conftest import ADDR_A, ADDR_B

ROOT = Path(__file__).resolve().parent.parent


def alembic(url: str, *args: str) -> subprocess.CompletedProcess:
    return subprocess.run([sys.executable, "-m", "alembic", *args], cwd=ROOT, env={**os.environ, "NORTHSTAR_DATABASE_URL": url}, capture_output=True, text=True)


def urls(tmp_path) -> list[str]:
    found = [f"sqlite:///{tmp_path / 'migrated.db'}"]
    if os.environ.get("NORTHSTAR_MIGRATION_DATABASE_URL"):  # an empty PostgreSQL database
        found.append(os.environ["NORTHSTAR_MIGRATION_DATABASE_URL"])
    return found


def test_upgrade_matches_models_and_downgrade_is_clean(tmp_path):
    for url in urls(tmp_path):
        up = alembic(url, "upgrade", "head")
        assert up.returncode == 0, up.stderr
        engine = create_engine(url)
        tables = set(inspect(engine).get_table_names()) - {"alembic_version"}
        assert tables == set(db.Base.metadata.tables), url
        for table in db.Base.metadata.sorted_tables:  # every model column exists
            columns = {c["name"] for c in inspect(engine).get_columns(table.name)}
            assert columns == {c.name for c in table.columns}, f"{url} {table.name}"
        check = alembic(url, "check")  # models and migration do not drift apart
        assert check.returncode == 0, check.stdout + check.stderr
        engine.dispose()
        down = alembic(url, "downgrade", "base")
        assert down.returncode == 0, down.stderr
        engine = create_engine(url)
        assert set(inspect(engine).get_table_names()) - {"alembic_version"} == set()
        engine.dispose()


def test_migration_refuses_to_run_without_a_url():
    result = subprocess.run([sys.executable, "-m", "alembic", "upgrade", "head"], cwd=ROOT, capture_output=True, text=True,
                            env={k: v for k, v in os.environ.items() if k != "NORTHSTAR_DATABASE_URL"})
    assert result.returncode != 0 and "NORTHSTAR_DATABASE_URL" in result.stderr


def test_json_data_moves_to_the_database_once(tmp_path):
    sys.path.insert(0, str(ROOT / "scripts"))
    from migrate_json_to_db import migrate

    source = JsonRepository(tmp_path / "json")
    source.upsert_agent(RegistryEntry(name="Namer", address=ADDR_A, creator="Lena", capability="names shops", price=10))
    source.save_scorecard({"address": ADDR_A, "total": 60, "graded": True, "created_at": "2026-12-18T10:00:00+00:00"})
    source.save_scorecard({"address": ADDR_A, "total": 90, "graded": True, "created_at": "2026-12-18T11:00:00+00:00"})
    source.save_scorecard({"address": ADDR_B, "total": 20, "graded": False, "created_at": "2026-12-18T12:00:00+00:00"}, latest=False)
    source.save_job({"owner": "alice", "need": "launch", "created_at": "t"})

    url = f"sqlite:///{tmp_path / 'target.db'}"
    assert alembic(url, "upgrade", "head").returncode == 0
    target = SqlRepository(url)

    assert migrate(source, target, dry_run=True) == {"agents": 1, "scorecards": 3, "jobs": 1, "skipped": 0}
    assert target.load_jobs() == []  # a dry run writes nothing
    assert migrate(source, target) == {"agents": 1, "scorecards": 3, "jobs": 1, "skipped": 0}
    assert migrate(source, target) == {"agents": 0, "scorecards": 0, "jobs": 0, "skipped": 5}  # safe to repeat

    assert target.latest_scorecards()[ADDR_A]["total"] == 90
    assert ADDR_B not in target.latest_scorecards()  # the incomplete run stays history only
    assert len(target.scorecard_history(ADDR_A)) == 2 and len(target.scorecard_history(ADDR_B)) == 1
    assert target.load_registry()[0].name == "Namer" and target.load_jobs()[0]["need"] == "launch"
    assert (tmp_path / "json" / "scorecards.json").exists()  # the source files are untouched


def test_migrating_files_written_before_history_existed(tmp_path):
    sys.path.insert(0, str(ROOT / "scripts"))
    from migrate_json_to_db import migrate

    data = tmp_path / "old"
    data.mkdir()
    (data / "scorecards.json").write_text('{"%s": {"address": "%s", "total": 75, "graded": true, "created_at": "2026-12-01T00:00:00+00:00"}}' % (ADDR_A, ADDR_A))
    target = SqlRepository(f"sqlite:///{tmp_path / 't.db'}", create=True)
    assert migrate(JsonRepository(data), target)["scorecards"] == 1
    assert target.latest_scorecards()[ADDR_A]["total"] == 75
