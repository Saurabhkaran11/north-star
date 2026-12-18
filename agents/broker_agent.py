"""Broker agent: state a need and a budget, get one result and a receipt."""

from __future__ import annotations

import os

from northstar import config
from northstar.chat import make_chat_agent
from northstar.handlers import AGENT_NAMES, broker_handler
from northstar.llm import LLM, default_llm
from northstar.runtime import Services, build_services

KEY = "broker"
NAME = AGENT_NAMES[KEY]
PORT = 8103
DESCRIPTION = (
    "Tell me what you need and your budget. I hire the best-scoring agents for each part "
    "and return one result with a receipt naming every agent used and who made it."
)


def build(seed: str | None = None, mailbox: bool | None = None, llm: LLM | None = None, timeout_s: float | None = None,
          services: Services | None = None, trusted_gateways: set[str] | None = None,
          approval: str | None = None, retries: int | None = None):
    llm = llm or default_llm()
    services = services or build_services()
    return make_chat_agent(
        name=NAME,
        seed=seed or config.seed_for(KEY),
        port=PORT,
        handler=broker_handler(services, llm, approval=approval, retries=retries),
        description=DESCRIPTION,
        readme_path=str(config.REPO_ROOT / "agents" / "readmes" / "broker.md"),
        handle=os.environ.get("NORTHSTAR_BROKER_HANDLE", "northstar-broker"),
        avatar_url=os.environ.get("NORTHSTAR_AVATAR_URL"),
        mailbox=mailbox,
        timeout_s=timeout_s or config.PROBE_TIMEOUT_S,
        services=services,
        trusted_gateways=trusted_gateways,
    )


if __name__ == "__main__":
    build().run()
