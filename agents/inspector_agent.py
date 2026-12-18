"""Inspector agent: paste an agent address and a test prompt, get a scorecard."""

from __future__ import annotations

import os

from northstar import config
from northstar.chat import make_chat_agent
from northstar.handlers import AGENT_NAMES, inspector_handler
from northstar.llm import LLM, default_llm
from northstar.runtime import Services, build_services

KEY = "inspector"
NAME = AGENT_NAMES[KEY]
PORT = 8101
DESCRIPTION = (
    "Tests any agent before you buy it. Send an agent address, its claim and a test prompt; "
    "get a score out of 100 for uptime, speed, answer quality and consistency."
)


def build(seed: str | None = None, mailbox: bool | None = None, llm: LLM | None = None, timeout_s: float | None = None,
          services: Services | None = None, trusted_gateways: set[str] | None = None):
    llm = llm or default_llm()
    services = services or build_services()
    own: dict[str, str] = {}

    agent = make_chat_agent(
        name=NAME,
        seed=seed or config.seed_for(KEY),
        port=PORT,
        handler=inspector_handler(services, llm, lambda: own.get("address")),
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
