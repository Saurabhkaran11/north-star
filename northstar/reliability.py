"""Reliability primitives: request context, retries with backoff, circuit breakers,
idempotency and the execution lifecycle. No uAgents imports; clocks and sleeps are injected
so every behaviour is testable without waiting.
"""

from __future__ import annotations

import asyncio
import contextvars
import random
import time
import uuid
from collections import OrderedDict
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, TypeVar

T = TypeVar("T")


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def new_id(prefix: str = "") -> str:
    return prefix + uuid.uuid4().hex[:16]


# --- request context ------------------------------------------------------------


@dataclass
class RequestContext:
    """Identity of one piece of work, carried through every layer by a contextvar."""

    correlation_id: str = field(default_factory=lambda: new_id("c_"))
    execution_id: str = ""
    agent: str = ""
    sender: str = ""  # who sent the chat message (an agent address)
    owner: str = ""  # whose data this is: a web user, or the sender
    idempotency_key: str = ""
    resumed: bool = False  # continuing an execution that was waiting for approval
    model_use: dict = field(default_factory=dict)  # calls, tokens and dollars spent on this request
    outcome: str = "succeeded"  # the state a normal return leads to; a handler may set "awaiting_approval"


_current: contextvars.ContextVar[RequestContext | None] = contextvars.ContextVar("northstar_request", default=None)


def current() -> RequestContext:
    """The active request, or an empty one when called outside a request (tests, scripts)."""
    return _current.get() or RequestContext(correlation_id="")


def bind(ctx: RequestContext) -> contextvars.Token:
    return _current.set(ctx)


def unbind(token: contextvars.Token) -> None:
    _current.reset(token)


# --- retries --------------------------------------------------------------------


@dataclass(frozen=True)
class RetryPolicy:
    attempts: int = 3  # total tries, including the first
    base_s: float = 0.5
    factor: float = 2.0
    max_s: float = 8.0
    jitter: float = 0.25  # +/- this fraction of each delay

    def delay(self, attempt: int, rng: Callable[[], float] = random.random) -> float:
        """Delay before try number `attempt + 1` (attempt counts from 1)."""
        raw = min(self.max_s, self.base_s * self.factor ** (attempt - 1))
        return max(0.0, raw * (1 + self.jitter * (2 * rng() - 1)))


NO_RETRY = RetryPolicy(attempts=1)


async def retry_async(
    fn: Callable[[], Awaitable[T]],
    *,
    policy: RetryPolicy,
    retryable: Callable[[BaseException], bool],
    sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
    on_retry: Callable[[int, BaseException, float], None] | None = None,
) -> T:
    """Run `fn`, retrying failures that `retryable` accepts. The last failure is re-raised."""
    attempt = 1
    while True:
        try:
            return await fn()
        except asyncio.CancelledError:
            raise
        except Exception as e:
            if attempt >= policy.attempts or not retryable(e):
                raise
            delay = policy.delay(attempt)
            if on_retry:
                on_retry(attempt, e, delay)
            await sleep(delay)
            attempt += 1


# --- circuit breaker ------------------------------------------------------------


class CircuitOpen(RuntimeError):
    def __init__(self, key: str, retry_in_s: float):
        super().__init__(f"circuit open for {key}; retry in {retry_in_s:.0f}s")
        self.key, self.retry_in_s = key, retry_in_s


class CircuitBreaker:
    """closed -> open after `threshold` consecutive failures -> half-open after `reset_s`
    (one trial call) -> closed on success, open again on failure."""

    def __init__(self, threshold: int = 3, reset_s: float = 60.0, clock: Callable[[], float] = time.monotonic):
        self.threshold, self.reset_s, self.clock = threshold, reset_s, clock
        self.failures = 0
        self.opened_at: float | None = None
        self._trial = False

    @property
    def state(self) -> str:
        if self.opened_at is None:
            return "closed"
        return "half-open" if self.clock() - self.opened_at >= self.reset_s else "open"

    def allow(self) -> bool:
        state = self.state
        if state == "closed":
            return True
        if state == "half-open" and not self._trial:
            self._trial = True  # exactly one caller probes the dependency
            return True
        return False

    def retry_in_s(self) -> float:
        return 0.0 if self.opened_at is None else max(0.0, self.reset_s - (self.clock() - self.opened_at))

    def success(self) -> None:
        self.failures, self.opened_at, self._trial = 0, None, False

    def failure(self) -> None:
        self.failures += 1
        self._trial = False
        if self.failures >= self.threshold:
            self.opened_at = self.clock()


class Breakers:
    """One breaker per dependency (an agent address, or "llm"). Bounded."""

    def __init__(self, threshold: int = 3, reset_s: float = 60.0, clock: Callable[[], float] = time.monotonic, max_keys: int = 5000):
        self._make = lambda: CircuitBreaker(threshold, reset_s, clock)
        self._items: OrderedDict[str, CircuitBreaker] = OrderedDict()
        self.max_keys = max_keys

    def get(self, key: str) -> CircuitBreaker:
        breaker = self._items.pop(key, None) or self._make()
        self._items[key] = breaker
        while len(self._items) > self.max_keys:
            self._items.popitem(last=False)
        return breaker

    def states(self) -> dict[str, str]:
        return {k: b.state for k, b in self._items.items() if b.state != "closed"}


# --- idempotency ----------------------------------------------------------------


class Idempotency:
    """Remember finished work by key so a duplicate delivery returns the first answer instead
    of running again. Backed by a repository, so it survives a restart."""

    def __init__(self, repo: Any, ttl_s: float = 24 * 3600):
        self.repo, self.ttl_s = repo, ttl_s
        self._running: set[str] = set()

    def begin(self, key: str) -> tuple[str, str | None]:
        """Returns ("new", None), ("running", None) or ("done", reply)."""
        if not key:
            return "new", None
        if key in self._running:
            return "running", None
        saved = self.repo.idem_get(key)
        if saved and saved.get("state") == "done" and time.time() - saved.get("at", 0) < self.ttl_s:
            return "done", saved.get("reply")
        self._running.add(key)
        return "new", None

    def finish(self, key: str, reply: str | None) -> None:
        if not key:
            return
        self._running.discard(key)
        if reply is not None:
            self.repo.idem_put(key, {"state": "done", "reply": reply, "at": time.time()})


# --- execution lifecycle ----------------------------------------------------------

TERMINAL = {"succeeded", "failed", "cancelled", "interrupted", "rejected", "dead_lettered"}
STATES = {"received", "running", "awaiting_approval"} | TERMINAL


class Executions:
    """Every request becomes one persisted execution with an ordered event trail, so any
    piece of work can be traced from its correlation ID and survives a restart as a record."""

    def __init__(self, repo: Any):
        self.repo = repo
        self._tasks: dict[str, asyncio.Task] = {}
        self.boot = now_iso()  # anything created before this belongs to an earlier process

    def start(self, ctx: RequestContext, *, kind: str, summary: str, text: str = "", state: str = "running") -> str:
        ctx.execution_id = ctx.execution_id or new_id("x_")
        self.repo.create_execution(
            {
                "id": ctx.execution_id, "correlation_id": ctx.correlation_id, "agent": ctx.agent,
                "kind": kind, "owner": ctx.owner, "sender": ctx.sender, "state": state,
                "idempotency_key": ctx.idempotency_key, "summary": summary[:200],
                "created_at": now_iso(), "updated_at": now_iso(), "error": "", "input": text,
            }
        )
        self.event(ctx.execution_id, "received")
        return ctx.execution_id

    def event(self, execution_id: str, kind: str, **data: Any) -> None:
        if execution_id:
            self.repo.add_event({"execution_id": execution_id, "at": now_iso(), "kind": kind, "data": data})

    def finish(self, execution_id: str, state: str, error: str = "", result: str = "") -> None:
        if state not in STATES:
            raise ValueError(f"unknown execution state {state!r}")
        self.repo.update_execution(execution_id, {"state": state, "error": error[:500], "updated_at": now_iso(), **({"result": result} if result else {})})
        if state != "awaiting_approval":  # the Broker already recorded that step, with the plan's code
            self.event(execution_id, state, **({"error": error[:500]} if error else {}))
        self._tasks.pop(execution_id, None)

    def track(self, execution_id: str, task: asyncio.Task) -> None:
        self._tasks[execution_id] = task

    def cancel(self, owner: str, execution_id: str | None = None) -> list[str]:
        """Cancel the owner's running work (one execution, or all). Returns the IDs cancelled.
        Only the owner's own executions are considered: one user cannot cancel another's."""
        cancelled = []
        for rec in self.repo.list_executions(owner=owner, state="running"):
            if execution_id and rec["id"] != execution_id:
                continue
            task = self._tasks.get(rec["id"])
            if task and not task.done():
                task.cancel()
                cancelled.append(rec["id"])
        return cancelled

    def cancel_one(self, execution_id: str) -> bool:
        """Stop one execution, whatever it is waiting for. The caller has checked who is asking."""
        task = self._tasks.get(execution_id)
        if task and not task.done():
            task.cancel()
            return True  # the task records its own ending
        if self.repo.claim_execution(execution_id, ("received", "awaiting_approval"), "cancelled"):
            self.event(execution_id, "cancelled")
            return True
        return False

    def _release_credits(self, rec: dict) -> None:
        """A process that died mid-job could not give back what it had set aside."""
        held: dict[str, int] = {}
        for entry in self.repo.ledger_entries(execution_id=rec["id"]):
            held[entry["agent_address"]] = held.get(entry["agent_address"], 0) + (entry["amount"] if entry["kind"] == "reserve" else -entry["amount"])
        for address, amount in held.items():
            if amount > 0:
                self.repo.ledger_add({"execution_id": rec["id"], "owner": rec.get("owner", ""), "agent_address": address, "kind": "release", "amount": amount, "at": now_iso()})

    def recover_interrupted(self, agent: str) -> list[str]:
        """Call at start-up. Work that was running when the process died is marked interrupted
        and dead-lettered, never left looking alive."""
        ids = []
        for rec in self.repo.list_executions(agent=agent, state="running"):
            if rec.get("updated_at", "") >= self.boot:
                continue  # picked up by this process (a request can arrive before start-up finishes)
            self.repo.update_execution(rec["id"], {"state": "interrupted", "error": "process stopped mid-run", "updated_at": now_iso()})
            self.event(rec["id"], "interrupted")
            self._release_credits(rec)
            self.repo.dead_letter({"execution_id": rec["id"], "correlation_id": rec["correlation_id"], "agent": agent, "reason": "interrupted by restart", "at": now_iso(), "summary": rec.get("summary", "")})
            ids.append(rec["id"])
        return ids

    def shutdown(self) -> int:
        """Graceful stop: cancel what is in flight so each task records its own ending."""
        tasks = [t for t in self._tasks.values() if not t.done()]
        for task in tasks:
            task.cancel()
        return len(tasks)
