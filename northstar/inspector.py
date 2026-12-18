"""Inspector: test an agent with its own test prompt and produce a scorecard."""

from __future__ import annotations

import re
from collections.abc import Awaitable, Callable
from dataclasses import dataclass

from . import config, prompts
from .llm import LLM, LLMError, LLMResult
from .scoring import JudgeVerdict, Probe, Scorecard, build_scorecard

# call(address, text) -> Probe. The uAgents layer supplies the real one; tests pass a stub.
CallAgent = Callable[[str, str], Awaitable[Probe]]

ADDRESS_RE = re.compile(r"agent1q[0-9a-z]{38,}")

HELP = """Send me three things and I will test the agent and score it out of 100:

agent1q...   (the agent's address)
claim: what the listing says it does
prompt: the test prompt to send it

Example:
agent1qw5...x9
claim: Summarises any text in 3 bullet points
prompt: Summarise in 3 bullets: The council voted 6-3 to add bike lanes downtown."""


@dataclass
class InspectRequest:
    address: str
    claim: str
    test_prompt: str


def parse_request(text: str) -> InspectRequest | None:
    address = ADDRESS_RE.search(text)
    # `prompt:` runs to the end of the message so multi-line test prompts survive.
    prompt = re.search(r"^\s*(?:test[ _]?)?prompt\s*:\s*(.+)", text, re.I | re.M | re.S)
    if not address or not prompt:
        return None
    before_prompt = text[: prompt.start()]
    claim = re.search(r"^\s*claim\s*:\s*(.+?)\s*$", before_prompt, re.I | re.M)
    return InspectRequest(
        address=address.group(0),
        claim=claim.group(1).strip() if claim else "(no claim given)",
        test_prompt=prompt.group(1).strip(),
    )


async def judge_reply(
    llm: LLM, *, claim: str, test_prompt: str, reply: str
) -> tuple[LLMResult[JudgeVerdict], list[str]]:
    """Grade one reply. Returns the model result and any notes (such as truncation)."""
    notes: list[str] = []
    if len(reply) > config.MAX_REPLY_CHARS:
        notes.append(
            f"The reply was {len(reply):,} characters; only the first "
            f"{config.MAX_REPLY_CHARS:,} were graded."
        )
        reply = reply[: config.MAX_REPLY_CHARS] + "\n[reply cut here for grading]"
    result = await llm.structured(
        system=prompts.JUDGE_SYSTEM,
        user=prompts.JUDGE_USER.format(claim=claim, test_prompt=test_prompt, reply=reply),
        schema=JudgeVerdict,
        max_tokens=2000,
    )
    return result, notes


async def inspect(
    call: CallAgent, llm: LLM, request: InspectRequest, *, runs: int = 2
) -> Scorecard:
    # Runs go one after another so the second measures a repeat, not load.
    probes = [await call(request.address, request.test_prompt) for _ in range(runs)]
    first_reply = next((p for p in probes if p.replied), None)

    common = dict(
        address=request.address,
        claim=request.claim,
        test_prompt=request.test_prompt,
        probes=probes,
    )

    if first_reply is None:
        errors = sorted({p.error for p in probes if p.error})
        why = "; ".join(errors) if errors else "no reply"
        return build_scorecard(
            **common,
            verdict=None,
            graded=True,  # silence is a real zero, not a grading failure
            reason=f"The agent did not answer any test run ({why}).",
        )

    try:
        result, notes = await judge_reply(
            llm, claim=request.claim, test_prompt=request.test_prompt, reply=first_reply.text
        )
    except LLMError as e:
        # The grader failing is our problem, not the agent's: report it, do not score it as 0.
        return build_scorecard(
            **common,
            verdict=None,
            graded=False,
            reason=f"The agent replied, but the quality grader was unavailable ({e.kind}).",
        )

    return build_scorecard(
        **common, verdict=result.parsed, graded=True, reason=result.parsed.reason, notes=notes
    )
