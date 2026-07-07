"""Instrumentation helpers that emit the canonical Juno span + metric taxonomy.

This module holds the ``Instrumentor`` — a thin, honest wrapper around the OTel tracer
and the metric instruments. It sets correlation attributes on every span, records the
canonical metrics, and normalizes taxonomy attrs into detector events.
"""

from __future__ import annotations

import time
from contextlib import contextmanager
from typing import Any, Iterator

from opentelemetry import trace
from opentelemetry.trace import SpanKind, Status, StatusCode

from .config import AgentConfig
from .otel_setup import JunoInstruments
from .taxonomy import (
    ApprovalDecision,
    EventType,
    MetricAttr,
    RiskLevel,
    SpanAttr,
    SpanName,
    TokenType,
    ToolOutcome,
)

_SPAN_KINDS = {
    SpanName.AGENT_RUN: SpanKind.INTERNAL,
    SpanName.AGENT_STEP: SpanKind.INTERNAL,
    SpanName.LLM_GENERATE: SpanKind.CLIENT,
    SpanName.TOOL_CALL: SpanKind.CLIENT,
    SpanName.TOOL_RETRY: SpanKind.CLIENT,
    SpanName.AGENT_HANDOFF: SpanKind.INTERNAL,
    SpanName.RETRIEVAL_QUERY: SpanKind.CLIENT,
    SpanName.APPROVAL_REQUEST: SpanKind.INTERNAL,
    SpanName.SECURITY_DETECTION: SpanKind.INTERNAL,
}


class Instrumentor:
    """Emits spans/metrics with consistent correlation attributes."""

    def __init__(
        self,
        config: AgentConfig,
        tracer: trace.Tracer,
        instruments: JunoInstruments,
    ) -> None:
        self._config = config
        self._tracer = tracer
        self._m = instruments

    # -- correlation ---------------------------------------------------------------

    def _correlation_attrs(self) -> dict[str, Any]:
        c = self._config
        return {
            SpanAttr.SESSION_ID.value: c.session_id,
            SpanAttr.AGENT_ID.value: c.agent_id,
            SpanAttr.IDENTITY_USER.value: c.identity_user,
            SpanAttr.IDENTITY_TENANT.value: c.identity_tenant,
            SpanAttr.IDENTITY_ROLE.value: c.identity_role,
        }

    def _metric_base_attrs(self) -> dict[str, Any]:
        return {
            MetricAttr.AGENT_ID.value: self._config.agent_id,
            MetricAttr.IDENTITY_ROLE.value: self._config.identity_role,
        }

    @contextmanager
    def _span(self, name: SpanName, attrs: dict[str, Any]) -> Iterator[trace.Span]:
        """Start a span with correlation attrs and record its latency histogram."""
        merged = {**self._correlation_attrs(), **attrs}
        start = time.perf_counter()
        with self._tracer.start_as_current_span(
            name.value, kind=_SPAN_KINDS[name], attributes=merged
        ) as span:
            try:
                yield span
            finally:
                duration = time.perf_counter() - start
                self._m.step_latency_seconds.record(
                    duration,
                    {
                        MetricAttr.AGENT_ID.value: self._config.agent_id,
                        MetricAttr.SPAN_NAME.value: name.value,
                    },
                )

    # -- high-level emit APIs ------------------------------------------------------

    @contextmanager
    def agent_run(self) -> Iterator[trace.Span]:
        self._m.agent_runs_total.add(1, self._metric_base_attrs())
        with self._span(SpanName.AGENT_RUN, {}) as span:
            yield span

    @contextmanager
    def agent_step(self, step_name: str) -> Iterator[trace.Span]:
        self._m.agent_steps_total.add(1, self._metric_base_attrs())
        with self._span(SpanName.AGENT_STEP, {"juno.step.name": step_name}) as span:
            yield span

    def llm_generate(
        self,
        *,
        model: str,
        prompt_tokens: int,
        completion_tokens: int,
        prompt_chars: int,
        duration_s: float,
    ) -> dict[str, Any]:
        """Emit an llm.generate span + token/latency/prompt metrics. Returns event."""
        total_tokens = prompt_tokens + completion_tokens
        attrs = {
            SpanAttr.LLM_MODEL.value: model,
            SpanAttr.LLM_PROMPT_TOKENS.value: prompt_tokens,
            SpanAttr.LLM_COMPLETION_TOKENS.value: completion_tokens,
            SpanAttr.LLM_TOTAL_TOKENS.value: total_tokens,
            SpanAttr.LLM_PROMPT_CHARS.value: prompt_chars,
        }
        with self._span(SpanName.LLM_GENERATE, attrs) as span:
            span.set_status(Status(StatusCode.OK))

        base = self._metric_base_attrs()
        self._m.llm_tokens_total.add(
            prompt_tokens,
            {MetricAttr.AGENT_ID.value: self._config.agent_id,
             MetricAttr.TOKEN_TYPE.value: TokenType.PROMPT.value},
        )
        self._m.llm_tokens_total.add(
            completion_tokens,
            {MetricAttr.AGENT_ID.value: self._config.agent_id,
             MetricAttr.TOKEN_TYPE.value: TokenType.COMPLETION.value},
        )
        self._m.llm_latency_seconds.record(
            duration_s, {MetricAttr.AGENT_ID.value: self._config.agent_id}
        )
        self._m.prompt_size_chars.record(
            prompt_chars, {MetricAttr.AGENT_ID.value: self._config.agent_id}
        )
        _ = base
        return {
            "event_type": EventType.LLM_GENERATE.value,
            "agent_id": self._config.agent_id,
            "session_id": self._config.session_id,
            "identity_user": self._config.identity_user,
            "prompt_chars": prompt_chars,
        }

    def tool_call(
        self,
        *,
        tool_name: str,
        outcome: ToolOutcome,
        attempt: int,
        risk: RiskLevel,
        error_type: str | None = None,
        is_retry: bool = False,
    ) -> dict[str, Any]:
        """Emit a tool.call (or tool.retry) span + tool metrics. Returns event."""
        span_name = SpanName.TOOL_RETRY if is_retry else SpanName.TOOL_CALL
        attrs: dict[str, Any] = {
            SpanAttr.TOOL_NAME.value: tool_name,
            SpanAttr.TOOL_OUTCOME.value: outcome.value,
            SpanAttr.TOOL_ATTEMPT.value: attempt,
            SpanAttr.TOOL_RETRY.value: is_retry,
            SpanAttr.TOOL_RISK.value: risk.value,
        }
        if error_type is not None:
            attrs[SpanAttr.TOOL_ERROR_TYPE.value] = error_type

        with self._span(span_name, attrs) as span:
            if outcome == ToolOutcome.FAILURE:
                span.set_status(Status(StatusCode.ERROR, error_type or "tool failure"))
                span.record_exception(
                    RuntimeError(error_type or "tool failure")
                )
            else:
                span.set_status(Status(StatusCode.OK))

        self._m.tool_calls_total.add(
            1,
            {
                MetricAttr.AGENT_ID.value: self._config.agent_id,
                MetricAttr.TOOL_NAME.value: tool_name,
                MetricAttr.TOOL_OUTCOME.value: outcome.value,
            },
        )
        if is_retry:
            self._m.tool_retries_total.add(
                1,
                {
                    MetricAttr.AGENT_ID.value: self._config.agent_id,
                    MetricAttr.TOOL_NAME.value: tool_name,
                },
            )
        if outcome == ToolOutcome.FAILURE:
            self._m.tool_failures_total.add(
                1,
                {
                    MetricAttr.AGENT_ID.value: self._config.agent_id,
                    MetricAttr.TOOL_NAME.value: tool_name,
                },
            )
        return {
            "event_type": EventType.TOOL_CALL.value,
            "agent_id": self._config.agent_id,
            "session_id": self._config.session_id,
            "identity_user": self._config.identity_user,
            "tool_name": tool_name,
            "tool_outcome": outcome.value,
            "tool_risk": risk.value,
            "tool_attempt": attempt,
        }

    def retrieval_query(
        self, *, query_count: int, result_count: int, source: str
    ) -> dict[str, Any]:
        """Emit a retrieval.query span + retrieval doc metric. Returns event."""
        attrs = {
            SpanAttr.RETRIEVAL_QUERY_COUNT.value: query_count,
            SpanAttr.RETRIEVAL_RESULT_COUNT.value: result_count,
            SpanAttr.RETRIEVAL_SOURCE.value: source,
        }
        with self._span(SpanName.RETRIEVAL_QUERY, attrs) as span:
            span.set_status(Status(StatusCode.OK))
        self._m.retrieval_docs_total.add(
            result_count, {MetricAttr.AGENT_ID.value: self._config.agent_id}
        )
        return {
            "event_type": EventType.RETRIEVAL_QUERY.value,
            "agent_id": self._config.agent_id,
            "session_id": self._config.session_id,
            "identity_user": self._config.identity_user,
            "retrieval_query_count": query_count,
            "retrieval_result_count": result_count,
        }

    def agent_handoff(
        self, *, from_agent_id: str, to_agent_id: str, reason: str
    ) -> None:
        """Emit an agent.handoff span."""
        attrs = {
            SpanAttr.HANDOFF_FROM_AGENT_ID.value: from_agent_id,
            SpanAttr.HANDOFF_TO_AGENT_ID.value: to_agent_id,
            SpanAttr.HANDOFF_REASON.value: reason,
        }
        with self._span(SpanName.AGENT_HANDOFF, attrs) as span:
            span.set_status(Status(StatusCode.OK))

    def approval_request(
        self, *, action: str, risk: RiskLevel, decision: ApprovalDecision
    ) -> dict[str, Any]:
        """Emit an approval.request span + approval metric. Returns event."""
        attrs = {
            SpanAttr.APPROVAL_ACTION.value: action,
            SpanAttr.APPROVAL_RISK.value: risk.value,
            SpanAttr.APPROVAL_DECISION.value: decision.value,
        }
        with self._span(SpanName.APPROVAL_REQUEST, attrs) as span:
            span.set_status(Status(StatusCode.OK))
        self._m.approvals_total.add(
            1,
            {
                MetricAttr.AGENT_ID.value: self._config.agent_id,
                MetricAttr.DECISION.value: decision.value,
            },
        )
        return {
            "event_type": EventType.APPROVAL_REQUEST.value,
            "agent_id": self._config.agent_id,
            "session_id": self._config.session_id,
            "identity_user": self._config.identity_user,
            "approval_action": action,
            "approval_risk": risk.value,
            "approval_decision": decision.value,
        }
