"""Listing Doctor agent: paste a draft listing, get a clearer one back."""

from __future__ import annotations

import os

from northstar import config
from northstar.chat import make_chat_agent
from northstar.handlers import AGENT_NAMES, doctor_handler
from northstar.llm import LLM, default_llm
from northstar.runtime import Services, build_services

KEY = "doctor"
NAME = AGENT_NAMES[KEY]
PORT = 8102
DESCRIPTION = (
    "Paste your marketplace listing. Get a clearer title, one-line job and a test prompt "
    "buyers can check, plus the claims you still need to prove."
)


def build(seed: str | None = None, mailbox: bool | None = None, llm: LLM | None = None,
          services: Services | None = None, trusted_gateways: set[str] | None = None):
    llm = llm or default_llm()
    services = services or build_services()
    return make_chat_agent(
        name=NAME,
        seed=seed or config.seed_for(KEY),
        port=PORT,
        handler=doctor_handler(services, llm),
        description=DESCRIPTION,
        readme_path=str(config.REPO_ROOT / "agents" / "readmes" / "doctor.md"),
        handle=os.environ.get("NORTHSTAR_DOCTOR_HANDLE", "northstar-doctor"),
        avatar_url=os.environ.get("NORTHSTAR_AVATAR_URL"),
        mailbox=mailbox,
        services=services,
        trusted_gateways=trusted_gateways,
    )


if __name__ == "__main__":
    build().run()
