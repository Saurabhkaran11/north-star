"""The hosted demo handler (api/index.py), over real HTTP. Many strangers share it."""

from __future__ import annotations

import importlib.util
import json
import threading
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

import pytest

from northstar import config

ROOT = Path(__file__).resolve().parent.parent
ANNA, BEN = "203.0.113.7", "198.51.100.9"  # documentation-only addresses


@pytest.fixture
def hosted(monkeypatch, tmp_path):
    monkeypatch.setenv("NORTHSTAR_FAKE_LLM", "1")
    monkeypatch.setenv("NORTHSTAR_DATA_DIR", str(tmp_path))
    monkeypatch.delenv("NORTHSTAR_DATABASE_URL", raising=False)
    monkeypatch.setattr(config, "DATA_DIR", tmp_path)
    monkeypatch.setattr(config, "REGISTRY_PATH", tmp_path / "registry.json")
    spec = importlib.util.spec_from_file_location("northstar_hosted_under_test", ROOT / "api" / "index.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    server = ThreadingHTTPServer(("127.0.0.1", 0), module.handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()

    def call(path, visitor, body=None):
        headers = {"X-Forwarded-For": visitor, **({"Content-Type": "application/json"} if body else {})}
        request = urllib.request.Request(f"http://127.0.0.1:{server.server_address[1]}{path}", data=json.dumps(body).encode() if body else None, headers=headers)
        with urllib.request.urlopen(request, timeout=20) as response:
            return response.read().decode()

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
    runs = json.loads(hosted("/api/executions", BEN))["executions"]
    assert len(runs) == 2
    paths = ["/api/data", "/api/history", "/api/executions"] + [f"/api/execution?id={r['id']}" for r in runs]
    for path in paths:
        seen = hosted(path, BEN)
        assert ANNA not in seen and "zebra" not in seen.lower(), path
        assert ANNA not in hosted(path, ANNA), path
