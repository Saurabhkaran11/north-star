"""Listing Doctor agent: paste a draft listing, get a clearer one back."""

from __future__ import annotations

import os

from northstar import config, store
from northstar.chat import make_chat_agent
from northstar.listing_doctor import rewrite_listing
from northstar.llm import LLM, LLMError, default_llm

KEY = "doctor"
NAME = "northstar-listing-doctor"
PORT = 8102
DESCRIPTION = (
    "Paste your marketplace listing. Get a clearer title, one-line job and a test prompt "
    "buyers can check, plus the claims you still need to prove."
)


def build(seed: str | None = None, mailbox: bool | None = None, llm: LLM | None = None):
    llm = llm or default_llm()

    async def handle(text: str, call) -> str:
        try:
            return await rewrite_listing(llm, text, store.load_scorecards())
        except LLMError as e:
            return f"I could not rewrite the listing right now ({e.kind}). Please try again."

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
    )


if __name__ == "__main__":
    build().run()
