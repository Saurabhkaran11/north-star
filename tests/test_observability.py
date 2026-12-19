"""Logs, metrics, traces and model cost."""

from __future__ import annotations

import json
import logging

import pytest

from northstar import observability, reliability
from northstar.observability import llm_cost_usd, metrics, record_llm, span


def test_cost_uses_the_price_table():
    usage = {"input_tokens": 1_000_000, "output_tokens": 1_000_000, "cache_read_input_tokens": 1_000_000}
    assert llm_cost_usd("claude-opus-5-5", usage) == pytest.approx(4 + 20 + 0.20)
    assert llm_cost_usd("claude-haiku-5-5", {"input_tokens": 1_000_000}) == pytest.approx(0.10)
    assert llm_cost_usd("some-future-model", usage) is None  # unknown price is not guessed


def test_llm_usage_and_cost_are_tracked_per_agent():
    token = reliability.bind(reliability.RequestContext(agent="northstar-broker"))
    try:
        record_llm(model="claude-opus-5-5", purpose="BrokerPlan", usage={"input_tokens": 2000, "output_tokens": 500}, seconds=1.5, ok=True)
        record_llm(model="", purpose="BrokerPlan", usage={}, seconds=0.2, ok=False, kind="timeout")
        record_llm(model="mystery-model", purpose="MergedAnswer", usage={"input_tokens": 10, "output_tokens": 10}, seconds=0.1, ok=True)
    finally:
        reliability.unbind(token)
    snap = metrics.snapshot()
    assert snap["llm"] == {"calls": 3.0, "failed": 1.0, "input_tokens": 2010.0, "output_tokens": 510.0, "cost_usd": pytest.approx(2000 * 4e-6 + 500 * 20e-6)}
    assert snap["counters"]["llm_failures_total{agent=northstar-broker,kind=timeout}"] == 1
    assert snap["counters"]["llm_unpriced_calls_total{model=mystery-model}"] == 1
    assert snap["timings"]["llm_seconds{purpose=BrokerPlan}"]["count"] == 2


def test_structured_log_lines_carry_the_correlation_id(capsys):
    observability.setup_logging()
    token = reliability.bind(reliability.RequestContext(correlation_id="c_abc", execution_id="x_1", agent="northstar-inspector"))
    try:
        observability.event("scored an agent", total=90)
        try:
            raise ValueError("boom")
        except ValueError:
            logging.getLogger("northstar").exception("handler failed")
    finally:
        reliability.unbind(token)
    lines = [json.loads(line) for line in capsys.readouterr().err.strip().splitlines()]
    assert lines[0] == {**lines[0], "level": "INFO", "msg": "scored an agent", "correlation_id": "c_abc", "execution_id": "x_1", "agent": "northstar-inspector", "total": 90}
    assert lines[1]["level"] == "ERROR" and "ValueError: boom" in lines[1]["exc"] and lines[1]["correlation_id"] == "c_abc"


def test_spans_are_exported_with_the_correlation_id_and_errors():
    from opentelemetry.sdk.trace.export.in_memory_span_exporter import InMemorySpanExporter

    exporter = InMemorySpanExporter()
    assert observability.configure_otel(span_exporter=exporter) is True
    token = reliability.bind(reliability.RequestContext(correlation_id="c_trace", agent="northstar-broker"))
    try:
        with span("request", execution_id="x_9"):
            with span("llm.call", purpose="BrokerPlan"):
                pass
        with pytest.raises(RuntimeError):
            with span("agent.call", target="agent1q", secret="token=sk-ant-api03-AAAAAAAAAAAAAAAA"):
                raise RuntimeError("x")
    finally:
        reliability.unbind(token)
    spans = {s.name: s for s in exporter.get_finished_spans()}
    assert set(spans) == {"request", "llm.call", "agent.call"}
    assert spans["llm.call"].parent.span_id == spans["request"].context.span_id  # nested: one trace per request
    assert spans["request"].attributes["northstar.correlation_id"] == "c_trace"
    assert spans["agent.call"].attributes["northstar.error"] == "RuntimeError"
    assert "sk-ant" not in str(dict(spans["agent.call"].attributes))  # attributes are redacted too
    assert metrics.snapshot()["timings"]["span_seconds{span=request}"]["count"] == 1


def test_metrics_are_exported_not_only_kept(monkeypatch):
    from opentelemetry.sdk.metrics.export import InMemoryMetricReader

    for name in ("_otel_ready", "_tracer", "_meter_obj"):
        monkeypatch.setattr(observability, name, None)
    reader = InMemoryMetricReader()
    assert observability.configure_otel(metric_reader=reader) is True
    observability.metrics.inc("requests_failed_total", agent="a")
    observability.metrics.observe("http_seconds", 0.2, route="/api/data")
    names = {m.name for r in reader.get_metrics_data().resource_metrics for s in r.scope_metrics for m in s.metrics}
    observability.metrics.forget_instruments()
    assert {"requests_failed_total", "http_seconds"} <= names
