"""Inspector agent: paste an agent address and a test prompt, get a scorecard."""

from __future__ import annotations

import os

from northstar import config, store
from northstar.chat import make_chat_agent
from northstar.inspector import HELP, inspect, parse_request
from northstar.llm import LLM, default_llm

KEY = "inspector"
NAME = "northstar-inspector"
PORT = 8101
DESCRIPTION = (
    "Tests any agent before you buy it. Send an agent address, its claim and a test prompt; "
    "get a score out of 100 for uptime, speed, answer quality and consistency."
)


def build(seed: str | None = None, mailbox: bool | None = None, llm: LLM | None = None, timeout_s: float | None = None):
    llm = llm or default_llm()

    async def handle(text: str, call) -> str:
        request = parse_request(text)
        if request is None:
            return HELP
        card = await inspect(call, llm, request)
        if card.graded:
            store.save_scorecard(card.to_dict())  # the Broker and Listing Doctor read these
        return card.to_text()

    return make_chat_agent(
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
    )


if __name__ == "__main__":
    build().run()
