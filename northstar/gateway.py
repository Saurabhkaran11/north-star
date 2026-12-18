"""Web gateway: lets the web app talk to the three agents over the chat protocol.

The browser cannot speak the Agent Chat Protocol, so this small agent does it on the
page's behalf: one REST call in, one chat message out, the agent's reply back.

The REST port listens on every interface (a uAgents default), so `/ask` requires the
shared `token` the web server holds. Without it a request is refused.
"""

from __future__ import annotations

import hmac
import time

from uagents import Agent, Context, Model, Protocol
from uagents_core.contrib.protocols.chat import ChatAcknowledgement, ChatMessage, MetadataContent, TextContent, chat_protocol_spec
from uagents_core.types import DeliveryStatus

from . import observability
from .chat import AgentCaller

# The Inspector tests an agent twice and each test can wait a full minute.
ASK_TIMEOUT_S = 150.0


class AskRequest(Model):
    tool: str  # "inspector" | "doctor" | "broker"
    text: str
    token: str = ""  # shared secret between the web server and this gateway
    user: str = ""  # the authenticated web user this request is for
    correlation_id: str = ""


class AskResponse(Model):
    ok: bool
    reply: str
    seconds: float


class SubmitRequest(Model):
    """Start, answer or cancel an execution the web app has already recorded."""

    tool: str
    text: str
    execution_id: str
    action: str = "run"  # "run" | "decide" | "cancel"
    token: str = ""


class SubmitResponse(Model):
    ok: bool
    error: str = ""


def build_gateway(targets: dict[str, str], *, seed: str, timeout_s: float = ASK_TIMEOUT_S, token: str | None = None, **agent_kwargs) -> Agent:
    """`targets` maps a tool name to that agent's address. When `token` is given, `/ask`
    only serves requests that carry it."""
    agent = Agent(name="northstar-web", seed=seed, handle_messages_concurrently=True, **agent_kwargs)
    caller = AgentCaller(timeout_s=timeout_s)
    protocol = Protocol(spec=chat_protocol_spec)

    @protocol.on_message(ChatMessage)
    async def on_chat(ctx: Context, sender: str, msg: ChatMessage):
        await ctx.send(sender, ChatAcknowledgement(acknowledged_msg_id=msg.msg_id))
        text = msg.text().strip()
        if text:
            caller.resolve(sender, text)  # anything that is not a reply we await is ignored

    @protocol.on_message(ChatAcknowledgement)
    async def on_ack(ctx: Context, sender: str, msg: ChatAcknowledgement):
        pass

    @agent.on_rest_post("/ask", AskRequest, AskResponse)
    async def ask(ctx: Context, req: AskRequest) -> AskResponse:
        if token is not None and not hmac.compare_digest(req.token.encode(), token.encode()):
            observability.metrics.inc("gateway_refused_total", reason="bad_token")
            return AskResponse(ok=False, reply="Request refused.", seconds=0.0)
        address = targets.get(req.tool)
        if address is None:
            return AskResponse(ok=False, reply=f"Unknown tool: {req.tool}", seconds=0.0)
        started = time.monotonic()
        metadata = {k: v for k, v in (("x-correlation-id", req.correlation_id), ("x-user", req.user)) if v}
        probe = await caller.call(ctx, address, req.text, metadata=metadata or None)
        seconds = time.monotonic() - started
        if not probe.replied:
            return AskResponse(ok=False, reply=f"The agent did not answer ({probe.error}).", seconds=seconds)
        return AskResponse(ok=True, reply=probe.text, seconds=seconds)

    @agent.on_rest_post("/submit-execution", SubmitRequest, SubmitResponse)
    async def submit(ctx: Context, req: SubmitRequest) -> SubmitResponse:
        """Hand the work over and return at once. Nothing waits here, so one person's slow
        request never holds up another's; the result is read from storage."""
        if token is not None and not hmac.compare_digest(req.token.encode(), token.encode()):
            observability.metrics.inc("gateway_refused_total", reason="bad_token")
            return SubmitResponse(ok=False, error="Request refused.")
        address = targets.get(req.tool)
        if address is None:
            return SubmitResponse(ok=False, error=f"Unknown tool: {req.tool}")
        metadata = {"x-execution-id": req.execution_id, "x-action": req.action}
        status = await ctx.send(address, ChatMessage([TextContent(req.text), MetadataContent(metadata)]))
        if status.status == DeliveryStatus.FAILED:
            return SubmitResponse(ok=False, error="That agent is not running.")
        return SubmitResponse(ok=True)

    agent.include(protocol)
    return agent
