"""The HTTP API and page, shared by every server that shows the web app.

`scripts/webapp.py` (real agents) and `api/index.py` (hosted demo) subclass `ApiHandler` and
say only what differs: who is calling, and how work reaches an agent. Routes, checks, limits
and what each person may see are written once, here.

Executions are the unit of work:

  POST /api/executions                {"tool", "text", "key"?}  -> 202 and the execution
  GET  /api/executions/<id>           state, steps, result, receipt, scorecard, ledger
  POST /api/executions/<id>/approve   hire the agents in a plan that is waiting
  POST /api/executions/<id>/reject    turn the plan down
  POST /api/executions/<id>/cancel    stop it

The full list of routes, with the shape of every request and answer, is northstar/contract.py.
"""

from __future__ import annotations

import gzip
import hashlib
import json
import logging
import os
import re
import time
from collections.abc import Callable
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler
from urllib.parse import parse_qs, urlsplit

from . import config, observability, reliability, security
from .broker import APPROVAL_TTL_S
from .handlers import AGENT_NAMES
from .repo import JsonRepository, Repository, get_repository
from .runtime import audit

PAGES = {"/": config.REPO_ROOT / "web" / "index.html", "/index.html": config.REPO_ROOT / "web" / "index.html", "/app": config.REPO_ROOT / "web" / "app.html"}
ASSETS = config.REPO_ROOT / "web" / "assets"
ASSET_TYPES = {".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".woff2": "font/woff2"}
TOOLS = tuple(AGENT_NAMES)
MAX_TEXT = 6000
MAX_BODY = 4 * MAX_TEXT  # bytes; larger requests are refused, not truncated
PICKUP_S = 30.0  # an agent that is running starts on a request well within this
ABANDONED_S = 45 * 60.0  # longer than the slowest possible job
ASK_WAIT_S = 150.0  # how long /api/ask holds the connection open
ACTIVE = ("received", "running")
EXECUTION_PATH = re.compile(r"/api/executions/([\w-]{1,40})(?:/(approve|reject|cancel))?")

# dispatch(record, action, text) -> None when handed over, or a sentence saying why not
Dispatch = Callable[[dict, str, str], str | None]


API_ROUTES = {"/api/data", "/api/metrics", "/api/executions", "/api/history", "/api/execution", "/api/audit", "/api/admin", "/api/ask", "/api/client-errors"}


class KeyReused(ValueError):
    """The same key arrived with a different request."""


def start_execution(repo: Repository, *, tool: str, text: str, owner: str, sender: str, correlation_id: str = "", key: str = "") -> tuple[dict, bool]:
    """Record the work before anyone does it. Returns the record and whether it is new: the
    same owner and key always give the same execution, so a repeated click costs nothing."""
    execution_id = reliability.new_id("x_")
    ctx = reliability.RequestContext(correlation_id=correlation_id or reliability.new_id("c_"), execution_id=execution_id,
                                     agent=AGENT_NAMES[tool], sender=sender, owner=owner, idempotency_key=f"web:{owner}:{key}"[:160] if key else "")
    if key:
        held = repo.idem_claim(ctx.idempotency_key, {"state": "execution", "reply": execution_id, "at": time.time()})
        if held:
            for _ in range(40):  # the first request may still be writing its record
                record = repo.get_execution(held.get("reply") or "")
                if record:
                    if record["agent"] != ctx.agent or record["input"] != text:
                        raise KeyReused
                    return record, False
                time.sleep(0.05)
            raise KeyReused
    reliability.Executions(repo).start(ctx, kind="web", summary=text, text=text, state="received")
    return repo.get_execution(execution_id), True


def fail(repo: Repository, execution_id: str, reason: str) -> None:
    if repo.claim_execution(execution_id, ("received",), "failed"):
        reliability.Executions(repo).finish(execution_id, "failed", error=reason, result=reason)


def settle(repo: Repository, record: dict) -> dict:
    """Never show work as alive when it is not. Nobody picked it up, the plan ran out of time,
    or the process doing it is long gone."""
    age = (datetime.now(timezone.utc) - datetime.fromisoformat(record["updated_at"])).total_seconds() if record["state"] in (*ACTIVE, "awaiting_approval") else 0
    state, reason = record["state"], ""
    if state == "received" and age > PICKUP_S:
        fail(repo, record["id"], "No agent picked this up. Check that the agents are running and share this server's storage, then send it again.")
    elif state == "awaiting_approval" and age > APPROVAL_TTL_S:
        reason, to = "The plan was not approved within 15 minutes, so nothing was hired.", "cancelled"
    elif state == "running" and age > ABANDONED_S:
        reason, to = "The agent stopped before finishing.", "interrupted"
    else:
        return record
    if reason and repo.claim_execution(record["id"], (state,), to):
        reliability.Executions(repo).finish(record["id"], to, error=reason)
    return repo.get_execution(record["id"]) or record


def approval_of(record: dict, events: list[dict]) -> dict | None:
    if record["state"] != "awaiting_approval":
        return None
    waiting = [e for e in events if e["kind"] == "awaiting_approval"]
    if not waiting:
        return None
    return {"id": waiting[-1]["data"].get("approval_id", ""), "asked_at": waiting[-1]["at"], "expires_in_s": APPROVAL_TTL_S}


def execution_view(repo: Repository, record: dict, *, hide_owner: bool = False) -> dict:
    """Everything recorded about one execution, joined by id and never by time."""
    events, ledger = repo.events(record["id"]), repo.ledger_entries(execution_id=record["id"])
    job = next((j for j in reversed(repo.load_jobs(owner=record["owner"])) if j.get("execution_id") == record["id"]), None)
    scored = next((e["data"].get("address") for e in events if e["kind"] == "scored"), None)
    card = next((c for c in repo.scorecard_history(scored, 50) if c.get("correlation_id") == record["correlation_id"]), None) if scored else None
    blank = {"owner": ""} if hide_owner else {}
    return {
        "execution": {**public(record), **blank}, "events": events, "ledger": [{**e, **blank} for e in ledger],
        "job": {**job, **blank} if job else None, "scorecard": card, "approval": approval_of(record, events),
    }


def admin_view(repo: Repository, overrides: dict | None = None) -> dict:
    """What an administrator needs to see and nothing that could be used: the settings are
    named one by one, so a secret added to the configuration can never appear here.
    `overrides` are settings this server replaces with its own, such as the demo's grader."""
    return {
        "dead_letters": repo.dead_letters(100),
        "ledger": repo.ledger_entries()[-200:][::-1],
        "settings": {
            "storage": "files" if isinstance(repo, JsonRepository) else "database",
            "grader": "offline stand-in" if config.FAKE_LLM else config.MODEL,
            "effort": config.EFFORT,
            "reply_timeout_s": config.PROBE_TIMEOUT_S,
            "model_timeout_s": config.LLM_TIMEOUT_S,
            "model_attempts": config.LLM_ATTEMPTS,
            "requests_per_minute": config.RATE_PER_MINUTE,
            "max_budget": config.MAX_BUDGET,
            "broker_retries": config.BROKER_RETRIES,
            "broker_approval": config.BROKER_APPROVAL,
            "approval_lapses_s": APPROVAL_TTL_S,
            **(overrides or {}),
        },
    }


def stored_metrics(repo: Repository, hours: int = 24) -> dict:
    """What happened lately according to storage. The counters above it belong to this process
    alone; the agents usually run in others, and this is how their failures become visible."""
    since = (datetime.now(timezone.utc) - timedelta(hours=hours)).isoformat()
    agents: dict[str, dict] = {}
    for r in repo.list_executions(limit=2000):
        if r["created_at"] < since:
            continue
        a = agents.setdefault(r["agent"], {"executions": 0, "failed": 0, "active": 0})
        a["executions"] += 1
        a["failed"] += r["state"] in ("failed", "interrupted", "dead_lettered")
        a["active"] += r["state"] in (*ACTIVE, "awaiting_approval")
    for a in agents.values():
        a["failure_rate"] = round(a["failed"] / a["executions"], 4)
    recent = [e for e in repo.audit_events(5000) if e["at"] >= since]
    spent = [e.get("data") or {} for e in recent if e["action"] == "model.usage"]
    return {
        "hours": hours,
        "agents": agents,
        "llm": {k: round(sum(u.get(k, 0) for u in spent), 6) for k in ("calls", "failed", "input_tokens", "output_tokens", "cost_usd")},
        "rate_limited": sum(e["outcome"] == "rate_limited" for e in recent),
        "dead_letters": sum(d["at"] >= since for d in repo.dead_letters(1000)),
    }


def public(record: dict) -> dict:
    return {k: v for k, v in record.items() if k not in ("sender", "idempotency_key")}


def ask_and_wait(repo: Repository, dispatch: Dispatch, *, tool: str, text: str, owner: str, sender: str, correlation_id: str = "", wait_s: float = ASK_WAIT_S) -> dict:
    """The older one-call form: start, wait, answer. Built on the same executions."""
    started = time.monotonic()
    record, _ = start_execution(repo, tool=tool, text=text, owner=owner, sender=sender, correlation_id=correlation_id)
    problem = dispatch(record, "run", text)
    if problem:
        fail(repo, record["id"], problem)
    pause = 0.03
    while True:
        record = settle(repo, repo.get_execution(record["id"]))
        seconds = time.monotonic() - started
        if record["state"] not in ACTIVE:
            break
        if seconds > wait_s:
            return {"ok": False, "reply": f"Still working after {wait_s:.0f} seconds. The result will be at /api/executions/{record['id']}.", "seconds": seconds, "execution_id": record["id"]}
        time.sleep(pause)
        pause = min(0.5, pause * 1.4)
    return {"ok": record["state"] in ("succeeded", "awaiting_approval", "rejected"), "reply": record["result"] or record["error"], "seconds": seconds, "execution_id": record["id"]}


def asset(path: str) -> tuple[str, bytes] | None:
    """A file from web/assets by its bare name, or None. Names are matched against the
    directory listing, so nothing outside it can be read."""
    name = path.removeprefix("/assets/")
    for file in ASSETS.rglob("*"):
        if file.is_file() and file.relative_to(ASSETS).as_posix() == name and file.suffix in ASSET_TYPES:
            return ASSET_TYPES[file.suffix], file.read_bytes()
    return None


def local_origins(port: int) -> set[str]:
    return {f"http://127.0.0.1:{port}", f"http://localhost:{port}"}


def listed_origins() -> set[str]:
    """Other addresses that may write here, such as the Next.js app in front of this server."""
    return {o.strip().rstrip("/") for o in os.environ.get("NORTHSTAR_ALLOWED_ORIGINS", "").split(",") if o.strip()}


def base_snapshot(repo: Repository, principal: security.Principal, state: dict) -> dict:
    # Scores are the public list. Receipts belong to whoever ran the job.
    owner = None if principal.can("data:read_all") else principal.user_id
    registry = repo.load_registry()
    return {
        **state,
        "scorecards": repo.latest_scorecards(),
        "jobs": repo.load_jobs(owner=owner),
        "names": {entry.address: entry.name for entry in registry},
        # Who can be hired: the same public facts the Broker's receipt prints.
        "registry": [entry.model_dump(exclude={"test_prompt"}) for entry in registry],
        "permissions": sorted(security.ROLES.get(principal.role, ())),
        "roles": {role: sorted(perms) for role, perms in security.ROLES.items()} if principal.can("audit:read") else {},
    }


class ApiHandler(BaseHTTPRequestHandler):
    hide_owner = False  # True where the owner's id would identify a stranger

    # --- what each server supplies ---
    def identify(self) -> security.Principal | None:
        """Who is calling, or None when they must sign in."""
        raise NotImplementedError

    def origin_allowed(self, origin: str) -> bool:
        raise NotImplementedError

    def snapshot(self, principal: security.Principal) -> dict:
        raise NotImplementedError

    def sender(self) -> str:
        """The address our messages to the agents come from."""
        return ""

    def dispatch(self, record: dict, action: str, text: str) -> str | None:
        raise NotImplementedError

    def ask(self, tool: str, text: str, principal: security.Principal, correlation_id: str) -> dict:
        return ask_and_wait(self.repo(), self.dispatch, tool=tool, text=text, owner=principal.user_id, sender=self.sender(), correlation_id=correlation_id)

    def limiter(self) -> security.RateLimiter:
        raise NotImplementedError

    def health(self) -> dict:
        return {}

    def settings(self) -> dict:
        return {}

    def route(self) -> str:
        return self.path.split("?")[0]

    def repo(self) -> Repository:
        return get_repository()

    # --- checks ---
    def _principal(self, permission: str) -> security.Principal | None:
        """The caller if they may do this; otherwise a 401 or 403 has been sent."""
        principal = self.identify()
        if principal is None:
            audit(self.repo(), "auth.failed", actor=self.client_address[0], target=self.route(), outcome="unauthenticated")
            self._refuse(401, "Sign in with an access key.")
            return None
        if not principal.can(permission):
            audit(self.repo(), "auth.denied", actor=principal.user_id, target=self.route(), outcome=f"needs {permission}")
            self._refuse(403, "Your role does not allow this.")
            return None
        return principal

    def _execution(self, execution_id: str, principal: security.Principal) -> dict | None:
        """The execution if the caller may see it. Someone else's looks the same as none."""
        record = self.repo().get_execution(execution_id) if execution_id else None
        if record is None or not (principal.can("data:read_all") or record.get("owner") == principal.user_id):
            self._refuse(404, "No such execution.")
            return None
        return settle(self.repo(), record)

    def _within_limit(self, principal: security.Principal) -> bool:
        if self.limiter().allow(principal.user_id):
            return True
        observability.metrics.inc("requests_rejected_total", agent="web", reason="rate_limit")
        audit(self.repo(), "request.rejected", actor=principal.user_id, target="web", outcome="rate_limited")
        self._refuse(429, "Too many requests. Wait a little and try again.", {"Retry-After": str(max(1, round(self.limiter().retry_after_s(principal.user_id))))})
        return False

    def _body(self) -> dict | None:
        try:
            length = int(self.headers.get("Content-Length", 0))
        except ValueError:
            length = -1
        if length < 0 or length > MAX_BODY:
            self._refuse(413, f"Request too large; the limit is {MAX_TEXT:,} characters.")
            return None
        try:
            body = json.loads(self.rfile.read(length) or b"{}")
            if isinstance(body, dict):
                return body
        except ValueError:
            pass
        self._refuse(400, "Send a tool name and some text.")
        return None

    def _tool_and_text(self, body: dict) -> tuple[str, str] | None:
        try:
            tool, text = body["tool"], security.validate_text(body["text"], limit=MAX_TEXT)
            if tool in TOOLS:
                return tool, text
        except security.InputRejected as e:
            self._refuse(400, e.public)
            return None
        except (ValueError, KeyError, TypeError, AttributeError):
            pass
        self._refuse(400, "Send a tool name and some text.")
        return None

    # --- every request ---
    def _served(self, respond: Callable[[], None]) -> None:
        """Answer, whatever happens, and leave one log line for it. The line names the route but
        never the content; its id is also in the answer, so a report can be matched to it."""
        self.request_id, self.status, started = reliability.new_id("r_"), 0, time.monotonic()
        failure = ""
        try:
            respond()
        except ConnectionError:
            failure = "the browser went away"
        except Exception as e:
            failure = type(e).__name__
            observability.log.exception("request failed", extra={"fields": {"request_id": self.request_id}})
            if not self.status:
                down = failure == "OperationalError"  # how SQLAlchemy reports a database it cannot reach
                self._refuse(503 if down else 500, f"{'Storage is not reachable right now.' if down else 'Something went wrong on the server.'} Try again in a moment. (Reference {self.request_id})")
        path, seconds = self.route(), time.monotonic() - started
        if not path.startswith("/api/"):
            return
        one = EXECUTION_PATH.fullmatch(path)
        name = path if path in API_ROUTES else ("/api/executions/{id}" + (f"/{one.group(2)}" if one.group(2) else "")) if one else "unknown"
        observability.metrics.observe("http_seconds", seconds, route=name, method=self.command)
        observability.metrics.inc("http_responses_total", route=name, status=f"{self.status // 100}xx")
        quiet = self.command == "GET" and self.status < 400 and not failure  # pages ask every few seconds
        observability.event("http request", level=logging.DEBUG if quiet else logging.ERROR if self.status >= 500 else logging.INFO,
                            request_id=self.request_id, method=self.command, route=name, status=self.status, ms=round(seconds * 1000), **({"failure": failure} if failure else {}))

    def do_GET(self):  # noqa: N802 (name fixed by http.server)
        self._served(self._get)

    def do_POST(self):  # noqa: N802
        self._served(self._post)

    # --- routes ---
    def _get(self) -> None:
        path, repo = self.route(), self.repo()
        one = EXECUTION_PATH.fullmatch(path)
        if path in PAGES:
            self._file("text/html; charset=utf-8", PAGES[path].read_bytes())
        elif path.startswith("/assets/"):
            found = asset(path)
            self._file(*found) if found else self._not_found()
        elif path == "/healthz":
            healthy = repo.healthy()
            self._json(200 if healthy else 503, {"ok": healthy, "storage": "ok" if healthy else "unavailable", **self.health()})
        elif path == "/api/data":
            if principal := self._principal("data:read"):
                self._json(200, self.snapshot(principal))
        elif path == "/api/metrics":
            if self._principal("metrics:read"):
                self._json(200, {**observability.metrics.snapshot(), "stored": stored_metrics(repo)})
        elif path == "/api/executions":
            if principal := self._principal("data:read"):
                rows = repo.list_executions(owner=None if principal.can("data:read_all") else principal.user_id, limit=100)
                rows = [settle(repo, r) if r["state"] in (*ACTIVE, "awaiting_approval") else r for r in rows]
                self._json(200, {"executions": [{**{k: v for k, v in public(r).items() if k not in ("input", "result")}, **({"owner": ""} if self.hide_owner else {})} for r in rows]})
        elif path == "/api/history":
            if self._principal("data:read"):
                self._json(200, {"history": {address: repo.scorecard_history(address, 20) for address in repo.latest_scorecards()}})
        elif path == "/api/execution" or (one and not one.group(2)):
            if principal := self._principal("data:read"):
                wanted = one.group(1) if one else (parse_qs(urlsplit(self.path).query).get("id") or [""])[0]
                if record := self._execution(wanted, principal):
                    self._json(200, execution_view(repo, record, hide_owner=self.hide_owner))
        elif path == "/api/audit":
            if self._principal("audit:read"):
                self._json(200, {"events": repo.audit_events(200)})
        elif path == "/api/admin":
            if self._principal("audit:read"):
                self._json(200, admin_view(repo, self.settings()))
        else:
            self._not_found()

    def do_HEAD(self):  # noqa: N802
        """Link checkers and uptime monitors ask for headers only."""
        self.do_GET()

    def _post(self) -> None:
        path = self.route()
        one = EXECUTION_PATH.fullmatch(path)
        if path not in ("/api/ask", "/api/executions", "/api/client-errors") and not (one and one.group(2)):
            return self._not_found()
        # Only this page may ask: another website open in the same browser must not be able
        # to make the agents send messages.
        origin = self.headers.get("Origin")
        if (origin and not self.origin_allowed(origin)) or self.headers.get("Content-Type") != "application/json":
            return self._refuse(403, "Request refused.")
        principal = self._principal("data:read" if path == "/api/client-errors" else "job:cancel" if one and one.group(2) == "cancel" else "agent:ask")
        if principal is None:
            return
        body = self._body()
        if body is None:
            return
        if path == "/api/client-errors":
            return self._client_error(body, principal)
        if one:
            return self._act(one.group(1), one.group(2), principal)
        if not self._within_limit(principal):
            return
        wanted = self._tool_and_text(body)
        if wanted is None:
            return
        self._ask(*wanted, principal) if path == "/api/ask" else self._start(*wanted, body.get("key") or "", principal)

    def _ask(self, tool: str, text: str, principal: security.Principal) -> None:
        correlation_id = reliability.new_id("c_")
        token = reliability.bind(reliability.RequestContext(correlation_id=correlation_id, agent="web", owner=principal.user_id))
        try:
            observability.metrics.inc("requests_total", agent="web")
            audit(self.repo(), "web.ask", actor=principal.user_id, target=tool)
            result = self.ask(tool, text, principal, correlation_id)
            if not result.get("ok"):
                observability.metrics.inc("requests_failed_total", agent="web")
            self._json(200, {**result, "correlation_id": correlation_id})
        finally:
            reliability.unbind(token)

    def _client_error(self, body: dict, principal: security.Principal) -> None:
        """A page broke in someone's browser. It goes to the log, redacted, and nowhere else."""
        if not self.limiter().allow(f"client-errors:{principal.user_id}"):
            return self._refuse(429, "Too many reports. Wait a little.", {"Retry-After": "60"})
        told = {k: security.redact(str(body.get(k) or ""))[:limit] for k, limit in (("message", 500), ("path", 200), ("digest", 80))}
        if not told["message"]:
            return self._refuse(400, "Say what went wrong.")
        observability.metrics.inc("client_errors_total")
        observability.event("page error in a browser", level=logging.ERROR, request_id=self.request_id, error=told["message"], path=told["path"], digest=told["digest"])
        self._json(202, {"ok": True, "reference": self.request_id})

    def _start(self, tool: str, text: str, key: str, principal: security.Principal) -> None:
        repo = self.repo()
        if key and not (isinstance(key, str) and re.fullmatch(r"[\w-]{8,64}", key)):
            return self._refuse(400, "A key is 8 to 64 letters, digits, dashes or underscores.")
        observability.metrics.inc("requests_total", agent="web")
        try:
            record, new = start_execution(repo, tool=tool, text=text, owner=principal.user_id, sender=self.sender(), key=key)
        except KeyReused:
            return self._refuse(409, "That key was already used for a different request.")
        if new:
            token = reliability.bind(reliability.RequestContext(correlation_id=record["correlation_id"], execution_id=record["id"], agent="web", owner=principal.user_id))
            try:
                audit(repo, "web.execution.start", target=tool, execution_id=record["id"])
                problem = self.dispatch(record, "run", text)
                if problem:
                    observability.metrics.inc("requests_failed_total", agent="web")
                    fail(repo, record["id"], problem)
            finally:
                reliability.unbind(token)
        self._json(202 if new else 200, execution_view(repo, repo.get_execution(record["id"]), hide_owner=self.hide_owner))

    def _act(self, execution_id: str, action: str, principal: security.Principal) -> None:
        repo, record = self.repo(), self._execution(execution_id, principal)
        if record is None:
            return
        if action == "cancel":
            if record["state"] not in (*ACTIVE, "awaiting_approval"):
                return self._refuse(409, f"This has already ended ({record['state'].replace('_', ' ')}).")
            problem = self.dispatch(record, "cancel", "cancel")
        else:
            if record["owner"] != principal.user_id:
                return self._refuse(403, "Only the person who asked for this job can answer its plan.")
            approval = approval_of(record, repo.events(execution_id))
            if approval is None:
                return self._refuse(409, f"No plan is waiting for an answer ({record['state'].replace('_', ' ')}).")
            problem = self.dispatch(record, "decide", f"{action} {approval['id']}")
        audit(repo, f"web.execution.{action}", actor=principal.user_id, target=execution_id, outcome="failed" if problem else "ok")
        if problem:
            return self._refuse(503, problem)
        self._json(202, execution_view(repo, repo.get_execution(execution_id), hide_owner=self.hide_owner))

    # --- responses ---
    def _file(self, content_type: str, body: bytes) -> None:
        """A page or asset. The browser keeps it and asks whether it changed, so a deploy shows
        at once and an unchanged file costs one small answer. Data is never kept (see _send)."""
        tag = f'"{hashlib.sha256(body).hexdigest()[:20]}"'
        headers = {"ETag": tag, "Cache-Control": "public, max-age=604800" if content_type.startswith("font/") else "no-cache"}
        if tag in self.headers.get("If-None-Match", ""):
            return self._send(304, content_type, b"", headers)
        if "gzip" in self.headers.get("Accept-Encoding", "") and not content_type.startswith("font/"):
            body, headers = gzip.compress(body, 6, mtime=0), {**headers, "Content-Encoding": "gzip", "Vary": "Accept-Encoding"}
        self._send(200, content_type, body, headers)

    def _not_found(self) -> None:
        self._send(404, "text/plain; charset=utf-8", b"Not found")

    def _refuse(self, status: int, reply: str, headers: dict[str, str] | None = None) -> None:
        self._send(status, "application/json", json.dumps({"ok": False, "reply": reply, "seconds": 0.0}).encode(), headers)

    def _json(self, status: int, payload: dict) -> None:
        self._send(status, "application/json", json.dumps(payload).encode())

    def _send(self, status: int, content_type: str, body: bytes, headers: dict[str, str] | None = None) -> None:
        self.status = status
        self.send_response(status)
        self.send_header("X-Request-ID", self.request_id)
        for name, value in {
            "Content-Type": content_type, "Content-Length": str(len(body)), "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Referrer-Policy": "no-referrer",
            # Agent replies are untrusted text; the page only ever inserts them as text.
            "Content-Security-Policy": "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; "
            "font-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
            **(headers or {}),
        }.items():
            self.send_header(name, value)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def log_message(self, *args):
        pass
