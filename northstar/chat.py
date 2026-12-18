"""The agent template: everything a Fetch.ai uAgent needs to chat on ASI:One.

`make_chat_agent` builds an agent that speaks the Agent Chat Protocol. You supply one
function, `handler(text, call) -> reply`, and get acknowledgement, error handling and
agent-to-agent calls for free. See agents/template_agent.py for the smallest example.
"""

from __future__ import annotations

import asyncio
import time
from collections.abc import Awaitable, Callable

from uagents import Agent, Context, Protocol
from uagents_core.contrib.protocols.chat import (
    ChatAcknowledgement,
    ChatMessage,
    EndSessionContent,
    TextContent,
    chat_protocol_spec,
)
from uagents_core.types import DeliveryStatus

from . import config
from .scoring import Probe

# handler(text, call) -> reply text. `call(address, text)` messages another agent and waits.
Handler = Callable[[str, Callable[[str, str], Awaitable[Probe]]], Awaitable[str]]


class AgentCaller:
    """Send a chat message to another agent and wait for its text reply.

    The chat protocol answers in two steps (an acknowledgement, then a separate message),
    so we park a future per target address and the message handler fills it in.
    """

    def __init__(self, timeout_s: float = config.PROBE_TIMEOUT_S):
        self.timeout_s = timeout_s
        self._pending: dict[str, asyncio.Future[str]] = {}
        self._locks: dict[str, asyncio.Lock] = {}

    async def call(self, ctx: Context, address: str, text: str) -> Probe:
        # One conversation per target at a time, so a reply can only belong to one caller.
        lock = self._locks.setdefault(address, asyncio.Lock())
        async with lock:
            future: asyncio.Future[str] = asyncio.get_running_loop().create_future()
            self._pending[address] = future
            started = time.monotonic()
            try:
                status = await ctx.send(address, ChatMessage([TextContent(text)]))
                if status.status == DeliveryStatus.FAILED:
                    return Probe(replied=False, error=f"could not deliver: {status.detail}")
                reply = await asyncio.wait_for(future, self.timeout_s)
                return Probe(replied=True, latency_s=time.monotonic() - started, text=reply)
            except asyncio.TimeoutError:
                return Probe(replied=False, error=f"no reply within {self.timeout_s:.0f}s")
            finally:
                self._pending.pop(address, None)

    def resolve(self, sender: str, text: str) -> bool:
        """True if this incoming message was a reply we were waiting for."""
        future = self._pending.get(sender)
        if future is None or future.done():
            return False
        future.set_result(text)
        return True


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
    caller = AgentCaller(timeout_s=timeout_s)
    protocol = Protocol(spec=chat_protocol_spec)

    @protocol.on_message(ChatMessage)
    async def on_chat(ctx: Context, sender: str, msg: ChatMessage):
        await ctx.send(sender, ChatAcknowledgement(acknowledged_msg_id=msg.msg_id))
        text = msg.text().strip()
        if not text:
            return  # session-start and other content-free messages
        if caller.resolve(sender, text):
            return  # a reply to a call we made, not a new request
        try:
            reply = await handler(text, lambda address, body: caller.call(ctx, address, body))
        except Exception:
            ctx.logger.exception("handler failed")
            reply = "That request failed on my side and nothing was saved. Send it again."
        await ctx.send(sender, ChatMessage([TextContent(reply), EndSessionContent()]))

    @protocol.on_message(ChatAcknowledgement)
    async def on_ack(ctx: Context, sender: str, msg: ChatAcknowledgement):
        pass

    agent.include(protocol, publish_manifest=True)
    return agent
