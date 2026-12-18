"""Message the three agents that are actually running on this machine and print their replies.

Unlike local_smoke.py (which starts its own copies with an offline model), this talks to the
live processes on ports 8101-8103 with whatever model credentials they have. It needs no
mailbox: this client reaches them directly, and they find it through the Almanac API.

Run the three agents first, then:  python scripts/live_check.py
"""

from __future__ import annotations

import asyncio
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from uagents import Agent, Context, Protocol  # noqa: E402
from uagents.crypto import Identity  # noqa: E402
from uagents.resolver import RulesBasedResolver  # noqa: E402
from uagents_core.contrib.protocols.chat import (  # noqa: E402
    ChatAcknowledgement,
    ChatMessage,
    TextContent,
    chat_protocol_spec,
)

from northstar import config  # noqa: E402

PORT = 8190
TEST_PROMPT = "Give me a shop name for a winter pop-up"


def live_address(key: str) -> str:
    return Identity.from_seed(config.seed_for(key), 0).address


INSPECTOR, DOCTOR, BROKER = (live_address(k) for k in ("inspector", "doctor", "broker"))

client = Agent(
    name="northstar-live-check",
    seed="northstar live check client",
    port=PORT,
    endpoint=[f"http://127.0.0.1:{PORT}/submit"],
    resolve=RulesBasedResolver(
        {
            INSPECTOR: "http://127.0.0.1:8101/submit",
            DOCTOR: "http://127.0.0.1:8102/submit",
            BROKER: "http://127.0.0.1:8103/submit",
        }
    ),
)
proto = Protocol(spec=chat_protocol_spec)

STEPS = [
    ("Inspector (it tests this client, which answers the test prompt)", INSPECTOR, f"{client.address}\nclaim: Invents shop names\nprompt: {TEST_PROMPT}"),
    ("Listing Doctor", DOCTOR, "SuperNamer 3000 - the best and fastest namer, works for any business! Price: 10 credits"),
    ("Broker", BROKER, "I need a shop name and flyer text for my winter pop-up. Budget: 40 credits"),
]


async def send_step(ctx: Context, index: int):
    label, address, text = STEPS[index]
    ctx.storage.set("step", index)
    print(f"\n{'=' * 72}\n{label}\n{'=' * 72}\nSent:\n{text}\n\nReply:", flush=True)
    await ctx.send(address, ChatMessage([TextContent(text)]))


@client.on_event("startup")
async def start(ctx: Context):
    await asyncio.sleep(6)  # give the Almanac API time to list this client, so replies can find it
    await send_step(ctx, 0)


@proto.on_message(ChatMessage)
async def on_message(ctx: Context, sender: str, msg: ChatMessage):
    await ctx.send(sender, ChatAcknowledgement(acknowledged_msg_id=msg.msg_id))
    text = msg.text().strip()
    if sender == INSPECTOR and text == TEST_PROMPT:
        # The Inspector is testing us: behave like a working marketplace agent.
        await ctx.send(sender, ChatMessage([TextContent("A shop name for your winter pop-up: Frost & Found.")]))
        return
    print(text, flush=True)
    index = ctx.storage.get("step")
    if index + 1 < len(STEPS):
        await send_step(ctx, index + 1)
    else:
        print("\nLIVE CHECK FINISHED", flush=True)
        os._exit(0)


@proto.on_message(ChatAcknowledgement)
async def on_ack(ctx: Context, sender: str, msg: ChatAcknowledgement):
    pass


client.include(proto)

if __name__ == "__main__":
    client.run()
