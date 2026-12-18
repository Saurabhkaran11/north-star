"""What each tool does with a message, independent of how the message arrived.

The uAgents (agents/) and the hosted demo (api/index.py) use the same three handlers.
"""

from __future__ import annotations

import asyncio
import re
from collections.abc import Callable
from typing import Any

from . import config, reliability
from .broker import run_broker
from .inspector import ADDRESS_RE, HELP, InspectRejected, history_text, inspect, parse_request, trend_line
from .listing_doctor import rewrite_listing
from .llm import LLM, LLMError
from .pipeline import Handler
from .runtime import Services, audit

# The name each tool's agent goes by in execution records, logs and metrics.
AGENT_NAMES = {"inspector": "northstar-inspector", "doctor": "northstar-listing-doctor", "broker": "northstar-broker"}


def inspector_handler(services: Services, llm: LLM, own_address: Callable[[], str | None] = lambda: None) -> Handler:
    repo = services.repo

    async def handle(text: str, call) -> str:
        ctx = reliability.current()
        history = re.fullmatch(r"\s*history\s+(\S+)\s*", text, re.I)
        if history and ADDRESS_RE.fullmatch(history.group(1)):
            return history_text(history.group(1), await asyncio.to_thread(repo.scorecard_history, history.group(1), 10))
        request = parse_request(text)
        if request is None:
            return HELP
        try:
            card = await inspect(call, llm, request, verify_identity=True, own_address=own_address(), correlation_id=ctx.correlation_id)
        except InspectRejected as e:
            audit(repo, "inspect.rejected", target=request.address, outcome="rejected")
            return str(e)
        previous = await asyncio.to_thread(repo.scorecard_history, request.address, 1)
        # Every run is kept as history. Only a graded run becomes the agent's current score,
        # which the Broker and Listing Doctor read.
        await asyncio.to_thread(repo.save_scorecard, card.to_dict(), card.graded)
        services.executions.event(ctx.execution_id, "scored", address=request.address, total=card.total, graded=card.graded, replies=card.replies, runs=card.runs)
        audit(repo, "inspect.completed", target=request.address, total=card.total, graded=card.graded)
        trend = trend_line(card, previous[0] if previous else None)
        return card.to_text() + (f"\n{trend}" if trend else "")

    return handle


def doctor_handler(services: Services, llm: LLM) -> Handler:
    repo = services.repo

    async def handle(text: str, call) -> str:
        owner = reliability.current().owner
        try:
            scorecards = await asyncio.to_thread(repo.latest_scorecards)
            reply = await rewrite_listing(llm, text, scorecards, repo=repo, owner=owner)
        except LLMError as e:
            return f"Your listing is unchanged: {e.plain}. Send it again in a minute."
        audit(repo, "listing.rewritten", target=owner)
        return reply

    return handle


def broker_events(services: Services, ctx: reliability.RequestContext) -> Callable[..., None]:
    """Records each step of a job and keeps the execution's state true to its plan: waiting
    while a buyer decides, then closed by the answer, wherever that answer came from."""
    executions = services.executions

    def on_event(kind: str, **data: Any) -> None:
        origin = data.pop("plan_execution", "")
        executions.event(ctx.execution_id, kind, **data)
        if kind == "awaiting_approval":
            ctx.outcome = "awaiting_approval"
        elif kind in ("plan_approved", "plan_rejected") and origin and origin != ctx.execution_id:
            # Answered by a separate chat message: close the execution that was waiting.
            if services.repo.claim_execution(origin, ("awaiting_approval",), "succeeded" if kind == "plan_approved" else "rejected"):
                executions.event(origin, kind, **data, continued_in=ctx.execution_id)
        elif kind in ("plan_rejected", "plan_unusable") and ctx.resumed:
            ctx.outcome = "rejected"

    return on_event


def broker_handler(services: Services, llm: LLM, *, approval: str | None = None, retries: int | None = None) -> Handler:
    repo = services.repo

    async def handle(text: str, call) -> str:
        ctx = reliability.current()
        # Read both per request so new registry entries and scorecards apply at once.
        registry, scorecards = await asyncio.gather(asyncio.to_thread(repo.load_registry), asyncio.to_thread(repo.latest_scorecards))

        def record(job: dict) -> None:
            repo.save_job(job)
            audit(repo, "job.recorded", target=ctx.owner, status=job.get("status"), spent=job.get("spent"), budget=job.get("budget"))

        return await run_broker(
            call, llm, registry, scorecards, text, record=record,
            owner=ctx.owner, repo=repo,
            approval=config.BROKER_APPROVAL if approval is None else approval,
            retries=config.BROKER_RETRIES if retries is None else retries,
            breakers=services.breakers,
            execution_id=ctx.execution_id, correlation_id=ctx.correlation_id,
            on_event=broker_events(services, ctx),
        )

    return handle
