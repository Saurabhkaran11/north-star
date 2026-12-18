"""Executions started from the web: recorded first, picked up once, readable later. Each
test named after a finding in docs/PRODUCT_GAP_ANALYSIS.md fails on the code before it."""

from __future__ import annotations

import asyncio
import threading
from datetime import datetime, timedelta, timezone

import pytest

from northstar import pipeline, reliability, webapi
from northstar.fake import FakeLLM
from northstar.handlers import AGENT_NAMES, broker_handler
from northstar.repo import RegistryEntry
from northstar.runtime import build_services
from northstar.scoring import Probe

from .conftest import ADDR_A

NEED = "I need a shop name for my winter pop-up. Budget: 40 credits"


def begin(repo, text=NEED, owner="alice", tool="broker", key=""):
    return webapi.start_execution(repo, tool=tool, text=text, owner=owner, sender="agent1qgateway", key=key)


async def answers(address, text):
    return Probe(replied=True, latency_s=0.1, text="A shop name for your winter pop-up: Frost & Found.")


async def work(services, record, text, call=answers, resumed=False):
    """What an agent does with an execution it was handed."""
    if not services.repo.claim_execution(record["id"], ("awaiting_approval",) if resumed else ("received",), "running"):
        return None
    req = reliability.RequestContext(correlation_id=record["correlation_id"], execution_id=record["id"], agent=record["agent"], owner=record["owner"], resumed=resumed)
    return await pipeline.process(name=record["agent"], text=text, req=req, services=services, handler=broker_handler(services, FakeLLM(), approval="off", retries=0), call=call)


@pytest.fixture
def services(repo):
    repo.upsert_agent(RegistryEntry(name="Shop Namer", address=ADDR_A, creator="Lena", capability="invents a shop name for a winter pop-up", price=10))
    return build_services(repo)


def test_the_request_and_result_can_be_read_back_but_are_not_in_the_list(repo):
    record, new = begin(repo)
    assert new and record["state"] == "received" and record["input"] == NEED
    reliability.Executions(repo).finish(record["id"], "succeeded", result="the answer")
    assert repo.get_execution(record["id"])["result"] == "the answer"
    listed = repo.list_executions()[0]
    assert listed["id"] == record["id"] and "input" not in listed and "result" not in listed


def test_g4_the_same_key_never_starts_a_second_execution(repo):
    results = []
    threads = [threading.Thread(target=lambda: results.append(begin(repo, key="click-0001"))) for _ in range(8)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert len({r["id"] for r, _ in results}) == 1 and sum(new for _, new in results) == 1
    assert len(repo.list_executions()) == 1
    assert begin(repo, owner="bob", key="click-0001")[1]  # another person's key is their own
    with pytest.raises(webapi.KeyReused):
        begin(repo, text="something else entirely. Budget: 5", key="click-0001")


def test_an_execution_can_only_be_picked_up_once(repo):
    record, _ = begin(repo)
    won = []
    threads = [threading.Thread(target=lambda: won.append(repo.claim_execution(record["id"], ("received",), "running"))) for _ in range(8)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert sorted(won) == [False] * 7 + [True]


async def test_g6_a_plan_waits_is_approved_and_finishes_as_one_execution(services):
    repo = services.repo
    record, _ = begin(repo, NEED + ". Ask me first.")
    await work(services, record, NEED + ". Ask me first.")
    view = webapi.execution_view(repo, repo.get_execution(record["id"]))
    assert view["execution"]["state"] == "awaiting_approval" and view["job"] is None and view["ledger"] == []
    plan = next(e for e in view["events"] if e["kind"] == "planned")["data"]
    assert plan["plan"][0]["name"] == "Shop Namer" and plan["plan"][0]["why"] and plan["budget"] == 40

    approve = f"approve {view['approval']['id']}"
    await asyncio.gather(*(work(services, record, approve, resumed=True) for _ in range(3)))  # three quick clicks
    view = webapi.execution_view(repo, repo.get_execution(record["id"]))
    assert view["execution"]["state"] == "succeeded" and view["approval"] is None
    assert len(repo.load_jobs()) == 1 and view["job"]["execution_id"] == record["id"]
    assert [e["kind"] for e in view["ledger"]] == ["reserve", "commit"]
    assert view["job"]["hires"][0]["why"] and view["job"]["hires"][0]["address"] == ADDR_A  # G8


async def test_a_rejected_plan_hires_nobody(services):
    record, _ = begin(services.repo, NEED + ". Ask me first.")
    await work(services, record, NEED + ". Ask me first.")
    approval = webapi.execution_view(services.repo, services.repo.get_execution(record["id"]))["approval"]["id"]
    await work(services, record, f"reject {approval}", resumed=True)
    assert services.repo.get_execution(record["id"])["state"] == "rejected"
    assert services.repo.load_jobs() == [] and services.repo.ledger_entries() == []


async def test_a_price_rise_after_approval_is_never_charged(services):
    repo = services.repo
    record, _ = begin(repo, NEED + ". Ask me first.")
    await work(services, record, NEED + ". Ask me first.")
    approval = webapi.execution_view(repo, repo.get_execution(record["id"]))["approval"]["id"]
    repo.upsert_agent(RegistryEntry(name="Shop Namer", address=ADDR_A, creator="Lena", capability="invents a shop name for a winter pop-up", price=900))
    await work(services, record, f"approve {approval}", resumed=True)
    after = repo.get_execution(record["id"])
    assert after["state"] == "rejected" and "price of Shop Namer went up" in after["result"]
    assert repo.ledger_entries() == []


async def test_cancelling_a_job_gives_back_the_credits_it_had_set_aside(services):
    calling = asyncio.Event()

    async def never(address, text):
        calling.set()
        await asyncio.sleep(60)

    record, _ = begin(services.repo)
    job = asyncio.ensure_future(work(services, record, NEED, call=never))
    await calling.wait()
    assert services.executions.cancel_one(record["id"])
    await job
    assert services.repo.get_execution(record["id"])["state"] == "cancelled"
    assert [(e["kind"], e["amount"]) for e in services.repo.ledger_entries(execution_id=record["id"])] == [("reserve", 10), ("release", 10)]
    assert not services.executions.cancel_one(record["id"])  # already over


async def test_work_cancelled_before_pickup_never_runs(services):
    record, _ = begin(services.repo)
    assert services.executions.cancel_one(record["id"])
    assert await work(services, record, NEED) is None
    assert services.repo.get_execution(record["id"])["state"] == "cancelled" and services.repo.load_jobs() == []


def test_a_crash_mid_job_gives_the_credits_back_on_restart(repo):
    record, _ = begin(repo)
    repo.claim_execution(record["id"], ("received",), "running")
    repo.ledger_add({"execution_id": record["id"], "owner": "alice", "agent_address": ADDR_A, "kind": "reserve", "amount": 10, "at": "t"})
    after = reliability.Executions(repo)
    assert after.recover_interrupted(AGENT_NAMES["broker"]) == [record["id"]]
    assert sum(e["amount"] if e["kind"] == "reserve" else -e["amount"] for e in repo.ledger_entries()) == 0


@pytest.mark.parametrize("state,age_s,expected", [
    ("received", 5, "received"), ("received", 60, "failed"),
    ("awaiting_approval", 60, "awaiting_approval"), ("awaiting_approval", 3600, "cancelled"),
    ("running", 600, "running"), ("running", 7200, "interrupted"),
])
def test_nothing_is_shown_as_alive_when_it_is_not(repo, state, age_s, expected):
    record, _ = begin(repo)
    then = (datetime.now(timezone.utc) - timedelta(seconds=age_s)).isoformat()
    repo.update_execution(record["id"], {"state": state, "updated_at": then})
    after = webapi.settle(repo, repo.get_execution(record["id"]))
    assert after["state"] == expected and bool(after["error"]) == (state != expected)
