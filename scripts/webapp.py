"""The North Star web app: test an agent, fix a listing, hire for a job, see every result.

  python scripts/webapp.py           talks to the three agents already running on this
                                     machine (ports 8101-8103), with their real model
  python scripts/webapp.py --demo    self-contained: starts its own copies of the agents
                                     with an offline model, plus three sample agents

Then open http://127.0.0.1:8200. The page is served on this machine only.
"""

from __future__ import annotations

import json
import os
import sys
import tempfile
import threading
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
DEMO = "--demo" in sys.argv
if DEMO:
    os.environ.setdefault("NORTHSTAR_DATA_DIR", tempfile.mkdtemp(prefix="northstar-web-demo-"))

from uagents import Agent, Bureau, Context, Protocol  # noqa: E402
from uagents.crypto import Identity  # noqa: E402
from uagents.resolver import RulesBasedResolver  # noqa: E402
from uagents_core.contrib.protocols.chat import (  # noqa: E402
    ChatAcknowledgement,
    ChatMessage,
    TextContent,
    chat_protocol_spec,
)

from northstar import config, store  # noqa: E402
from northstar.gateway import ASK_TIMEOUT_S, build_gateway  # noqa: E402

WEB_PORT = int(os.environ.get("NORTHSTAR_WEB_PORT", "8200"))
GATEWAY_PORT = int(os.environ.get("NORTHSTAR_GATEWAY_PORT", "8104"))
PAGE = config.REPO_ROOT / "web" / "index.html"
TOOLS = ("inspector", "doctor", "broker")
MAX_TEXT = 6000

STATE: dict = {"mode": "demo" if DEMO else "live", "agents": {}, "samples": {}}


def snapshot() -> dict:
    return {
        **STATE,
        "scorecards": store.load_scorecards(),
        "jobs": store.load_jobs(),
        "names": {entry.address: entry.name for entry in store.load_registry()},
    }


def ask_gateway(tool: str, text: str) -> dict:
    request = urllib.request.Request(
        f"http://127.0.0.1:{GATEWAY_PORT}/ask",
        data=json.dumps({"tool": tool, "text": text}).encode(),
        headers={"Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(request, timeout=ASK_TIMEOUT_S + 20) as response:
            return json.loads(response.read())
    except (urllib.error.URLError, TimeoutError, ValueError) as e:
        return {"ok": False, "reply": f"The web app could not reach the agents ({e}).", "seconds": 0.0}


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):  # noqa: N802 (name fixed by http.server)
        if self.path in ("/", "/index.html"):
            self._send(200, "text/html; charset=utf-8", PAGE.read_bytes())
        elif self.path == "/api/data":
            self._json(200, snapshot())
        else:
            self._send(404, "text/plain; charset=utf-8", b"Not found")

    def do_POST(self):  # noqa: N802
        if self.path != "/api/ask":
            return self._send(404, "text/plain; charset=utf-8", b"Not found")
        # Only this page may ask: another website open in the same browser must not be able
        # to make the agents send messages.
        origin = self.headers.get("Origin")
        allowed = {f"http://127.0.0.1:{WEB_PORT}", f"http://localhost:{WEB_PORT}"}
        if (origin and origin not in allowed) or self.headers.get("Content-Type") != "application/json":
            return self._json(403, {"ok": False, "reply": "Request refused.", "seconds": 0.0})
        try:
            body = json.loads(self.rfile.read(min(int(self.headers.get("Content-Length", 0)), 4 * MAX_TEXT)))
            tool, text = body["tool"], body["text"].strip()
            if tool not in TOOLS or not text or len(text) > MAX_TEXT:
                raise ValueError
        except (ValueError, KeyError, TypeError, AttributeError):
            return self._json(400, {"ok": False, "reply": "Send a tool name and some text.", "seconds": 0.0})
        self._json(200, ask_gateway(tool, text))

    def _json(self, status: int, payload: dict):
        self._send(status, "application/json", json.dumps(payload).encode())

    def _send(self, status: int, content_type: str, body: bytes):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        # Agent replies are untrusted text; the page only ever inserts them as text.
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; img-src data:; style-src 'unsafe-inline' https://fonts.googleapis.com; "
            "font-src https://fonts.gstatic.com; script-src 'unsafe-inline'",
        )
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


def serve_page():
    ThreadingHTTPServer(("127.0.0.1", WEB_PORT), Handler).serve_forever()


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
    inspector = inspector_agent.build(seed="northstar web demo inspector", timeout_s=6.0, **fake)
    doctor = listing_doctor_agent.build(seed="northstar web demo doctor", **fake)
    broker = broker_agent.build(seed="northstar web demo broker", timeout_s=6.0, **fake)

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
    gateway = build_gateway(STATE["agents"], seed="northstar web demo gateway")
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
        port=GATEWAY_PORT,
        endpoint=[f"http://127.0.0.1:{GATEWAY_PORT}/submit"],
        # Reach the three agents directly on this machine; they find the gateway through the Almanac API.
        resolve=RulesBasedResolver({addresses[k]: f"http://127.0.0.1:{8101 + i}/submit" for i, k in enumerate(TOOLS)}),
    )
    gateway.run()


if __name__ == "__main__":
    threading.Thread(target=serve_page, daemon=True).start()
    print(f"North Star web app ({STATE['mode']}): http://127.0.0.1:{WEB_PORT}", flush=True)
    run_demo() if DEMO else run_live()
