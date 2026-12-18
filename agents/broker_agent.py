"""Broker agent: state a need and a budget, get one result and a receipt."""

from __future__ import annotations

import os

from northstar import config, store
from northstar.broker import run_broker
from northstar.chat import make_chat_agent
from northstar.llm import LLM, default_llm

KEY = "broker"
NAME = "northstar-broker"
PORT = 8103
DESCRIPTION = (
    "Tell me what you need and your budget. I hire the best-scoring agents for each part "
    "and return one result with a receipt naming every agent used and who made it."
)


def build(seed: str | None = None, mailbox: bool | None = None, llm: LLM | None = None, timeout_s: float | None = None):
    llm = llm or default_llm()

    async def handle(text: str, call) -> str:
        # Read both files per request so new registry entries and scorecards apply at once.
        return await run_broker(
            call, llm, store.load_registry(), store.load_scorecards(), text, record=store.save_job
        )

    return make_chat_agent(
        name=NAME,
        seed=seed or config.seed_for(KEY),
        port=PORT,
        handler=handle,
        description=DESCRIPTION,
        readme_path=str(config.REPO_ROOT / "agents" / "readmes" / "broker.md"),
        handle=os.environ.get("NORTHSTAR_BROKER_HANDLE", "northstar-broker"),
        avatar_url=os.environ.get("NORTHSTAR_AVATAR_URL"),
        mailbox=mailbox,
        timeout_s=timeout_s or config.PROBE_TIMEOUT_S,
    )


if __name__ == "__main__":
    build().run()
