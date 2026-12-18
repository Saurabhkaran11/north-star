"""Retries, backoff, circuit breakers, idempotency, execution lifecycle, model resilience."""

from __future__ import annotations

import asyncio

import pytest

from northstar import observability, reliability
from northstar.fake import FakeLLM
from northstar.llm import LLMError, LLMResult, ResilientLLM
from northstar.reliability import Breakers, CircuitBreaker, Executions, Idempotency, RequestContext, RetryPolicy, retry_async
from northstar.scoring import JudgeVerdict

GOOD = dict(addresses_prompt=True, matches_claim=True, substantive=True, free_of_errors=True, reason="ok")


async def no_sleep(_):
    return None


def test_backoff_grows_exponentially_and_is_capped():
    policy = RetryPolicy(attempts=6, base_s=1.0, factor=2.0, max_s=5.0, jitter=0.0)
    assert [policy.delay(n) for n in range(1, 6)] == [1.0, 2.0, 4.0, 5.0, 5.0]
    jittered = RetryPolicy(base_s=1.0, jitter=0.25)
    assert jittered.delay(1, rng=lambda: 0.0) == 0.75 and jittered.delay(1, rng=lambda: 1.0) == 1.25


async def test_retry_succeeds_after_transient_failures():
    calls, delays = [], []

    async def flaky():
        calls.append(1)
        if len(calls) < 3:
            raise ConnectionError("down")
        return "ok"

    async def sleep(d):
        delays.append(d)

    result = await retry_async(flaky, policy=RetryPolicy(attempts=4, base_s=1, jitter=0), retryable=lambda e: isinstance(e, ConnectionError), sleep=sleep)
    assert result == "ok" and len(calls) == 3 and delays == [1.0, 2.0]


async def test_retry_gives_up_and_never_retries_what_is_not_retryable():
    calls = []

    async def always():
        calls.append(1)
        raise ConnectionError("down")

    with pytest.raises(ConnectionError):
        await retry_async(always, policy=RetryPolicy(attempts=3, jitter=0), retryable=lambda e: True, sleep=no_sleep)
    assert len(calls) == 3

    calls.clear()

    async def bad_request():
        calls.append(1)
        raise ValueError("our fault")

    with pytest.raises(ValueError):
        await retry_async(bad_request, policy=RetryPolicy(attempts=5), retryable=lambda e: isinstance(e, ConnectionError), sleep=no_sleep)
    assert len(calls) == 1


def test_circuit_breaker_opens_half_opens_and_closes():
    now = [0.0]
    breaker = CircuitBreaker(threshold=3, reset_s=60, clock=lambda: now[0])
    for _ in range(2):
        breaker.failure()
    assert breaker.state == "closed" and breaker.allow()
    breaker.failure()
    assert breaker.state == "open" and not breaker.allow() and breaker.retry_in_s() == 60
    now[0] = 61
    assert breaker.state == "half-open"
    assert breaker.allow() and not breaker.allow()  # exactly one trial call
    breaker.failure()
    assert breaker.state == "open"  # the trial failed: open again from now
    now[0] = 200
    assert breaker.allow()
    breaker.success()
    assert breaker.state == "closed" and breaker.allow() and breaker.allow()


def test_breakers_are_per_key_and_bounded():
    breakers = Breakers(threshold=1, max_keys=10)
    breakers.get("a").failure()
    assert not breakers.get("a").allow() and breakers.get("b").allow()
    assert breakers.states() == {"a": "open"}
    for i in range(50):
        breakers.get(f"k{i}")
    assert len(breakers._items) == 10


def test_idempotency_replays_and_blocks_in_progress(repo):
    idem = Idempotency(repo)
    assert idem.begin("k1") == ("new", None)
    assert idem.begin("k1") == ("running", None)  # a duplicate while the first is still running
    idem.finish("k1", "the reply")
    assert idem.begin("k1") == ("done", "the reply")
    # A new process (new object, same storage) still knows the answer.
    assert Idempotency(repo).begin("k1") == ("done", "the reply")
    # A failed run (no reply) may be tried again.
    assert idem.begin("k2") == ("new", None)
    idem.finish("k2", None)
    assert idem.begin("k2") == ("new", None)


def test_execution_lifecycle_is_recorded_with_events(repo):
    executions = Executions(repo)
    ctx = RequestContext(agent="northstar-broker", sender="s", owner="alice", idempotency_key="k")
    execution_id = executions.start(ctx, kind="chat", summary="launch my shop")
    executions.event(execution_id, "planned", hires=["Namer"])
    executions.finish(execution_id, "succeeded")
    record = repo.get_execution(execution_id)
    assert record["state"] == "succeeded" and record["owner"] == "alice" and record["correlation_id"] == ctx.correlation_id
    assert [e["kind"] for e in repo.events(execution_id)] == ["received", "planned", "succeeded"]
    with pytest.raises(ValueError):
        executions.finish(execution_id, "made-up-state")


def test_restart_marks_running_work_interrupted_and_dead_letters_it(repo):
    before = Executions(repo)
    ctx = RequestContext(agent="northstar-broker", owner="alice")
    running = before.start(ctx, kind="chat", summary="job in flight")
    finished = before.start(RequestContext(agent="northstar-broker", owner="alice"), kind="chat", summary="done job")
    before.finish(finished, "succeeded")
    other_agent = before.start(RequestContext(agent="northstar-inspector", owner="bob"), kind="chat", summary="other")

    after = Executions(repo)  # the process came back
    assert after.recover_interrupted("northstar-broker") == [running]
    assert repo.get_execution(running)["state"] == "interrupted"
    assert repo.get_execution(finished)["state"] == "succeeded"
    assert repo.get_execution(other_agent)["state"] == "running"  # another agent's work is not touched
    letters = repo.dead_letters()
    assert len(letters) == 1 and letters[0]["execution_id"] == running and letters[0]["correlation_id"] == ctx.correlation_id
    assert after.recover_interrupted("northstar-broker") == []  # idempotent
    # Work this process started itself is live, not a leftover (found by the demo run).
    live = after.start(RequestContext(agent="northstar-broker", owner="alice"), kind="chat", summary="arrived during start-up")
    assert after.recover_interrupted("northstar-broker") == [] and repo.get_execution(live)["state"] == "running"


async def test_cancel_only_reaches_the_owners_own_work(repo):
    executions = Executions(repo)
    started = asyncio.Event()

    async def long_job():
        started.set()
        await asyncio.sleep(60)

    alice = executions.start(RequestContext(agent="a", owner="alice"), kind="chat", summary="x")
    task = asyncio.ensure_future(long_job())
    executions.track(alice, task)
    await started.wait()
    assert executions.cancel("mallory") == []  # someone else cannot cancel it
    assert not task.cancelled()
    assert executions.cancel("alice") == [alice]
    with pytest.raises(asyncio.CancelledError):
        await task


def test_context_is_isolated_per_request():
    assert reliability.current().correlation_id == ""
    token = reliability.bind(RequestContext(correlation_id="c_1", owner="alice"))
    assert reliability.current().owner == "alice"
    reliability.unbind(token)
    assert reliability.current().owner == ""


# --- model resilience -----------------------------------------------------------


class Flaky:
    def __init__(self, failures, hang=False):
        self.failures, self.hang, self.calls = list(failures), hang, 0

    async def structured(self, *, system, user, schema, max_tokens=4000):
        self.calls += 1
        if self.hang:
            await asyncio.sleep(60)
        if self.failures:
            raise self.failures.pop(0)
        return LLMResult(parsed=schema(**GOOD), model="claude-opus-5-5", stop_reason="end_turn", usage={"input_tokens": 1000, "output_tokens": 200})


async def ask(llm):
    return await llm.structured(system="s", user="u", schema=JudgeVerdict)


async def test_llm_retries_transient_failures_then_succeeds():
    inner = Flaky([LLMError("api", "503", retryable=True), LLMError("timeout", "slow", retryable=True)])
    result = await ask(ResilientLLM(inner, policy=RetryPolicy(attempts=3, jitter=0), sleep=no_sleep))
    assert result.parsed.addresses_prompt and inner.calls == 3
    snap = observability.metrics.snapshot()["llm"]
    assert snap["calls"] == 3 and snap["failed"] == 2
    assert snap["input_tokens"] == 1000 and snap["output_tokens"] == 200
    assert snap["cost_usd"] == pytest.approx(1000 * 4 / 1e6 + 200 * 20 / 1e6)


async def test_llm_does_not_retry_auth_refusal_or_bad_requests():
    for error in (LLMError("api", "401 bad key"), LLMError("refusal", "declined"), LLMError("unparsed", "junk")):
        inner = Flaky([error])
        with pytest.raises(LLMError):
            await ask(ResilientLLM(inner, policy=RetryPolicy(attempts=3), sleep=no_sleep))
        assert inner.calls == 1


async def test_llm_timeout_becomes_an_llm_error():
    inner = Flaky([], hang=True)
    with pytest.raises(LLMError) as caught:
        await ask(ResilientLLM(inner, policy=RetryPolicy(attempts=2, jitter=0), timeout_s=0.02, sleep=no_sleep))
    assert caught.value.kind == "timeout" and inner.calls == 2


async def test_llm_circuit_opens_after_repeated_failures_and_stops_calling():
    inner = Flaky([LLMError("api", "500", retryable=True)] * 10)
    llm = ResilientLLM(inner, policy=RetryPolicy(attempts=1), breaker=CircuitBreaker(threshold=2, reset_s=60), sleep=no_sleep)
    for _ in range(2):
        with pytest.raises(LLMError):
            await ask(llm)
    with pytest.raises(LLMError) as caught:
        await ask(llm)
    assert caught.value.kind == "circuit_open" and inner.calls == 2  # the third call never reached the model
    assert "paused" in caught.value.plain


async def test_refusals_do_not_open_the_circuit():
    inner = Flaky([LLMError("refusal", "declined")] * 5)
    llm = ResilientLLM(inner, policy=RetryPolicy(attempts=1), breaker=CircuitBreaker(threshold=2), sleep=no_sleep)
    for _ in range(5):
        with pytest.raises(LLMError) as caught:
            await ask(llm)
        assert caught.value.kind == "refusal"


async def test_fake_llm_still_works_unwrapped():
    assert (await ask(FakeLLM({"JudgeVerdict": lambda s, u: GOOD}))).model == "fake"
