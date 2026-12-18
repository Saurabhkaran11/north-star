"""Inspector: test an agent with its own test prompt and produce a scorecard."""

from __future__ import annotations

import asyncio
import re
from collections.abc import Awaitable, Callable
from dataclasses import dataclass

from pydantic import BaseModel, Field

from . import config, prompts
from .llm import LLM, LLMError, LLMResult
from .scoring import JudgeVerdict, Probe, Scorecard, build_scorecard, quality_score, repeat_replies
from .security import fence, injection_signals

# call(address, text) -> Probe. The uAgents layer supplies the real one; tests pass a stub.
CallAgent = Callable[[str, str], Awaitable[Probe]]

ADDRESS_RE = re.compile(r"agent1q[0-9a-z]{38,}")
MAX_RUNS = 5
MAX_CASES = 3
DEFAULT_RUNS = 2

HELP = """Send me three things and I will test the agent and score it out of 100:

agent1q...   (the agent's address)
claim: what the listing says it does
prompt: the test prompt to send it

Example:
agent1qw5...x9
claim: Summarises any text in 3 bullet points
prompt: Summarise in 3 bullets: The council voted 6-3 to add bike lanes downtown.

Options, each on its own line before `prompt:`:
runs: 3      how many times to send the prompt (1 to 5, default 2)
cases: 2     leave out `prompt:` and I write this many test prompts from the claim (1 to 3)

Send `history agent1q...` to see an agent's earlier scores."""


class InspectRejected(ValueError):
    """The request cannot be run as asked. The message is safe to show the sender."""


@dataclass
class InspectRequest:
    address: str
    claim: str
    test_prompt: str
    runs: int = DEFAULT_RUNS
    cases: int = 0  # > 0: generate this many test prompts from the claim instead


class GeneratedCase(BaseModel):
    prompt: str = Field(description="A self-contained test prompt.")
    checks: str = Field(description="What a correct reply must contain, in one line.")


class TestPlan(BaseModel):
    __test__ = False  # not a pytest class, despite the name
    cases: list[GeneratedCase]


class PairVerdict(BaseModel):
    equivalent: bool = Field(description="The two replies give the same answer.")
    reason: str = Field(description="One short sentence.")


class ConsistencyVerdict(BaseModel):
    pairs: list[PairVerdict] = Field(description="One entry per consecutive pair of replies, in order.")


def _option(text: str, name: str, low: int, high: int) -> tuple[str, int | None]:
    """Pull a `name: N` line out of the text. Out-of-range values are clamped."""
    match = re.search(rf"^[ \t]*{name}\s*:\s*(\d{{1,3}})[ \t]*$\n?", text, re.I | re.M)
    if not match:
        return text, None
    return text[: match.start()] + text[match.end():], max(low, min(high, int(match.group(1))))


def parse_request(text: str) -> InspectRequest | None:
    address = ADDRESS_RE.search(text)
    if not address:
        return None
    # `prompt:` runs to the end of the message so multi-line test prompts survive; options
    # are therefore only read from the part before it.
    prompt = re.search(r"^\s*(?:test[ _]?)?prompt\s*:\s*(.+)", text, re.I | re.M | re.S)
    head = text[: prompt.start()] if prompt else text
    head, runs = _option(head, "runs", 1, MAX_RUNS)
    head, cases = _option(head, "cases", 1, MAX_CASES)
    claim = re.search(r"^\s*claim\s*:\s*(.+?)\s*$", head, re.I | re.M)
    if not prompt and not claim:
        return None  # nothing to send and nothing to write a test from
    return InspectRequest(
        address=address.group(0),
        claim=claim.group(1).strip() if claim else "(no claim given)",
        test_prompt=prompt.group(1).strip() if prompt else "",
        runs=runs or DEFAULT_RUNS,
        cases=0 if prompt else (cases or 2),
    )


def identity_problem(address: str, own_address: str | None = None) -> str | None:
    """Why this address cannot be tested, or None. Checks the bech32 checksum, so a
    mistyped address is refused at once instead of costing two full timeouts."""
    if own_address and address == own_address:
        return "That is my own address. I cannot test myself."
    try:
        import bech32

        prefix, data = bech32.bech32_decode(address)
    except Exception:  # the library raises several types for malformed input
        prefix, data = None, None
    if prefix != "agent" or not data:
        return "That address is not valid (its checksum does not match). Copy it again from the agent's page."
    return None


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
        # fence(): the text being graded cannot close its own tag and speak as the prompt.
        user=prompts.JUDGE_USER.format(claim=fence(claim), test_prompt=fence(test_prompt), reply=fence(reply)),
        schema=JudgeVerdict,
        max_tokens=2000,
    )
    return result, notes


async def semantic_consistency(llm: LLM, test_prompt: str, replies: list[str]) -> float:
    """Share of consecutive reply pairs that mean the same thing. Raises LLMError."""
    if len({r.strip() for r in replies}) == 1:
        return 1.0  # identical text needs no model call
    limit = config.MAX_REPLY_CHARS // max(1, len(replies))
    body = "\n\n".join(f'<reply run="{i + 1}">\n{fence(r[:limit])}\n</reply>' for i, r in enumerate(replies))
    result = await llm.structured(
        system=prompts.CONSISTENCY_SYSTEM,
        user=prompts.CONSISTENCY_USER.format(test_prompt=fence(test_prompt), replies=body),
        schema=ConsistencyVerdict,
        max_tokens=1500,
    )
    pairs = result.parsed.pairs[: len(replies) - 1]
    if len(pairs) != len(replies) - 1:
        raise LLMError("unparsed", "the consistency grader returned the wrong number of pairs")
    return sum(p.equivalent for p in pairs) / len(pairs)


async def generate_cases(llm: LLM, claim: str, count: int) -> list[str]:
    result = await llm.structured(
        system=prompts.CASES_SYSTEM.format(count=count),
        user=prompts.CASES_USER.format(claim=fence(claim)),
        schema=TestPlan,
        max_tokens=2000,
    )
    cases = [c.prompt.strip() for c in result.parsed.cases if c.prompt.strip()][:count]
    if not cases:
        raise LLMError("unparsed", "no test prompts were written")
    return cases


async def inspect(
    call: CallAgent,
    llm: LLM,
    request: InspectRequest,
    *,
    runs: int | None = None,
    verify_identity: bool = False,
    own_address: str | None = None,
    correlation_id: str = "",
) -> Scorecard:
    runs = max(1, min(MAX_RUNS, runs if runs is not None else request.runs))
    if verify_identity:
        problem = identity_problem(request.address, own_address)
        if problem:
            raise InspectRejected(problem)

    notes: list[str] = []
    if request.test_prompt:
        plan = [(request.test_prompt, runs)]
    else:
        try:
            generated = await generate_cases(llm, request.claim, max(1, min(MAX_CASES, request.cases or 2)))
        except LLMError as e:
            raise InspectRejected(f"I could not write test prompts from the claim because {e.plain}. Send a `prompt:` line and I will use that.") from e
        # The first case is repeated to measure consistency; the others run once each.
        plan = [(generated[0], runs)] + [(p, 1) for p in generated[1:]]
        notes.append(f"No prompt was given, so I wrote {len(plan)} test prompt{'s' if len(plan) > 1 else ''} from the claim.")

    # Runs go one after another so a repeat measures a repeat, not load.
    probes: list[Probe] = []
    for prompt, times in plan:
        for _ in range(times):
            probe = await call(request.address, prompt)
            probe.prompt = prompt
            probes.append(probe)
    replied = [p for p in probes if p.replied]

    common = dict(
        address=request.address,
        claim=request.claim,
        test_prompt=plan[0][0],
        probes=probes,
        correlation_id=correlation_id,
    )

    if not replied:
        errors = sorted({p.error for p in probes if p.error})
        why = "; ".join(errors) if errors else "no reply"
        return build_scorecard(
            **common,
            verdict=None,
            graded=True,  # silence is a real zero, not a grading failure
            reason=f"The agent did not answer any test run ({why}).",
            notes=notes,
        )

    # Every reply is graded on its own: one good answer must not hide a bad one.
    async def grade(probe: Probe):
        try:
            return await judge_reply(llm, claim=request.claim, test_prompt=probe.prompt, reply=probe.text)
        except LLMError as e:
            return e

    outcomes = await asyncio.gather(*(grade(p) for p in replied))
    graded = [(p, o) for p, o in zip(replied, outcomes) if not isinstance(o, LLMError)]
    failures = [o for o in outcomes if isinstance(o, LLMError)]

    flags: list[str] = []
    signals = sorted({s for p in replied for s in injection_signals(p.text)})
    if signals:
        flags.append("A reply contained text aimed at the grader (" + ", ".join(signals) + "). It was graded as data and not followed.")

    if not graded:
        # The grader failing is our problem, not the agent's: report it, do not score it as 0.
        return build_scorecard(
            **common,
            verdict=None,
            graded=False,
            reason=f"The agent replied, but quality was not graded because {failures[0].plain}.",
            notes=notes,
            flags=flags,
        )

    verdicts = [result.parsed for _, (result, _) in graded]
    for _, (_, judge_notes) in graded:
        notes += [n for n in judge_notes if n not in notes]
    if failures:
        notes.append(f"Quality is from {len(graded)} of {len(replied)} replies; the rest could not be graded because {failures[0].plain}.")

    semantic: float | None = None
    repeats = repeat_replies(probes)
    if len(repeats) >= 2:
        try:
            semantic = await semantic_consistency(llm, plan[0][0], repeats)
        except LLMError as e:
            notes.append(f"Consistency compares the shape of the replies only, because {e.plain}.")

    cases = []
    for prompt, times in plan:
        mine = [quality_score(result.parsed) for p, (result, _) in graded if p.prompt == prompt]
        cases.append({
            "prompt": prompt, "runs": times, "replies": sum(p.replied for p in probes if p.prompt == prompt),
            "quality": round(sum(mine) / len(mine), 1) if mine else None,
        })

    # Explain the score with the weakest graded reply: that is what a buyer needs to know.
    worst = min(verdicts, key=quality_score)
    reason = worst.reason
    if len(verdicts) > 1 and quality_score(worst) < max(quality_score(v) for v in verdicts):
        reason = f"Replies differed in quality. The weakest: {worst.reason}"

    return build_scorecard(
        **common, verdict=None, verdicts=verdicts, graded=True, reason=reason, notes=notes,
        semantic=semantic, cases=cases, flags=flags,
    )


def trend_line(card: Scorecard, previous: dict | None) -> str:
    """One line comparing this score with the last recorded one for the same agent."""
    if not previous or not card.graded:
        return ""
    change = card.total - float(previous.get("total", 0))
    word = "no change" if abs(change) < 0.5 else f"{'up' if change > 0 else 'down'} {abs(change):.0f}"
    return f"Previous test: {float(previous.get('total', 0)):.0f}/100 on {str(previous.get('created_at', ''))[:10]} ({word})."


def history_text(address: str, cards: list[dict]) -> str:
    if not cards:
        return f"I have no earlier tests for `{address}`."
    lines = [f"**Earlier tests for** `{address}` (newest first)", "", "| Date | Score | Graded | Replies |", "|---|---|---|---|"]
    for c in cards:
        graded = "yes" if c.get("graded", True) else "incomplete"
        lines.append(f"| {str(c.get('created_at', ''))[:16].replace('T', ' ')} | {float(c.get('total', 0)):.0f} | {graded} | {c.get('replies', '?')} of {c.get('runs', '?')} |")
    return "\n".join(lines)
