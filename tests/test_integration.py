"""The real thing: the web app, gateway and all three agents running as a process, driven
over HTTP. Uses the offline model, so it needs no credentials or network."""

from __future__ import annotations

import json
import os
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
pytestmark = pytest.mark.integration


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def http(url, body=None, timeout=60):
    data = json.dumps(body).encode() if body is not None else None
    request = urllib.request.Request(url, data=data, headers={"Content-Type": "application/json"} if data else {})
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return response.status, json.loads(response.read())
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}")


@pytest.fixture(scope="module")
def app(tmp_path_factory):
    web, gateway = free_port(), free_port()
    data_dir = tmp_path_factory.mktemp("demo-data")
    env = {**os.environ, "NORTHSTAR_WEB_PORT": str(web), "NORTHSTAR_GATEWAY_PORT": str(gateway), "NORTHSTAR_DATA_DIR": str(data_dir), "NORTHSTAR_LOG_FORMAT": "json"}
    for name in ("NORTHSTAR_API_KEYS", "NORTHSTAR_DATABASE_URL", "NORTHSTAR_AUTH"):
        env.pop(name, None)
    log = open(data_dir / "app.log", "w")
    process = subprocess.Popen([sys.executable, "-u", "scripts/webapp.py", "--demo"], cwd=ROOT, env=env, stdout=log, stderr=subprocess.STDOUT)
    base = f"http://127.0.0.1:{web}"
    try:
        deadline = time.time() + 60
        while time.time() < deadline:
            try:
                status, data = http(base + "/api/data", timeout=2)
                socket.create_connection(("127.0.0.1", gateway), timeout=1).close()
                if status == 200 and data["samples"].get("inspector"):
                    break
            except (OSError, ValueError):
                time.sleep(0.5)
        else:
            pytest.fail("the demo app did not start: " + (data_dir / "app.log").read_text()[-2000:])
        yield {"base": base, "gateway": f"http://127.0.0.1:{gateway}", "data": data, "dir": data_dir}
    finally:
        process.terminate()  # only the process this test started
        process.wait(timeout=20)
        log.close()


def test_all_three_tools_work_end_to_end(app):
    base, samples = app["base"], app["data"]["samples"]
    scores = []
    for sample in samples["inspector"]:
        status, answer = http(base + "/api/ask", {"tool": "inspector", "text": f"{sample['address']}\nclaim: {sample['claim']}\nprompt: {sample['prompt']}"})
        assert status == 200 and answer["ok"] and answer["correlation_id"].startswith("c_")
        scores.append(int(answer["reply"].split("North Star score: ")[1].split("/")[0]))
    assert scores == [100, 60, 0]  # works / replies with an error / never replies: unchanged by the upgrade

    status, answer = http(base + "/api/ask", {"tool": "doctor", "text": samples["doctor"]})
    assert answer["ok"] and "**Title:**" in answer["reply"] and "Saved as version 1." in answer["reply"]
    assert "Confidence that the listing is accurate: high" in answer["reply"]  # it read the Inspector's 100

    status, answer = http(base + "/api/ask", {"tool": "broker", "text": f"{samples['broker']['need']} Budget: {samples['broker']['budget']}"})
    assert answer["ok"] and "Frost & Found" in answer["reply"] and "Credits for agents that delivered: 10 of 40 budget." in answer["reply"]
    assert "Partial result" in answer["reply"]

    status, data = http(base + "/api/data")
    assert len(data["scorecards"]) == 3 and data["jobs"][-1]["status"] == "partial" and data["jobs"][-1]["owner"] == "local"


def test_history_and_trend_after_a_second_test(app):
    sample = app["data"]["samples"]["inspector"][0]
    message = f"{sample['address']}\nclaim: {sample['claim']}\nruns: 3\nprompt: {sample['prompt']}"
    status, answer = http(app["base"] + "/api/ask", {"tool": "inspector", "text": message})
    assert "Replied to 3 of 3 test runs" in answer["reply"] and "Previous test: 100/100" in answer["reply"] and "no change" in answer["reply"]
    status, answer = http(app["base"] + "/api/ask", {"tool": "inspector", "text": f"history {sample['address']}"})
    assert answer["reply"].count("| 100 | yes |") == 2


def test_mistyped_address_is_refused_at_once(app):
    started = time.time()
    status, answer = http(app["base"] + "/api/ask", {"tool": "inspector", "text": "agent1q" + "z" * 58 + "\nclaim: c\nprompt: p"})
    assert "not valid" in answer["reply"] and time.time() - started < 3  # no timeouts were spent on it


def test_approval_flow_over_the_wire(app):
    need = app["data"]["samples"]["broker"]["need"]
    status, held = http(app["base"] + "/api/ask", {"tool": "broker", "text": f"{need} Budget: 40. Ask me first."})
    assert "Nothing has been hired" in held["reply"]
    approval_id = held["reply"].split("approve ")[1].split("`")[0]
    before = len(http(app["base"] + "/api/data")[1]["jobs"])
    status, done = http(app["base"] + "/api/ask", {"tool": "broker", "text": f"approve {approval_id}"})
    assert "Frost & Found" in done["reply"] and len(http(app["base"] + "/api/data")[1]["jobs"]) == before + 1
    status, again = http(app["base"] + "/api/ask", {"tool": "broker", "text": f"approve {approval_id}"})
    assert "no plan waiting" in again["reply"]


def test_gateway_refuses_anyone_without_the_shared_secret(app):
    """Audit finding S1: the gateway port listens on every interface."""
    for body in ({"tool": "broker", "text": "launch my winter shop now"}, {"tool": "broker", "text": "launch my winter shop now", "token": "guess"}):
        status, answer = http(app["gateway"] + "/ask", body)
        assert answer == {"ok": False, "reply": "Request refused.", "seconds": 0.0}


def test_every_execution_is_recorded_and_traceable(app):
    status, data = http(app["base"] + "/api/executions")
    executions = data["executions"]
    assert len(executions) >= 6 and {e["state"] for e in executions} == {"succeeded"}
    assert {e["agent"] for e in executions} == {"northstar-inspector", "northstar-listing-doctor", "northstar-broker"}
    assert {e["owner"] for e in executions} == {"local"}  # the gateway passed the web user through
    events = json.loads((app["dir"] / "events.json").read_text())
    kinds = {e["kind"] for e in events}
    assert {"received", "succeeded", "scored", "planned", "agent_called", "awaiting_approval", "plan_approved"} <= kinds
    ledger = json.loads((app["dir"] / "ledger.json").read_text())
    assert {e["kind"] for e in ledger} == {"reserve", "commit", "release"}
    assert sum(e["amount"] for e in ledger if e["kind"] == "commit") == 20  # two jobs, 10 credits each
    status, metrics = http(app["base"] + "/api/metrics")
    assert metrics["agents"]["northstar-broker"]["failure_rate"] == 0.0 and metrics["agents"]["web"]["requests"] >= 9


def test_logs_are_structured_and_hold_no_seed(app):
    lines = [l for l in (app["dir"] / "app.log").read_text().splitlines() if l.startswith("{")]
    assert all("ts" in json.loads(l) and "level" in json.loads(l) for l in lines)
    assert "northstar web demo" not in (app["dir"] / "app.log").read_text()  # demo seeds never reach the log
