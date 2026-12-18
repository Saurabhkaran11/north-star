"""Offline stand-in for Claude. Crude keyword heuristics, for tests and no-network demos only.

Scores from FakeLLM mean nothing; set NORTHSTAR_FAKE_LLM=1 only to exercise the plumbing.
"""

from __future__ import annotations

import json
import re
from collections.abc import Callable
from typing import TypeVar

from pydantic import BaseModel

from .llm import LLMResult

T = TypeVar("T", bound=BaseModel)


def _tag(text: str, name: str) -> str:
    match = re.search(rf"<{name}>\n?(.*?)\n?</{name}>", text, re.S)
    return match.group(1).strip() if match else ""


def _words(text: str) -> set[str]:
    return {w for w in re.findall(r"[a-z]{4,}", text.lower())}


def _judge(system: str, user: str) -> dict:
    prompt, reply = _tag(user, "test_prompt"), _tag(user, "agent_reply")
    has_error = bool(re.search(r"traceback|exception|error|rate limit", reply, re.I))
    on_topic = len(_words(prompt) & _words(reply)) >= 2
    answered = bool(reply) and not has_error and on_topic
    return {
        "addresses_prompt": answered,
        "matches_claim": answered,
        "substantive": answered and len(reply.split()) >= 5,
        "free_of_errors": bool(reply) and not has_error,
        "reason": "Offline heuristic: " + ("reply is on topic." if answered else "reply is empty, off topic or an error."),
    }


def _doctor(system: str, user: str) -> dict:
    listing = _tag(user, "draft_listing")
    first = listing.strip().splitlines()[0][:60]
    return {
        "title": first,
        "one_line_job": first,
        "test_prompt": "Offline mode: no test prompt generated.",
        "unverified_claims": [w for w in ("best", "fastest", "any") if re.search(rf"\b{w}\b", listing, re.I)],
        "changes": ["Offline heuristic: title taken from the first line."],
        "claims": [{"claim": first, "status": "untestable", "evidence": "Offline heuristic: not checked."}],
        "keywords": sorted(_words(first))[:6],
    }


def _consistency(system: str, user: str) -> dict:
    replies = re.findall(r"<reply run=\"\d+\">\n?(.*?)\n?</reply>", user, re.S)
    pairs = []
    for a, b in zip(replies, replies[1:]):
        wa, wb = _words(a), _words(b)
        same = a.strip() == b.strip() or (bool(wa | wb) and len(wa & wb) / len(wa | wb) >= 0.3)
        pairs.append({"equivalent": same, "reason": "Offline heuristic: word overlap."})
    return {"pairs": pairs}


def _cases(system: str, user: str) -> dict:
    claim = _tag(user, "claim")
    count = int(re.search(r"Write (\d+) prompts", system).group(1))
    return {"cases": [{"prompt": f"Show what you do ({i + 1}): {claim}", "checks": "Offline heuristic: any on-topic reply."} for i in range(count)]}


def _plan(system: str, user: str) -> dict:
    need = _tag(user, "need")
    budget = int(_tag(user, "budget_credits") or 0)
    registry = json.loads(_tag(user, "registry") or "[]")
    steps, spent = [], 0
    ranked = sorted(registry, key=lambda e: -(e["test_score"] or 0))
    for entry in ranked:
        if len(steps) == 3 or spent + entry["price"] > budget:
            continue
        if _words(need) & _words(entry["capability"]):
            steps.append({"agent_name": entry["name"], "sub_prompt": need, "why": entry["capability"]})
            spent += entry["price"]
    return {"steps": steps, "unmet": "" if steps else "No registry agent matched this need."}


def _merge(system: str, user: str) -> dict:
    outputs = re.findall(r'<output agent="(.*?)".*?>\n(.*?)\n</output>', user, re.S)
    return {"answer": "\n\n".join(f"**{name}**\n{text}" for name, text in outputs)}


DEFAULT_HANDLERS: dict[str, Callable[[str, str], dict]] = {
    "JudgeVerdict": _judge,
    "ListingRewrite": _doctor,
    "BrokerPlan": _plan,
    "MergedAnswer": _merge,
    "ConsistencyVerdict": _consistency,
    "TestPlan": _cases,
}


class FakeLLM:
    def __init__(self, handlers: dict[str, Callable[[str, str], dict]] | None = None):
        self.handlers = {**DEFAULT_HANDLERS, **(handlers or {})}
        self.calls: list[str] = []

    async def structured(self, *, system: str, user: str, schema: type[T], max_tokens: int = 4000) -> LLMResult[T]:
        self.calls.append(schema.__name__)
        data = self.handlers[schema.__name__](system, user)
        return LLMResult(parsed=schema(**data), model="fake", stop_reason="end_turn", usage={})
