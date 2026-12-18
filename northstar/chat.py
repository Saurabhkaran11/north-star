"""The agent template: everything a Fetch.ai uAgent needs to chat on ASI:One.

`make_chat_agent` builds an agent that speaks the Agent Chat Protocol. You supply one
function, `handler(text, call) -> reply`, and get acknowledgement, error handling and
agent-to-agent calls for free. See agents/template_agent.py for the smallest example.

Around the handler this layer adds, for every request: a correlation ID, a per-sender rate
limit, input limits, duplicate detection, a persisted execution record with events,
cancellation, a dead-letter record on failure, and metrics. The handler reads who is asking
from `reliability.current()`.
"""

from __future__ import annotations

import asyncio
import time
from collections import OrderedDict
from collections.abc import Awaitable, Callable

from uagents import Agent, Context, Protocol
from uagents_core.contrib.protocols.chat import (
    ChatAcknowledgement,
    ChatMessage,
    EndSessionContent,
    MetadataContent,
    TextContent,
    chat_protocol_spec,
)
from uagents_core.types import DeliveryStatus

from . import config, observability, reliability
from .runtime import Services, audit, build_services
from .scoring import Probe
from .security import InputRejected, redact, validate_text

# handler(text, call) -> reply text. `call(address, text)` messages another agent and waits.
Handler = Callable[[str, Callable[[str, str], Awaitable[Probe]]], Awaitable[str]]

LATE_REPLY_WINDOW_S = 300.0
CANCEL_WORDS = {"cancel", "stop", "cancel job", "cancel that"}


class AgentCaller:
    """Send a chat message to another agent and wait for its text reply.

    The chat protocol answers in two steps (an acknowledgement, then a separate message),
    so we park a future per target address and the message handler fills it in.
    """

    def __init__(self, timeout_s: float = config.PROBE_TIMEOUT_S, clock: Callable[[], float] = time.monotonic):
        self.timeout_s = timeout_s
        self.clock = clock
        self._pending: dict[str, asyncio.Future[str]] = {}
        self._locks: OrderedDict[str, asyncio.Lock] = OrderedDict()
        # Addresses whose reply we stopped waiting for, with the time until which one late
        # message from them is dropped instead of being answered as a new request.
        self._expired: OrderedDict[str, float] = OrderedDict()

    def _lock(self, address: str) -> asyncio.Lock:
        lock = self._locks.pop(address, None) or asyncio.Lock()
        self._locks[address] = lock
        for old in list(self._locks)[: max(0, len(self._locks) - 2000)]:  # bounded memory
            if not self._locks[old].locked():
                del self._locks[old]
        return lock

    async def call(self, ctx: Context, address: str, text: str, metadata: dict[str, str] | None = None) -> Probe:
        # One conversation per target at a time, so a reply can only belong to one caller.
        async with self._lock(address):
            future: asyncio.Future[str] = asyncio.get_running_loop().create_future()
            self._pending[address] = future
            self._expired.pop(address, None)
            started = time.monotonic()
            content = [TextContent(text)] + ([MetadataContent(metadata)] if metadata else [])
            try:
                with observability.span("agent.call", target=address[:16]):
                    status = await ctx.send(address, ChatMessage(content))
                    if status.status == DeliveryStatus.FAILED:
                        observability.metrics.inc("agent_calls_total", outcome="undelivered")
                        return Probe(replied=False, error=f"could not deliver: {status.detail}")
                    reply = await asyncio.wait_for(future, self.timeout_s)
                observability.metrics.inc("agent_calls_total", outcome="replied")
                observability.metrics.observe("agent_call_seconds", time.monotonic() - started)
                return Probe(replied=True, latency_s=time.monotonic() - started, text=reply)
            except asyncio.TimeoutError:
                self._expired[address] = self.clock() + LATE_REPLY_WINDOW_S
                while len(self._expired) > 2000:
                    self._expired.popitem(last=False)
                observability.metrics.inc("agent_calls_total", outcome="timeout")
                return Probe(replied=False, error=f"no reply within {self.timeout_s:.0f}s")
            finally:
                self._pending.pop(address, None)

    def resolve(self, sender: str, text: str) -> bool:
        """True if this incoming message was a reply to a call we made (so it is not a new
        request). That includes one late reply after we stopped waiting: answering it would
        start a loop between two agents."""
        future = self._pending.get(sender)
        if future is not None and not future.done():
            future.set_result(text)
            return True
        deadline = self._expired.pop(sender, None)
        if deadline is not None and self.clock() <= deadline:
            observability.metrics.inc("late_replies_dropped_total")
            return True
        return False


def _metadata(msg: ChatMessage) -> dict[str, str]:
    merged: dict[str, str] = {}
    for item in msg.content:
        if isinstance(item, MetadataContent):
            merged.update(item.metadata)
    return merged


def request_context(*, agent: str, sender: str, msg_id: str, metadata: dict[str, str], trusted: set[str]) -> reliability.RequestContext:
    """Who is asking. Only a trusted gateway may speak for a web user or continue a
    correlation ID; anyone else is simply themselves."""
    from_gateway = sender in trusted
    return reliability.RequestContext(
        correlation_id=(metadata.get("x-correlation-id", "")[:40] if from_gateway else "") or reliability.new_id("c_"),
        agent=agent,
        sender=sender,
        owner=(metadata.get("x-user", "")[:120] if from_gateway else "") or sender,
        idempotency_key=f"{agent}:{sender}:{msg_id}",
    )


async def process(
    *, name: str, text: str, req: reliability.RequestContext, services: Services, handler: Handler,
    call: Callable[[str, str], Awaitable[Probe]], logger=None,
) -> str | None:
    """Run one request through every guard. Returns the reply, or None to send nothing
    (a duplicate of work still in progress). Framework-free, so it is tested directly."""
    token = reliability.bind(req)
    started = time.monotonic()
    metrics = observability.metrics
    try:
        if not services.limiter.allow(req.owner):
            metrics.inc("requests_rejected_total", agent=name, reason="rate_limit")
            audit(services.repo, "request.rejected", target=name, outcome="rate_limited")
            wait = services.limiter.retry_after_s(req.owner)
            return f"You are sending requests faster than I can serve them. Try again in {max(1, round(wait))} seconds."
        try:
            text = validate_text(text)
        except InputRejected as e:
            metrics.inc("requests_rejected_total", agent=name, reason="invalid_input")
            audit(services.repo, "request.rejected", target=name, outcome="invalid_input")
            return e.public

        if text.lower().rstrip(".!") in CANCEL_WORDS or text.lower().startswith("cancel x_"):
            wanted = text.split()[1] if text.lower().startswith("cancel x_") else None
            cancelled = services.executions.cancel(req.owner, wanted)
            audit(services.repo, "request.cancel", target=name, outcome=f"{len(cancelled)} cancelled")
            return f"Cancelled {len(cancelled)} running request{'s' if len(cancelled) != 1 else ''}." if cancelled else "You have nothing running with me to cancel."

        state, saved = services.idempotency.begin(req.idempotency_key)
        if state == "done":
            metrics.inc("duplicates_total", agent=name, kind="replayed")
            return saved
        if state == "running":
            metrics.inc("duplicates_total", agent=name, kind="in_progress")
            return None

        metrics.inc("requests_total", agent=name)
        execution_id = services.executions.start(req, kind="chat", summary=text)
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
            services.executions.finish(execution_id, "succeeded")
            succeeded = True
        except asyncio.CancelledError:
            services.executions.finish(execution_id, "cancelled")
            metrics.inc("requests_cancelled_total", agent=name)
            reply = "That request was cancelled before it finished. Nothing more will be done for it."
            current = asyncio.current_task()
            if current is not None and current.cancelling():
                raise  # the process itself is stopping: do not swallow its cancellation
        except Exception as e:
            (logger or observability.log).exception("handler failed")
            error = redact(f"{type(e).__name__}: {e}")  # stored for operators, so secrets are removed first
            services.executions.finish(execution_id, "failed", error=error)
            services.repo.dead_letter({"execution_id": execution_id, "correlation_id": req.correlation_id, "agent": name,
                                       "reason": error[:500], "at": reliability.now_iso(), "summary": redact(text[:200])})
            metrics.inc("requests_failed_total", agent=name)
            reply = f"That request failed on my side and nothing was saved. Send it again. (Reference {req.correlation_id})"
        finally:
            # Only a finished answer is remembered. A failed or cancelled request may be resent.
            services.idempotency.finish(req.idempotency_key, reply if succeeded else None)
        return reply
    finally:
        metrics.observe("request_seconds", time.monotonic() - started, agent=name)
        reliability.unbind(token)


def make_chat_agent(
    *,
    name: str,
    seed: str,
    port: int,
    handler: Handler,
    description: str = "",
    readme_path: str | None = None,
    handle: str | None = None,
    avatar_url: str | None = None,
    mailbox: bool | None = None,
    timeout_s: float = config.PROBE_TIMEOUT_S,
    services: Services | None = None,
    trusted_gateways: set[str] | None = None,
) -> Agent:
    agent = Agent(
        name=name,
        seed=seed,
        port=port,
        mailbox=config.USE_MAILBOX if mailbox is None else mailbox,
        description=description or None,
        # Agentverse ranks agents on README, handle and avatar, and ASI:One reads the README
        # to decide when to route a user to this agent.
        readme_path=readme_path,
        handle=handle,
        avatar_url=avatar_url,
        publish_agent_details=True,
        # Required: while one handler waits on another agent, that agent's reply must get in.
        handle_messages_concurrently=True,
    )
    services = services or build_services()
    trusted = set(config.TRUSTED_GATEWAYS) | set(trusted_gateways or ())
    caller = AgentCaller(timeout_s=timeout_s)
    protocol = Protocol(spec=chat_protocol_spec)
    observability.setup_logging()
    observability.configure_otel()

    @protocol.on_message(ChatMessage)
    async def on_chat(ctx: Context, sender: str, msg: ChatMessage):
        await ctx.send(sender, ChatAcknowledgement(acknowledged_msg_id=msg.msg_id))
        text = msg.text().strip()
        if not text:
            return  # session-start and other content-free messages
        if caller.resolve(sender, text):
            return  # a reply to a call we made, not a new request
        req = request_context(agent=name, sender=sender, msg_id=str(msg.msg_id), metadata=_metadata(msg), trusted=trusted)
        reply = await process(
            name=name, text=text, req=req, services=services, handler=handler,
            call=lambda address, body: caller.call(ctx, address, body), logger=ctx.logger,
        )
        if reply is None:
            return
        status = await ctx.send(sender, ChatMessage([TextContent(reply), EndSessionContent()]))
        if getattr(status, "status", None) == DeliveryStatus.FAILED:
            # The work is done but the answer could not be handed over: keep a record.
            services.repo.dead_letter({"execution_id": req.execution_id, "correlation_id": req.correlation_id, "agent": name,
                                       "reason": f"reply undeliverable: {status.detail}"[:500], "at": reliability.now_iso(), "summary": ""})
            observability.metrics.inc("replies_undelivered_total", agent=name)

    @protocol.on_message(ChatAcknowledgement)
    async def on_ack(ctx: Context, sender: str, msg: ChatAcknowledgement):
        pass

    @agent.on_event("startup")
    async def on_start(ctx: Context):
        interrupted = services.executions.recover_interrupted(name)
        if interrupted:
            observability.event("marked interrupted executions from the previous run", agent=name, count=len(interrupted))

    @agent.on_event("shutdown")
    async def on_stop(ctx: Context):
        stopping = services.executions.shutdown()
        observability.event("shutting down", agent=name, in_flight_cancelled=stopping)

    agent.include(protocol, publish_manifest=True)
    return agent
