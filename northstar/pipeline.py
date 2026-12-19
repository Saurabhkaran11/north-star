"""One request, from arrival to recorded answer. No agent framework here: the uAgents layer
(chat.py) and the hosted demo (api/index.py) both run their work through `process`.
"""

from __future__ import annotations

import asyncio
import time
from collections.abc import Awaitable, Callable

from . import observability, reliability
from .runtime import Services, audit
from .scoring import Probe
from .security import InputRejected, redact, validate_text

# handler(text, call) -> reply text. `call(address, text)` messages another agent and waits.
Handler = Callable[[str, Callable[[str, str], Awaitable[Probe]]], Awaitable[str]]

CANCEL_WORDS = {"cancel", "stop", "cancel job", "cancel that"}


async def process(
    *, name: str, text: str, req: reliability.RequestContext, services: Services, handler: Handler,
    call: Callable[[str, str], Awaitable[Probe]], logger=None,
) -> str | None:
    """Run one request through every guard. Returns the reply, or None to send nothing
    (a duplicate of work still in progress).

    `req.execution_id` is set when the web app already created the execution. Such a request
    was rate-limited and checked for duplicates there, and its answer is read from storage."""
    adopted = bool(req.execution_id)

    def refuse(reply: str) -> str:
        if adopted:
            services.executions.finish(req.execution_id, "rejected", result=reply)
        return reply

    token = reliability.bind(req)
    started = time.monotonic()
    metrics = observability.metrics
    try:
        if not adopted and not services.limiter.allow(req.owner):
            metrics.inc("requests_rejected_total", agent=name, reason="rate_limit")
            audit(services.repo, "request.rejected", target=name, outcome="rate_limited")
            wait = services.limiter.retry_after_s(req.owner)
            return f"You are sending requests faster than I can serve them. Try again in {max(1, round(wait))} seconds."
        try:
            text = validate_text(text)
        except InputRejected as e:
            metrics.inc("requests_rejected_total", agent=name, reason="invalid_input")
            audit(services.repo, "request.rejected", target=name, outcome="invalid_input")
            return refuse(e.public)

        if text.lower().rstrip(".!") in CANCEL_WORDS or text.lower().startswith("cancel x_"):
            wanted = text.split()[1] if text.lower().startswith("cancel x_") else None
            cancelled = services.executions.cancel(req.owner, wanted)
            audit(services.repo, "request.cancel", target=name, outcome=f"{len(cancelled)} cancelled")
            reply = f"Cancelled {len(cancelled)} running request{'s' if len(cancelled) != 1 else ''}." if cancelled else "You have nothing running with me to cancel."
            if adopted:
                services.executions.finish(req.execution_id, "succeeded", result=reply)
            return reply

        state, saved = services.idempotency.begin(req.idempotency_key)
        if state == "done":
            metrics.inc("duplicates_total", agent=name, kind="replayed")
            return saved
        if state == "running":
            metrics.inc("duplicates_total", agent=name, kind="in_progress")
            return None

        metrics.inc("requests_total", agent=name)
        if adopted:
            execution_id = req.execution_id
            services.executions.event(execution_id, "running", **({"resumed": True} if req.resumed else {}))
        else:
            execution_id = services.executions.start(req, kind="chat", summary=text, text=text)
        audit(services.repo, "request.accepted", target=name, execution_id=execution_id)
        reply: str | None = None
        succeeded = False
        try:
            task = asyncio.ensure_future(handler(text, call))
            services.executions.track(execution_id, task)
            with observability.span("request", agent=name, execution_id=execution_id):
                try:
                    reply = await task
                except asyncio.CancelledError:
                    task.cancel()
                    raise
            services.executions.finish(execution_id, req.outcome, result=reply or "")
            succeeded = True
        except asyncio.CancelledError:
            reply = "That request was cancelled before it finished. Nothing more will be done for it."
            services.executions.finish(execution_id, "cancelled", result=reply)
            metrics.inc("requests_cancelled_total", agent=name)
            current = asyncio.current_task()
            if current is not None and current.cancelling():
                raise  # the process itself is stopping: do not swallow its cancellation
        except Exception as e:
            (logger or observability.log).exception("handler failed")
            error = redact(f"{type(e).__name__}: {e}")  # stored for operators, so secrets are removed first
            reply = f"That request failed on my side and nothing was saved. Send it again. (Reference {req.correlation_id})"
            services.executions.finish(execution_id, "failed", error=error, result=reply)
            services.repo.dead_letter({"execution_id": execution_id, "correlation_id": req.correlation_id, "agent": name,
                                       "reason": error[:500], "at": reliability.now_iso(), "summary": redact(text[:200])})
            metrics.inc("requests_failed_total", agent=name)
        finally:
            # Only a finished answer is remembered. A failed or cancelled request may be resent.
            services.idempotency.finish(req.idempotency_key, reply if succeeded else None)
        return reply
    finally:
        if req.model_use:  # kept in storage, so the web app can report it for agents in other processes
            audit(services.repo, "model.usage", target=name, execution_id=req.execution_id, **req.model_use)
        metrics.observe("request_seconds", time.monotonic() - started, agent=name)
        reliability.unbind(token)
