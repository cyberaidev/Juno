"""Tests that pin the canonical taxonomy strings.

If any span/metric/attribute string changes, these tests fail — protecting the
cross-file, cross-language consistency guarantee. The literal strings here MUST equal the
values asserted in the TypeScript ``tests/taxonomy.test.ts``.
"""

from __future__ import annotations

from juno_agent.taxonomy import (
    FlagType,
    MetricAttr,
    MetricName,
    Severity,
    SpanAttr,
    SpanName,
)


def test_span_names() -> None:
    assert SpanName.AGENT_RUN.value == "agent.run"
    assert SpanName.AGENT_STEP.value == "agent.step"
    assert SpanName.LLM_GENERATE.value == "llm.generate"
    assert SpanName.TOOL_CALL.value == "tool.call"
    assert SpanName.TOOL_RETRY.value == "tool.retry"
    assert SpanName.AGENT_HANDOFF.value == "agent.handoff"
    assert SpanName.RETRIEVAL_QUERY.value == "retrieval.query"
    assert SpanName.APPROVAL_REQUEST.value == "approval.request"
    assert SpanName.SECURITY_DETECTION.value == "security.detection"


def test_correlation_attrs() -> None:
    assert SpanAttr.SESSION_ID.value == "juno.session.id"
    assert SpanAttr.AGENT_ID.value == "juno.agent.id"
    assert SpanAttr.IDENTITY_USER.value == "juno.identity.user"
    assert SpanAttr.IDENTITY_TENANT.value == "juno.identity.tenant"
    assert SpanAttr.IDENTITY_ROLE.value == "juno.identity.role"


def test_llm_attrs() -> None:
    assert SpanAttr.LLM_MODEL.value == "juno.llm.model"
    assert SpanAttr.LLM_PROMPT_TOKENS.value == "juno.llm.prompt.tokens"
    assert SpanAttr.LLM_COMPLETION_TOKENS.value == "juno.llm.completion.tokens"
    assert SpanAttr.LLM_TOTAL_TOKENS.value == "juno.llm.total.tokens"
    assert SpanAttr.LLM_PROMPT_CHARS.value == "juno.llm.prompt.chars"


def test_metric_names() -> None:
    assert MetricName.AGENT_RUNS_TOTAL.value == "juno_agent_runs_total"
    assert MetricName.AGENT_STEPS_TOTAL.value == "juno_agent_steps_total"
    assert MetricName.LLM_TOKENS_TOTAL.value == "juno_llm_tokens_total"
    assert MetricName.TOOL_CALLS_TOTAL.value == "juno_tool_calls_total"
    assert MetricName.TOOL_RETRIES_TOTAL.value == "juno_tool_retries_total"
    assert MetricName.TOOL_FAILURES_TOTAL.value == "juno_tool_failures_total"
    assert MetricName.APPROVALS_TOTAL.value == "juno_approvals_total"
    assert MetricName.RETRIEVAL_DOCS_TOTAL.value == "juno_retrieval_docs_total"
    assert MetricName.STEP_LATENCY_SECONDS.value == "juno_step_latency_seconds"
    assert MetricName.LLM_LATENCY_SECONDS.value == "juno_llm_latency_seconds"
    assert MetricName.PROMPT_SIZE_CHARS.value == "juno_prompt_size_chars"
    assert MetricName.SECURITY_FLAGS_TOTAL.value == "juno_security_flags_total"


def test_metric_attrs_bounded_cardinality() -> None:
    # session_id / user must NOT be metric attrs (cardinality rule).
    values = {a.value for a in MetricAttr}
    assert "session_id" not in values
    assert "user" not in values
    assert MetricAttr.AGENT_ID.value == "agent_id"
    assert MetricAttr.FLAG_TYPE.value == "flag_type"
    assert MetricAttr.SEVERITY.value == "severity"


def test_flag_types_and_severities() -> None:
    assert FlagType.REPEATED_FAILED_TOOL_CALLS.value == "repeated_failed_tool_calls"
    assert FlagType.AGENT_IDENTITY_ANOMALY.value == "agent_identity_anomaly"
    assert FlagType.UNUSUAL_RETRIEVAL_VOLUME.value == "unusual_retrieval_volume"
    assert FlagType.PROMPT_SIZE_SPIKE.value == "prompt_size_spike"
    assert FlagType.HIGH_RISK_ACTION_ATTEMPT.value == "high_risk_action_attempt"
    assert {s.value for s in Severity} == {"low", "medium", "high", "critical"}
