"""Hosted demo of the North Star web app, as one serverless function (Vercel).

This is the same page and the same core logic as `python scripts/webapp.py --demo`, without
the agent framework: a serverless function cannot keep an agent online, so the three sample
marketplace agents are plain functions here and nothing is sent over the agent network. The
real Inspector, Listing Doctor and Broker run as uAgents (see agents/) and are reached
through Agentverse and ASI:One.

Grading uses the offline stand-in unless ANTHROPIC_API_KEY is set on the deployment.
Scorecards and receipts live in the instance's temporary storage and are lost when it is
recycled.
"""

from __future__ import annotations

import asyncio
import json
import os
import re
import sys
import time
from http.server import BaseHTTPRequestHandler
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
os.environ.setdefault("NORTHSTAR_DATA_DIR", "/tmp/northstar")

from northstar import config, observability, reliability, security  # noqa: E402
from northstar.broker import run_broker  # noqa: E402
from northstar.inspector import ADDRESS_RE, HELP, InspectRejected, history_text, inspect, parse_request, trend_line  # noqa: E402
from northstar.listing_doctor import rewrite_listing  # noqa: E402
from northstar.llm import LLMError  # noqa: E402
from northstar.runtime import audit, build_services  # noqa: E402
from northstar.scoring import Probe  # noqa: E402

PAGE = ROOT / "web" / "index.html"
ASSETS = ROOT / "web" / "assets"
ASSET_TYPES = {".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml"}
MAX_TEXT = 6000
MAX_BODY = 4 * MAX_TEXT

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


def services():
    global _services
    if _services is None:
        config.REGISTRY_PATH.parent.mkdir(parents=True, exist_ok=True)
        if not config.REGISTRY_PATH.exists():
            config.REGISTRY_PATH.write_text(json.dumps(REGISTRY))
        _services = build_services()
    return _services


def llm():
    global _llm
    if _llm is None:
        if os.environ.get("ANTHROPIC_API_KEY") and os.environ.get("NORTHSTAR_FAKE_LLM") != "1":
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


async def ask_inspector(text: str) -> str:
    svc, repo, ctx = services(), services().repo, reliability.current()
    history = re.fullmatch(r"\s*history\s+(\S+)\s*", text, re.I)
    if history and ADDRESS_RE.fullmatch(history.group(1)):
        return history_text(history.group(1), repo.scorecard_history(history.group(1), 10))
    request = parse_request(text)
    if request is None:
        return HELP
    try:
        card = await inspect(call, llm(), request, verify_identity=True, own_address=AGENTS["inspector"], correlation_id=ctx.correlation_id)
    except InspectRejected as e:
        return str(e)
    previous = repo.scorecard_history(request.address, 1)
    repo.save_scorecard(card.to_dict(), card.graded)
    svc.executions.event(ctx.execution_id, "scored", total=card.total, graded=card.graded, replies=card.replies, runs=card.runs)
    trend = trend_line(card, previous[0] if previous else None)
    return card.to_text() + (f"\n{trend}" if trend else "")


async def ask_doctor(text: str) -> str:
    repo = services().repo
    try:
        return await rewrite_listing(llm(), text, repo.latest_scorecards(), repo=repo, owner=reliability.current().owner)
    except LLMError as e:
        return f"Your listing is unchanged: {e.plain}. Send it again in a minute."


async def ask_broker(text: str) -> str:
    svc, ctx = services(), reliability.current()
    repo = svc.repo
    return await run_broker(
        call, llm(), repo.load_registry(), repo.latest_scorecards(), text, record=repo.save_job,
        owner=ctx.owner, repo=repo, approval="off", retries=0, breakers=svc.breakers,
        execution_id=ctx.execution_id, correlation_id=ctx.correlation_id,
        on_event=lambda kind, **data: svc.executions.event(ctx.execution_id, kind, **data),
    )


TOOLS = {"inspector": ask_inspector, "doctor": ask_doctor, "broker": ask_broker}


async def run_tool(tool: str, text: str, owner: str) -> dict:
    svc = services()
    req = reliability.RequestContext(agent=f"northstar-{tool}", sender=owner, owner=owner)
    token = reliability.bind(req)
    started = time.monotonic()
    execution_id = ""
    try:
        observability.metrics.inc("requests_total", agent=req.agent)
        execution_id = svc.executions.start(req, kind="web", summary=text)
        reply = await TOOLS[tool](text)
        svc.executions.finish(execution_id, "succeeded")
        return {"ok": True, "reply": reply, "seconds": time.monotonic() - started, "correlation_id": req.correlation_id}
    except Exception as e:  # the page must always get an answer it can show
        observability.log.exception("handler failed")
        if execution_id:
            svc.executions.finish(execution_id, "failed", error=f"{type(e).__name__}: {e}")
        observability.metrics.inc("requests_failed_total", agent=req.agent)
        return {"ok": False, "reply": f"That request failed on my side and nothing was saved. Send it again. (Reference {req.correlation_id})",
                "seconds": time.monotonic() - started, "correlation_id": req.correlation_id}
    finally:
        reliability.unbind(token)


def visitor_id(headers, client_ip: str) -> str:
    """Tells visitors apart for rate limits and receipts. It holds a network address, so it
    stays on the server: nothing here may send it to a browser."""
    return "web:" + (headers.get("X-Forwarded-For", "") or client_ip).split(",")[0].strip()[:60]


def snapshot(visitor: str) -> dict:
    repo = services().repo
    registry = repo.load_registry()
    return {
        **STATE,
        "user": {"id": "visitor", "role": "operator", "auth": False},
        "scorecards": repo.latest_scorecards(),
        # A receipt holds the visitor's own request and answer, so only they get it back.
        "jobs": [{**job, "owner": ""} for job in repo.load_jobs(owner=visitor)],
        "names": {entry.address: entry.name for entry in registry},
        "registry": [entry.model_dump(exclude={"test_prompt"}) for entry in registry],
        "permissions": sorted(security.ROLES["operator"]),
        "roles": {},
    }


def asset(path: str) -> tuple[str, bytes] | None:
    name = path.removeprefix("/assets/")
    for file in ASSETS.rglob("*"):
        if file.is_file() and file.relative_to(ASSETS).as_posix() == name and file.suffix in ASSET_TYPES:
            return ASSET_TYPES[file.suffix], file.read_bytes()
    return None


def route(raw: str) -> str:
    """The path the browser asked for. Vercel rewrites every request to this function and
    hands the original path over in the `__path` query parameter (see vercel.json)."""
    parsed = urlsplit(raw)
    original = parse_qs(parsed.query).get("__path", [parsed.path])[0]
    return "/" + original.strip("/")


class handler(BaseHTTPRequestHandler):  # noqa: N801 (name fixed by the Vercel Python runtime)
    def do_GET(self):  # noqa: N802
        path = route(self.path)
        if path in ("/", "/index.html"):
            self._send(200, "text/html; charset=utf-8", PAGE.read_bytes())
        elif path == "/healthz":
            healthy = services().repo.healthy()
            self._json(200 if healthy else 503, {"ok": healthy, "mode": "demo", "storage": "ok" if healthy else "unavailable"})
        elif path.startswith("/assets/"):
            found = asset(path)
            if found:
                self._send(200, *found)
            else:
                self._send(404, "text/plain; charset=utf-8", b"Not found")
        elif path == "/api/data":
            self._json(200, snapshot(visitor_id(self.headers, self.client_address[0])))
        elif path == "/api/history":
            repo = services().repo
            self._json(200, {"history": {a: repo.scorecard_history(a, 20) for a in repo.latest_scorecards()}})
        elif path == "/api/executions":
            # Summaries are the visitor's own text; the hosted demo shows every visitor's runs
            # as activity, so the text is left out and the owner is not named.
            rows = services().repo.list_executions(limit=100)
            self._json(200, {"executions": [{**r, "summary": "", "owner": "", "sender": ""} for r in rows]})
        elif path == "/api/execution":
            repo = services().repo
            wanted = (parse_qs(urlsplit(self.path).query).get("id") or [""])[0]
            record = repo.get_execution(wanted) if wanted else None
            if record:
                self._json(200, {"execution": {**record, "summary": "", "owner": "", "sender": ""}, "events": repo.events(wanted), "ledger": [{**e, "owner": ""} for e in repo.ledger_entries(execution_id=wanted)]})
            else:
                self._json(404, {"ok": False, "reply": "No such execution."})
        else:
            self._send(404, "text/plain; charset=utf-8", b"Not found")

    def do_POST(self):  # noqa: N802
        if route(self.path) != "/api/ask":
            return self._send(404, "text/plain; charset=utf-8", b"Not found")
        # Only this page may ask, never another site open in the same browser.
        origin, host = self.headers.get("Origin"), self.headers.get("Host", "")
        # Same origin only. Plain http is accepted for a loopback host, so this can be tried locally.
        same = {f"https://{host}"} | ({f"http://{host}"} if host.split(":")[0] in ("127.0.0.1", "localhost") else set())
        if (origin and origin not in same) or self.headers.get("Content-Type") != "application/json":
            return self._json(403, {"ok": False, "reply": "Request refused.", "seconds": 0.0})
        try:
            length = int(self.headers.get("Content-Length", 0))
        except ValueError:
            length = -1
        if length < 0 or length > MAX_BODY:
            return self._json(413, {"ok": False, "reply": f"Request too large; the limit is {MAX_TEXT:,} characters.", "seconds": 0.0})
        visitor = visitor_id(self.headers, self.client_address[0])
        limiter = services().limiter
        if not limiter.allow(visitor):
            self.send_response(429)
            self.send_header("Retry-After", str(max(1, round(limiter.retry_after_s(visitor)))))
            return self._finish("application/json", json.dumps({"ok": False, "reply": "Too many requests. Wait a little and try again.", "seconds": 0.0}).encode())
        try:
            body = json.loads(self.rfile.read(length))
            tool = body["tool"]
            text = security.validate_text(body["text"], limit=MAX_TEXT)
            if tool not in TOOLS:
                raise ValueError
        except security.InputRejected as e:
            return self._json(400, {"ok": False, "reply": e.public, "seconds": 0.0})
        except (ValueError, KeyError, TypeError, AttributeError):
            return self._json(400, {"ok": False, "reply": "Send a tool name and some text.", "seconds": 0.0})
        audit(services().repo, "web.ask", actor=visitor, target=tool)
        self._json(200, asyncio.run(run_tool(tool, text, visitor)))

    def _json(self, status: int, payload: dict):
        self._send(status, "application/json", json.dumps(payload).encode())

    def _send(self, status: int, content_type: str, body: bytes):
        self.send_response(status)
        self._finish(content_type, body)

    def _finish(self, content_type: str, body: bytes):
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "no-referrer")
        # Agent replies are untrusted text; the page only ever inserts them as text.
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; img-src data:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
            "font-src https://fonts.gstatic.com; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
        )
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass
