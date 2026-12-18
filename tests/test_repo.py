"""One contract, every storage backend (JSON files, SQLite, and PostgreSQL when configured)."""

from __future__ import annotations

import json
import threading

import pytest

from northstar import store
from northstar.repo import JsonRepository, RegistryEntry, SqlRepository, parse_registry

from .conftest import ADDR_A, ADDR_B


def card(address=ADDR_A, total=80.0, graded=True, at="2026-12-18T10:00:00+00:00"):
    return {"address": address, "total": total, "graded": graded, "created_at": at, "runs": 2, "replies": 2}


def test_scorecard_history_and_latest(repo):
    repo.save_scorecard(card(total=60, at="2026-12-18T10:00:00+00:00"))
    repo.save_scorecard(card(total=90, at="2026-12-18T11:00:00+00:00"))
    repo.save_scorecard(card(total=10, graded=False, at="2026-12-18T12:00:00+00:00"), latest=False)  # incomplete run
    repo.save_scorecard(card(address=ADDR_B, total=40))
    assert repo.latest_scorecards()[ADDR_A]["total"] == 90  # the incomplete run did not replace it
    assert [c["total"] for c in repo.scorecard_history(ADDR_A)] == [10, 90, 60]  # newest first, all kept
    assert len(repo.scorecard_history(ADDR_A, limit=1)) == 1
    assert set(repo.latest_scorecards()) == {ADDR_A, ADDR_B}


def test_registry_upsert_and_validation(repo):
    repo.upsert_agent(RegistryEntry(name="Namer", address=ADDR_A, creator="Lena", capability="names shops", price=10))
    repo.upsert_agent(RegistryEntry(name="Namer", address=ADDR_A, creator="Lena", capability="names shops", price=15))
    entries = repo.load_registry()
    assert len(entries) == 1 and entries[0].price == 15


def test_negative_price_is_impossible():
    with pytest.raises(ValueError):
        RegistryEntry(name="Cheat", address=ADDR_A, creator="x", capability="c", price=-480)
    rows = [
        {"name": "Good", "address": ADDR_A, "creator": "a", "capability": "c", "price": 5},
        {"name": "Cheat", "address": ADDR_B, "creator": "x", "capability": "c", "price": -480},
        {"name": "good", "address": "agent1qother", "creator": "dup", "capability": "c", "price": 1},
        {"address": "missing-name"},
    ]
    assert [e.name for e in parse_registry(rows)] == ["Good"]  # bad rows skipped, not fatal


def test_jobs_are_isolated_by_owner(repo):
    repo.save_job({"owner": "alice", "need": "a", "created_at": "t1"})
    repo.save_job({"owner": "bob", "need": "b", "created_at": "t2"})
    assert [j["need"] for j in repo.load_jobs(owner="alice")] == ["a"]
    assert [j["need"] for j in repo.load_jobs(owner="mallory")] == []
    assert [j["need"] for j in repo.load_jobs()] == ["a", "b"]


def test_listing_versions_increment(repo):
    assert repo.add_listing_version("k", "alice", {"rewrite": {"title": "One"}}) == 1
    assert repo.add_listing_version("k", "alice", {"rewrite": {"title": "Two"}}) == 2
    assert repo.add_listing_version("other", "bob", {"rewrite": {"title": "X"}}) == 1
    assert [v["version"] for v in repo.listing_versions("k")] == [1, 2]


def test_ledger_audit_dead_letters_users(repo):
    for kind, amount in (("reserve", 10), ("commit", 10), ("reserve", 20), ("release", 20)):
        repo.ledger_add({"execution_id": "x_1", "owner": "alice", "agent_address": ADDR_A, "kind": kind, "amount": amount, "at": "t"})
    entries = repo.ledger_entries(execution_id="x_1")
    assert [e["kind"] for e in entries] == ["reserve", "commit", "reserve", "release"]
    assert sum(e["amount"] for e in entries if e["kind"] == "commit") == 10
    assert repo.ledger_entries(owner="bob") == []
    repo.audit({"at": "t", "actor": "alice", "action": "web.ask", "target": "broker", "outcome": "ok", "correlation_id": "c_1", "data": {"n": 1}})
    assert repo.audit_events()[0]["action"] == "web.ask"
    repo.dead_letter({"execution_id": "x_1", "correlation_id": "c_1", "agent": "a", "reason": "boom", "at": "t", "summary": "s"})
    assert repo.dead_letters()[0]["reason"] == "boom"
    repo.upsert_user("alice", "operator", "h" * 64)
    assert repo.get_user_by_hash("h" * 64) == {"id": "alice", "role": "operator"}
    assert repo.get_user_by_hash("0" * 64) is None
    assert repo.healthy()


def test_concurrent_writers_lose_nothing(repo):
    """Audit finding B2: 40 concurrent saves used to keep 6."""
    errors = []

    def write(i):
        try:
            repo.save_scorecard(card(address=f"agent1q{i:058d}", total=i))
            repo.save_job({"owner": "alice", "need": str(i), "created_at": "t"})
        except Exception as e:  # collected so the assertion below reports it
            errors.append(e)

    threads = [threading.Thread(target=write, args=(i,)) for i in range(40)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert errors == []
    assert len(repo.latest_scorecards()) == 40
    assert len(repo.load_jobs()) == 40


def test_concurrent_listing_versions_are_unique(repo):
    versions, errors = [], []

    def write():
        try:
            versions.append(repo.add_listing_version("same-key", "alice", {"rewrite": {}}))
        except Exception as e:
            errors.append(e)

    threads = [threading.Thread(target=write) for _ in range(12)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert errors == [] and sorted(versions) == list(range(1, 13))


# --- JSON-specific ---------------------------------------------------------------


def test_corrupt_json_file_is_set_aside_not_fatal(tmp_path, caplog):
    """Audit finding B5."""
    repo = JsonRepository(tmp_path)
    (tmp_path / "scorecards.json").write_text("{broken")
    assert repo.latest_scorecards() == {}
    assert list(tmp_path.glob("scorecards.corrupt-*.json")), "the bad file is kept for inspection"
    assert "unreadable" in caplog.text
    repo.save_scorecard(card())
    assert ADDR_A in repo.latest_scorecards()


def test_old_store_functions_still_work(tmp_path):
    store.save_scorecard(card())
    store.save_job({"need": "n", "created_at": "t"})
    assert ADDR_A in store.load_scorecards() and len(store.load_jobs()) == 1 and store.load_registry() == []
    explicit = tmp_path / "elsewhere" / "cards.json"
    store.save_scorecard(card(address=ADDR_B), explicit)
    assert list(store.load_scorecards(explicit)) == [ADDR_B]
    assert json.loads(explicit.read_text())[ADDR_B]["total"] == 80.0  # same file format as before


# --- database failures ------------------------------------------------------------


def test_database_failure_is_reported_not_swallowed(tmp_path):
    from sqlalchemy.exc import SQLAlchemyError

    repo = SqlRepository(f"sqlite:///{tmp_path / 'never-migrated.db'}")  # no tables
    with pytest.raises(SQLAlchemyError):
        repo.save_scorecard(card())
    unreachable = SqlRepository("postgresql+psycopg://nobody@127.0.0.1:1/none")
    assert unreachable.healthy() is False


def test_failed_transaction_leaves_no_partial_row(tmp_path):
    from sqlalchemy.exc import SQLAlchemyError

    repo = SqlRepository(f"sqlite:///{tmp_path / 't.db'}", create=True)
    repo.ledger_add({"execution_id": "x", "owner": "o", "agent_address": "a", "kind": "reserve", "amount": 5, "at": "t"})
    with pytest.raises(SQLAlchemyError):  # the check constraint refuses a negative amount
        repo.ledger_add({"execution_id": "x", "owner": "o", "agent_address": "a", "kind": "commit", "amount": -5, "at": "t"})
    with pytest.raises(SQLAlchemyError):
        repo.ledger_add({"execution_id": "x", "owner": "o", "agent_address": "a", "kind": "refund", "amount": 5, "at": "t"})
    assert [e["kind"] for e in repo.ledger_entries()] == ["reserve"]
