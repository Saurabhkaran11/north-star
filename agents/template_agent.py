"""Template: copy this file to start a new agent.

1. Copy to agents/<your_agent>.py and rename KEY, NAME, PORT and DESCRIPTION.
2. Add NORTHSTAR_<KEY>_SEED to your .env (any long random phrase; it fixes the address).
3. Put your logic in `handle`. It receives the user's text and returns the reply text.
   To message another agent, `probe = await call(address, text)` and read `probe.text`.
4. Run it:  python -m agents.<your_agent>
5. Open the Agent Inspector link it prints, connect the mailbox, and it is live on ASI:One.
"""

from __future__ import annotations

from northstar import config
from northstar.chat import make_chat_agent

KEY = "template"  # reads NORTHSTAR_TEMPLATE_SEED
NAME = "northstar-template"
PORT = 8100
DESCRIPTION = "Echoes what you send. A starting point for new agents."


async def handle(text: str, call) -> str:
    return f"You said: {text}"


def build(seed: str | None = None, mailbox: bool | None = None):
    return make_chat_agent(
        name=NAME,
        seed=seed or config.seed_for(KEY),
        port=PORT,
        handler=handle,
        description=DESCRIPTION,
        mailbox=mailbox,
    )


if __name__ == "__main__":
    build().run()
