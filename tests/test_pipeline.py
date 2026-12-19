"""The request pipeline every chat message goes through (northstar.chat.process), without
uAgents: rate limits, input limits, duplicates, tracing, failure, cancellation, isolation."""

from __future__ import annotations

import asyncio

import pytest

from northstar import observability, reliability
from northstar.chat import AgentCaller, process, request_context
from northstar.runtime import build_services
from northstar.scoring import Probe

from .conftest import ADDR_A, ADDR_B

GATEWAY = "agent1qgateway"


def req(sender=ADDR_A, msg_id="m1", metadata=None, trusted=()):
    return request_context(agent="northstar-test", sender=sender, msg_id=msg_id, metadata=metadata or {}, trusted=set(trusted))


async def no_call(address, text):
    return Probe(False, error="unused")


async def run(services, handler, text="hello there", **kw):
    return await process(name="northstar-test", text=text, req=req(**kw), services=services, handler=handler, call=no_call)


@pytest.fixture
def services(repo):
    return build_services(repo, rate_per_minute=1000)


async def test_every_request_is_traceable_from_one_correlation_id(services):
    seen = {}

    async def handler(text, call):
        seen["ctx"] = reliability.current()
        return "done"

    assert await run(services, handler) == "done"
    ctx = seen["ctx"]
    assert ctx.correlation_id.startswith("c_") and ctx.execution_id.startswith("x_") and ctx.owner == ADDR_A
    record = services.repo.get_execution(ctx.execution_id)
    assert record["state"] == "succeeded" and record["correlation_id"] == ctx.correlation_id and record["agent"] == "northstar-test"
    assert [e["kind"] for e in services.repo.events(ctx.execution_id)] == ["received", "succeeded"]
    audit = [e for e in services.repo.audit_events() if e["action"] == "request.accepted"]
    assert audit and audit[0]["correlation_id"] == ctx.correlation_id and audit[0]["actor"] == ADDR_A
    assert "hello there" not in str(services.repo.audit_events())  # message bodies are not in the audit log
    assert reliability.current().correlation_id == ""  # the context does not leak past the request


async def test_only_a_trusted_gateway_can_speak_for_a_user():
    meta = {"x-user": "alice", "x-correlation-id": "c_from_web"}
    trusted = req(sender=GATEWAY, metadata=meta, trusted={GATEWAY})
    assert trusted.owner == "alice" and trusted.correlation_id == "c_from_web"
    forged = req(sender=ADDR_B, metadata=meta, trusted={GATEWAY})
    assert forged.owner == ADDR_B and forged.correlation_id != "c_from_web"  # a stranger claiming to be alice is just themselves


async def test_duplicate_message_runs_once_and_replays_the_answer(services):
    """Audit finding B9."""
    runs = []

    async def handler(text, call):
        runs.append(text)
        return f"answer {len(runs)}"

    first = await run(services, handler, msg_id="same")
    second = await run(services, handler, msg_id="same")
    assert first == second == "answer 1" and len(runs) == 1
    assert await run(services, handler, msg_id="other") == "answer 2"
    assert await run(services, handler, msg_id="same", sender=ADDR_B) == "answer 3"  # same id from another sender is other work
    assert observability.metrics.get("duplicates_total", agent="northstar-test", kind="replayed") == 1


async def test_duplicate_arriving_while_the_first_is_running_is_dropped(services):
    release, started, runs = asyncio.Event(), asyncio.Event(), []

    async def handler(text, call):
        runs.append(1)
        started.set()
        await release.wait()
        return "slow answer"

    first = asyncio.ensure_future(run(services, handler, msg_id="dup"))
    await started.wait()
    assert await run(services, handler, msg_id="dup") is None  # nothing is sent for the duplicate
    release.set()
    assert await first == "slow answer" and len(runs) == 1


async def test_rate_limit_stops_a_flood_before_any_work(repo):
    services = build_services(repo, rate_per_minute=3)
    runs = []

    async def handler(text, call):
        runs.append(1)
        return "ok"

    replies = [await run(services, handler, msg_id=f"m{i}") for i in range(6)]
    assert replies[:3] == ["ok"] * 3 and all("faster than I can serve" in r for r in replies[3:]) and len(runs) == 3
    assert await run(services, handler, msg_id="x", sender=ADDR_B) == "ok"  # another sender is unaffected
    assert observability.metrics.get("requests_rejected_total", agent="northstar-test", reason="rate_limit") == 3
    assert sum(e["outcome"] == "rate_limited" for e in repo.audit_events()) == 3


@pytest.mark.parametrize("text,phrase", [("x" * 8001, "the limit is 8,000"), ("\x00\x01\x02", "is empty")])
async def test_invalid_input_never_reaches_the_handler(services, text, phrase):
    async def handler(text, call):
        raise AssertionError("must not run")

    assert phrase in await run(services, handler, text=text)
    assert services.repo.list_executions() == []


async def test_handler_failure_is_recorded_dead_lettered_and_not_cached(services):
    attempts = []

    async def handler(text, call):
        attempts.append(1)
        if len(attempts) == 1:
            raise RuntimeError("database exploded with token sk-ant-api03-SECRETSECRETSECRET")
        return "second time lucky"

    reply = await run(services, handler, msg_id="m")
    assert "failed on my side" in reply and "Reference c_" in reply and "exploded" not in reply  # no internals shown to the sender
    failed = services.repo.list_executions(state="failed")
    assert len(failed) == 1 and "RuntimeError" in failed[0]["error"]
    assert "sk-ant" not in str(failed) + str(services.repo.dead_letters())  # stored errors are redacted
    letters = services.repo.dead_letters()
    assert len(letters) == 1 and letters[0]["execution_id"] == failed[0]["id"]
    assert observability.metrics.get("requests_failed_total", agent="northstar-test") == 1
    assert await run(services, handler, msg_id="m") == "second time lucky"  # a failure is not replayed as the answer
    assert observability.metrics.snapshot()["agents"]["northstar-test"] == {"requests": 2.0, "failed": 1.0, "failure_rate": 0.5}


async def test_cancel_stops_the_owners_running_request(services):
    started = asyncio.Event()

    async def slow(text, call):
        started.set()
        await asyncio.sleep(60)
        return "never"

    async def unused(text, call):
        raise AssertionError("cancel must not start work")

    job = asyncio.ensure_future(run(services, slow, msg_id="job"))
    await started.wait()
    assert "nothing running" in await run(services, unused, text="cancel", sender=ADDR_B, msg_id="c0")  # someone else cannot cancel it
    assert await run(services, unused, text="cancel", msg_id="c1") == "Cancelled 1 running request."
    assert "was cancelled" in await job
    assert [e["state"] for e in services.repo.list_executions(owner=ADDR_A)] == ["cancelled"]
    assert await run(services, unused, text="Cancel.", msg_id="c2") == "You have nothing running with me to cancel."


async def test_shutdown_cancels_in_flight_work_and_records_it(services):
    started = asyncio.Event()

    async def slow(text, call):
        started.set()
        await asyncio.sleep(60)

    job = asyncio.ensure_future(run(services, slow))
    await started.wait()
    assert services.executions.shutdown() == 1
    assert "was cancelled" in await job
    assert services.repo.list_executions()[0]["state"] == "cancelled"


async def test_many_concurrent_requests_each_keep_their_own_identity(services):
    async def handler(text, call):
        mine = reliability.current()
        await asyncio.sleep(0.01)
        assert reliability.current() is mine  # another request did not overwrite this one's context
        return f"{text}|{mine.owner}|{mine.correlation_id}"

    results = await asyncio.gather(*(run(services, handler, text=f"job {i}", sender=f"agent1qsender{i}", msg_id=f"m{i}") for i in range(50)))
    assert len({r.split("|")[2] for r in results}) == 50
    for i, result in enumerate(results):
        assert result.startswith(f"job {i}|agent1qsender{i}|")
    assert len(services.repo.list_executions(state="succeeded", limit=500)) == 50


# --- agent-to-agent calls ----------------------------------------------------------


class FakeCtx:
    def __init__(self, deliver=True):
        self.sent, self.deliver = [], deliver

    async def send(self, address, message):
        from uagents_core.types import DeliveryStatus, MsgStatus

        self.sent.append((address, message))
        return MsgStatus(status=DeliveryStatus.DELIVERED if self.deliver else DeliveryStatus.FAILED, detail="404: Target agent not found", destination=address, endpoint="", session=None)


async def test_late_reply_after_a_timeout_is_dropped_not_answered():
    """Audit finding B3: a late reply used to be handled as a new request, which could loop."""
    now = [0.0]
    caller = AgentCaller(timeout_s=0.01, clock=lambda: now[0])
    probe = await caller.call(FakeCtx(), ADDR_B, "ping")
    assert not probe.replied and "no reply within" in probe.error
    assert caller.resolve(ADDR_B, "sorry I am late") is True  # swallowed
    assert caller.resolve(ADDR_B, "a genuinely new request") is False  # only one late message is dropped
    await caller.call(FakeCtx(), ADDR_B, "ping")
    now[0] += 301
    assert caller.resolve(ADDR_B, "much later") is False  # after the window it is a new request again
    assert observability.metrics.total("late_replies_dropped_total") == 1


async def test_reply_resolves_the_waiting_call_and_undelivered_is_reported():
    caller = AgentCaller(timeout_s=1)
    ctx = FakeCtx()
    waiting = asyncio.ensure_future(caller.call(ctx, ADDR_B, "question", metadata={"x-user": "alice"}))
    await asyncio.sleep(0)
    await asyncio.sleep(0)
    assert caller.resolve(ADDR_A, "from someone else") is False
    assert caller.resolve(ADDR_B, "the answer") is True
    probe = await waiting
    assert probe.replied and probe.text == "the answer"
    assert [type(c).__name__ for c in ctx.sent[0][1].content] == ["TextContent", "MetadataContent"]
    failed = await caller.call(FakeCtx(deliver=False), ADDR_B, "q")
    assert not failed.replied and "could not deliver" in failed.error
    assert caller._locks and len(caller._pending) == 0


async def test_every_agent_can_take_a_chat_message_with_real_lengths(repo):
    """Our agents' names, a full-length address and the message ids uAgents makes. A shorter
    column once made PostgreSQL refuse every chat request to the Inspector and Listing Doctor."""
    from uuid import uuid4

    from northstar import db
    from northstar.handlers import AGENT_NAMES

    services = build_services(repo)

    async def handler(text, call):
        return "done"

    for name in AGENT_NAMES.values():
        context = request_context(agent=name, sender=ADDR_A, msg_id=str(uuid4()), metadata={}, trusted=set())
        assert len(context.idempotency_key) <= db.Execution.idempotency_key.type.length  # SQLite does not check
        assert await process(name=name, text="hello", req=context, services=services, handler=handler, call=no_call) == "done"


async def test_model_use_is_kept_with_the_request(services):
    from northstar import observability

    async def handler(text, call):
        for ok in (True, False):
            observability.record_llm(model="claude-opus-5-5", purpose="t", usage={"input_tokens": 1_000_000, "output_tokens": 0}, seconds=1, ok=ok, kind="" if ok else "timeout")
        return "done"

    await run(services, handler)
    used = [e for e in services.repo.audit_events() if e["action"] == "model.usage"]
    assert len(used) == 1 and used[0]["correlation_id"]
    assert {k: used[0]["data"][k] for k in ("calls", "failed", "input_tokens", "cost_usd")} == {"calls": 2, "failed": 1, "input_tokens": 1_000_000, "cost_usd": 4.0}
