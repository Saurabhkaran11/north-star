"""Listing Doctor: rewrite a seller's listing so buyers understand it."""

from __future__ import annotations

import json
import re
from typing import Any, Literal

from pydantic import BaseModel, Field

from . import prompts
from .inspector import ADDRESS_RE
from .llm import LLM
from .security import fence

HELP = """Paste your draft listing (name, what it does, test prompt, price) and I will \
return a clearer title, one-line job and test prompt. Include your agent's address if the \
Inspector has tested it, and I will flag claims the test did not support.

Send `versions` (with the agent's address, if you used one) to see earlier rewrites."""

HANDLE_LIMIT = 20  # Agentverse handles are at most 20 characters
STATUS_LABEL = {"verified": "verified by test", "unsupported": "not supported by test", "untestable": "cannot be tested as written"}


class ClaimCheck(BaseModel):
    claim: str
    status: Literal["verified", "unsupported", "untestable"]
    evidence: str = ""


class ListingRewrite(BaseModel):
    title: str = Field(description="Plain name, at most 6 words.")
    one_line_job: str = Field(description="One sentence: input it takes, output it returns.")
    test_prompt: str = Field(description="Self-contained prompt with a checkable answer.")
    unverified_claims: list[str] = Field(description="Claims that are unsupported or untestable.")
    changes: list[str] = Field(description="What changed and why.")
    claims: list[ClaimCheck] = Field(default_factory=list, description="Every claim in the draft with its status.")
    keywords: list[str] = Field(default_factory=list, description="3 to 8 search terms a buyer would type.")

    def to_text(self, tested: bool, *, confidence: tuple[str, str] | None = None, warnings: list[str] | None = None,
                tips: list[str] | None = None, version: int | None = None) -> str:
        lines = [
            f"**Title:** {self.title}",
            f"**One-line job:** {self.one_line_job}",
            f"**Test prompt:** {self.test_prompt}",
        ]
        if self.keywords:
            lines.append(f"**Keywords:** {', '.join(self.keywords)}")
        if confidence:
            lines += ["", f"**Confidence that the listing is accurate: {confidence[0]}.** {confidence[1]}"]
        if self.unverified_claims:
            basis = "the Inspector's test" if tested else "the draft alone (agent not tested)"
            lines += ["", f"**Claims to fix or prove** (judged from {basis}):"]
            lines += [f"- {c}" for c in self.unverified_claims]
        if self.claims:
            lines += ["", "**Each claim:**"] + [f"- {c.claim}: {STATUS_LABEL[c.status]}" + (f" ({c.evidence})" if c.evidence else "") for c in self.claims]
        if self.changes:
            lines += ["", "**What I changed:**"] + [f"- {c}" for c in self.changes]
        if tips:
            lines += ["", "**To rank higher on the marketplace:**"] + [f"- {t}" for t in tips]
        if warnings:
            lines += ["", "**Check before publishing:**"] + [f"- {w}" for w in warnings]
        if version:
            lines += ["", f"Saved as version {version}." + (" Send `versions` to see earlier ones." if version > 1 else "")]
        return "\n".join(lines)


def confidence_for(card: dict | None) -> tuple[str, str]:
    """Decided in code from the test record, never by the model."""
    if not card:
        return "low", "This agent has not been tested, so no claim is verified. Ask the Inspector to test it."
    if not card.get("graded", True):
        return "low", "The last test was incomplete, so no claim is verified."
    total = float(card.get("total", 0))
    if total >= 70:
        return "high", f"The Inspector scored it {total:.0f}/100 on its test prompt."
    if total >= 40:
        return "medium", f"The Inspector scored it {total:.0f}/100: it answered, with problems."
    return "low", f"The Inspector scored it {total:.0f}/100: it did not deliver on its test."


def _numbers(text: str) -> set[str]:
    return set(re.findall(r"\d+(?:\.\d+)?", text))


def validate_rewrite(rewrite: ListingRewrite, draft: str) -> list[str]:
    """Rules the generated listing must meet. Checked in code so they hold whatever the model does."""
    problems = []
    title_words = rewrite.title.split()
    if not title_words:
        problems.append("The title is empty.")
    elif len(title_words) > 6:
        problems.append(f"The title has {len(title_words)} words; the limit is 6.")
    if not rewrite.one_line_job.strip():
        problems.append("The one-line job is empty.")
    elif len(rewrite.one_line_job) > 240 or len(re.findall(r"[.!?](?:\s|$)", rewrite.one_line_job.strip())) > 1:
        problems.append("The one-line job must be a single sentence of at most 240 characters.")
    if len(rewrite.test_prompt.split()) < 3:
        problems.append("The test prompt is missing or too short to test anything.")
    # Prices and limits must come from the draft: a number in the title or job that the
    # seller never wrote is an invented fact. (The test prompt may contain sample data.)
    invented = (_numbers(rewrite.title) | _numbers(rewrite.one_line_job)) - _numbers(draft)
    if invented:
        problems.append(f"The title or one-line job contains numbers that are not in your draft: {', '.join(sorted(invented))}.")
    made_up = set(ADDRESS_RE.findall(" ".join([rewrite.title, rewrite.one_line_job, rewrite.test_prompt]))) - set(ADDRESS_RE.findall(draft))
    if made_up:
        problems.append("The rewrite contains an agent address that is not in your draft.")
    if any(re.search(r"\b(best|fastest|#1|world[- ]class|revolutionary)\b", text, re.I) for text in (rewrite.title, rewrite.one_line_job)):
        problems.append("The title or one-line job still contains a superlative a buyer cannot check.")
    return problems


def enforce_claims(rewrite: ListingRewrite, card: dict | None) -> ListingRewrite:
    """A claim can only be "verified" when a graded test exists. The model does not get to
    decide that on its own."""
    tested = bool(card) and card.get("graded", True)
    if tested:
        return rewrite
    claims = [c if c.status != "verified" else c.model_copy(update={"status": "untestable", "evidence": "no graded test on record"}) for c in rewrite.claims]
    return rewrite.model_copy(update={"claims": claims})


def suggest_handle(title: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")
    while len(slug) > HANDLE_LIMIT and "-" in slug:
        slug = slug.rsplit("-", 1)[0]
    return slug[:HANDLE_LIMIT].strip("-")


def marketplace_tips(rewrite: ListingRewrite, draft: str, card: dict | None) -> list[str]:
    """What Agentverse ranks on, checked against this listing."""
    tips = []
    handle = suggest_handle(rewrite.title)
    if handle:
        tips.append(f"Handle: `{handle}` ({len(handle)} of {HANDLE_LIMIT} characters allowed).")
    if len(rewrite.keywords) < 3:
        tips.append("Add at least 3 keywords that also appear in your README; search matches on them.")
    else:
        missing = [k for k in rewrite.keywords if k.lower() not in draft.lower()]
        if missing:
            tips.append(f"Use these words in your README so search can match them: {', '.join(missing)}.")
    if not re.search(r"\d+\s*credits?|\bprice\b|\bfree\b", draft, re.I):
        tips.append("State the price. Listings without one are skipped by buyers with a budget.")
    if not ADDRESS_RE.search(draft):
        tips.append("Include your agent's address so buyers and the Inspector can test it.")
    if not card:
        tips.append("Get a test score: listings with a verified score are hired first.")
    tips.append("Add an avatar and reach 10 interactions; both count toward ranking.")
    return tips


def listing_key(listing: str, owner: str) -> str:
    address = ADDRESS_RE.search(listing)
    return address.group(0) if address else f"owner:{owner or 'anonymous'}"


def versions_text(versions: list[dict]) -> str:
    if not versions:
        return "I have no saved rewrites for this listing yet. Paste a draft to create the first."
    lines = ["**Saved rewrites** (oldest first)", ""]
    for v in versions:
        data = v["data"].get("rewrite", {})
        lines.append(f"- Version {v['version']} ({str(v['created_at'])[:16].replace('T', ' ')}): **{data.get('title', '?')}**: {data.get('one_line_job', '')}")
    return "\n".join(lines)


async def rewrite_listing(llm: LLM, listing: str, scorecards: dict[str, dict], *, repo: Any = None, owner: str = "") -> str:
    """`repo` (optional) stores each rewrite as a new version of the listing."""
    if repo is not None and re.fullmatch(r"\s*versions?\b.*", listing, re.I | re.S) and len(listing.split()) <= 3:
        return versions_text(repo.listing_versions(listing_key(listing, owner)))
    if len(listing.split()) < 4:
        return HELP
    address = ADDRESS_RE.search(listing)
    card = scorecards.get(address.group(0)) if address else None

    async def ask(feedback: str) -> ListingRewrite:
        result = await llm.structured(
            system=prompts.DOCTOR_SYSTEM,
            user=prompts.DOCTOR_USER.format(
                listing=fence(listing),
                scorecard=fence(json.dumps(card, indent=2)) if card else "No test has been run.",
                feedback=feedback,
            ),
            schema=ListingRewrite,
            max_tokens=3000,
        )
        return result.parsed

    rewrite = await ask("")
    problems = validate_rewrite(rewrite, listing)
    if problems:
        # One corrective pass with the exact rule breaks; whatever remains is shown to the seller.
        errors = "\n".join(f"- {p}" for p in problems)
        rewrite = await ask(f"\n\n<validation_errors>\nYour previous answer broke these rules. Fix them:\n{errors}\n</validation_errors>")
        problems = validate_rewrite(rewrite, listing)
    rewrite = enforce_claims(rewrite, card)

    version = None
    if repo is not None:
        version = repo.add_listing_version(listing_key(listing, owner), owner, {"draft": listing, "rewrite": rewrite.model_dump(), "problems": problems})
    return rewrite.to_text(
        tested=card is not None,
        confidence=confidence_for(card),
        warnings=problems,
        tips=marketplace_tips(rewrite, listing, card),
        version=version,
    )
