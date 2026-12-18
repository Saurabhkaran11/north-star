"""Offline tests: rubric maths, request parsing, and the Inspector and Broker flows with stubs."""

from __future__ import annotations

import pytest

from northstar import broker, scoring
from northstar.broker import BrokerPlan, PlanStep, enforce, parse_need, run_broker
from northstar.fake import FakeLLM
from northstar.inspector import InspectRequest, inspect, parse_request
from northstar.llm import LLMError
from northstar.scoring import JudgeVerdict, Probe
from northstar.store import RegistryEntry

ADDR_A = "agent1q" + "a" * 58
ADDR_B = "agent1q" + "b" * 58
ADDR_C = "agent1q" + "c" * 58

GOOD = JudgeVerdict(addresses_prompt=True, matches_claim=True, substantive=True, free_of_errors=True, reason="ok")


def stub_call(replies: dict[str, list[Probe]]):
    async def call(address: str, text: str) -> Probe:
        return replies[address].pop(0)

    return call


# --- rubric ---------------------------------------------------------------


def test_perfect_agent_scores_100():
    probes = [Probe(True, 1.0, "- a\n- b"), Probe(True, 2.0, "- c\n- d")]
    card = scoring.build_scorecard(
        address=ADDR_A, claim="c", test_prompt="p", probes=probes, verdict=GOOD, graded=True, reason="ok"
    )
    assert card.total == 100


def test_silent_agent_scores_0():
    probes = [Probe(False, error="timeout"), Probe(False, error="timeout")]
    card = scoring.build_scorecard(
        address=ADDR_A, claim="c", test_prompt="p", probes=probes, verdict=None, graded=True, reason="x"
    )
    assert card.total == 0


def test_speed_is_linear_between_fast_and_slow():
    assert scoring.speed_score([Probe(True, 5.0, "x")]) == 15
    assert scoring.speed_score([Probe(True, 60.0, "x")]) == 0
    assert scoring.speed_score([Probe(True, 32.5, "x")]) == pytest.approx(7.5)


def test_off_task_reply_gets_no_quality_marks():
    verdict = JudgeVerdict(
        addresses_prompt=False, matches_claim=False, substantive=True, free_of_errors=True, reason="off task"
    )
    assert scoring.quality_score(verdict) == 0


def test_consistency_rewards_same_shape():
    same = [Probe(True, 1, '{"a": 1}'), Probe(True, 1, '{"a": 2}')]
    different = [Probe(True, 1, '{"a": 1}'), Probe(True, 1, "- one\n- two\n- three and a lot more text here")]
    assert scoring.consistency_score(same) == 15
    assert scoring.consistency_score(different) < 15
    assert scoring.consistency_score([Probe(True, 1, "only one")]) == 0


# --- inspector ------------------------------------------------------------


def test_parse_request():
    req = parse_request(f"{ADDR_A}\nclaim: Summarises text\nprompt: Summarise this:\nline two")
    assert req == InspectRequest(ADDR_A, "Summarises text", "Summarise this:\nline two")
    assert parse_request("hello there") is None
    assert parse_request(f"{ADDR_A} with no prompt") is None


async def test_inspect_happy_path():
    call = stub_call({ADDR_A: [Probe(True, 2.0, "The council voted for bike lanes."), Probe(True, 2.0, "Council approved bike lanes.")]})
    llm = FakeLLM({"JudgeVerdict": lambda s, u: GOOD.model_dump()})
    card = await inspect(call, llm, InspectRequest(ADDR_A, "Summarises", "Summarise the council vote"))
    assert card.graded and card.total == 100 and card.replies == 2


async def test_silent_agent_is_not_sent_to_the_judge():
    call = stub_call({ADDR_A: [Probe(False, error="no reply within 60s")] * 2})
    llm = FakeLLM()
    card = await inspect(call, llm, InspectRequest(ADDR_A, "c", "p"))
    assert card.total == 0 and card.graded and llm.calls == []


async def test_judge_failure_is_reported_not_scored_as_zero():
    def boom(system, user):
        raise LLMError("api", "down")

    call = stub_call({ADDR_A: [Probe(True, 1.0, "answer"), Probe(True, 1.0, "answer")]})
    card = await inspect(call, FakeLLM({"JudgeVerdict": boom}), InspectRequest(ADDR_A, "c", "p"))
    assert not card.graded
    assert "not graded" in card.to_text()
    assert card.total == 60  # answers + speed + consistency only


# --- broker ---------------------------------------------------------------

REGISTRY = [
    RegistryEntry(name="Namer", address=ADDR_A, creator="Lena", capability="invents shop names", price=10),
    RegistryEntry(name="Flyer", address=ADDR_B, creator="Omar", capability="writes flyer text", price=20),
    RegistryEntry(name="Planner", address=ADDR_C, creator="Mei", capability="writes weekly plans", price=30),
]
CARDS = {ADDR_A: {"total": 90}, ADDR_B: {"total": 40}}


def test_parse_need():
    assert parse_need("Launch my shop. Budget: 40 credits") == ("Launch my shop", 40)
    assert parse_need("Launch my shop for 25 credits") == ("Launch my shop for", 25)
    assert parse_need("Launch my shop") == ("Launch my shop", broker.DEFAULT_BUDGET)


def step(name: str) -> PlanStep:
    return PlanStep(agent_name=name, sub_prompt="do it", why="part")


def test_enforce_drops_unknown_duplicate_and_over_budget():
    plan = BrokerPlan(steps=[step("Namer"), step("namer"), step("Ghost"), step("Flyer"), step("Planner")], unmet="")
    hires, dropped = enforce(plan, REGISTRY, CARDS, budget=45)
    # 10 + 20 + 30 = 60 > 45, so the untested Planner goes first: 30 left, within budget.
    assert [h.entry.name for h in hires] == ["Namer", "Flyer"]
    assert any("Ghost" in d for d in dropped)
    assert any("already hired" in d for d in dropped)
    assert any("Planner" in d and "45 credits" in d for d in dropped)


async def test_broker_end_to_end_names_every_creator():
    plan = {"steps": [step("Namer").model_dump(), step("Flyer").model_dump()], "unmet": "opening-week plan"}
    llm = FakeLLM({"BrokerPlan": lambda s, u: plan, "JudgeVerdict": lambda s, u: GOOD.model_dump()})
    call = stub_call({ADDR_A: [Probe(True, 1.2, "Frost & Found")], ADDR_B: [Probe(False, error="no reply within 60s")]})
    out = await run_broker(call, llm, REGISTRY, CARDS, "Launch my winter pop-up shop. Budget: 40 credits")
    assert "Frost & Found" in out
    assert "| Namer | Lena | 10 | 90/100 | answered in 1.2s |" in out
    assert "| Flyer | Omar | 20 | 40/100 | no answer (no reply within 60s) |" in out
    assert "Credits for agents that delivered: 10 of 40" in out
    assert "Not covered by any agent: opening-week plan" in out


async def test_broker_planner_down_hires_nobody():
    def boom(system, user):
        raise LLMError("api", "down")

    out = await run_broker(stub_call({}), FakeLLM({"BrokerPlan": boom}), REGISTRY, CARDS, "Launch my winter shop")
    assert "Nothing was hired" in out


async def test_broker_records_the_job_for_the_dashboard():
    plan = {"steps": [step("Namer").model_dump(), step("Flyer").model_dump()], "unmet": "plan"}
    llm = FakeLLM({"BrokerPlan": lambda s, u: plan, "JudgeVerdict": lambda s, u: GOOD.model_dump()})
    call = stub_call({ADDR_A: [Probe(True, 1.2, "Frost & Found")], ADDR_B: [Probe(False, error="no reply within 60s")]})
    jobs: list[dict] = []
    await run_broker(call, llm, REGISTRY, CARDS, "Launch my winter pop-up shop. Budget: 40 credits", record=jobs.append)
    (job,) = jobs
    assert job["spent"] == 10 and job["budget"] == 40 and job["unmet"] == "plan"
    assert [(h["name"], h["delivered"]) for h in job["hires"]] == [("Namer", True), ("Flyer", False)]


BAD = JudgeVerdict(addresses_prompt=False, matches_claim=False, substantive=False, free_of_errors=False, reason="Error message, no flyer.")


def _judge_by_reply(system, user):
    return (BAD if "Rate limit" in user else GOOD).model_dump()


async def test_broker_does_not_count_an_error_reply_as_delivered():
    plan = {"steps": [step("Namer").model_dump(), step("Flyer").model_dump()], "unmet": ""}
    llm = FakeLLM({"BrokerPlan": lambda s, u: plan, "JudgeVerdict": _judge_by_reply})
    call = stub_call({ADDR_A: [Probe(True, 1.0, "Frost & Found")], ADDR_B: [Probe(True, 0.5, "Rate limit exceeded.")]})
    out = await run_broker(call, llm, REGISTRY, CARDS, "Launch my winter pop-up shop. Budget: 40 credits")
    assert "| Flyer | Omar | 20 | 40/100 | failed check: Error message, no flyer. |" in out
    assert "Credits for agents that delivered: 10 of 40" in out
    assert "Rate limit exceeded" not in out.split("---")[0]  # kept out of the merged answer


async def test_broker_all_replies_unusable_returns_no_result():
    plan = {"steps": [step("Flyer").model_dump()], "unmet": ""}
    llm = FakeLLM({"BrokerPlan": lambda s, u: plan, "JudgeVerdict": lambda s, u: BAD.model_dump()})
    out = await run_broker(stub_call({ADDR_B: [Probe(True, 0.5, "Rate limit exceeded.")]}), llm, REGISTRY, CARDS, "Write flyer text for my shop")
    assert "no result" in out and "MergedAnswer" not in llm.calls
    assert "Credits for agents that delivered: 0 of" in out


async def test_broker_check_unavailable_is_labelled_not_guessed():
    def boom(system, user):
        raise LLMError("api", "down")

    plan = {"steps": [step("Namer").model_dump()], "unmet": ""}
    llm = FakeLLM({"BrokerPlan": lambda s, u: plan, "JudgeVerdict": boom})
    out = await run_broker(stub_call({ADDR_A: [Probe(True, 1.0, "Frost & Found")]}), llm, REGISTRY, CARDS, "Name my winter shop")
    assert "answered in 1.0s (not checked)" in out and "Frost & Found" in out


async def test_missing_credentials_become_an_llm_error(monkeypatch):
    import anthropic

    from northstar.llm import ClaudeLLM

    for name in ("ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_PROFILE"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("ANTHROPIC_CONFIG_DIR", "/nonexistent-northstar-test")

    class NoCredentialsMessages:
        async def parse(self, **kwargs):
            raise TypeError("Could not resolve authentication method. Expected one of api_key...")

    client = anthropic.AsyncAnthropic(api_key="placeholder-not-used")
    client.beta.messages.parse = NoCredentialsMessages().parse
    with pytest.raises(LLMError) as caught:
        await ClaudeLLM(client=client).structured(system="s", user="u", schema=JudgeVerdict)
    assert caught.value.kind == "api" and "credentials" in str(caught.value)
