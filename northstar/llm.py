"""One place where the product talks to a language model.

Every model call in North Star asks for a typed answer (a pydantic model), so there is a
single method: `structured`. `ClaudeLLM` is the real one; `FakeLLM` (see fake.py) runs offline.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Generic, Protocol, TypeVar

import anthropic
from pydantic import BaseModel

from . import config

T = TypeVar("T", bound=BaseModel)


class LLMError(RuntimeError):
    """The model call finished but gave nothing usable. `kind` says why."""

    def __init__(self, kind: str, message: str, retryable: bool = False):
        super().__init__(message)
        self.kind = kind  # "refusal" | "truncated" | "unparsed" | "api" | "timeout" | "circuit_open"
        self.retryable = retryable  # True only for failures a second try can fix

    @property
    def plain(self) -> str:
        """The failure in words a chat user understands."""
        return {
            "api": "the language model could not be reached",
            "refusal": "the language model declined the request",
            "truncated": "the language model's answer was cut off",
            "unparsed": "the language model returned an unreadable answer",
            "timeout": "the language model took too long",
            "circuit_open": "the language model is failing, so calls are paused for a minute",
        }.get(self.kind, "the language model failed")


@dataclass
class LLMResult(Generic[T]):
    parsed: T
    model: str  # the model that actually served the request
    stop_reason: str | None
    usage: dict[str, int] = field(default_factory=dict)


class LLM(Protocol):
    async def structured(
        self, *, system: str, user: str, schema: type[T], max_tokens: int = 4000
    ) -> LLMResult[T]: ...


class ClaudeLLM:
    def __init__(
        self,
        model: str = config.MODEL,
        effort: str = config.EFFORT,
        client: anthropic.AsyncAnthropic | None = None,
    ):
        self.model = model
        self.effort = effort
        # Zero-arg client: picks up ANTHROPIC_API_KEY or an `ant auth login` profile.
        self.client = client or anthropic.AsyncAnthropic()

    async def structured(
        self, *, system: str, user: str, schema: type[T], max_tokens: int = 4000
    ) -> LLMResult[T]:
        try:
            response = await self.client.beta.messages.parse(
                model=self.model,
                max_tokens=max_tokens,
                # If a safety classifier declines, the API retries on a fallback model.
                betas=["server-side-fallback-2026-07-01"],
                fallbacks="default",
                output_config={"effort": self.effort},
                system=system,
                messages=[{"role": "user", "content": user}],
                output_format=schema,
                timeout=config.LLM_TIMEOUT_S,
            )
        except anthropic.AuthenticationError as e:
            raise LLMError("api", f"Claude credentials rejected: {e.message}") from e
        except anthropic.RateLimitError as e:
            raise LLMError("api", "Claude rate limit hit after retries", retryable=True) from e
        except anthropic.APITimeoutError as e:
            raise LLMError("timeout", "The Claude API did not answer in time", retryable=True) from e
        except anthropic.APIStatusError as e:
            # 5xx and 409/429 can succeed on a second try; other 4xx are our request's fault.
            raise LLMError("api", f"Claude API error {e.status_code}: {e.message}", retryable=e.status_code >= 500 or e.status_code in (409, 429)) from e
        except anthropic.APIConnectionError as e:
            raise LLMError("api", "Could not reach the Claude API", retryable=True) from e
        except anthropic.AnthropicError as e:
            raise LLMError("api", f"Claude client error: {e}") from e
        except TypeError as e:
            # The SDK raises a bare TypeError when it finds no credentials at all.
            if "authentication" not in str(e):
                raise
            raise LLMError("api", "No Claude credentials found: run `ant auth login` or set ANTHROPIC_API_KEY") from e

        if response.stop_reason == "refusal":
            raise LLMError("refusal", "The model declined this request")
        if response.stop_reason == "max_tokens":
            raise LLMError("truncated", "The model ran out of output tokens")
        if response.parsed_output is None:
            raise LLMError("unparsed", "The model returned no structured answer")

        return LLMResult(
            parsed=response.parsed_output,
            model=response.model,
            stop_reason=response.stop_reason,
            usage=_usage_dict(response.usage),
        )


def _usage_dict(usage: Any) -> dict[str, int]:
    keys = (
        "input_tokens",
        "output_tokens",
        "cache_read_input_tokens",
        "cache_creation_input_tokens",
    )
    return {k: int(getattr(usage, k, 0) or 0) for k in keys}


class ResilientLLM:
    """Wraps any LLM with a time limit, retries with backoff for retryable failures, a
    circuit breaker, and usage/cost metrics. Business logic still sees only `structured`."""

    def __init__(self, inner: LLM, *, policy=None, breaker=None, timeout_s: float | None = None, sleep=None):
        from .reliability import CircuitBreaker, RetryPolicy

        self.inner = inner
        self.policy = policy or RetryPolicy(attempts=config.LLM_ATTEMPTS, base_s=1.0, max_s=10.0)
        self.breaker = breaker or CircuitBreaker(threshold=5, reset_s=60.0)
        self.timeout_s = timeout_s or config.LLM_TIMEOUT_S + 5
        self._sleep = sleep

    async def structured(
        self, *, system: str, user: str, schema: type[T], max_tokens: int = 4000
    ) -> LLMResult[T]:
        import asyncio
        import time

        from . import observability
        from .reliability import retry_async

        purpose = schema.__name__
        if not self.breaker.allow():
            observability.record_llm(model="", purpose=purpose, usage={}, seconds=0.0, ok=False, kind="circuit_open")
            raise LLMError("circuit_open", f"model calls paused for {self.breaker.retry_in_s():.0f}s after repeated failures")

        async def once() -> LLMResult[T]:
            started = time.monotonic()
            try:
                with observability.span("llm.call", purpose=purpose):
                    result = await asyncio.wait_for(
                        self.inner.structured(system=system, user=user, schema=schema, max_tokens=max_tokens), self.timeout_s
                    )
            except asyncio.TimeoutError as e:
                observability.record_llm(model="", purpose=purpose, usage={}, seconds=time.monotonic() - started, ok=False, kind="timeout")
                raise LLMError("timeout", f"no model answer within {self.timeout_s:.0f}s", retryable=True) from e
            except LLMError as e:
                observability.record_llm(model="", purpose=purpose, usage={}, seconds=time.monotonic() - started, ok=False, kind=e.kind)
                raise
            observability.record_llm(model=result.model, purpose=purpose, usage=result.usage, seconds=time.monotonic() - started, ok=True)
            return result

        kwargs = {"sleep": self._sleep} if self._sleep else {}
        try:
            result = await retry_async(once, policy=self.policy, retryable=lambda e: isinstance(e, LLMError) and e.retryable, **kwargs)
        except LLMError as e:
            # Only infrastructure failures count against the breaker; a refusal is an answer.
            if e.kind in ("api", "timeout"):
                self.breaker.failure()
            raise
        self.breaker.success()
        return result


def default_llm() -> LLM:
    if config.FAKE_LLM:
        from .fake import FakeLLM

        return FakeLLM()
    return ResilientLLM(ClaudeLLM())
