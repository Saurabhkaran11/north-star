"""The shared services one agent process needs, built once and passed where they are used."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from . import config, observability, reliability
from .reliability import Breakers, Executions, Idempotency
from .repo import Repository, get_repository
from .security import RateLimiter


@dataclass
class Services:
    repo: Repository
    executions: Executions
    idempotency: Idempotency
    limiter: RateLimiter
    breakers: Breakers = field(default_factory=Breakers)


def build_services(repo: Repository | None = None, *, rate_per_minute: float | None = None) -> Services:
    repo = repo or get_repository()
    return Services(
        repo=repo,
        executions=Executions(repo),
        idempotency=Idempotency(repo),
        limiter=RateLimiter(rate_per_minute or config.RATE_PER_MINUTE, per_s=60.0),
    )


def audit(repo: Repository, action: str, *, actor: str = "", target: str = "", outcome: str = "ok", **data: Any) -> None:
    """Record who did what. Values are redacted and shortened; message bodies are never stored."""
    from .security import redact

    ctx = reliability.current()
    clean = {k: (redact(v)[:200] if isinstance(v, str) else v) for k, v in data.items()}
    try:
        repo.audit({"at": reliability.now_iso(), "actor": actor or ctx.owner or ctx.sender, "action": action,
                    "target": target[:160], "outcome": outcome, "correlation_id": ctx.correlation_id, "data": clean})
    except Exception as e:  # an audit failure must be loud, but must not fail the user's request
        observability.event("audit write failed", level=40, action=action, error=type(e).__name__)
        observability.metrics.inc("audit_write_failures_total")
