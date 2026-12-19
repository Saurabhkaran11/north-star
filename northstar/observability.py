"""Structured logs, metrics, traces and model cost. Works with nothing installed beyond the
standard library; when OpenTelemetry is configured, the same numbers and spans are exported.

  NORTHSTAR_LOG_FORMAT=json|text     default json
  OTEL_EXPORTER_OTLP_ENDPOINT=...    export traces and metrics over OTLP (needs the exporter package)
  NORTHSTAR_OTEL_CONSOLE=1           print spans to stderr (local debugging)
"""

from __future__ import annotations

import json
import logging
import os
import sys
import threading
import time
from collections import defaultdict
from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any

from . import reliability
from .security import redact

log = logging.getLogger("northstar")

# US dollars per million tokens: (input, output, cache read). Source: Anthropic price list,
# 2026-11. Unknown models are costed as 0 and counted in `llm_unpriced_calls`.
PRICES: dict[str, tuple[float, float, float]] = {
    "claude-fable-5-2": (8.0, 40.0, 0.20),
    "claude-opus-5-5": (4.0, 20.0, 0.20),
    "claude-opus-5": (5.0, 25.0, 0.50),
    "claude-opus-4-8": (5.0, 25.0, 0.50),
    "claude-sonnet-5-5": (2.0, 10.0, 0.10),
    "claude-sonnet-5": (2.0, 10.0, 0.20),
    "claude-haiku-5-5": (0.10, 0.50, 0.01),
}


def llm_cost_usd(model: str, usage: dict[str, int]) -> float | None:
    price = next((p for name, p in PRICES.items() if model.startswith(name)), None)
    if price is None:
        return None
    fresh = usage.get("input_tokens", 0) + usage.get("cache_creation_input_tokens", 0)
    return (fresh * price[0] + usage.get("output_tokens", 0) * price[1] + usage.get("cache_read_input_tokens", 0) * price[2]) / 1_000_000


# --- logging ----------------------------------------------------------------------


class JsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        ctx = reliability.current()
        entry: dict[str, Any] = {
            "ts": self.formatTime(record, "%Y-%m-%dT%H:%M:%S%z"),
            "level": record.levelname,
            "logger": record.name,
            "msg": redact(record.getMessage()),
        }
        for key in ("correlation_id", "execution_id", "agent"):
            if getattr(ctx, key):
                entry[key] = getattr(ctx, key)
        entry.update(getattr(record, "fields", {}))
        if record.exc_info:
            entry["exc"] = redact(self.formatException(record.exc_info))[-4000:]
        return json.dumps(entry, default=str)


_logging_ready = False


def setup_logging() -> None:
    """Idempotent. Redaction is installed at the record factory, so it covers every logger
    in the process, including uAgents' own."""
    global _logging_ready
    if _logging_ready:
        return
    _logging_ready = True
    original = logging.getLogRecordFactory()

    def factory(*args: Any, **kwargs: Any) -> logging.LogRecord:
        record = original(*args, **kwargs)
        try:
            message = record.getMessage()
            cleaned = redact(message)
            if cleaned != message:
                record.msg, record.args = cleaned, ()
        except Exception:  # never let logging raise; the unredacted-format error stays visible
            record.msg, record.args = "[log message could not be formatted]", ()
        return record

    logging.setLogRecordFactory(factory)

    class _Stderr(logging.StreamHandler):
        """Always the current sys.stderr, so redirecting it (tests, supervisors) keeps working."""

        @property
        def stream(self):
            return sys.stderr

        @stream.setter
        def stream(self, _):
            pass

    handler = _Stderr()
    if os.environ.get("NORTHSTAR_LOG_FORMAT", "json") == "json":
        handler.setFormatter(JsonFormatter())
    else:
        handler.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(name)s %(message)s"))
    log.addHandler(handler)
    log.setLevel(os.environ.get("NORTHSTAR_LOG_LEVEL", "INFO"))
    log.propagate = False


def event(message: str, level: int = logging.INFO, **fields: Any) -> None:
    """One structured log line. Field values are redacted like the message."""
    log.log(level, message, extra={"fields": {k: redact(v) if isinstance(v, str) else v for k, v in fields.items()}})


# --- metrics ----------------------------------------------------------------------


class Metrics:
    """In-process counters and timings, mirrored to OpenTelemetry when it is configured."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self.counters: dict[tuple[str, tuple], float] = defaultdict(float)
        self.timings: dict[tuple[str, tuple], list[float]] = defaultdict(list)
        self._otel: dict[str, Any] = {}

    @staticmethod
    def _key(name: str, labels: dict[str, Any]) -> tuple[str, tuple]:
        return name, tuple(sorted((k, str(v)) for k, v in labels.items()))

    def inc(self, name: str, value: float = 1.0, **labels: Any) -> None:
        with self._lock:
            self.counters[self._key(name, labels)] += value
        meter = _meter()
        if meter is not None:
            instrument = self._otel.get(name) or self._otel.setdefault(name, meter.create_counter(name))
            instrument.add(value, {k: str(v) for k, v in labels.items()})

    def observe(self, name: str, seconds: float, **labels: Any) -> None:
        with self._lock:
            bucket = self.timings[self._key(name, labels)]
            bucket.append(seconds)
            del bucket[:-500]  # keep the most recent 500 per series
        meter = _meter()
        if meter is not None:
            instrument = self._otel.get(name) or self._otel.setdefault(name, meter.create_histogram(name, unit="s"))
            instrument.record(seconds, {k: str(v) for k, v in labels.items()})

    def get(self, name: str, **labels: Any) -> float:
        return self.counters.get(self._key(name, labels), 0.0)

    def total(self, name: str) -> float:
        return sum(v for (n, _), v in self.counters.items() if n == name)

    def snapshot(self) -> dict:
        def label(name: str, labels: tuple) -> str:
            return name + ("{" + ",".join(f"{k}={v}" for k, v in labels) + "}" if labels else "")

        with self._lock:
            counters = {label(n, l): v for (n, l), v in sorted(self.counters.items())}
            timings = {}
            for (n, l), values in sorted(self.timings.items()):
                ordered = sorted(values)
                timings[label(n, l)] = {"count": len(ordered), "p50_s": round(ordered[len(ordered) // 2], 3), "p95_s": round(ordered[min(len(ordered) - 1, int(len(ordered) * 0.95))], 3), "max_s": round(ordered[-1], 3)}
        agents = {}
        for (name, labels), value in self.counters.items():
            if name == "requests_total":
                agent = dict(labels).get("agent", "")
                failed = self.get("requests_failed_total", agent=agent)
                agents[agent] = {"requests": value, "failed": failed, "failure_rate": round(failed / value, 4) if value else 0.0}
        return {"counters": counters, "timings": timings, "agents": agents,
                "llm": {"calls": self.total("llm_calls_total"), "failed": self.total("llm_failures_total"),
                        "input_tokens": self.total("llm_input_tokens_total"), "output_tokens": self.total("llm_output_tokens_total"),
                        "cost_usd": round(self.total("llm_cost_usd_total"), 6)}}

    def forget_instruments(self) -> None:
        """The meter changed, so the instruments made from the old one are useless."""
        with self._lock:
            self._otel.clear()

    def reset(self) -> None:
        with self._lock:
            self.counters.clear()
            self.timings.clear()


metrics = Metrics()


def record_llm(*, model: str, purpose: str, usage: dict[str, int], seconds: float, ok: bool, kind: str = "") -> float | None:
    """Count one model call. Returns its cost in dollars when the model's price is known."""
    request = reliability.current()
    agent, use = request.agent or "unknown", request.model_use

    def spent(key: str, amount: float) -> None:
        use[key] = round(use.get(key, 0) + amount, 6)

    metrics.inc("llm_calls_total", agent=agent, purpose=purpose)
    spent("calls", 1)
    metrics.observe("llm_seconds", seconds, purpose=purpose)
    if not ok:
        metrics.inc("llm_failures_total", agent=agent, kind=kind or "unknown")
        spent("failed", 1)
        return None
    metrics.inc("llm_input_tokens_total", usage.get("input_tokens", 0) + usage.get("cache_read_input_tokens", 0) + usage.get("cache_creation_input_tokens", 0), agent=agent)
    metrics.inc("llm_output_tokens_total", usage.get("output_tokens", 0), agent=agent)
    spent("input_tokens", usage.get("input_tokens", 0) + usage.get("cache_read_input_tokens", 0) + usage.get("cache_creation_input_tokens", 0))
    spent("output_tokens", usage.get("output_tokens", 0))
    cost = llm_cost_usd(model, usage)
    if cost is None:
        metrics.inc("llm_unpriced_calls_total", model=model)
    else:
        spent("cost_usd", cost)
        metrics.inc("llm_cost_usd_total", cost, agent=agent)
    return cost


# --- tracing ----------------------------------------------------------------------

_otel_ready = False
_tracer: Any = None
_meter_obj: Any = None


def configure_otel(span_exporter: Any = None, metric_reader: Any = None) -> bool:
    """Set up OpenTelemetry once. Returns False when the SDK is not installed. Tests pass an
    in-memory exporter; production sets OTEL_EXPORTER_OTLP_ENDPOINT."""
    global _otel_ready, _tracer, _meter_obj
    if _otel_ready and span_exporter is None and metric_reader is None:
        return _tracer is not None
    _otel_ready = True
    try:
        from opentelemetry.sdk.metrics import MeterProvider
        from opentelemetry.sdk.metrics.export import PeriodicExportingMetricReader
        from opentelemetry.sdk.resources import Resource
        from opentelemetry.sdk.trace import TracerProvider
        from opentelemetry.sdk.trace.export import BatchSpanProcessor, ConsoleSpanExporter, SimpleSpanProcessor
    except ImportError:
        return False
    resource = Resource.create({"service.name": os.environ.get("OTEL_SERVICE_NAME", "north-star")})
    provider = TracerProvider(resource=resource)
    if span_exporter is not None:
        provider.add_span_processor(SimpleSpanProcessor(span_exporter))
    elif os.environ.get("OTEL_EXPORTER_OTLP_ENDPOINT"):
        try:
            from opentelemetry.exporter.otlp.proto.http.metric_exporter import OTLPMetricExporter
            from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter

            provider.add_span_processor(BatchSpanProcessor(OTLPSpanExporter()))
            metric_reader = metric_reader or PeriodicExportingMetricReader(OTLPMetricExporter())
        except ImportError:
            event("OTLP endpoint is set but opentelemetry-exporter-otlp is not installed; traces and metrics are not exported", logging.WARNING)
    elif os.environ.get("NORTHSTAR_OTEL_CONSOLE") == "1":
        provider.add_span_processor(SimpleSpanProcessor(ConsoleSpanExporter(out=sys.stderr)))
    _tracer = provider.get_tracer("northstar")
    if metric_reader is not None:
        _meter_obj = MeterProvider(resource=resource, metric_readers=[metric_reader]).get_meter("northstar")
        metrics.forget_instruments()
    return True


def _meter() -> Any:
    return _meter_obj


@contextmanager
def span(name: str, **attributes: Any) -> Iterator[None]:
    """A trace span carrying the correlation ID. Also times the block as a metric."""
    ctx = reliability.current()
    started = time.monotonic()
    if _tracer is None:
        try:
            yield
        finally:
            metrics.observe("span_seconds", time.monotonic() - started, span=name)
        return
    with _tracer.start_as_current_span(name) as active:
        active.set_attribute("northstar.correlation_id", ctx.correlation_id)
        active.set_attribute("northstar.agent", ctx.agent)
        for key, value in attributes.items():
            active.set_attribute(f"northstar.{key}", value if isinstance(value, (bool, int, float)) else redact(str(value))[:200])
        try:
            yield
        except BaseException as e:
            active.set_attribute("northstar.error", type(e).__name__)
            raise
        finally:
            metrics.observe("span_seconds", time.monotonic() - started, span=name)
