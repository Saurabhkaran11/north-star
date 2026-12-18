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
import sys
import tempfile
import threading
import urllib.error
import urllib.request
from urllib.parse import parse_qs, urlsplit
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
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

from northstar import config, observability, reliability, security  # noqa: E402
from northstar.gateway import ASK_TIMEOUT_S, build_gateway  # noqa: E402
from northstar.repo import get_repository  # noqa: E402
from northstar.runtime import audit  # noqa: E402

WEB_PORT = int(os.environ.get("NORTHSTAR_WEB_PORT", "8200"))
GATEWAY_PORT = int(os.environ.get("NORTHSTAR_GATEWAY_PORT", "8104"))
PAGE = config.REPO_ROOT / "web" / "index.html"
ASSETS = config.REPO_ROOT / "web" / "assets"
ASSET_TYPES = {".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml"}
TOOLS = ("inspector", "doctor", "broker")
MAX_TEXT = 6000
MAX_BODY = 4 * MAX_TEXT  # bytes; larger requests are refused, not truncated

STATE: dict = {"mode": "demo" if DEMO else "live", "agents": {}, "samples": {}}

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


def snapshot(principal: security.Principal) -> dict:
    repo = get_repository()
    # Scores are the public list. Receipts belong to whoever ran the job.
    owner = None if principal.can("data:read_all") else principal.user_id
    registry = repo.load_registry()
    return {
        **STATE,
        "user": {"id": principal.user_id, "role": principal.role, "auth": AUTH_REQUIRED},
        "scorecards": repo.latest_scorecards(),
        "jobs": repo.load_jobs(owner=owner),
        "names": {entry.address: entry.name for entry in registry},
        # Who can be hired: the same public facts the Broker's receipt prints.
        "registry": [entry.model_dump(exclude={"test_prompt"}) for entry in registry],
        "permissions": sorted(security.ROLES.get(principal.role, ())),
        "roles": {role: sorted(perms) for role, perms in security.ROLES.items()} if principal.can("audit:read") else {},
    }


def asset(path: str) -> tuple[str, bytes] | None:
    """A file from web/assets by its bare name, or None. Names are matched against the
    directory listing, so nothing outside it can be read."""
    name = path.removeprefix("/assets/")
    for file in ASSETS.rglob("*"):
        if file.is_file() and file.relative_to(ASSETS).as_posix() == name and file.suffix in ASSET_TYPES:
            return ASSET_TYPES[file.suffix], file.read_bytes()
    return None


def history(limit: int = 20) -> dict:
    """Earlier scorecards for every agent on the list, newest first."""
    repo = get_repository()
    return {address: repo.scorecard_history(address, limit) for address in repo.latest_scorecards()}


def execution_detail(execution_id: str, principal: security.Principal) -> dict | None:
    """One execution with its timeline and credit ledger, if the caller may see it."""
    repo = get_repository()
    record = repo.get_execution(execution_id)
    if record is None or not (principal.can("data:read_all") or record.get("owner") == principal.user_id):
        return None
    return {"execution": record, "events": repo.events(execution_id), "ledger": repo.ledger_entries(execution_id=execution_id)}


def ask_gateway(tool: str, text: str, user: str = "", correlation_id: str = "") -> dict:
    request = urllib.request.Request(
        f"http://127.0.0.1:{GATEWAY_PORT}/ask",
        data=json.dumps({"tool": tool, "text": text, "token": GATEWAY_TOKEN, "user": user, "correlation_id": correlation_id}).encode(),
        headers={"Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(request, timeout=ASK_TIMEOUT_S + 20) as response:
            return json.loads(response.read())
    except (urllib.error.URLError, TimeoutError, ValueError) as e:
        return {"ok": False, "reply": f"The web app could not reach the agents ({e}).", "seconds": 0.0}


class WebServer(ThreadingHTTPServer):
    """The standard library queues only 5 waiting connections and resets the rest. One page
    load opens several at once, so a few people opening the app together got a blank page."""

    request_queue_size = 128
    daemon_threads = True


class Handler(BaseHTTPRequestHandler):
    def _principal(self, permission: str) -> security.Principal | None:
        """The caller if they may do this; otherwise a 401 or 403 has been sent."""
        principal = principal_for(self.headers.get("Authorization"))
        if principal is None:
            audit(get_repository(), "auth.failed", actor=self.client_address[0], target=self.path.split("?")[0], outcome="unauthenticated")
            self._json(401, {"ok": False, "reply": "Sign in with an access key.", "seconds": 0.0})
            return None
        if not principal.can(permission):
            audit(get_repository(), "auth.denied", actor=principal.user_id, target=self.path.split("?")[0], outcome=f"needs {permission}")
            self._json(403, {"ok": False, "reply": "Your role does not allow this.", "seconds": 0.0})
            return None
        return principal

    def do_GET(self):  # noqa: N802 (name fixed by http.server)
        path = self.path.split("?")[0]
        if path in ("/", "/index.html"):
            self._send(200, "text/html; charset=utf-8", PAGE.read_bytes())
        elif path.startswith("/assets/"):
            found = asset(path)
            if found:
                self._send(200, *found)
            else:
                self._send(404, "text/plain; charset=utf-8", b"Not found")
        elif path == "/healthz":
            healthy = get_repository().healthy()
            self._json(200 if healthy else 503, {"ok": healthy, "mode": STATE["mode"], "storage": "ok" if healthy else "unavailable"})
        elif path == "/api/data":
            principal = self._principal("data:read")
            if principal:
                self._json(200, snapshot(principal))
        elif path == "/api/metrics":
            if self._principal("metrics:read"):
                self._json(200, observability.metrics.snapshot())
        elif path == "/api/executions":
            principal = self._principal("data:read")
            if principal:
                owner = None if principal.can("data:read_all") else principal.user_id
                self._json(200, {"executions": get_repository().list_executions(owner=owner, limit=100)})
        elif path == "/api/history":
            if self._principal("data:read"):
                self._json(200, {"history": history()})
        elif path == "/api/execution":
            principal = self._principal("data:read")
            if principal:
                wanted = (parse_qs(urlsplit(self.path).query).get("id") or [""])[0]
                found = execution_detail(wanted, principal) if wanted else None
                self._json(200 if found else 404, found or {"ok": False, "reply": "No such execution."})
        elif path == "/api/audit":
            if self._principal("audit:read"):
                self._json(200, {"events": get_repository().audit_events(200)})
        else:
            self._send(404, "text/plain; charset=utf-8", b"Not found")

    def do_POST(self):  # noqa: N802
        if self.path != "/api/ask":
            return self._send(404, "text/plain; charset=utf-8", b"Not found")
        # Only this page may ask: another website open in the same browser must not be able
        # to make the agents send messages.
        origin = self.headers.get("Origin")
        allowed = {f"http://127.0.0.1:{WEB_PORT}", f"http://localhost:{WEB_PORT}"} | set(filter(None, os.environ.get("NORTHSTAR_ALLOWED_ORIGINS", "").split(",")))
        if (origin and origin not in allowed) or self.headers.get("Content-Type") != "application/json":
            return self._json(403, {"ok": False, "reply": "Request refused.", "seconds": 0.0})
        principal = self._principal("agent:ask")
        if principal is None:
            return
        try:
            length = int(self.headers.get("Content-Length", 0))
        except ValueError:
            length = -1
        if length < 0 or length > MAX_BODY:
            return self._json(413, {"ok": False, "reply": f"Request too large; the limit is {MAX_TEXT:,} characters.", "seconds": 0.0})
        if not LIMITER.allow(principal.user_id):
            observability.metrics.inc("requests_rejected_total", agent="web", reason="rate_limit")
            audit(get_repository(), "request.rejected", actor=principal.user_id, target="web", outcome="rate_limited")
            self.send_response(429)
            self.send_header("Retry-After", str(max(1, round(LIMITER.retry_after_s(principal.user_id)))))
            return self._json_body({"ok": False, "reply": "Too many requests. Wait a little and try again.", "seconds": 0.0})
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
        correlation_id = reliability.new_id("c_")
        token = reliability.bind(reliability.RequestContext(correlation_id=correlation_id, agent="web", owner=principal.user_id))
        try:
            observability.metrics.inc("requests_total", agent="web")
            audit(get_repository(), "web.ask", actor=principal.user_id, target=tool)
            result = ask_gateway(tool, text, user=principal.user_id, correlation_id=correlation_id)
            if not result.get("ok"):
                observability.metrics.inc("requests_failed_total", agent="web")
            self._json(200, {**result, "correlation_id": correlation_id})
        finally:
            reliability.unbind(token)

    def _json_body(self, payload: dict):
        body = json.dumps(payload).encode()
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _json(self, status: int, payload: dict):
        self._send(status, "application/json", json.dumps(payload).encode())

    def _send(self, status: int, content_type: str, body: bytes):
        self.send_response(status)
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
    # The agents accept "this request is for user X" only from this gateway's address.
    gateway_address = Identity.from_seed("northstar web demo gateway", 0).address
    fake = dict(mailbox=False, llm=FakeLLM(), trusted_gateways={gateway_address})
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
        gateway_address = Identity.from_seed(os.environ.get("NORTHSTAR_WEB_SEED", "northstar web gateway on this machine"), 0).address
        print(f"To attribute web requests to users, start the agents with NORTHSTAR_TRUSTED_GATEWAYS={gateway_address}", flush=True)
    print(f"North Star web app ({STATE['mode']}): http://127.0.0.1:{WEB_PORT}", flush=True)
    run_demo() if DEMO else run_live()
