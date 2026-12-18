"""The scorecard rubric. Pure functions, no network, no model: easy to test and to publish.

Total 100 = answers 30 + speed 15 + quality 40 + consistency 15.
"""

from __future__ import annotations

import json
import re
import statistics
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone

from pydantic import BaseModel, Field

WEIGHTS = {"answers": 30.0, "speed": 15.0, "quality": 40.0, "consistency": 15.0}

FAST_S = 5.0  # at or under this median latency: full speed marks
SLOW_S = 60.0  # at or over this: zero speed marks

# How the 40 quality marks split across the judge's four checks.
CLAIM_CAP = 69.0  # the highest score for an agent whose reply did not match its claim: just under "pass"

QUALITY_SPLIT = {
    "addresses_prompt": 16.0,
    "matches_claim": 12.0,
    "substantive": 6.0,
    "free_of_errors": 6.0,
}


@dataclass
class Probe:
    """One test message sent to an agent and what came back."""

    replied: bool
    latency_s: float | None = None
    text: str = ""
    error: str | None = None
    prompt: str = ""  # which test prompt this run used (cases can differ)
    attempts: int = 1


class JudgeVerdict(BaseModel):
    """What the model-based grader returns for one reply."""

    addresses_prompt: bool = Field(description="The reply does the task the test prompt asked for.")
    matches_claim: bool = Field(description="The reply delivers what the listing claims, correctly.")
    substantive: bool = Field(description="The reply contains the requested content, not filler.")
    free_of_errors: bool = Field(description="No error message, stack trace or failure notice.")
    reason: str = Field(description="One sentence explaining the verdict.")

    @property
    def usable(self) -> bool:
        return self.addresses_prompt and self.matches_claim


def answers_score(probes: list[Probe]) -> float:
    if not probes:
        return 0.0
    return WEIGHTS["answers"] * sum(p.replied for p in probes) / len(probes)


def speed_score(probes: list[Probe]) -> float:
    latencies = [p.latency_s for p in probes if p.replied and p.latency_s is not None]
    if not latencies:
        return 0.0
    median = statistics.median(latencies)
    if median <= FAST_S:
        return WEIGHTS["speed"]
    if median >= SLOW_S:
        return 0.0
    return WEIGHTS["speed"] * (SLOW_S - median) / (SLOW_S - FAST_S)


def quality_score(verdict: JudgeVerdict | None) -> float:
    # A reply that does not do the task earns nothing for being long or error-free.
    if verdict is None or not verdict.addresses_prompt:
        return 0.0
    return sum(marks for check, marks in QUALITY_SPLIT.items() if getattr(verdict, check))


def shape(text: str) -> dict[str, bool]:
    """Structural features of a reply, used to compare two runs."""
    stripped = text.strip()
    try:
        is_json = isinstance(json.loads(stripped), (dict, list))
    except (ValueError, TypeError):
        is_json = False
    return {
        "json": is_json,
        "bullets": bool(re.search(r"^\s*[-*•]\s+\S", text, re.M)),
        "numbered": bool(re.search(r"^\s*\d+[.)]\s+\S", text, re.M)),
        "table": bool(re.search(r"^\s*\|.+\|\s*$", text, re.M)),
        "code": "```" in text,
        "headings": bool(re.search(r"^\s*#{1,6}\s+\S", text, re.M)),
    }


SEMANTIC_SHARE = 0.6  # when meaning was compared, it decides this share of the consistency marks


def quality_score_many(verdicts: list[JudgeVerdict]) -> float:
    """Every graded reply counts: the mean of each reply's quality marks."""
    return sum(quality_score(v) for v in verdicts) / len(verdicts) if verdicts else 0.0


def repeat_replies(probes: list[Probe]) -> list[str]:
    """Replies to the first test prompt: the runs that are meant to be repeats of each other."""
    replied = [p for p in probes if p.replied]
    return [p.text for p in replied if p.prompt == replied[0].prompt] if replied else []


def _structural(a: str, b: str) -> float:
    shape_a, shape_b = shape(a), shape(b)
    checks = [shape_a[k] == shape_b[k] for k in shape_a]
    shorter, longer = sorted((len(a.strip()), len(b.strip())))
    checks.append(longer > 0 and shorter / longer >= 0.5)
    return sum(checks) / len(checks)


def consistency_score(probes: list[Probe], semantic: float | None = None) -> float:
    """Same task twice should give the same kind of answer. `semantic` is the share of
    repeat pairs a grader judged to mean the same (None when meaning was not compared;
    the score is then structural only, as it was before)."""
    replies = repeat_replies(probes)
    if len(replies) < 2:
        return 0.0
    pairs = list(zip(replies, replies[1:]))
    structural = sum(_structural(a, b) for a, b in pairs) / len(pairs)
    if semantic is None:
        return WEIGHTS["consistency"] * structural
    return WEIGHTS["consistency"] * ((1 - SEMANTIC_SHARE) * structural + SEMANTIC_SHARE * semantic)


def verdict_line(total: float) -> str:
    """The three bands a buyer sees. The dashboard uses the same cut-offs."""
    if total >= 70:
        return "Verdict: worked as claimed."
    if total >= 40:
        return "Verdict: answered, with problems."
    return "Verdict: did not deliver."


@dataclass
class Scorecard:
    address: str
    claim: str
    test_prompt: str
    parts: dict[str, float]
    total: float
    graded: bool  # False when the quality grader could not run; total then excludes quality
    reason: str
    runs: int
    replies: int
    median_latency_s: float | None
    notes: list[str] = field(default_factory=list)
    graded_replies: int = 0  # how many replies the quality grader actually graded
    semantic_checked: bool = False  # True when meaning, not only shape, was compared
    cases: list[dict] = field(default_factory=list)  # per test prompt: runs, replies, quality
    flags: list[str] = field(default_factory=list)  # e.g. a reply that addressed the grader
    correlation_id: str = ""
    created_at: str = field(default_factory=lambda: datetime.now(timezone.utc).isoformat())

    def to_dict(self) -> dict:
        return asdict(self)

    def to_text(self) -> str:
        def row(key: str, label: str) -> str:
            return f"- {label}: {self.parts[key]:.0f}/{WEIGHTS[key]:.0f}"

        latency = f"{self.median_latency_s:.1f}s" if self.median_latency_s is not None else "n/a"
        headline = f"**North Star score: {self.total:.0f}/100**"
        if not self.graded:
            headline = f"**North Star score: {self.total:.0f}/60 (quality not graded)**"
        lines = [
            headline,
            verdict_line(self.total) if self.graded else "Verdict: incomplete. Run the test again for a full score.",
            f"Agent: `{self.address}`",
            f"Replied to {self.replies} of {self.runs} test runs, median reply time {latency}.",
            *([f"Test prompts used: {len(self.cases)}."] if len(self.cases) > 1 else []),
            "",
            row("answers", "Answers at all"),
            row("speed", "Speed"),
            row("quality", "Quality") if self.graded else "- Quality: not graded",
            row("consistency", "Consistency"),
            "",
            f"Why: {self.reason}",
        ]
        lines += [f"Note: {n}" for n in self.notes]
        lines += [f"Warning: {f}" for f in self.flags]
        lines.append("Quality is an automated opinion from a language model, not a guarantee.")
        return "\n".join(lines)


def build_scorecard(
    *,
    address: str,
    claim: str,
    test_prompt: str,
    probes: list[Probe],
    verdict: JudgeVerdict | None,
    graded: bool,
    reason: str,
    notes: list[str] | None = None,
    verdicts: list[JudgeVerdict] | None = None,
    semantic: float | None = None,
    cases: list[dict] | None = None,
    flags: list[str] | None = None,
    correlation_id: str = "",
) -> Scorecard:
    """`verdict` grades one reply (the original form). `verdicts` grades every reply that
    was graded; quality is then their mean."""
    if verdicts is None:
        verdicts = [verdict] if verdict is not None else []
    parts = {
        "answers": answers_score(probes),
        "speed": speed_score(probes),
        "quality": quality_score_many(verdicts) if graded else 0.0,
        "consistency": consistency_score(probes, semantic),
    }
    latencies = [p.latency_s for p in probes if p.replied and p.latency_s is not None]
    total = sum(parts.values())
    notes = list(notes or [])
    # An agent that answers quickly and tidily but does not do what its listing says must
    # not be listed as passing. The parts stay as measured; only the total is held down.
    off_claim = sum(not v.matches_claim for v in verdicts) if graded else 0
    if off_claim and total > CLAIM_CAP:
        total = CLAIM_CAP
        notes.append(f"Score held at {CLAIM_CAP:.0f}: {off_claim} of {len(verdicts)} graded replies did not deliver what the listing claims.")
    return Scorecard(
        address=address,
        claim=claim,
        test_prompt=test_prompt,
        parts=parts,
        total=total,
        graded=graded,
        reason=reason,
        runs=len(probes),
        replies=sum(p.replied for p in probes),
        median_latency_s=statistics.median(latencies) if latencies else None,
        notes=notes,
        graded_replies=len(verdicts) if graded else 0,
        semantic_checked=semantic is not None,
        cases=cases or [],
        flags=flags or [],
        correlation_id=correlation_id,
    )
