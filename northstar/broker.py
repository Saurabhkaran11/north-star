"""Broker: turn a need and a budget into hired agents, one merged answer and a receipt.

The model proposes the plan and writes the merged answer. Code enforces the budget, the
agent limit and the receipt, so those never depend on the model getting them right.
"""

from __future__ import annotations

import asyncio
import json
import re
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, timezone

from pydantic import BaseModel, Field

from . import prompts
from .inspector import CallAgent, judge_reply
from .llm import LLM, LLMError
from .scoring import Probe
from .store import RegistryEntry

MAX_STEPS = 3
DEFAULT_BUDGET = 100

HELP = """Tell me what you need and your budget, for example:

Launch my winter pop-up shop: a name, flyer text and an opening-week plan. Budget: 40 credits

I hire the best-scoring agents for each part and return one result with a receipt."""


class PlanStep(BaseModel):
    agent_name: str = Field(description="Exactly as written in the registry.")
    sub_prompt: str = Field(description="The full, self-contained message to send this agent.")
    why: str = Field(description="Which part of the need this covers.")


class BrokerPlan(BaseModel):
    steps: list[PlanStep]
    unmet: str = Field(description="Parts of the need no agent covers, or empty.")


class MergedAnswer(BaseModel):
    answer: str


@dataclass
class Hire:
    entry: RegistryEntry
    step: PlanStep
    score: float | None
    probe: Probe | None = None
    # Set after the reply is checked: None means the check itself could not run.
    usable: bool | None = None
    check_note: str = ""

    @property
    def delivered(self) -> bool:
        """The agent replied and the reply was not judged unusable."""
        return bool(self.probe and self.probe.replied) and self.usable is not False


def parse_need(text: str) -> tuple[str, int]:
    """Pull 'budget: 40' or '40 credits' out of the message; the rest is the need."""
    match = re.search(r"budget\s*[:=]?\s*(\d+)(?:\s*credits?)?|(\d+)\s*credits?", text, re.I)
    if not match:
        return text.strip(), DEFAULT_BUDGET
    budget = int(match.group(1) or match.group(2))
    need = (text[: match.start()] + text[match.end() :]).strip(" \n.,;-")
    return need, budget


def score_of(entry: RegistryEntry, scorecards: dict[str, dict]) -> float | None:
    card = scorecards.get(entry.address)
    return float(card["total"]) if card else None


def enforce(
    plan: BrokerPlan,
    registry: list[RegistryEntry],
    scorecards: dict[str, dict],
    budget: int,
    max_steps: int = MAX_STEPS,
) -> tuple[list[Hire], list[str]]:
    """Keep only steps that are real, unique and affordable. Returns hires and what was dropped."""
    by_name = {e.name.lower(): e for e in registry}
    hires: list[Hire] = []
    dropped: list[str] = []
    seen: set[str] = set()
    for step in plan.steps:
        entry = by_name.get(step.agent_name.strip().lower())
        if entry is None:
            dropped.append(f"{step.agent_name}: not in the registry")
        elif entry.address in seen:
            dropped.append(f"{entry.name}: already hired for another part")
        else:
            seen.add(entry.address)
            hires.append(Hire(entry=entry, step=step, score=score_of(entry, scorecards)))

    for extra in hires[max_steps:]:
        dropped.append(f"{extra.entry.name}: over the {max_steps}-agent limit")
    hires = hires[:max_steps]

    # Over budget: let go of the weakest agent first (untested counts as weakest).
    while hires and sum(h.entry.price for h in hires) > budget:
        weakest = min(hires, key=lambda h: (h.score if h.score is not None else -1.0))
        hires.remove(weakest)
        dropped.append(f"{weakest.entry.name}: dropped to stay within {budget} credits")
    return hires, dropped


def _status(h: Hire) -> str:
    if h.probe and h.probe.replied and h.usable is False:
        return f"failed check: {h.check_note}"
    if h.probe and h.probe.replied:
        return f"answered in {h.probe.latency_s:.1f}s" + (" (not checked)" if h.usable is None else "")
    return f"no answer ({h.probe.error if h.probe and h.probe.error else 'unknown'})"


def job_record(need: str, budget: int, hires: list[Hire], dropped: list[str], unmet: str, answer: str) -> dict:
    """The same facts as the receipt, as data, for the dashboard."""
    return {
        "created_at": datetime.now(timezone.utc).isoformat(),
        "need": need,
        "budget": budget,
        "spent": sum(h.entry.price for h in hires if h.delivered),
        "hires": [
            {
                "name": h.entry.name,
                "creator": h.entry.creator,
                "price": h.entry.price,
                "score": h.score,
                "status": _status(h),
                "delivered": h.delivered,
            }
            for h in hires
        ],
        "dropped": dropped,
        "unmet": unmet.strip(),
        "answer": answer,
    }


def receipt(hires: list[Hire], dropped: list[str], budget: int, unmet: str) -> str:
    lines = ["**Receipt**", "", "| Agent | Creator | Price | Test score | Result |", "|---|---|---|---|---|"]
    for h in hires:
        score = f"{h.score:.0f}/100" if h.score is not None else "not tested"
        lines.append(f"| {h.entry.name} | {h.entry.creator} | {h.entry.price} | {score} | {_status(h)} |")
    used = sum(h.entry.price for h in hires if h.delivered)
    lines += ["", f"Credits for agents that delivered: {used} of {budget} budget."]
    lines.append("Credits are paid on the marketplace; this receipt records what was used and who made it.")
    if dropped:
        lines += ["", "Not used:"] + [f"- {d}" for d in dropped]
    if unmet.strip():
        lines += ["", f"Not covered by any agent: {unmet.strip()}"]
    return "\n".join(lines)


def _registry_for_prompt(registry: list[RegistryEntry], scorecards: dict[str, dict]) -> str:
    rows = [
        {
            "name": e.name,
            "capability": e.capability,
            "price": e.price,
            "test_score": score_of(e, scorecards),
        }
        for e in registry
    ]
    return json.dumps(rows, indent=2)


async def _check_replies(llm: LLM, hires: list[Hire]) -> None:
    """Grade each reply with the Inspector's quality check, so an error message is not paid for."""

    async def check(hire: Hire) -> None:
        if not (hire.probe and hire.probe.replied):
            return
        try:
            result, _ = await judge_reply(
                llm, claim=hire.entry.capability, test_prompt=hire.step.sub_prompt, reply=hire.probe.text
            )
        except LLMError:
            return  # leave usable=None: the receipt says "not checked" rather than guessing
        hire.usable = result.parsed.usable
        hire.check_note = result.parsed.reason

    await asyncio.gather(*(check(h) for h in hires))


async def run_broker(
    call: CallAgent,
    llm: LLM,
    registry: list[RegistryEntry],
    scorecards: dict[str, dict],
    text: str,
    record: Callable[[dict], None] | None = None,
) -> str:
    """`record` receives a job record whenever agents were hired (the dashboard stores these)."""
    need, budget = parse_need(text)
    if len(need.split()) < 3:
        return HELP
    if not registry:
        return "I have no agents to hire yet. My owner needs to add some to my registry before I can take jobs."

    try:
        plan = (
            await llm.structured(
                system=prompts.PLAN_SYSTEM.format(max_steps=MAX_STEPS),
                user=prompts.PLAN_USER.format(
                    need=need, budget=budget, registry=_registry_for_prompt(registry, scorecards)
                ),
                schema=BrokerPlan,
                max_tokens=4000,
            )
        ).parsed
    except LLMError as e:
        return f"Nothing was hired: I could not plan this job because {e.plain}. Send it again in a minute."

    hires, dropped = enforce(plan, registry, scorecards, budget)
    if not hires:
        return "I found no agent to hire for this within budget.\n\n" + receipt([], dropped, budget, plan.unmet)

    probes = await asyncio.gather(*(call(h.entry.address, h.step.sub_prompt) for h in hires))
    for hire, probe in zip(hires, probes):
        hire.probe = probe

    await _check_replies(llm, hires)
    answered = [h for h in hires if h.delivered]
    if not answered:
        if record:
            record(job_record(need, budget, hires, dropped, plan.unmet, ""))
        return "None of the hired agents returned a usable answer, so there is no result.\n\n" + receipt(hires, dropped, budget, plan.unmet)

    outputs = "\n\n".join(
        f'<output agent="{h.entry.name}" part="{h.step.why}">\n{h.probe.text}\n</output>' for h in answered
    )
    try:
        merged = (
            await llm.structured(
                system=prompts.MERGE_SYSTEM,
                user=prompts.MERGE_USER.format(need=need, outputs=outputs),
                schema=MergedAnswer,
                max_tokens=8000,
            )
        ).parsed.answer
    except LLMError as e:
        # Still hand over what was bought, unmerged, rather than losing the work.
        merged = f"(Not merged because {e.plain}. Each agent's own answer follows.)\n\n" + "\n\n".join(
            f"**{h.entry.name}**\n{h.probe.text}" for h in answered
        )

    if record:
        record(job_record(need, budget, hires, dropped, plan.unmet, merged))
    return f"{merged}\n\n---\n{receipt(hires, dropped, budget, plan.unmet)}"
