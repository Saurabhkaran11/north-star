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

    def __init__(self, kind: str, message: str):
        super().__init__(message)
        self.kind = kind  # "refusal" | "truncated" | "unparsed" | "api"

    @property
    def plain(self) -> str:
        """The failure in words a chat user understands."""
        return {
            "api": "the language model could not be reached",
            "refusal": "the language model declined the request",
            "truncated": "the language model's answer was cut off",
            "unparsed": "the language model returned an unreadable answer",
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
            )
        except anthropic.AuthenticationError as e:
            raise LLMError("api", f"Claude credentials rejected: {e.message}") from e
        except anthropic.RateLimitError as e:
            raise LLMError("api", "Claude rate limit hit after retries") from e
        except anthropic.APIStatusError as e:
            raise LLMError("api", f"Claude API error {e.status_code}: {e.message}") from e
        except anthropic.APIConnectionError as e:
            raise LLMError("api", "Could not reach the Claude API") from e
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


def default_llm() -> LLM:
    if config.FAKE_LLM:
        from .fake import FakeLLM

        return FakeLLM()
    return ClaudeLLM()
