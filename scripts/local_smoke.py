"""Local end-to-end check: real uAgents messaging on this machine, offline FakeLLM, no Agentverse.

A buyer agent asks the Inspector to test two targets (one answers, one stays silent), then
asks the Broker to do a job with them, and the Listing Doctor to rewrite a draft. Prints each
reply and exits non-zero on failure. Set NORTHSTAR_DATABASE_URL to run it on a migrated database.

Run:  python scripts/local_smoke.py
"""

from __future__ import annotations

import os
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
os.environ["NORTHSTAR_DATA_DIR"] = tempfile.mkdtemp(prefix="northstar-smoke-")

from uagents import Agent, Bureau, Context, Protocol  # noqa: E402
from uagents_core.contrib.protocols.chat import (  # noqa: E402
    ChatAcknowledgement,
    ChatMessage,
    TextContent,
    chat_protocol_spec,
)

from agents import broker_agent, inspector_agent, listing_doctor_agent  # noqa: E402
from northstar.fake import FakeLLM  # noqa: E402
from northstar.repo import get_repository, parse_registry  # noqa: E402

TIMEOUT_S = 4.0


def simple_agent(name: str, reply: str | None) -> Agent:
    """A stand-in for someone else's agent. reply=None means it never answers."""
    agent = Agent(name=name, seed=f"northstar smoke {name}")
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


good = simple_agent("good-namer", "A shop name for your winter pop-up: Frost & Found.")
silent = simple_agent("silent-flyer", None)
inspector = inspector_agent.build(seed="northstar smoke inspector", mailbox=False, llm=FakeLLM(), timeout_s=TIMEOUT_S)
broker = broker_agent.build(seed="northstar smoke broker", mailbox=False, llm=FakeLLM(), timeout_s=TIMEOUT_S)

for entry in parse_registry([
    {"name": "Good Namer", "address": good.address, "creator": "Lena", "capability": "invents a shop name for a winter pop-up", "price": 10},
    {"name": "Silent Flyer", "address": silent.address, "creator": "Omar", "capability": "writes flyer text for a shop", "price": 20},
]):
    get_repository().upsert_agent(entry)
doctor = listing_doctor_agent.build(seed="northstar smoke doctor", mailbox=False, llm=FakeLLM())

STEPS = [
    ("inspect good agent", inspector.address, f"{good.address}\nclaim: Invents shop names\nprompt: Give me a shop name for a winter pop-up", ["North Star score: 100/100"]),
    ("inspect silent agent", inspector.address, f"{silent.address}\nclaim: Writes flyers\nprompt: Write flyer text", ["North Star score: 0/100", "did not answer"]),
    ("broker job", broker.address, "I need a shop name and flyer text for my winter pop-up. Budget: 40 credits", ["Frost & Found", "| Good Namer | Lena | 10 | 100/100 | answered", "| Silent Flyer | Omar | 20 | 0/100 | no answer"]),
    ("listing doctor", doctor.address, "SuperNamer 3000 - the best and fastest namer, works for any business! Price: 10 credits", ["SuperNamer"]),
]

buyer = Agent(name="buyer", seed="northstar smoke buyer")
buyer_proto = Protocol(spec=chat_protocol_spec)
failures: list[str] = []


async def send_step(ctx: Context, index: int):
    label, address, text, _ = STEPS[index]
    ctx.storage.set("step", index)
    print(f"\n=== {label} ===\n> {text}\n")
    await ctx.send(address, ChatMessage([TextContent(text)]))


@buyer.on_event("startup")
async def start(ctx: Context):
    await send_step(ctx, 0)


@buyer_proto.on_message(ChatMessage)
async def on_reply(ctx: Context, sender: str, msg: ChatMessage):
    index = ctx.storage.get("step")
    label, _, _, expected = STEPS[index]
    reply = msg.text()
    print(reply)
    for needle in expected:
        if needle not in reply:
            failures.append(f"{label}: expected to find {needle!r}")
    if index + 1 < len(STEPS):
        await send_step(ctx, index + 1)
    else:
        print("\nSMOKE " + ("FAILED:\n" + "\n".join(failures) if failures else "PASSED"))
        sys.stdout.flush()
        os._exit(1 if failures else 0)


@buyer_proto.on_message(ChatAcknowledgement)
async def on_ack(ctx: Context, sender: str, msg: ChatAcknowledgement):
    pass


buyer.include(buyer_proto)

if __name__ == "__main__":
    bureau = Bureau(agents=[good, silent, inspector, broker, doctor, buyer], port=8199, log_level="WARNING")
    bureau.run()
