"""The North Star web app: test an agent, fix a listing, hire for a job, see every result.

  python scripts/webapp.py           talks to the three agents already running on this
                                     machine (ports 8101-8103), with their real model
  python scripts/webapp.py --demo    self-contained: starts its own copies of the agents
                                     with an offline model, plus three sample agents

Then open http://127.0.0.1:8200. The page is served on this machine only.

Access control: set NORTHSTAR_API_KEYS (user:role:sha256 entries, see docs/DEPLOYMENT.md) and
every /api call needs `Authorization: Bearer <key>`. Roles: viewer reads, operator also runs
the tools, admin also sees everyone's receipts, metrics and the audit log. With no keys set
the app is open to this machine only, as before.
"""

from __future__ import annotations

import json
import os
import secrets
import socket
import sys
import tempfile
import threading
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
DEMO = "--demo" in sys.argv
if DEMO:
    os.environ.setdefault("NORTHSTAR_DATA_DIR", tempfile.mkdtemp(prefix="northstar-web-demo-"))
    os.environ.pop("NORTHSTAR_DATABASE_URL", None)  # the demo is self-contained: files only

from uagents import Agent, Bureau, Context, Protocol  # noqa: E402
from uagents.crypto import Identity  # noqa: E402
from uagents.resolver import RulesBasedResolver  # noqa: E402
from uagents_core.contrib.protocols.chat import (  # noqa: E402
    ChatAcknowledgement,
    ChatMessage,
    TextContent,
    chat_protocol_spec,
)

from northstar import config, observability, security, webapi  # noqa: E402
from northstar.gateway import build_gateway  # noqa: E402
from northstar.handlers import AGENT_NAMES  # noqa: E402
from northstar.repo import get_repository  # noqa: E402

WEB_PORT = int(os.environ.get("NORTHSTAR_WEB_PORT", "8200"))
GATEWAY_PORT = int(os.environ.get("NORTHSTAR_GATEWAY_PORT", "8104"))
TOOLS = webapi.TOOLS

# "background": work carries on after the request that started it, so it can be watched and cancelled.
STATE: dict = {"mode": "demo" if DEMO else "live", "agents": {}, "samples": {}, "background": True}

# Known only to this process and the gateway it starts: nothing else can use the gateway.
GATEWAY_TOKEN = secrets.token_urlsafe(32)
KEY_TABLE = security.parse_key_table(os.environ.get("NORTHSTAR_API_KEYS", ""))
AUTH_REQUIRED = bool(KEY_TABLE) or os.environ.get("NORTHSTAR_AUTH") == "required"
LIMITER = security.RateLimiter(config.RATE_PER_MINUTE, per_s=60.0)


def principal_for(header: str | None) -> security.Principal | None:
    """Who is calling. Keys come from NORTHSTAR_API_KEYS or the users table."""
    if not AUTH_REQUIRED:
        return security.ANONYMOUS_LOCAL
    token = security.bearer(header)
    found = security.authenticate(token, KEY_TABLE)
    if found is None and token:
        user = get_repository().get_user_by_hash(security.hash_key(token))
        if user and user.get("role") in security.ROLES:
            found = security.Principal(user["id"], user["role"])
    return found


def gateway_address() -> str:
    seed = "northstar web demo gateway" if DEMO else os.environ.get("NORTHSTAR_WEB_SEED", "northstar web gateway on this machine")
    return Identity.from_seed(seed, 0).address


GATEWAY_ADDRESS = gateway_address()
DEMO_TIMEOUT_S = 6.0  # the sample agent that never answers should not hold a visitor for a minute
STARTING = "The agents are still starting. Try again in a few seconds."


def dispatch(record: dict, action: str, text: str) -> str | None:
    """Hand an execution to its agent through the gateway. None means it was handed over."""
    tool = next(t for t, name in AGENT_NAMES.items() if name == record["agent"])
    request = urllib.request.Request(
        f"http://127.0.0.1:{GATEWAY_PORT}/submit-execution",
        data=json.dumps({"tool": tool, "text": text, "execution_id": record["id"], "action": action, "token": GATEWAY_TOKEN}).encode(),
        headers={"Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            answer = json.loads(response.read())
            return None if answer.get("ok") else answer.get("error") or "The agent could not be reached."
    except (urllib.error.URLError, TimeoutError, ValueError) as e:
        observability.event("gateway unreachable", level=30, error=type(e).__name__)
        return STARTING


def ask_gateway(tool: str, text: str, user: str = "", correlation_id: str = "") -> dict:
    return webapi.ask_and_wait(get_repository(), dispatch, tool=tool, text=text, owner=user, sender=GATEWAY_ADDRESS, correlation_id=correlation_id)


class WebServer(ThreadingHTTPServer):
    """The standard library queues only 5 waiting connections and resets the rest. One page
    load opens several at once, so a few people opening the app together got a blank page."""

    request_queue_size = 128
    daemon_threads = True


class Handler(webapi.ApiHandler):
    def identify(self):
        return principal_for(self.headers.get("Authorization"))

    def origin_allowed(self, origin):
        return origin in {f"http://127.0.0.1:{WEB_PORT}", f"http://localhost:{WEB_PORT}"} | set(filter(None, os.environ.get("NORTHSTAR_ALLOWED_ORIGINS", "").split(",")))

    def snapshot(self, principal):
        return {**webapi.base_snapshot(get_repository(), principal, STATE), "user": {"id": principal.user_id, "role": principal.role, "auth": AUTH_REQUIRED}}

    def sender(self):
        return GATEWAY_ADDRESS

    def dispatch(self, record, action, text):
        return dispatch(record, action, text)

    def ask(self, tool, text, principal, correlation_id):
        return ask_gateway(tool, text, user=principal.user_id, correlation_id=correlation_id)

    def limiter(self):
        return LIMITER

    def settings(self):
        return {"grader": "offline stand-in", "reply_timeout_s": DEMO_TIMEOUT_S} if STATE["mode"] == "demo" else {}

    def health(self):
        try:
            socket.create_connection(("127.0.0.1", GATEWAY_PORT), timeout=0.5).close()
            ready = True
        except OSError:
            ready = False
        return {"mode": STATE["mode"], "agents": "ready" if ready else "starting"}


def serve_page():
    WebServer(("127.0.0.1", WEB_PORT), Handler).serve_forever()


def sample_agent(name: str, reply: str | None) -> Agent:
    """A stand-in for someone else's marketplace agent. reply=None means it never answers."""
    agent = Agent(name=name, seed=f"northstar web demo {name}")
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


def run_demo():
    from agents import broker_agent, inspector_agent, listing_doctor_agent
    from northstar.fake import FakeLLM

    namer = sample_agent("shop-namer", "A shop name for your winter pop-up: Frost & Found.")
    flyer = sample_agent("flyer-writer", "Rate limit exceeded. Please try again later.")
    planner = sample_agent("week-planner", None)
    fake = dict(mailbox=False, llm=FakeLLM())
    inspector = inspector_agent.build(seed="northstar web demo inspector", timeout_s=DEMO_TIMEOUT_S, **fake)
    doctor = listing_doctor_agent.build(seed="northstar web demo doctor", **fake)
    broker = broker_agent.build(seed="northstar web demo broker", timeout_s=DEMO_TIMEOUT_S, **fake)

    config.REGISTRY_PATH.parent.mkdir(parents=True, exist_ok=True)
    config.REGISTRY_PATH.write_text(
        json.dumps(
            [
                {"name": "Shop Namer", "address": namer.address, "creator": "Lena", "capability": "invents a shop name for a winter pop-up", "price": 10},
                {"name": "Flyer Writer", "address": flyer.address, "creator": "Omar", "capability": "writes flyer text for a shop", "price": 20},
                {"name": "Week Planner", "address": planner.address, "creator": "Mei", "capability": "writes an opening-week plan for a shop", "price": 30},
            ]
        )
    )
    STATE["agents"] = {"inspector": inspector.address, "doctor": doctor.address, "broker": broker.address}
    STATE["samples"] = {
        "inspector": [
            {"label": "Shop Namer", "hint": "works", "address": namer.address, "claim": "Invents shop names", "prompt": "Give me a shop name for a winter pop-up"},
            {"label": "Flyer Writer", "hint": "replies with an error", "address": flyer.address, "claim": "Writes flyer text", "prompt": "Write flyer text for a winter pop-up shop"},
            {"label": "Week Planner", "hint": "never replies", "address": planner.address, "claim": "Writes opening-week plans", "prompt": "Write an opening-week plan for a winter pop-up shop"},
        ],
        "doctor": f"SuperNamer 3000 - the best and fastest namer, works for any business!\nAddress: {namer.address}\nPrice: 10 credits",
        "broker": {"need": "I need a shop name, flyer text and an opening-week plan for my winter pop-up.", "budget": 40},
    }
    gateway = build_gateway(STATE["agents"], seed="northstar web demo gateway", token=GATEWAY_TOKEN)
    Bureau(agents=[namer, flyer, planner, inspector, doctor, broker, gateway], port=GATEWAY_PORT, log_level="WARNING").run()


def run_live():
    addresses = {key: Identity.from_seed(config.seed_for(key), 0).address for key in TOOLS}
    STATE["agents"] = addresses
    STATE["samples"] = {
        "inspector": [
            {"label": "Listing Doctor", "hint": "one of ours", "address": addresses["doctor"], "claim": "Rewrites a marketplace listing with a clearer title and a test prompt", "prompt": "Rewrite this listing: SuperSum 3000, the best summariser, 5 credits"},
        ],
        "doctor": "SuperSum 3000 - the best and fastest summariser, handles any document!\nPrice: 5 credits. Test: \"summarise something\"",
        "broker": {"need": "Launch my winter pop-up shop: a name, flyer text and an opening-week plan.", "budget": 40},
    }
    gateway = build_gateway(
        addresses,
        seed=os.environ.get("NORTHSTAR_WEB_SEED", "northstar web gateway on this machine"),
        token=GATEWAY_TOKEN,
        port=GATEWAY_PORT,
        endpoint=[f"http://127.0.0.1:{GATEWAY_PORT}/submit"],
        # Reach the three agents directly on this machine; they find the gateway through the Almanac API.
        resolve=RulesBasedResolver({addresses[k]: f"http://127.0.0.1:{8101 + i}/submit" for i, k in enumerate(TOOLS)}),
    )
    gateway.run()


if __name__ == "__main__":
    observability.setup_logging()
    observability.configure_otel()
    threading.Thread(target=serve_page, daemon=True).start()
    if not DEMO:
        print("The agents must use the same storage as this server (the same data folder or database).", flush=True)
    print(f"North Star web app ({STATE['mode']}): http://127.0.0.1:{WEB_PORT}", flush=True)
    run_demo() if DEMO else run_live()
