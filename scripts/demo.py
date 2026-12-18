"""Walk-through demo on this machine: real agent-to-agent messaging, offline model.

Three stand-in marketplace agents (one good, one broken, one silent) are tested by the
Inspector, a listing goes through the Listing Doctor, and the Broker runs a job.
The offline model uses keyword heuristics, so the wording of "Why" lines and rewrites is
crude; the message flow, rubric maths, budget rules and receipt are the real code.

Run:  python scripts/demo.py
"""

from __future__ import annotations

import json
import os
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
# Set NORTHSTAR_DATA_DIR yourself to keep the results, for example to show them on the dashboard.
os.environ.setdefault("NORTHSTAR_DATA_DIR", tempfile.mkdtemp(prefix="northstar-demo-"))

from uagents import Agent, Bureau, Context, Protocol  # noqa: E402
from uagents_core.contrib.protocols.chat import (  # noqa: E402
    ChatAcknowledgement,
    ChatMessage,
    TextContent,
    chat_protocol_spec,
)

from agents import broker_agent, inspector_agent, listing_doctor_agent  # noqa: E402
from northstar import config  # noqa: E402
from northstar.fake import FakeLLM  # noqa: E402

TIMEOUT_S = 5.0


def stand_in(name: str, reply: str | None) -> Agent:
    """Someone else's marketplace agent. reply=None means it never answers."""
    agent = Agent(name=name, seed=f"northstar demo {name}")
    proto = Protocol(spec=chat_protocol_spec)

    @proto.on_message(ChatMessage)
    async def on_chat(ctx: Context, sender: str, msg: ChatMessage):
        await ctx.send(sender, ChatAcknowledgement(acknowledged_msg_id=msg.msg_id))
        if reply is not None and msg.text().strip():
            await ctx.send(sender, ChatMessage([TextContent(reply)]))

    @proto.on_message(ChatAcknowledgement)
    async def on_ack(ctx: Context, sender: str, msg: ChatAcknowledgement):
        pass

    agent.include(proto)
    return agent


namer = stand_in("shop-namer", "A shop name for your winter pop-up: Frost & Found.")
flyer = stand_in("flyer-writer", "Rate limit exceeded. Please try again later.")
planner = stand_in("week-planner", None)

fake = dict(mailbox=False, llm=FakeLLM())
inspector = inspector_agent.build(seed="northstar demo inspector", timeout_s=TIMEOUT_S, **fake)
doctor = listing_doctor_agent.build(seed="northstar demo doctor", **fake)
broker = broker_agent.build(seed="northstar demo broker", timeout_s=TIMEOUT_S, **fake)

config.REGISTRY_PATH.parent.mkdir(parents=True, exist_ok=True)
config.REGISTRY_PATH.write_text(
    json.dumps(
        [
            {"name": "Shop Namer", "address": namer.address, "creator": "Lena", "capability": "invents a shop name for a winter pop-up", "price": 10},
            {"name": "Flyer Writer", "address": flyer.address, "creator": "Omar", "capability": "writes flyer text for a shop", "price": 20},
            {"name": "Week Planner", "address": planner.address, "creator": "Mei", "capability": "writes an opening-week plan for a shop", "price": 30},
        ]
    )
)

STEPS = [
    ("1. Inspector tests a working agent", inspector.address, f"{namer.address}\nclaim: Invents shop names\nprompt: Give me a shop name for a winter pop-up"),
    ("2. Inspector tests an agent that answers with an error", inspector.address, f"{flyer.address}\nclaim: Writes flyer text\nprompt: Write flyer text for a winter pop-up shop"),
    ("3. Inspector tests an agent that never answers", inspector.address, f"{planner.address}\nclaim: Writes opening-week plans\nprompt: Write an opening-week plan for a winter pop-up shop"),
    ("4. Listing Doctor reviews a seller's draft", doctor.address, f"SuperNamer 3000 - the best and fastest namer, works for any business!\nAddress: {namer.address}\nPrice: 10 credits"),
    ("5. Broker runs a job with a 40-credit budget", broker.address, "I need a shop name, flyer text and an opening-week plan for my winter pop-up. Budget: 40 credits"),
]

buyer = Agent(name="buyer", seed="northstar demo buyer")
buyer_proto = Protocol(spec=chat_protocol_spec)


async def send_step(ctx: Context, index: int):
    label, address, text = STEPS[index]
    ctx.storage.set("step", index)
    print(f"\n{'=' * 72}\n{label}\n{'=' * 72}\nBuyer sends:\n{text}\n\nReply:")
    await ctx.send(address, ChatMessage([TextContent(text)]))


@buyer.on_event("startup")
async def start(ctx: Context):
    await send_step(ctx, 0)


@buyer_proto.on_message(ChatMessage)
async def on_reply(ctx: Context, sender: str, msg: ChatMessage):
    index = ctx.storage.get("step")
    print(msg.text())
    if index + 1 < len(STEPS):
        await send_step(ctx, index + 1)
    else:
        print(f"\nSaved scorecards: {len(json.loads(config.SCORECARDS_PATH.read_text()))}")
        sys.stdout.flush()
        os._exit(0)


@buyer_proto.on_message(ChatAcknowledgement)
async def on_ack(ctx: Context, sender: str, msg: ChatAcknowledgement):
    pass


buyer.include(buyer_proto)

if __name__ == "__main__":
    Bureau(agents=[namer, flyer, planner, inspector, doctor, broker, buyer], port=8198, log_level="WARNING").run()
