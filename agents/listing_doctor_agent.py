"""Listing Doctor agent: paste a draft listing, get a clearer one back."""

from __future__ import annotations

import os

import asyncio

from northstar import config, reliability
from northstar.chat import make_chat_agent
from northstar.listing_doctor import rewrite_listing
from northstar.llm import LLM, LLMError, default_llm
from northstar.runtime import Services, audit, build_services

KEY = "doctor"
NAME = "northstar-listing-doctor"
PORT = 8102
DESCRIPTION = (
    "Paste your marketplace listing. Get a clearer title, one-line job and a test prompt "
    "buyers can check, plus the claims you still need to prove."
)


def build(seed: str | None = None, mailbox: bool | None = None, llm: LLM | None = None,
          services: Services | None = None, trusted_gateways: set[str] | None = None):
    llm = llm or default_llm()
    services = services or build_services()
    repo = services.repo

    async def handle(text: str, call) -> str:
        owner = reliability.current().owner
        try:
            scorecards = await asyncio.to_thread(repo.latest_scorecards)
            reply = await rewrite_listing(llm, text, scorecards, repo=repo, owner=owner)
        except LLMError as e:
            return f"Your listing is unchanged: {e.plain}. Send it again in a minute."
        audit(repo, "listing.rewritten", target=owner)
        return reply

    return make_chat_agent(
        name=NAME,
        seed=seed or config.seed_for(KEY),
        port=PORT,
        handler=handle,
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
