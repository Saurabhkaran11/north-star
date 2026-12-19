"""The hosted demo handler (api/index.py), over real HTTP. Many strangers share it."""

from __future__ import annotations

import importlib.util
import json
import os
import threading
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

import pytest

from northstar import config, security
from northstar.repo import JsonRepository, SqlRepository

ROOT = Path(__file__).resolve().parent.parent
ANNA, BEN = "203.0.113.7", "198.51.100.9"  # documentation-only addresses


@pytest.fixture
def hosted(monkeypatch, tmp_path):
    monkeypatch.setenv("NORTHSTAR_FAKE_LLM", "1")
    monkeypatch.setenv("NORTHSTAR_DATA_DIR", str(tmp_path))
    for name in ("NORTHSTAR_DATABASE_URL", "NORTHSTAR_API_KEYS", "NORTHSTAR_AUTH", "ANTHROPIC_API_KEY"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setattr(config, "DATA_DIR", tmp_path)
    monkeypatch.setattr(config, "REGISTRY_PATH", tmp_path / "registry.json")
    spec = importlib.util.spec_from_file_location("northstar_hosted_under_test", ROOT / "api" / "index.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    server = ThreadingHTTPServer(("127.0.0.1", 0), module.handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()

    def call(path, visitor, body=None, key=None):
        headers = {"X-Forwarded-For": visitor, **({"Authorization": f"Bearer {key}"} if key else {}), **({"Content-Type": "application/json"} if body is not None else {})}
        request = urllib.request.Request(f"http://127.0.0.1:{server.server_address[1]}{path}", data=json.dumps(body).encode() if body is not None else None, headers=headers)
        with urllib.request.urlopen(request, timeout=20) as response:
            return response.read().decode()

    call.module = module
    yield call
    server.shutdown()
    server.server_close()


def test_a_receipt_goes_back_only_to_the_visitor_who_ran_the_job(hosted):
    asked = json.loads(hosted("/api/ask", ANNA, {"tool": "broker", "text": "I need a shop name for my zebra-themed pop-up. Budget: 40 credits"}))
    assert asked["ok"]
    mine, theirs = json.loads(hosted("/api/data", ANNA)), json.loads(hosted("/api/data", BEN))
    assert len(mine["jobs"]) == 1 and "zebra" in mine["jobs"][0]["need"]
    assert theirs["jobs"] == []
    assert theirs["registry"] == mine["registry"]  # the public list is still shared


def test_no_response_contains_a_visitor_address_or_another_visitors_words(hosted):
    for tool, text in (("broker", "I need a shop name for my zebra-themed pop-up. Budget: 40 credits"), ("doctor", "Zebra namer, names any zebra-themed shop. Price: 5 credits")):
        assert json.loads(hosted("/api/ask", ANNA, {"tool": tool, "text": text}))["ok"]
    assert json.loads(hosted("/api/executions", BEN))["executions"] == []
    mine = json.loads(hosted("/api/executions", ANNA))["executions"]
    assert len(mine) == 2
    paths = ["/api/data", "/api/history", "/api/executions"]
    for path in paths:
        seen = hosted(path, BEN)
        assert ANNA not in seen and "zebra" not in seen.lower(), path
    for path in paths + [f"/api/executions/{r['id']}" for r in mine]:
        assert ANNA not in hosted(path, ANNA), path
    for run in mine:  # knowing the id is not enough
        with pytest.raises(urllib.error.HTTPError) as refused:
            hosted(f"/api/executions/{run['id']}", BEN)
        assert refused.value.code == 404


def test_a_plan_can_be_approved_on_the_hosted_demo(hosted):
    held = json.loads(hosted("/api/executions", ANNA, {"tool": "broker", "text": "I need a shop name for my winter pop-up. Budget: 40 credits. Ask me first."}))
    assert held["execution"]["state"] == "awaiting_approval" and held["job"] is None
    done = json.loads(hosted(f"/api/executions/{held['execution']['id']}/approve", ANNA, {}))
    assert done["execution"]["state"] == "succeeded" and done["job"]["answer"]


def two_instances(monkeypatch, tmp_path, database: str = ""):
    """What Vercel does: the same code started twice, each with its own temporary folder."""
    monkeypatch.setenv("NORTHSTAR_FAKE_LLM", "1")
    if database:
        monkeypatch.setenv("NORTHSTAR_DATABASE_URL", database)
    found = []
    for n in (1, 2):
        spec = importlib.util.spec_from_file_location(f"northstar_instance_{n}", ROOT / "api" / "index.py")
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        own = module.build_services(SqlRepository(database) if database else JsonRepository(tmp_path / str(n)))
        module.build_services = lambda own=own: own
        server = ThreadingHTTPServer(("127.0.0.1", 0), module.handler)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        found.append(server)
    return found


def ask(server, path, body=None, **headers):
    request = urllib.request.Request(f"http://127.0.0.1:{server.server_address[1]}{path}", data=json.dumps(body).encode() if body is not None else None,
                                     headers={"X-Forwarded-For": ANNA, **({"Content-Type": "application/json"} if body is not None else {}), **headers})
    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            return response.status, json.loads(response.read())
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read())


JOB = {"tool": "broker", "text": "I need a shop name and flyer text. Budget: 40 credits"}


def test_with_a_database_every_instance_sees_the_same_records(monkeypatch, tmp_path):
    url = os.environ.get("NORTHSTAR_TEST_DATABASE_URL") or f"sqlite:///{tmp_path / 'shared.db'}"
    SqlRepository(url, create=url.startswith("sqlite")).engine.dispose()
    one, two = two_instances(monkeypatch, tmp_path, url)
    try:
        status, made = ask(one, "/api/executions", JOB)
        assert status == 202 and made["execution"]["state"] == "succeeded"
        wanted = made["execution"]["id"]
        status, seen = ask(two, f"/api/executions/{wanted}")
        assert status == 200 and seen["job"]["spent"] == made["job"]["spent"]
        data = ask(two, "/api/data")[1]
        assert data["persistent"] is True and len(data["registry"]) == 3 and wanted in [j["execution_id"] for j in data["jobs"]]
        assert ask(two, f"/api/executions/{wanted}", **{"X-Forwarded-For": BEN})[0] == 404
        owners = {r["owner"] for r in SqlRepository(url).list_executions()}
        assert not any(ANNA in o for o in owners)  # an address is never kept
    finally:
        for server in (one, two):
            server.shutdown()
            server.server_close()


def test_without_one_the_page_is_told_that_records_do_not_last(monkeypatch, tmp_path):
    one, two = two_instances(monkeypatch, tmp_path)
    try:
        made = ask(one, "/api/executions", JOB)[1]
        assert ask(two, f"/api/executions/{made['execution']['id']}")[0] == 404
        assert ask(two, "/api/data")[1]["persistent"] is False
    finally:
        for server in (one, two):
            server.shutdown()
            server.server_close()


def test_the_separate_interface_may_write_when_listed(monkeypatch, tmp_path):
    one, two = two_instances(monkeypatch, tmp_path)
    try:
        assert ask(one, "/api/executions", JOB, Origin="https://app.example")[0] == 403
        monkeypatch.setenv("NORTHSTAR_ALLOWED_ORIGINS", "https://app.example")
        assert ask(one, "/api/executions", JOB, Origin="https://app.example")[0] == 202
    finally:
        for server in (one, two):
            server.shutdown()
            server.server_close()


def _status(call, *args, **kwargs) -> int:
    try:
        call(*args, **kwargs)
    except urllib.error.HTTPError as error:
        return error.code
    return 200


def test_with_keys_configured_every_data_request_needs_one(hosted, monkeypatch):
    key = security.new_api_key()
    monkeypatch.setattr(hosted.module, "KEY_TABLE", security.parse_key_table(f"ops:operator:{security.hash_key(key)}"))
    ask = {"tool": "broker", "text": "I need a shop name. Budget: 40 credits"}
    for wrong in (None, "nsk_wrong"):
        assert _status(hosted, "/api/data", ANNA, key=wrong) == 401
        assert _status(hosted, "/api/executions", ANNA, key=wrong) == 401
        assert _status(hosted, "/api/ask", ANNA, ask, key=wrong) == 401
    assert json.loads(hosted("/api/ask", ANNA, ask, key=key))["ok"]
    data = json.loads(hosted("/api/data", BEN, key=key))
    assert data["user"] == {"id": "ops", "role": "operator", "auth": True}
    assert len(data["jobs"]) == 1  # the same person from another network
    assert _status(hosted, "/api/admin", ANNA, key=key) == 403
    assert _status(hosted, "/healthz", ANNA) == 200  # monitors need no key


def test_a_model_key_is_never_open_to_strangers(hosted, monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "not-a-real-key")
    monkeypatch.delenv("NORTHSTAR_FAKE_LLM")
    assert _status(hosted, "/api/data", ANNA) == 401
    assert _status(hosted, "/api/ask", ANNA, {"tool": "doctor", "text": "A namer. Price: 5"}) == 401
