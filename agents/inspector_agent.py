"""Inspector agent: paste an agent address and a test prompt, get a scorecard."""

from __future__ import annotations

import os

import asyncio
import re

from northstar import config, reliability
from northstar.chat import make_chat_agent
from northstar.inspector import ADDRESS_RE, HELP, InspectRejected, history_text, inspect, parse_request, trend_line
from northstar.llm import LLM, default_llm
from northstar.runtime import Services, audit, build_services

KEY = "inspector"
NAME = "northstar-inspector"
PORT = 8101
DESCRIPTION = (
    "Tests any agent before you buy it. Send an agent address, its claim and a test prompt; "
    "get a score out of 100 for uptime, speed, answer quality and consistency."
)


def build(seed: str | None = None, mailbox: bool | None = None, llm: LLM | None = None, timeout_s: float | None = None,
          services: Services | None = None, trusted_gateways: set[str] | None = None):
    llm = llm or default_llm()
    services = services or build_services()
    repo = services.repo
    own: dict[str, str] = {}

    async def handle(text: str, call) -> str:
        ctx = reliability.current()
        history = re.fullmatch(r"\s*history\s+(\S+)\s*", text, re.I)
        if history and ADDRESS_RE.fullmatch(history.group(1)):
            return history_text(history.group(1), await asyncio.to_thread(repo.scorecard_history, history.group(1), 10))
        request = parse_request(text)
        if request is None:
            return HELP
        try:
            card = await inspect(call, llm, request, verify_identity=True, own_address=own.get("address"), correlation_id=ctx.correlation_id)
        except InspectRejected as e:
            audit(repo, "inspect.rejected", target=request.address, outcome="rejected")
            return str(e)
        previous = await asyncio.to_thread(repo.scorecard_history, request.address, 1)
        # Every run is kept as history. Only a graded run becomes the agent's current score,
        # which the Broker and Listing Doctor read.
        await asyncio.to_thread(repo.save_scorecard, card.to_dict(), card.graded)
        services.executions.event(ctx.execution_id, "scored", total=card.total, graded=card.graded, replies=card.replies, runs=card.runs)
        audit(repo, "inspect.completed", target=request.address, total=card.total, graded=card.graded)
        trend = trend_line(card, previous[0] if previous else None)
        return card.to_text() + (f"\n{trend}" if trend else "")

    agent = make_chat_agent(

        name=NAME,
        seed=seed or config.seed_for(KEY),
        port=PORT,
        handler=handle,
        description=DESCRIPTION,
        readme_path=str(config.REPO_ROOT / "agents" / "readmes" / "inspector.md"),
        handle=os.environ.get("NORTHSTAR_INSPECTOR_HANDLE", "northstar-inspector"),
        avatar_url=os.environ.get("NORTHSTAR_AVATAR_URL"),
        mailbox=mailbox,
        timeout_s=timeout_s or config.PROBE_TIMEOUT_S,
        services=services,
        trusted_gateways=trusted_gateways,
    )
    own["address"] = agent.address
    return agent


if __name__ == "__main__":
    build().run()
