"""Genuine OpenTelemetry SDK setup for the Juno Python agent.

Configures a ``TracerProvider`` and ``MeterProvider`` with the canonical Juno resource
attributes, exporting over OTLP/gRPC to the Juno OTel Collector. Also constructs every
metric instrument in the taxonomy so instrumentation code can import them.
"""

from __future__ import annotations

from dataclasses import dataclass

from opentelemetry import metrics, trace
from opentelemetry.exporter.otlp.proto.grpc.metric_exporter import OTLPMetricExporter
from opentelemetry.exporter.otlp.proto.grpc.trace_exporter import OTLPSpanExporter
from opentelemetry.sdk.metrics import MeterProvider
from opentelemetry.sdk.metrics.export import PeriodicExportingMetricReader
from opentelemetry.sdk.resources import Resource
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import BatchSpanProcessor

from .config import SERVICE_NAME, SERVICE_VERSION, AgentConfig
from .taxonomy import MetricName


@dataclass
class JunoInstruments:
    """Bundle of all metric instruments in the Juno taxonomy."""

    agent_runs_total: metrics.Counter
    agent_steps_total: metrics.Counter
    llm_tokens_total: metrics.Counter
    tool_calls_total: metrics.Counter
    tool_retries_total: metrics.Counter
    tool_failures_total: metrics.Counter
    approvals_total: metrics.Counter
    retrieval_docs_total: metrics.Counter
    step_latency_seconds: metrics.Histogram
    llm_latency_seconds: metrics.Histogram
    prompt_size_chars: metrics.Histogram
    security_flags_total: metrics.Counter


@dataclass
class OtelHandles:
    """Handles returned from setup so callers can shut them down cleanly."""

    tracer_provider: TracerProvider
    meter_provider: MeterProvider
    tracer: trace.Tracer
    meter: metrics.Meter
    instruments: JunoInstruments

    def shutdown(self) -> None:
        """Flush and shut down providers so short-lived runs still export."""
        # force_flush first, then shutdown, to guarantee export on quick exits.
        try:
            self.tracer_provider.force_flush()
        finally:
            self.tracer_provider.shutdown()
        try:
            self.meter_provider.force_flush()
        finally:
            self.meter_provider.shutdown()


def _build_resource(config: AgentConfig) -> Resource:
    return Resource.create(
        {
            "service.name": SERVICE_NAME,
            "service.namespace": config.service_namespace,
            "service.version": SERVICE_VERSION,
            "deployment.environment": config.deployment_environment,
            "juno.agent.id": config.agent_id,
        }
    )


def _build_instruments(meter: metrics.Meter) -> JunoInstruments:
    return JunoInstruments(
        agent_runs_total=meter.create_counter(
            MetricName.AGENT_RUNS_TOTAL.value,
            description="Total number of agent runs.",
            unit="1",
        ),
        agent_steps_total=meter.create_counter(
            MetricName.AGENT_STEPS_TOTAL.value,
            description="Total number of agent steps.",
            unit="1",
        ),
        llm_tokens_total=meter.create_counter(
            MetricName.LLM_TOKENS_TOTAL.value,
            description="Total LLM tokens by token_type.",
            unit="1",
        ),
        tool_calls_total=meter.create_counter(
            MetricName.TOOL_CALLS_TOTAL.value,
            description="Total tool calls by tool_name and tool_outcome.",
            unit="1",
        ),
        tool_retries_total=meter.create_counter(
            MetricName.TOOL_RETRIES_TOTAL.value,
            description="Total tool retries by tool_name.",
            unit="1",
        ),
        tool_failures_total=meter.create_counter(
            MetricName.TOOL_FAILURES_TOTAL.value,
            description="Total tool failures by tool_name.",
            unit="1",
        ),
        approvals_total=meter.create_counter(
            MetricName.APPROVALS_TOTAL.value,
            description="Total approval requests by decision.",
            unit="1",
        ),
        retrieval_docs_total=meter.create_counter(
            MetricName.RETRIEVAL_DOCS_TOTAL.value,
            description="Total retrieval documents returned.",
            unit="1",
        ),
        step_latency_seconds=meter.create_histogram(
            MetricName.STEP_LATENCY_SECONDS.value,
            description="Duration of each instrumented span by span_name.",
            unit="s",
        ),
        llm_latency_seconds=meter.create_histogram(
            MetricName.LLM_LATENCY_SECONDS.value,
            description="Duration of llm.generate spans.",
            unit="s",
        ),
        prompt_size_chars=meter.create_histogram(
            MetricName.PROMPT_SIZE_CHARS.value,
            description="Prompt size in characters.",
            unit="1",
        ),
        security_flags_total=meter.create_counter(
            MetricName.SECURITY_FLAGS_TOTAL.value,
            description="Total security flags by flag_type and severity.",
            unit="1",
        ),
    )


def setup_otel(config: AgentConfig) -> OtelHandles:
    """Initialize OTel providers, exporters, and instruments; register globally."""
    resource = _build_resource(config)

    # --- Traces ---
    span_exporter = OTLPSpanExporter(endpoint=config.otlp_endpoint, insecure=True)
    tracer_provider = TracerProvider(resource=resource)
    tracer_provider.add_span_processor(BatchSpanProcessor(span_exporter))
    trace.set_tracer_provider(tracer_provider)
    tracer = trace.get_tracer(SERVICE_NAME, SERVICE_VERSION)

    # --- Metrics ---
    metric_exporter = OTLPMetricExporter(endpoint=config.otlp_endpoint, insecure=True)
    metric_reader = PeriodicExportingMetricReader(
        metric_exporter, export_interval_millis=5000
    )
    meter_provider = MeterProvider(resource=resource, metric_readers=[metric_reader])
    metrics.set_meter_provider(meter_provider)
    meter = meter_provider.get_meter(SERVICE_NAME, SERVICE_VERSION)

    instruments = _build_instruments(meter)

    return OtelHandles(
        tracer_provider=tracer_provider,
        meter_provider=meter_provider,
        tracer=tracer,
        meter=meter,
        instruments=instruments,
    )
