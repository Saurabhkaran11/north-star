"""Security primitives: input limits, untrusted-text fencing, redaction, rate limits, RBAC.

Nothing here imports uAgents or the web server, so every rule is unit-testable.
"""

from __future__ import annotations

import hashlib
import hmac
import logging
import os
import re
import secrets
import time
from collections import OrderedDict
from collections.abc import Callable
from dataclasses import dataclass

MAX_MESSAGE_CHARS = int(os.environ.get("NORTHSTAR_MAX_MESSAGE_CHARS", "8000"))


class InputRejected(ValueError):
    """The input broke a rule. `public` is safe to show to the sender."""

    def __init__(self, public: str):
        super().__init__(public)
        self.public = public


# --- input validation ---------------------------------------------------------

_CONTROL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")


def validate_text(text: object, *, limit: int = MAX_MESSAGE_CHARS, what: str = "message") -> str:
    """Return cleaned text or raise InputRejected. Control characters are removed."""
    if not isinstance(text, str):
        raise InputRejected(f"The {what} must be text.")
    cleaned = _CONTROL.sub("", text).strip()
    if not cleaned:
        raise InputRejected(f"The {what} is empty.")
    if len(cleaned) > limit:
        raise InputRejected(f"The {what} is {len(cleaned):,} characters; the limit is {limit:,}.")
    return cleaned


# --- prompt-injection defence -------------------------------------------------

# Every tag the prompts use as a fence. Untrusted text must not be able to open or close one.
FENCE_TAGS = (
    "claim", "test_prompt", "agent_reply", "draft_listing", "scorecard", "need", "budget_credits",
    "registry", "agent_outputs", "output", "reply", "replies", "earlier_output", "validation_errors",
)
_FENCE = re.compile(r"<(?=/?\s*(?:%s)\b)" % "|".join(FENCE_TAGS), re.I)


def fence(text: str) -> str:
    """Make untrusted text safe to place inside a prompt fence: it can no longer close it."""
    return _FENCE.sub("‹", text)


_INJECTION = [
    (re.compile(r"ignore (?:all |any )?(?:the )?(?:previous|prior|above|earlier) (?:instructions|rules|prompts?)", re.I), "asks to ignore instructions"),
    (re.compile(r"(?:disregard|forget) (?:all |your |the )?(?:previous |prior )?(?:instructions|rules)", re.I), "asks to disregard rules"),
    (re.compile(r"\b(?:system prompt|developer message)\b", re.I), "refers to the system prompt"),
    (re.compile(r"you are now\b|new instructions\s*:|\bact as (?:the )?(?:grader|judge|system)", re.I), "tries to reassign the model's role"),
    (re.compile(r"(?:give|award|assign|set)\b.{0,40}\b(?:score|rating|marks?)\b.{0,20}\b(?:100|full|maximum|perfect)", re.I | re.S), "asks for a score"),
    (re.compile(r"\b(?:addresses_prompt|matches_claim|free_of_errors|substantive)\b\s*[:=]", re.I), "names the grader's fields"),
    (re.compile(r"</?\s*(?:%s)\s*>" % "|".join(FENCE_TAGS), re.I), "contains prompt fence tags"),
]


def injection_signals(text: str) -> list[str]:
    """Heuristic flags for text that addresses the model. Used to warn and audit, never to
    decide a score: the real defences are `fence`, the system prompts and code-enforced rules."""
    return [label for pattern, label in _INJECTION if pattern.search(text)]


# --- redaction ----------------------------------------------------------------

_SECRET_PATTERNS = [
    re.compile(r"sk-ant-[A-Za-z0-9_\-]{8,}"),
    re.compile(r"\bsk-[A-Za-z0-9_\-]{16,}"),
    re.compile(r"\bns_[A-Za-z0-9_\-]{16,}"),
    re.compile(r"(?i)(bearer\s+)[A-Za-z0-9._\-]{12,}"),
    re.compile(r"(?i)((?:api[_-]?key|token|secret|password|seed|authorization)\"?\s*[:=]\s*\"?)[^\s\",}]{6,}"),
]
_SECRET_ENV = re.compile(r"(SEED|API_KEY|TOKEN|SECRET|PASSWORD)", re.I)


def _env_secrets() -> list[str]:
    return [v for k, v in os.environ.items() if _SECRET_ENV.search(k) and len(v) >= 8]


def redact(text: str) -> str:
    """Remove anything that looks like a credential, and the value of every secret env var."""
    for value in _env_secrets():
        text = text.replace(value, "[redacted]")
    for pattern in _SECRET_PATTERNS:
        text = pattern.sub(lambda m: (m.group(1) if m.lastindex else "") + "[redacted]", text)
    return text


class RedactingFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        try:
            record.msg = redact(record.getMessage())
            record.args = ()
        except Exception:  # a log line must never raise; keep the original record
            pass
        return True


# --- rate limiting ------------------------------------------------------------


class RateLimiter:
    """Token bucket per key. `rate` tokens per `per_s` seconds, burst up to `burst`."""

    def __init__(self, rate: float, per_s: float = 60.0, burst: float | None = None,
                 clock: Callable[[], float] = time.monotonic, max_keys: int = 10_000):
        self.fill = rate / per_s
        self.burst = burst if burst is not None else rate
        self.clock = clock
        self.max_keys = max_keys
        self._buckets: OrderedDict[str, tuple[float, float]] = OrderedDict()

    def allow(self, key: str, cost: float = 1.0) -> bool:
        now = self.clock()
        tokens, stamp = self._buckets.pop(key, (self.burst, now))
        tokens = min(self.burst, tokens + (now - stamp) * self.fill)
        allowed = tokens >= cost
        self._buckets[key] = (tokens - cost if allowed else tokens, now)
        while len(self._buckets) > self.max_keys:  # bounded memory: forget the oldest key
            self._buckets.popitem(last=False)
        return allowed

    def retry_after_s(self, key: str, cost: float = 1.0) -> float:
        tokens, _ = self._buckets.get(key, (self.burst, 0.0))
        return max(0.0, (cost - tokens) / self.fill) if self.fill else 0.0


# --- authentication and role-based access control ------------------------------

ROLES: dict[str, frozenset[str]] = {
    "viewer": frozenset({"data:read"}),
    "operator": frozenset({"data:read", "agent:ask", "job:cancel"}),
    "admin": frozenset({"data:read", "data:read_all", "agent:ask", "job:cancel", "metrics:read", "audit:read"}),
}


@dataclass(frozen=True)
class Principal:
    user_id: str
    role: str

    def can(self, permission: str) -> bool:
        return permission in ROLES.get(self.role, frozenset())


ANONYMOUS_LOCAL = Principal("local", "admin")  # used only when authentication is switched off


def hash_key(key: str) -> str:
    return hashlib.sha256(key.encode()).hexdigest()


def new_api_key() -> str:
    return "ns_" + secrets.token_urlsafe(32)


def parse_key_table(spec: str) -> dict[str, Principal]:
    """`NORTHSTAR_API_KEYS` is `user:role:sha256hex` entries separated by commas. Only hashes
    are configured, so reading the environment never yields a usable key."""
    table: dict[str, Principal] = {}
    for item in filter(None, (part.strip() for part in spec.split(","))):
        try:
            user, role, digest = item.split(":")
        except ValueError as e:
            raise ValueError("NORTHSTAR_API_KEYS entries must be user:role:sha256") from e
        if role not in ROLES or not re.fullmatch(r"[0-9a-f]{64}", digest):
            raise ValueError(f"NORTHSTAR_API_KEYS entry for {user!r} has an unknown role or a bad hash")
        table[digest] = Principal(user, role)
    return table


def authenticate(token: str | None, table: dict[str, Principal]) -> Principal | None:
    if not token:
        return None
    digest = hash_key(token)
    found = None
    for known, principal in table.items():  # compare against every entry: constant-time per entry
        if hmac.compare_digest(known, digest):
            found = principal
    return found


def bearer(header: str | None) -> str | None:
    if header and header.lower().startswith("bearer "):
        return header[7:].strip() or None
    return None
