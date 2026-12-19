"""The web server's access rules, over real HTTP. The gateway is replaced by a stub."""

from __future__ import annotations

import importlib.util
import json
import threading
import urllib.error
import urllib.request
from pathlib import Path

import pytest

from northstar import config, observability, repo as repo_module, security

ROOT = Path(__file__).resolve().parent.parent
KEYS = {name: security.new_api_key() for name in ("alice", "bob", "vera", "root")}
ROLES = {"alice": "operator", "bob": "operator", "vera": "viewer", "root": "admin"}


def load_webapp(monkeypatch, with_keys: bool, rate: float = 1000):
    monkeypatch.setattr("sys.argv", ["webapp.py"])
    monkeypatch.setattr(config, "RATE_PER_MINUTE", rate)
    if with_keys:
        monkeypatch.setenv("NORTHSTAR_API_KEYS", ",".join(f"{u}:{ROLES[u]}:{security.hash_key(k)}" for u, k in KEYS.items()))
    else:
        monkeypatch.delenv("NORTHSTAR_API_KEYS", raising=False)
    spec = importlib.util.spec_from_file_location("northstar_webapp_under_test", ROOT / "scripts" / "webapp.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class Server:
    def __init__(self, module):
        self.module, self.asked = module, []

        def stub(tool, text, user="", correlation_id=""):
            self.asked.append({"tool": tool, "text": text, "user": user, "correlation_id": correlation_id})
            return {"ok": True, "reply": f"reply to {user}", "seconds": 0.1}

        module.ask_gateway = stub
        self.httpd = module.WebServer(("127.0.0.1", 0), module.Handler)
        self.base = f"http://127.0.0.1:{self.httpd.server_address[1]}"
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()

    def call(self, path, user=None, body=None, headers=None, raw=None):
        head = {"Content-Type": "application/json"} if body is not None or raw is not None else {}
        if user:
            head["Authorization"] = f"Bearer {KEYS.get(user, user)}"
        head.update(headers or {})
        data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
        request = urllib.request.Request(self.base + path, data=data, headers=head)
        try:
            with urllib.request.urlopen(request, timeout=10) as response:
                return response.status, json.loads(response.read() or b"{}"), dict(response.headers)
        except urllib.error.HTTPError as e:
            payload = e.read()
            return e.code, (json.loads(payload) if payload.startswith(b"{") else {}), dict(e.headers)

    def close(self):
        self.httpd.shutdown()
        self.httpd.server_close()


@pytest.fixture
def secured(monkeypatch):
    server = Server(load_webapp(monkeypatch, with_keys=True))
    yield server
    server.close()


@pytest.fixture
def open_local(monkeypatch):
    server = Server(load_webapp(monkeypatch, with_keys=False))
    yield server
    server.close()


ASK = {"tool": "broker", "text": "launch my winter shop"}


def test_without_keys_the_app_behaves_as_before(open_local):
    status, data, _ = open_local.call("/api/data")
    assert status == 200 and data["mode"] == "live" and data["user"] == {"id": "local", "role": "admin", "auth": False}
    assert open_local.call("/api/ask", body=ASK)[0] == 200


def test_every_api_route_needs_a_valid_key(secured):
    for path in ("/api/data", "/api/metrics", "/api/executions", "/api/audit", "/api/admin"):
        assert secured.call(path)[0] == 401, path
        assert secured.call(path, user="ns_not-a-real-key")[0] == 401, path
    assert secured.call("/api/ask", body=ASK)[0] == 401 and secured.asked == []
    assert secured.call("/healthz")[0] == 200  # health needs no key and says nothing sensitive
    failures = [e for e in repo_module.get_repository().audit_events() if e["action"] == "auth.failed"]
    assert len(failures) == 11 and all("ns_" not in json.dumps(e) for e in failures)  # the bad key is not logged


def test_roles_are_enforced(secured):
    assert secured.call("/api/data", user="vera")[0] == 200
    assert secured.call("/api/ask", user="vera", body=ASK)[0] == 403 and secured.asked == []  # a viewer cannot run tools
    assert secured.call("/api/metrics", user="alice")[0] == 403 and secured.call("/api/audit", user="alice")[0] == 403
    assert secured.call("/api/metrics", user="root")[0] == 200 and secured.call("/api/audit", user="root")[0] == 200
    status, _, _ = secured.call("/api/ask", user="alice", body=ASK)
    assert status == 200 and secured.asked[0]["user"] == "alice" and secured.asked[0]["correlation_id"].startswith("c_")


def test_the_admin_view_is_for_administrators_and_holds_no_secret(secured, monkeypatch):
    repo = repo_module.get_repository()
    repo.dead_letter({"execution_id": "x_1", "correlation_id": "c_1", "agent": "northstar-broker", "reason": "interrupted by restart", "at": "t", "summary": "s"})
    for n in (1, 2):
        repo.ledger_add({"execution_id": "x_1", "owner": "alice", "agent_address": "a", "kind": "reserve", "amount": n, "at": "t"})
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-ant-not-a-real-key-0000")
    assert secured.call("/api/admin", user="vera")[0] == 403 and secured.call("/api/admin", user="alice")[0] == 403
    status, view, _ = secured.call("/api/admin", user="root")
    assert status == 200 and [d["reason"] for d in view["dead_letters"]] == ["interrupted by restart"]
    assert [e["amount"] for e in view["ledger"]] == [2, 1]  # newest first
    text = json.dumps(view)
    assert "sk-ant" not in text and secured.module.GATEWAY_TOKEN not in text and str(config.DATA_DIR) not in text


def test_users_see_only_their_own_receipts(secured):
    repo = repo_module.get_repository()
    repo.save_job({"owner": "alice", "need": "alice's job", "created_at": "t", "hires": []})
    repo.save_job({"owner": "bob", "need": "bob's job", "created_at": "t", "hires": []})
    repo.save_scorecard({"address": "agent1qx", "total": 80, "graded": True, "created_at": "t"})
    needs = lambda user: [j["need"] for j in secured.call("/api/data", user=user)[1]["jobs"]]  # noqa: E731
    assert needs("alice") == ["alice's job"] and needs("bob") == ["bob's job"] and needs("vera") == []
    assert needs("root") == ["alice's job", "bob's job"]  # only an admin sees everything
    assert "agent1qx" in secured.call("/api/data", user="vera")[1]["scorecards"]  # scores are the public list


def test_users_see_only_their_own_executions(secured):
    repo = repo_module.get_repository()
    for owner in ("alice", "bob"):
        repo.create_execution({"id": f"x_{owner}", "correlation_id": "c", "agent": "a", "kind": "chat", "owner": owner, "sender": "", "state": "succeeded",
                               "idempotency_key": "", "summary": "", "created_at": "t", "updated_at": "t", "error": ""})
    ids = lambda user: [e["id"] for e in secured.call("/api/executions", user=user)[1]["executions"]]  # noqa: E731
    assert ids("alice") == ["x_alice"] and ids("bob") == ["x_bob"] and sorted(ids("root")) == ["x_alice", "x_bob"]


def test_request_limits(secured):
    assert secured.call("/api/ask", user="alice", body={"tool": "broker", "text": "x" * 6001})[0] == 400
    status, data, _ = secured.call("/api/ask", user="alice", raw=b'{"tool":"broker","text":"' + b"x" * 30000 + b'"}')
    assert status == 413 and "too large" in data["reply"]
    assert secured.call("/api/ask", user="alice", body={"tool": "rm -rf", "text": "hello"})[0] == 400
    assert secured.call("/api/ask", user="alice", raw=b"not json")[0] == 400
    assert secured.call("/api/ask", user="alice", body={"tool": "broker", "text": 12})[0] == 400
    assert secured.asked == []


def test_cross_site_and_wrong_content_type_are_refused(secured):
    assert secured.call("/api/ask", user="alice", body=ASK, headers={"Origin": "https://evil.example"})[0] == 403
    assert secured.call("/api/ask", user="alice", body=ASK, headers={"Content-Type": "text/plain"})[0] == 403
    assert secured.asked == []


def test_web_rate_limit_is_per_user(monkeypatch):
    server = Server(load_webapp(monkeypatch, with_keys=True, rate=3))
    try:
        codes = [server.call("/api/ask", user="alice", body=ASK)[0] for _ in range(5)]
        assert codes == [200, 200, 200, 429, 429]
        status, _, headers = server.call("/api/ask", user="alice", body=ASK)
        assert status == 429 and int(headers["Retry-After"]) >= 1
        assert server.call("/api/ask", user="bob", body=ASK)[0] == 200  # another user is not affected
        assert len(server.asked) == 4
    finally:
        server.close()


def test_security_headers_and_no_secrets_in_responses(secured, monkeypatch):
    request = urllib.request.Request(secured.base + "/")
    with urllib.request.urlopen(request, timeout=10) as response:
        headers = dict(response.headers)
    assert headers["X-Content-Type-Options"] == "nosniff" and headers["X-Frame-Options"] == "DENY"
    assert "frame-ancestors 'none'" in headers["Content-Security-Policy"]
    secured.call("/api/ask", user="alice", body=ASK)
    everything = json.dumps([secured.call(p, user="root")[1] for p in ("/api/data", "/api/metrics", "/api/audit", "/api/executions")])
    for key in KEYS.values():
        assert key not in everything
    assert secured.module.GATEWAY_TOKEN not in everything and "launch my winter shop" not in everything  # no message bodies in audit


def test_metrics_report_requests_and_failures(secured):
    secured.call("/api/ask", user="alice", body=ASK)
    secured.module.ask_gateway = lambda *a, **k: {"ok": False, "reply": "down", "seconds": 0.0}
    secured.call("/api/ask", user="alice", body=ASK)
    snapshot = secured.call("/api/metrics", user="root")[1]
    assert snapshot["agents"]["web"] == {"requests": 2.0, "failed": 1.0, "failure_rate": 0.5}
    assert observability.metrics.get("requests_total", agent="web") == 2


def test_database_users_can_sign_in(monkeypatch, tmp_path):
    from northstar.repo import SqlRepository

    url = f"sqlite:///{tmp_path / 'users.db'}"
    SqlRepository(url, create=True).upsert_user("dana", "viewer", security.hash_key("ns_dana-key-for-test-only"))
    server = Server(load_webapp(monkeypatch, with_keys=True))
    monkeypatch.setenv("NORTHSTAR_DATABASE_URL", url)
    repo_module._repo = None
    try:
        status, data, _ = server.call("/api/data", user="ns_dana-key-for-test-only")
        assert status == 200 and data["user"] == {"id": "dana", "role": "viewer", "auth": True}
        assert server.call("/api/ask", user="ns_dana-key-for-test-only", body=ASK)[0] == 403
    finally:
        server.close()


# ---- routes the redesigned UI uses ----

def _raw(server, path, user=None):
    request = urllib.request.Request(server.base + path, headers={"Authorization": f"Bearer {KEYS[user]}"} if user else {})
    try:
        with urllib.request.urlopen(request, timeout=10) as response:
            return response.status, response.read(), dict(response.headers)
    except urllib.error.HTTPError as e:
        return e.code, e.read(), dict(e.headers)


def test_page_and_assets_are_served_and_nothing_else(secured):
    for page, script in (("/", b'src="/assets/landing.js"'), ("/app", b'src="/assets/app.js"')):
        status, body, headers = _raw(secured, page)
        assert status == 200 and script in body and b"<script>" not in body  # no inline script: the policy forbids it
    assert "script-src 'self'" in headers["Content-Security-Policy"] and "frame-ancestors 'none'" in headers["Content-Security-Policy"]
    for name, kind in (("app.js", "text/javascript"), ("core.js", "text/javascript"), ("app.css", "text/css"), ("fonts/geist.woff2", "font/woff2"), ("mark.svg", "image/svg+xml")):
        status, body, headers = _raw(secured, f"/assets/{name}")
        assert status == 200 and body and headers["Content-Type"].startswith(kind), name
    for path in ("/assets/", "/assets/missing.js", "/assets/../index.html", "/assets/..%2F..%2F.env", "/assets/%2e%2e/%2e%2e/scripts/webapp.py", "/.env"):
        assert _raw(secured, path)[0] == 404, path


def test_files_are_revalidated_compressed_and_answer_head(secured):
    import gzip

    def ask(path, method="GET", **headers):
        request = urllib.request.Request(secured.base + path, method=method, headers=headers)
        try:
            with urllib.request.urlopen(request, timeout=10) as response:
                return response.status, response.read(), response.headers
        except urllib.error.HTTPError as e:
            return e.code, e.read(), e.headers

    status, plain, headers = ask("/assets/core.js")
    tag = headers["ETag"]
    assert status == 200 and tag and "Content-Encoding" not in headers
    assert ask("/assets/core.js", **{"If-None-Match": tag})[:2] == (304, b"")
    status, packed, headers = ask("/assets/core.js", **{"Accept-Encoding": "gzip"})
    assert headers["Content-Encoding"] == "gzip" and gzip.decompress(packed) == plain and len(packed) < len(plain) / 2
    status, body, headers = ask("/", "HEAD")
    assert status == 200 and body == b"" and int(headers["Content-Length"]) > 1000
    assert ask("/api/data", "HEAD")[0] == 401  # asking for headers only does not skip the key
    assert ask("/healthz")[2]["Cache-Control"] == "no-store"  # data is never kept


def test_scripts_never_build_html_from_strings():
    """Agent replies are other people's text. The UI builds DOM nodes; it must not parse HTML."""
    for file in (ROOT / "web" / "assets").glob("*.js"):
        source = file.read_text()
        for banned in ("innerHTML", "outerHTML", "insertAdjacentHTML", "document.write", "eval("):
            assert banned not in source, f"{file.name} uses {banned}"


def test_snapshot_tells_the_ui_what_the_caller_may_do(secured):
    viewer, admin = secured.call("/api/data", user="vera")[1], secured.call("/api/data", user="root")[1]
    assert viewer["permissions"] == ["data:read"] and viewer["roles"] == {}  # the role table is for administrators
    assert "audit:read" in admin["permissions"] and set(admin["roles"]) == set(security.ROLES)
    assert isinstance(viewer["registry"], list) and all("test_prompt" not in entry for entry in admin["registry"])


def test_history_and_execution_detail_respect_access(secured):
    repo = repo_module.get_repository()
    for total, at in ((40, "2026-01-01T00:00:00+00:00"), (90, "2026-01-02T00:00:00+00:00")):
        repo.save_scorecard({"address": "agent1qhist", "total": total, "graded": True, "created_at": at})
    assert secured.call("/api/history")[0] == 401
    status, data, _ = secured.call("/api/history", user="vera")
    assert status == 200 and [c["total"] for c in data["history"]["agent1qhist"]] == [90, 40]  # newest first

    repo.create_execution({"id": "x_detail", "correlation_id": "c", "agent": "a", "kind": "chat", "owner": "alice", "sender": "", "state": "succeeded",
                           "idempotency_key": "", "summary": "", "created_at": "t", "updated_at": "t", "error": ""})
    assert secured.call("/api/execution?id=x_detail")[0] == 401
    status, data, _ = secured.call("/api/execution?id=x_detail", user="alice")
    assert status == 200 and data["execution"]["id"] == "x_detail" and isinstance(data["events"], list) and isinstance(data["ledger"], list)
    assert secured.call("/api/execution?id=x_detail", user="root")[0] == 200
    assert secured.call("/api/execution?id=x_detail", user="bob")[0] == 404  # not theirs: same answer as "does not exist"
    assert secured.call("/api/execution?id=nope", user="alice")[0] == 404 and secured.call("/api/execution", user="alice")[0] == 404


def test_many_people_can_open_the_app_at_once(open_local):
    """Found by loading the page in several browsers: waiting connections were reset."""
    import socket

    # Hold the accept loop still, so every connection has to wait in the queue.
    open_local.httpd.shutdown()
    address = open_local.httpd.server_address
    waiting = [socket.create_connection(address, timeout=3) for _ in range(60)]
    threading.Thread(target=open_local.httpd.serve_forever, daemon=True).start()
    try:
        for s in waiting:
            s.sendall(b"GET /healthz HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n")
        assert all(b" 200 " in s.recv(64) for s in waiting)
    finally:
        for s in waiting:
            s.close()


def test_execution_actions_check_role_owner_and_state(secured):
    from northstar import webapi

    sent = []
    secured.module.dispatch = lambda record, action, text: sent.append((record["id"], action, text))
    begin = {"tool": "broker", "text": "launch my winter shop", "key": "key-00001"}
    assert secured.call("/api/executions", body=begin)[0] == 401
    assert secured.call("/api/executions", user="vera", body=begin)[0] == 403
    assert secured.call("/api/executions", user="alice", body={**begin, "key": "no spaces!"})[0] == 400
    status, view, _ = secured.call("/api/executions", user="alice", body=begin)
    path = f"/api/executions/{view['execution']['id']}"
    assert status == 202 and sent == [(view["execution"]["id"], "run", "launch my winter shop")]
    assert secured.call("/api/executions", user="alice", body=begin)[0] == 200 and len(sent) == 1  # the same click again
    assert secured.call(path, user="alice")[0] == 200 and secured.call(path, user="root")[0] == 200
    assert secured.call(path, user="bob")[0] == 404 and secured.call(path + "/cancel", user="bob", body={})[0] == 404
    assert secured.call(path + "/cancel", user="vera", body={})[0] == 403
    assert secured.call(path + "/approve", user="alice", body={})[0] == 409  # no plan is waiting
    assert secured.call(path + "/cancel", user="alice", body={}, headers={"Origin": "https://evil.example"})[0] == 403
    repo = repo_module.get_repository()
    repo.add_event({"execution_id": view["execution"]["id"], "at": "t", "kind": "awaiting_approval", "data": {"approval_id": "p_1234"}})
    repo.claim_execution(view["execution"]["id"], ("received",), "awaiting_approval")
    assert secured.call(path + "/approve", user="root", body={})[0] == 403  # an administrator may look, not spend
    assert secured.call(path + "/approve", user="alice", body={})[0] == 202 and sent[-1][1:] == ("decide", "approve p_1234")
    secured.module.dispatch = lambda *a: "That agent is not running."
    _, view, _ = secured.call("/api/executions", user="alice", body={**begin, "key": "key-00002"})
    assert view["execution"]["state"] == "failed" and view["execution"]["result"] == "That agent is not running."
    assert webapi.TOOLS == secured.module.TOOLS


def test_an_unexpected_error_is_answered_with_a_reference_and_logged(secured, monkeypatch, caplog):
    def broken(*a, **k):
        raise RuntimeError("password=hunter2hunter2")

    monkeypatch.setattr(secured.module.webapi, "base_snapshot", broken)
    monkeypatch.setattr(observability.log, "propagate", True)
    status, body, headers = secured.call("/api/data", "alice")
    assert status == 500 and headers["X-Request-ID"].startswith("r_")
    assert headers["X-Request-ID"] in body["reply"] and "hunter2" not in body["reply"] and "RuntimeError" not in body["reply"]
    lines = [r.fields for r in caplog.records if r.getMessage() == "http request"]
    assert lines[-1]["status"] == 500 and lines[-1]["request_id"] == headers["X-Request-ID"] and lines[-1]["failure"] == "RuntimeError"


def test_a_database_that_is_down_is_said_to_be_down(monkeypatch):
    server = Server(load_webapp(monkeypatch, with_keys=False))
    try:
        monkeypatch.setenv("NORTHSTAR_DATABASE_URL", "postgresql+psycopg://nobody@127.0.0.1:1/none")
        assert server.call("/healthz")[0] == 503
        status, body, _ = server.call("/api/data")
        assert status == 503 and "Storage is not reachable" in body["reply"] and "127.0.0.1" not in body["reply"]
    finally:
        server.close()


def test_failures_of_agents_in_other_processes_are_in_the_metrics(secured):
    from northstar import reliability
    from northstar.repo import get_repository
    from northstar.runtime import audit

    log = reliability.Executions(get_repository())
    for state in ("succeeded", "failed"):
        ctx = reliability.RequestContext(agent="northstar-broker", owner="someone")
        log.start(ctx, kind="chat", summary="s")
        log.finish(ctx.execution_id, state)
    audit(get_repository(), "model.usage", target="northstar-broker", calls=3, failed=1, cost_usd=0.5)
    observability.metrics.reset()  # nothing was counted in this process
    stored = secured.call("/api/metrics", "root")[1]["stored"]
    assert stored["agents"]["northstar-broker"] == {"executions": 2, "failed": 1, "active": 0, "failure_rate": 0.5}
    assert stored["llm"]["calls"] == 3 and stored["llm"]["cost_usd"] == 0.5


def test_a_broken_page_is_reported_to_the_log_only(secured, monkeypatch, caplog):
    monkeypatch.setattr(observability.log, "propagate", True)
    body = {"message": "x is undefined, token=abcdef123456", "path": "/overview"}
    assert secured.call("/api/client-errors", body=body)[0] == 401
    assert secured.call("/api/client-errors", "vera", body={"message": ""})[0] == 400
    assert secured.call("/api/client-errors", "vera", body=body, headers={"Origin": "https://evil.example"})[0] == 403
    status, answer, _ = secured.call("/api/client-errors", "vera", body=body)
    assert status == 202 and answer["ok"]
    told = next(r.fields for r in caplog.records if r.getMessage() == "page error in a browser")
    assert told["path"] == "/overview" and "abcdef123456" not in str(told)


def test_another_address_may_write_only_when_listed(secured, monkeypatch):
    there = {"Origin": "https://app.example"}
    assert secured.call("/api/executions", "alice", body=ASK, headers=there)[0] == 403
    monkeypatch.setenv("NORTHSTAR_ALLOWED_ORIGINS", "https://other.example, https://app.example/")
    assert secured.call("/api/executions", "alice", body=ASK, headers=there)[0] == 202
