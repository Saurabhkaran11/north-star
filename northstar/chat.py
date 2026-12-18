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
from collections.abc import Callable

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
from .pipeline import Handler, process
from .runtime import Services, build_services
from .scoring import Probe

LATE_REPLY_WINDOW_S = 300.0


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

    async def on_web_execution(ctx: Context, sender: str, text: str, metadata: dict[str, str]) -> None:
        """Work our own web app started. It wrote the execution record before sending this, and
        naming this sender in that record is the proof: only a process that can write to our
        storage could have done so. The answer goes into the record, not into a chat reply."""
        execution_id, action = metadata["x-execution-id"], metadata.get("x-action", "run")
        record = await asyncio.to_thread(services.repo.get_execution, execution_id)
        if not record or record["agent"] != name or record["sender"] != sender:
            observability.event("message for an unknown execution ignored", level=30, agent=name)
            return
        if action == "cancel":
            services.executions.cancel_one(execution_id)
            return
        resumed = action == "decide"
        if not services.repo.claim_execution(execution_id, ("awaiting_approval",) if resumed else ("received",), "running"):
            return  # delivered twice, or cancelled before it got here
        req = reliability.RequestContext(correlation_id=record["correlation_id"], execution_id=execution_id, agent=name,
                                         sender=sender, owner=record["owner"], resumed=resumed)
        await process(name=name, text=text, req=req, services=services, handler=handler,
                      call=lambda address, body: caller.call(ctx, address, body), logger=ctx.logger)

    @protocol.on_message(ChatMessage)
    async def on_chat(ctx: Context, sender: str, msg: ChatMessage):
        await ctx.send(sender, ChatAcknowledgement(acknowledged_msg_id=msg.msg_id))
        text = msg.text().strip()
        if not text:
            return  # session-start and other content-free messages
        metadata = _metadata(msg)
        if metadata.get("x-execution-id"):
            return await on_web_execution(ctx, sender, text, metadata)
        if caller.resolve(sender, text):
            return  # a reply to a call we made, not a new request
        req = request_context(agent=name, sender=sender, msg_id=str(msg.msg_id), metadata=metadata, trusted=trusted)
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
