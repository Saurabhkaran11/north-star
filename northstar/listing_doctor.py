"""Listing Doctor: rewrite a seller's listing so buyers understand it."""

from __future__ import annotations

import json

from pydantic import BaseModel, Field

from . import prompts
from .inspector import ADDRESS_RE
from .llm import LLM

HELP = """Paste your draft listing (name, what it does, test prompt, price) and I will \
return a clearer title, one-line job and test prompt. Include your agent's address if the \
Inspector has tested it, and I will flag claims the test did not support."""


class ListingRewrite(BaseModel):
    title: str = Field(description="Plain name, at most 6 words.")
    one_line_job: str = Field(description="One sentence: input it takes, output it returns.")
    test_prompt: str = Field(description="Self-contained prompt with a checkable answer.")
    unverified_claims: list[str] = Field(description="Claims that are unsupported or untestable.")
    changes: list[str] = Field(description="What changed and why.")

    def to_text(self, tested: bool) -> str:
        lines = [
            f"**Title:** {self.title}",
            f"**One-line job:** {self.one_line_job}",
            f"**Test prompt:** {self.test_prompt}",
        ]
        if self.unverified_claims:
            basis = "the Inspector's test" if tested else "the draft alone (agent not tested)"
            lines += ["", f"**Claims to fix or prove** (judged from {basis}):"]
            lines += [f"- {c}" for c in self.unverified_claims]
        if self.changes:
            lines += ["", "**What I changed:**"] + [f"- {c}" for c in self.changes]
        return "\n".join(lines)


async def rewrite_listing(llm: LLM, listing: str, scorecards: dict[str, dict]) -> str:
    if len(listing.split()) < 4:
        return HELP
    address = ADDRESS_RE.search(listing)
    card = scorecards.get(address.group(0)) if address else None
    result = await llm.structured(
        system=prompts.DOCTOR_SYSTEM,
        user=prompts.DOCTOR_USER.format(
            listing=listing,
            scorecard=json.dumps(card, indent=2) if card else "No test has been run.",
        ),
        schema=ListingRewrite,
        max_tokens=3000,
    )
    return result.parsed.to_text(tested=card is not None)
