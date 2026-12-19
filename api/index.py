"""Hosted demo of the North Star web app, as one serverless function (Vercel).

This is the same page and the same core logic as `python scripts/webapp.py --demo`, without
the agent framework: a serverless function cannot keep an agent online, so the three sample
marketplace agents are plain functions here and nothing is sent over the agent network. The
real Inspector, Listing Doctor and Broker run as uAgents (see agents/) and are reached
through Agentverse and ASI:One.

Grading uses the offline stand-in unless ANTHROPIC_API_KEY is set on the deployment.

With NORTHSTAR_DATABASE_URL set (a migrated PostgreSQL database) every record is kept and all
instances see the same ones. Without it each instance has its own temporary storage: a record
made by one is unknown to the others, and lost when that instance is recycled.

Sign-in: set NORTHSTAR_API_KEYS (see scripts/create_api_key.py) and every request needs a
key. With neither that nor NORTHSTAR_AUTH=required, anyone may use the demo, unless a model
key is set: then a key is required, so a stranger can never spend it.
"""

from __future__ import annotations

import asyncio
import hmac
import os
import sys
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
os.environ.setdefault("NORTHSTAR_DATA_DIR", "/tmp/northstar")

from northstar import reliability, security, webapi  # noqa: E402
from northstar.handlers import AGENT_NAMES, broker_handler, doctor_handler, inspector_handler  # noqa: E402
from northstar.pipeline import process  # noqa: E402
from northstar.repo import parse_registry  # noqa: E402
from northstar.runtime import build_services  # noqa: E402
from northstar.scoring import Probe  # noqa: E402

# Fixed addresses (the ones `webapp.py --demo` derives from its seeds), so no key material
# and no agent framework are needed here.
NAMER = "agent1q0mq42fh3x77kud6hrkx0jamqnwzc7hmyc2g7p02ru60zk9x3y8hv56xd55"
FLYER = "agent1qdcj4396wk8d9zeawx5hehz4k6j7zdenxyn3zxl3whnh6csswtncjf6nfae"
PLANNER = "agent1qdcfw6sczzk9z5dlggarht99nd5tkpryw8yp4c5u57ln407htwj4jn5mrjd"
AGENTS = {
    "inspector": "agent1qwxhy6za2rpnhm8qvzlem4zv6jx87r6yvd8te4cqellz286m2srv62dztg2",
    "doctor": "agent1qt2ygvjzdam6a9vgp4hy0w46yxq0cwyvdxrd9e6s2u8cn5w8kwpzqf6uxez",
    "broker": "agent1qtryuzrzla3mm56kp4cpm9uxuarql5xap8e85qksjpqt2g2tzvccc6l4pup",
}
# What each sample agent says. None means it never answers.
SAMPLE_REPLIES: dict[str, str | None] = {
    NAMER: "A shop name for your winter pop-up: Frost & Found.",
    FLYER: "Rate limit exceeded. Please try again later.",
    PLANNER: None,
}
STATE = {
    "mode": "demo",
    "persistent": bool(os.environ.get("NORTHSTAR_DATABASE_URL")),
    "background": False,  # a serverless function stops when it has answered, so work finishes inside the request
    "agents": AGENTS,
    "samples": {
        "inspector": [
            {"label": "Shop Namer", "hint": "works", "address": NAMER, "claim": "Invents shop names", "prompt": "Give me a shop name for a winter pop-up"},
            {"label": "Flyer Writer", "hint": "replies with an error", "address": FLYER, "claim": "Writes flyer text", "prompt": "Write flyer text for a winter pop-up shop"},
            {"label": "Week Planner", "hint": "never replies", "address": PLANNER, "claim": "Writes opening-week plans", "prompt": "Write an opening-week plan for a winter pop-up shop"},
        ],
        "doctor": f"SuperNamer 3000 - the best and fastest namer, works for any business!\nAddress: {NAMER}\nPrice: 10 credits",
        "broker": {"need": "I need a shop name, flyer text and an opening-week plan for my winter pop-up.", "budget": 40},
    },
}
REGISTRY = [
    {"name": "Shop Namer", "address": NAMER, "creator": "Lena", "capability": "invents a shop name for a winter pop-up", "price": 10},
    {"name": "Flyer Writer", "address": FLYER, "creator": "Omar", "capability": "writes flyer text for a shop", "price": 20},
    {"name": "Week Planner", "address": PLANNER, "creator": "Mei", "capability": "writes an opening-week plan for a shop", "price": 30},
]

_services = None
_llm = None

KEY_TABLE = security.parse_key_table(os.environ.get("NORTHSTAR_API_KEYS", ""))


def uses_claude() -> bool:
    return bool(os.environ.get("ANTHROPIC_API_KEY")) and os.environ.get("NORTHSTAR_FAKE_LLM") != "1"


def auth_required() -> bool:
    return bool(KEY_TABLE) or os.environ.get("NORTHSTAR_AUTH") == "required" or uses_claude()


def services():
    global _services
    if _services is None:
        ready = build_services()
        listed = {entry.address for entry in ready.repo.load_registry()}
        for entry in parse_registry(REGISTRY):
            if entry.address not in listed:
                ready.repo.upsert_agent(entry)
        _services = ready
    return _services


def llm():
    global _llm
    if _llm is None:
        if uses_claude():
            from northstar.llm import ClaudeLLM, ResilientLLM

            _llm = ResilientLLM(ClaudeLLM())
        else:
            from northstar.fake import FakeLLM

            _llm = FakeLLM()
    return _llm


async def call(address: str, text: str) -> Probe:
    """Stands in for sending a chat message over the agent network."""
    if address not in SAMPLE_REPLIES:
        return Probe(replied=False, error="could not deliver: this hosted demo only reaches its three sample agents")
    reply = SAMPLE_REPLIES[address]
    if reply is None:
        return Probe(replied=False, error="no reply within 6s")
    return Probe(replied=True, latency_s=0.4, text=reply)


def handler_for(agent: str):
    svc = services()
    return {
        AGENT_NAMES["inspector"]: lambda: inspector_handler(svc, llm(), lambda: AGENTS["inspector"]),
        AGENT_NAMES["doctor"]: lambda: doctor_handler(svc, llm()),
        AGENT_NAMES["broker"]: lambda: broker_handler(svc, llm(), approval="off", retries=0),
    }[agent]()


def visitor_id(headers, client_ip: str) -> str:
    """Tells visitors apart for rate limits and receipts. It comes from their network address,
    which is never stored: only a keyed hash is, the same on every instance. Nothing here may
    send even that to a browser."""
    address = (headers.get("X-Forwarded-For", "") or client_ip).split(",")[0].strip()
    key = os.environ.get("NORTHSTAR_WEB_SEED") or os.environ.get("NORTHSTAR_DATABASE_URL") or "temporary storage only"
    return "web:" + hmac.new(key.encode(), address.encode(), "sha256").hexdigest()[:24]


def route(raw: str) -> str:
    """The path the browser asked for. Vercel rewrites every request to this function and
    hands the original path over in the `__path` query parameter (see vercel.json)."""
    parsed = urlsplit(raw)
    original = parse_qs(parsed.query).get("__path", [parsed.path])[0]
    return "/" + original.strip("/")


class handler(webapi.ApiHandler):  # noqa: N801 (name fixed by the Vercel Python runtime)
    hide_owner = True  # a visitor's id is their network address

    def route(self):
        return route(self.path)

    def repo(self):
        return services().repo

    def limiter(self):
        return services().limiter

    def identify(self):
        if not auth_required():
            return security.Principal(visitor_id(self.headers, self.client_address[0]), "operator")
        return security.authenticate(security.bearer(self.headers.get("Authorization")), KEY_TABLE)

    def origin_allowed(self, origin):
        # This address, or one the deployment lists. Plain http is accepted for a loopback host, so this can be tried locally.
        host = self.headers.get("Host", "")
        return origin == f"https://{host}" or origin in webapi.listed_origins() or (host.split(":")[0] in ("127.0.0.1", "localhost") and origin == f"http://{host}")

    def snapshot(self, principal):
        data = webapi.base_snapshot(self.repo(), principal, STATE)
        return {**data, "jobs": [{**job, "owner": ""} for job in data["jobs"]], "user": {"id": principal.user_id if auth_required() else "visitor", "role": principal.role, "auth": auth_required()}}

    def dispatch(self, record, action, text):
        """Do the work now, inside this request."""
        svc, resumed = services(), action == "decide"
        if action == "cancel":
            return None if svc.executions.cancel_one(record["id"]) else "This demo finishes each request before it answers, so there is nothing to stop."
        if svc.repo.claim_execution(record["id"], ("awaiting_approval",) if resumed else ("received",), "running"):
            req = reliability.RequestContext(correlation_id=record["correlation_id"], execution_id=record["id"], agent=record["agent"], sender="", owner=record["owner"], resumed=resumed)
            asyncio.run(process(name=record["agent"], text=text, req=req, services=svc, handler=handler_for(record["agent"]), call=call))
        return None
