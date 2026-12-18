"""Persistence behind one interface, with two backends.

`JsonRepository` keeps the original files in `data/` (no services needed: demos, tests, a
laptop). `SqlRepository` uses PostgreSQL through SQLAlchemy (SQLite works too, for tests).
`get_repository()` picks SQL when NORTHSTAR_DATABASE_URL is set, otherwise JSON.

Both backends pass the same contract tests (tests/test_repo.py).
"""

from __future__ import annotations

import fcntl
import json
import logging
import os
import tempfile
import threading
import time
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Protocol

from pydantic import BaseModel, Field, ValidationError

from . import config

log = logging.getLogger("northstar.repo")


class RegistryEntry(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    address: str = Field(min_length=1, max_length=120)
    creator: str = Field(max_length=80)
    capability: str = Field(max_length=500)
    price: int = Field(0, ge=0, le=1_000_000)  # a negative price would let a plan dodge the budget
    test_prompt: str = Field("", max_length=4000)


def parse_registry(rows: list[dict]) -> list[RegistryEntry]:
    """Invalid or duplicate entries are skipped and logged, so one bad row cannot take the
    Broker down or shadow another agent."""
    entries: list[RegistryEntry] = []
    names: set[str] = set()
    addresses: set[str] = set()
    for row in rows:
        try:
            entry = RegistryEntry(**row)
        except (ValidationError, TypeError) as e:
            log.warning("registry entry skipped: %s", str(e).splitlines()[0] if str(e) else type(e).__name__)
            continue
        if entry.name.lower() in names or entry.address in addresses:
            log.warning("registry entry skipped: duplicate name or address %r", entry.name)
            continue
        names.add(entry.name.lower())
        addresses.add(entry.address)
        entries.append(entry)
    return entries


class Repository(Protocol):
    def save_scorecard(self, card: dict, latest: bool = True) -> None: ...
    def latest_scorecards(self) -> dict[str, dict]: ...
    def scorecard_history(self, address: str, limit: int = 10) -> list[dict]: ...
    def load_registry(self) -> list[RegistryEntry]: ...
    def upsert_agent(self, entry: RegistryEntry) -> None: ...
    def save_job(self, job: dict) -> None: ...
    def load_jobs(self, owner: str | None = None) -> list[dict]: ...
    def create_execution(self, rec: dict) -> None: ...
    def update_execution(self, execution_id: str, changes: dict) -> None: ...
    def claim_execution(self, execution_id: str, from_states: tuple[str, ...], to_state: str) -> bool: ...
    def get_execution(self, execution_id: str) -> dict | None: ...
    def list_executions(self, owner: str | None = None, agent: str | None = None, state: str | None = None, limit: int = 200) -> list[dict]: ...
    def add_event(self, event: dict) -> None: ...
    def events(self, execution_id: str) -> list[dict]: ...
    def idem_get(self, key: str) -> dict | None: ...
    def idem_put(self, key: str, value: dict) -> None: ...
    def idem_claim(self, key: str, value: dict) -> dict | None: ...
    def add_listing_version(self, key: str, owner: str, data: dict) -> int: ...
    def listing_versions(self, key: str) -> list[dict]: ...
    def ledger_add(self, entry: dict) -> None: ...
    def ledger_entries(self, execution_id: str | None = None, owner: str | None = None) -> list[dict]: ...
    def audit(self, event: dict) -> None: ...
    def audit_events(self, limit: int = 100) -> list[dict]: ...
    def dead_letter(self, rec: dict) -> None: ...
    def dead_letters(self, limit: int = 100) -> list[dict]: ...
    def get_user_by_hash(self, digest: str) -> dict | None: ...
    def upsert_user(self, user_id: str, role: str, key_hash: str) -> None: ...
    def healthy(self) -> bool: ...


# --- JSON files -------------------------------------------------------------------

_LOCAL_LOCK = threading.RLock()


class JsonRepository:
    """One JSON file per collection. Every change is read-modify-write under a thread lock
    and an OS file lock, so concurrent handlers and separate agent processes cannot lose
    each other's writes. A corrupt file is moved aside and reported, not fatal."""

    CAPS = {"scorecard_history": 2000, "jobs": 200, "events": 10_000, "listing_versions": 1000,
            "ledger": 10_000, "audit": 10_000, "dead_letters": 1000}

    def __init__(self, data_dir: Path | None = None):
        self.dir = Path(data_dir) if data_dir else None

    def _path(self, name: str) -> Path:
        return (self.dir or config.DATA_DIR) / f"{name}.json"

    def _read(self, name: str, default: Any) -> Any:
        path = self._path(name)
        try:
            return json.loads(path.read_text())
        except FileNotFoundError:
            return default
        except (json.JSONDecodeError, UnicodeDecodeError) as e:
            aside = path.with_suffix(f".corrupt-{int(time.time())}.json")
            os.replace(path, aside)
            log.error("data file %s was unreadable (%s); moved to %s and started fresh", path.name, type(e).__name__, aside.name)
            return default

    def _write(self, name: str, data: Any) -> None:
        path = self._path(name)
        path.parent.mkdir(parents=True, exist_ok=True)
        fd, tmp = tempfile.mkstemp(dir=path.parent, suffix=".tmp")
        with os.fdopen(fd, "w") as f:
            json.dump(data, f, indent=2)
        os.replace(tmp, path)  # atomic: a crash never leaves a half-written file

    @contextmanager
    def _locked(self, name: str) -> Iterator[None]:
        directory = self.dir or config.DATA_DIR
        directory.mkdir(parents=True, exist_ok=True)
        with _LOCAL_LOCK, open(directory / f".{name}.lock", "w") as handle:
            fcntl.flock(handle, fcntl.LOCK_EX)
            try:
                yield
            finally:
                fcntl.flock(handle, fcntl.LOCK_UN)

    def _append(self, name: str, item: dict) -> None:
        with self._locked(name):
            self._write(name, (self._read(name, []) + [item])[-self.CAPS.get(name, 1000):])

    # scorecards
    def save_scorecard(self, card: dict, latest: bool = True) -> None:
        self._append("scorecard_history", card)
        if latest:
            with self._locked("scorecards"):
                cards = self._read("scorecards", {})
                cards[card["address"]] = card
                self._write("scorecards", cards)

    def latest_scorecards(self) -> dict[str, dict]:
        return self._read("scorecards", {})

    def scorecard_history(self, address: str, limit: int = 10) -> list[dict]:
        return [c for c in self._read("scorecard_history", []) if c.get("address") == address][-limit:][::-1]

    # registry
    def load_registry(self) -> list[RegistryEntry]:
        return parse_registry(self._read("registry", []))

    def upsert_agent(self, entry: RegistryEntry) -> None:
        with self._locked("registry"):
            rows = [r for r in self._read("registry", []) if r.get("address") != entry.address]
            self._write("registry", rows + [entry.model_dump()])

    # jobs
    def save_job(self, job: dict) -> None:
        self._append("jobs", job)

    def load_jobs(self, owner: str | None = None) -> list[dict]:
        jobs = self._read("jobs", [])
        return jobs if owner is None else [j for j in jobs if j.get("owner", "") == owner]

    # executions
    # The request and reply texts sit in their own, smaller file: the list is read often and
    # rewritten on every change, and should not carry them.
    BODIES = ("input", "result")

    def _save_bodies(self, execution_id: str, rec: dict) -> dict:
        bodies = {k: rec[k] for k in self.BODIES if rec.get(k)}
        if bodies:
            with self._locked("execution_bodies"):
                saved = self._read("execution_bodies", {})
                saved[execution_id] = {**saved.get(execution_id, {}), **bodies}
                for old in list(saved)[: max(0, len(saved) - 300)]:
                    saved.pop(old)
                self._write("execution_bodies", saved)
        return {k: v for k, v in rec.items() if k not in self.BODIES}

    def create_execution(self, rec: dict) -> None:
        rec = self._save_bodies(rec["id"], rec)
        with self._locked("executions"):
            items = self._read("executions", {})
            items[rec["id"]] = rec
            if len(items) > 2000:  # drop the oldest finished records first
                done = [k for k, v in items.items() if v.get("state") not in ("running", "awaiting_approval")]
                for key in done[: len(items) - 2000]:
                    items.pop(key)
            self._write("executions", items)

    def update_execution(self, execution_id: str, changes: dict) -> None:
        changes = self._save_bodies(execution_id, changes)
        with self._locked("executions"):
            items = self._read("executions", {})
            if execution_id in items:
                items[execution_id].update(changes)
                self._write("executions", items)

    def claim_execution(self, execution_id: str, from_states: tuple[str, ...], to_state: str) -> bool:
        with self._locked("executions"):
            items = self._read("executions", {})
            if items.get(execution_id, {}).get("state") not in from_states:
                return False
            items[execution_id].update(state=to_state, updated_at=_now())
            self._write("executions", items)
            return True

    def get_execution(self, execution_id: str) -> dict | None:
        rec = self._read("executions", {}).get(execution_id)
        return None if rec is None else {"input": "", "result": "", **rec, **self._read("execution_bodies", {}).get(execution_id, {})}

    def list_executions(self, owner=None, agent=None, state=None, limit=200) -> list[dict]:
        rows = [
            r for r in self._read("executions", {}).values()
            if (owner is None or r.get("owner") == owner) and (agent is None or r.get("agent") == agent)
            and (state is None or r.get("state") == state)
        ]
        return sorted(rows, key=lambda r: r.get("created_at", ""), reverse=True)[:limit]

    def add_event(self, event: dict) -> None:
        self._append("events", event)

    def events(self, execution_id: str) -> list[dict]:
        return [e for e in self._read("events", []) if e.get("execution_id") == execution_id]

    # idempotency
    def idem_get(self, key: str) -> dict | None:
        return self._read("idempotency", {}).get(key)

    def idem_put(self, key: str, value: dict) -> None:
        with self._locked("idempotency"):
            items = self._read("idempotency", {})
            items[key] = value
            for old in list(items)[: max(0, len(items) - 2000)]:
                items.pop(old)
            self._write("idempotency", items)

    def idem_claim(self, key: str, value: dict) -> dict | None:
        with self._locked("idempotency"):
            items = self._read("idempotency", {})
            if key in items:
                return items[key]
            items[key] = value
            self._write("idempotency", items)
            return None

    # listing versions
    def add_listing_version(self, key: str, owner: str, data: dict) -> int:
        with self._locked("listing_versions"):
            rows = self._read("listing_versions", [])
            version = 1 + max((r["version"] for r in rows if r["key"] == key), default=0)
            rows.append({"key": key, "owner": owner, "version": version, "created_at": _now(), "data": data})
            self._write("listing_versions", rows[-self.CAPS["listing_versions"]:])
            return version

    def listing_versions(self, key: str) -> list[dict]:
        return [r for r in self._read("listing_versions", []) if r["key"] == key]

    # ledger, audit, dead letters
    def ledger_add(self, entry: dict) -> None:
        self._append("ledger", entry)

    def ledger_entries(self, execution_id=None, owner=None) -> list[dict]:
        return [
            e for e in self._read("ledger", [])
            if (execution_id is None or e.get("execution_id") == execution_id) and (owner is None or e.get("owner") == owner)
        ]

    def audit(self, event: dict) -> None:
        self._append("audit", event)

    def audit_events(self, limit: int = 100) -> list[dict]:
        return self._read("audit", [])[-limit:][::-1]

    def dead_letter(self, rec: dict) -> None:
        self._append("dead_letters", rec)

    def dead_letters(self, limit: int = 100) -> list[dict]:
        return self._read("dead_letters", [])[-limit:][::-1]

    # users: the JSON backend has no user table; keys come from NORTHSTAR_API_KEYS
    def get_user_by_hash(self, digest: str) -> dict | None:
        return self._read("users", {}).get(digest)

    def upsert_user(self, user_id: str, role: str, key_hash: str) -> None:
        with self._locked("users"):
            users = {k: v for k, v in self._read("users", {}).items() if v["id"] != user_id}
            users[key_hash] = {"id": user_id, "role": role}
            self._write("users", users)

    def healthy(self) -> bool:
        try:
            (self.dir or config.DATA_DIR).mkdir(parents=True, exist_ok=True)
            return os.access(self.dir or config.DATA_DIR, os.W_OK)
        except OSError:
            return False


def _now() -> str:
    from .reliability import now_iso

    return now_iso()


# --- SQL ---------------------------------------------------------------------------


class SqlRepository:
    """PostgreSQL (or SQLite) through SQLAlchemy. Every method is one transaction."""

    def __init__(self, url: str, *, create: bool = False):
        from sqlalchemy import create_engine
        from sqlalchemy.orm import sessionmaker

        from . import db

        self.db = db
        kwargs: dict[str, Any] = {"pool_pre_ping": True}
        if url.startswith("sqlite"):
            kwargs["connect_args"] = {"check_same_thread": False}
            if ":memory:" in url or url.rstrip("/") == "sqlite:":
                from sqlalchemy.pool import StaticPool

                kwargs["poolclass"] = StaticPool
        self.engine = create_engine(url, **kwargs)
        self.Session = sessionmaker(self.engine, expire_on_commit=False)
        if create:  # tests and first-run demos; production uses `alembic upgrade head`
            db.Base.metadata.create_all(self.engine)

    @contextmanager
    def _tx(self):
        with self.Session.begin() as session:
            yield session

    def save_scorecard(self, card: dict, latest: bool = True) -> None:
        with self._tx() as s:
            s.add(self.db.Scorecard(address=card["address"], total=float(card.get("total", 0)), graded=bool(card.get("graded", True)),
                                    latest=latest, created_at=card.get("created_at") or _now(), correlation_id=card.get("correlation_id", ""), data=card))

    def latest_scorecards(self) -> dict[str, dict]:
        from sqlalchemy import func, select

        S = self.db.Scorecard
        newest = select(func.max(S.id)).where(S.latest.is_(True)).group_by(S.address)
        with self._tx() as s:
            return {row.address: row.data for row in s.scalars(select(S).where(S.id.in_(newest)))}

    def scorecard_history(self, address: str, limit: int = 10) -> list[dict]:
        from sqlalchemy import select

        S = self.db.Scorecard
        with self._tx() as s:
            return [r.data for r in s.scalars(select(S).where(S.address == address).order_by(S.id.desc()).limit(limit))]

    def load_registry(self) -> list[RegistryEntry]:
        from sqlalchemy import select

        A = self.db.Agent
        with self._tx() as s:
            rows = s.scalars(select(A).where(A.active.is_(True)).order_by(A.name)).all()
            return parse_registry([dict(name=r.name, address=r.address, creator=r.creator, capability=r.capability, price=r.price, test_prompt=r.test_prompt) for r in rows])

    def upsert_agent(self, entry: RegistryEntry) -> None:
        with self._tx() as s:
            row = s.get(self.db.Agent, entry.address) or self.db.Agent(address=entry.address)
            for key, value in entry.model_dump().items():
                setattr(row, key, value)
            row.active, row.updated_at = True, _now()
            s.add(row)

    def save_job(self, job: dict) -> None:
        with self._tx() as s:
            s.add(self.db.Job(owner=job.get("owner", ""), created_at=job.get("created_at") or _now(), data=job))

    def load_jobs(self, owner: str | None = None) -> list[dict]:
        from sqlalchemy import select

        J = self.db.Job
        query = select(J).order_by(J.id.desc()).limit(200)
        if owner is not None:
            query = query.where(J.owner == owner)
        with self._tx() as s:
            return [r.data for r in s.scalars(query)][::-1]

    def create_execution(self, rec: dict) -> None:
        with self._tx() as s:
            s.add(self.db.Execution(**rec))

    def update_execution(self, execution_id: str, changes: dict) -> None:
        with self._tx() as s:
            row = s.get(self.db.Execution, execution_id)
            if row is not None:
                for key, value in changes.items():
                    setattr(row, key, value)

    def claim_execution(self, execution_id: str, from_states: tuple[str, ...], to_state: str) -> bool:
        from sqlalchemy import update

        E = self.db.Execution
        with self._tx() as s:  # one statement, so only one caller can make the change
            done = s.execute(update(E).where(E.id == execution_id, E.state.in_(from_states)).values(state=to_state, updated_at=_now()))
            return done.rowcount == 1

    @staticmethod
    def _exec_dict(row, skip: tuple[str, ...] = ()) -> dict:
        return {c.name: getattr(row, c.name) for c in row.__table__.columns if c.name not in skip}

    def get_execution(self, execution_id: str) -> dict | None:
        with self._tx() as s:
            row = s.get(self.db.Execution, execution_id)
            return self._exec_dict(row) if row else None

    def list_executions(self, owner=None, agent=None, state=None, limit=200) -> list[dict]:
        from sqlalchemy import select
        from sqlalchemy.orm import defer

        E = self.db.Execution
        query = select(E).options(defer(E.input), defer(E.result)).order_by(E.created_at.desc()).limit(limit)
        for column, value in ((E.owner, owner), (E.agent, agent), (E.state, state)):
            if value is not None:
                query = query.where(column == value)
        with self._tx() as s:
            return [self._exec_dict(r, skip=("input", "result")) for r in s.scalars(query)]

    def add_event(self, event: dict) -> None:
        with self._tx() as s:
            s.add(self.db.ExecutionEvent(execution_id=event["execution_id"], at=event["at"], kind=event["kind"], data=event.get("data", {})))

    def events(self, execution_id: str) -> list[dict]:
        from sqlalchemy import select

        V = self.db.ExecutionEvent
        with self._tx() as s:
            return [dict(execution_id=r.execution_id, at=r.at, kind=r.kind, data=r.data) for r in s.scalars(select(V).where(V.execution_id == execution_id).order_by(V.id))]

    def idem_get(self, key: str) -> dict | None:
        with self._tx() as s:
            row = s.get(self.db.IdempotencyKey, key)
            return {"state": row.state, "reply": row.reply, "at": row.at} if row else None

    def idem_put(self, key: str, value: dict) -> None:
        with self._tx() as s:
            row = s.get(self.db.IdempotencyKey, key) or self.db.IdempotencyKey(key=key)
            row.state, row.reply, row.at = value["state"], value.get("reply"), value["at"]
            s.add(row)

    def idem_claim(self, key: str, value: dict) -> dict | None:
        from sqlalchemy.exc import IntegrityError

        try:
            with self._tx() as s:
                s.add(self.db.IdempotencyKey(key=key, state=value["state"], reply=value.get("reply"), at=value["at"]))
            return None
        except IntegrityError:  # someone else holds it
            return self.idem_get(key)

    def add_listing_version(self, key: str, owner: str, data: dict) -> int:
        from sqlalchemy import func, select
        from sqlalchemy.exc import IntegrityError

        L = self.db.ListingVersion
        from sqlalchemy import text

        for _ in range(8):  # the unique constraint is the last line of defence on any database
            try:
                with self._tx() as s:
                    if self.engine.dialect.name == "postgresql":
                        # Writers for the same listing queue here until the transaction ends,
                        # so each reads the previous writer's version. Other listings are not blocked.
                        s.execute(text("SELECT pg_advisory_xact_lock(hashtext(:k))"), {"k": key})
                    version = (s.scalar(select(func.max(L.version)).where(L.listing_key == key)) or 0) + 1
                    s.add(L(listing_key=key, owner=owner, version=version, created_at=_now(), data=data))
                return version
            except IntegrityError:
                continue
        raise RuntimeError("could not allocate a listing version")

    def listing_versions(self, key: str) -> list[dict]:
        from sqlalchemy import select

        L = self.db.ListingVersion
        with self._tx() as s:
            return [dict(key=r.listing_key, owner=r.owner, version=r.version, created_at=r.created_at, data=r.data) for r in s.scalars(select(L).where(L.listing_key == key).order_by(L.version))]

    def ledger_add(self, entry: dict) -> None:
        with self._tx() as s:
            s.add(self.db.LedgerEntry(**entry))

    def ledger_entries(self, execution_id=None, owner=None) -> list[dict]:
        from sqlalchemy import select

        G = self.db.LedgerEntry
        query = select(G).order_by(G.id)
        if execution_id is not None:
            query = query.where(G.execution_id == execution_id)
        if owner is not None:
            query = query.where(G.owner == owner)
        with self._tx() as s:
            return [dict(execution_id=r.execution_id, owner=r.owner, agent_address=r.agent_address, kind=r.kind, amount=r.amount, at=r.at) for r in s.scalars(query)]

    def audit(self, event: dict) -> None:
        with self._tx() as s:
            s.add(self.db.AuditEvent(at=event["at"], actor=event.get("actor", ""), action=event["action"], target=event.get("target", ""),
                                     outcome=event.get("outcome", ""), correlation_id=event.get("correlation_id", ""), data=event.get("data", {})))

    def audit_events(self, limit: int = 100) -> list[dict]:
        from sqlalchemy import select

        A = self.db.AuditEvent
        with self._tx() as s:
            return [dict(at=r.at, actor=r.actor, action=r.action, target=r.target, outcome=r.outcome, correlation_id=r.correlation_id, data=r.data) for r in s.scalars(select(A).order_by(A.id.desc()).limit(limit))]

    def dead_letter(self, rec: dict) -> None:
        with self._tx() as s:
            s.add(self.db.DeadLetter(**{k: rec.get(k, "") for k in ("execution_id", "correlation_id", "agent", "reason", "at", "summary")}))

    def dead_letters(self, limit: int = 100) -> list[dict]:
        from sqlalchemy import select

        D = self.db.DeadLetter
        with self._tx() as s:
            return [dict(execution_id=r.execution_id, correlation_id=r.correlation_id, agent=r.agent, reason=r.reason, at=r.at, summary=r.summary) for r in s.scalars(select(D).order_by(D.id.desc()).limit(limit))]

    def get_user_by_hash(self, digest: str) -> dict | None:
        from sqlalchemy import select

        U = self.db.User
        with self._tx() as s:
            row = s.scalar(select(U).where(U.key_hash == digest))
            return {"id": row.id, "role": row.role} if row else None

    def upsert_user(self, user_id: str, role: str, key_hash: str) -> None:
        with self._tx() as s:
            row = s.get(self.db.User, user_id) or self.db.User(id=user_id, created_at=_now())
            row.role, row.key_hash = role, key_hash
            s.add(row)

    def healthy(self) -> bool:
        from sqlalchemy import text
        from sqlalchemy.exc import SQLAlchemyError

        try:
            with self.engine.connect() as conn:
                conn.execute(text("SELECT 1"))
            return True
        except SQLAlchemyError:
            return False


_repo: Repository | None = None
_repo_key: tuple | None = None


def get_repository() -> Repository:
    """The process-wide repository, rebuilt if the configuration changes (tests do this)."""
    global _repo, _repo_key
    url = os.environ.get("NORTHSTAR_DATABASE_URL", "")
    key = (url, str(config.DATA_DIR))
    if _repo is None or key != _repo_key:
        _repo = SqlRepository(url) if url else JsonRepository()
        _repo_key = key
    return _repo
