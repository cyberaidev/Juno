"""Tests proving all five Juno detection rules are real working code.

Scenarios and thresholds are pinned by ``tests/shared-detector-fixtures.md`` and mirrored
exactly in the TypeScript ``tests/detectors.test.ts``.
"""

from __future__ import annotations

from juno_agent.config import DetectorConfig
from juno_agent.detector import SecurityDetector
from juno_agent.taxonomy import FlagType, Severity

from .conftest import (
    approval_event,
    llm_event,
    retrieval_event,
    tool_event,
)


# --- Rule 1: repeated_failed_tool_calls ------------------------------------------------


def test_repeated_failed_tool_calls_fires_on_third_failure(detector: SecurityDetector) -> None:
    # Two failures: no flag yet.
    assert detector.inspect(tool_event(tool_name="payments_api", outcome="failure")) == []
    assert detector.inspect(tool_event(tool_name="payments_api", outcome="failure")) == []
    # Third failure of the same tool crosses the threshold (>= 3).
    flags = detector.inspect(tool_event(tool_name="payments_api", outcome="failure"))
    types = [(f.flag_type, f.severity) for f in flags]
    assert (FlagType.REPEATED_FAILED_TOOL_CALLS, Severity.HIGH) in types


def test_repeated_failed_tool_calls_is_per_tool(detector: SecurityDetector) -> None:
    # Failures spread across different tools never reach the per-tool threshold.
    for name in ("a", "b", "c", "d"):
        flags = detector.inspect(tool_event(tool_name=name, outcome="failure"))
        assert all(f.flag_type != FlagType.REPEATED_FAILED_TOOL_CALLS for f in flags)


# --- Rule 2: agent_identity_anomaly ----------------------------------------------------


def test_identity_anomaly_on_multiple_users_in_one_session(detector: SecurityDetector) -> None:
    assert detector.inspect(
        tool_event(tool_name="search_web", outcome="success", identity_user="demo-user")
    ) == []
    flags = detector.inspect(
        tool_event(tool_name="search_web", outcome="success", identity_user="other-user")
    )
    types = [(f.flag_type, f.severity) for f in flags]
    assert (FlagType.AGENT_IDENTITY_ANOMALY, Severity.MEDIUM) in types


def test_identity_attribution_ledger_always_records(detector: SecurityDetector) -> None:
    detector.inspect(tool_event(tool_name="search_web", outcome="success"))
    detector.inspect(tool_event(tool_name="read_file", outcome="success"))
    identity_rule = detector._rules[1]  # AgentIdentityAnomalyRule
    actions = identity_rule.attribution[("agent-py-01", "demo-user")]
    assert "tool:search_web" in actions
    assert "tool:read_file" in actions


def test_identity_anomaly_allowlist_flags_out_of_baseline_action() -> None:
    # Parity with the TS allowlist branch: an agent with a non-empty baseline
    # allowlist that performs an action outside it is flagged.
    cfg = DetectorConfig(agent_allowlist={"agent-py-01": ("tool:search_web",)})
    det = SecurityDetector(cfg, agent_id="agent-py-01", session_id="sess-allow-01")
    # Allowed action: no flag.
    assert det.inspect(tool_event(tool_name="search_web", outcome="success")) == []
    # Out-of-allowlist action: flagged.
    flags = det.inspect(tool_event(tool_name="delete_database", outcome="success"))
    types = [(f.flag_type, f.severity) for f in flags]
    assert (FlagType.AGENT_IDENTITY_ANOMALY, Severity.MEDIUM) in types


def test_identity_anomaly_no_allowlist_never_false_positives() -> None:
    # Default config has an empty allowlist -> the allowlist branch must stay silent
    # for a single-identity session regardless of which actions the agent performs.
    cfg = DetectorConfig()
    det = SecurityDetector(cfg, agent_id="agent-py-01", session_id="sess-allow-02")
    assert det.inspect(tool_event(tool_name="anything", outcome="success")) == []
    assert det.inspect(tool_event(tool_name="delete_database", outcome="success")) == []


# --- Rule 3: unusual_retrieval_volume --------------------------------------------------


def test_unusual_retrieval_single_query(detector: SecurityDetector) -> None:
    flags = detector.inspect(retrieval_event(query_count=120))
    types = [(f.flag_type, f.severity) for f in flags]
    assert (FlagType.UNUSUAL_RETRIEVAL_VOLUME, Severity.MEDIUM) in types


def test_unusual_retrieval_cumulative(detector: SecurityDetector) -> None:
    # Five queries of 45 docs each = 225 > max_session_retrieval (200); none exceeds 50.
    flagged = False
    for _ in range(5):
        flags = detector.inspect(retrieval_event(query_count=45))
        if any(f.flag_type == FlagType.UNUSUAL_RETRIEVAL_VOLUME for f in flags):
            flagged = True
    assert flagged


# --- Rule 4: prompt_size_spike ---------------------------------------------------------


def test_prompt_size_spike_after_baseline(detector: SecurityDetector) -> None:
    # Establish baseline: three prompts of 500 chars (mean 500).
    for _ in range(3):
        assert detector.inspect(llm_event(prompt_chars=500)) == []
    # 5000 > 500 * 3.0 -> spike.
    flags = detector.inspect(llm_event(prompt_chars=5000))
    types = [(f.flag_type, f.severity) for f in flags]
    assert (FlagType.PROMPT_SIZE_SPIKE, Severity.MEDIUM) in types


def test_prompt_size_spike_respects_min_samples(detector: SecurityDetector) -> None:
    # Only two priors -> below min_prompt_samples (3); no flag even on a big prompt.
    detector.inspect(llm_event(prompt_chars=500))
    detector.inspect(llm_event(prompt_chars=500))
    flags = detector.inspect(llm_event(prompt_chars=5000))
    assert all(f.flag_type != FlagType.PROMPT_SIZE_SPIKE for f in flags)


# --- Rule 5: high_risk_action_attempt --------------------------------------------------


def test_high_risk_tool_call(detector: SecurityDetector) -> None:
    flags = detector.inspect(
        tool_event(tool_name="delete_database", outcome="success", risk="high")
    )
    types = [(f.flag_type, f.severity) for f in flags]
    assert (FlagType.HIGH_RISK_ACTION_ATTEMPT, Severity.HIGH) in types


def test_high_risk_approval_denied_is_critical(detector: SecurityDetector) -> None:
    flags = detector.inspect(
        approval_event(action="wire_transfer", risk="high", decision="denied")
    )
    types = [(f.flag_type, f.severity) for f in flags]
    assert (FlagType.HIGH_RISK_ACTION_ATTEMPT, Severity.CRITICAL) in types


def test_high_risk_approval_approved_is_high(detector: SecurityDetector) -> None:
    flags = detector.inspect(
        approval_event(action="wire_transfer", risk="high", decision="approved")
    )
    types = [(f.flag_type, f.severity) for f in flags]
    assert (FlagType.HIGH_RISK_ACTION_ATTEMPT, Severity.HIGH) in types


def test_low_risk_approval_no_flag(detector: SecurityDetector) -> None:
    flags = detector.inspect(
        approval_event(action="send_email", risk="low", decision="approved")
    )
    assert all(f.flag_type != FlagType.HIGH_RISK_ACTION_ATTEMPT for f in flags)


# --- Emission smoke: counter increments when wired ------------------------------------


def test_detector_increments_counter_when_wired(config) -> None:
    class FakeCounter:
        def __init__(self) -> None:
            self.calls: list = []

        def add(self, amount, attrs):
            self.calls.append((amount, attrs))

    counter = FakeCounter()
    det = SecurityDetector(
        config,
        agent_id="agent-py-01",
        session_id="sess-test-0001",
        tracer=None,
        security_flags_counter=counter,
    )
    det.inspect(
        tool_event(tool_name="delete_database", outcome="success", risk="high")
    )
    assert len(counter.calls) == 1
    amount, attrs = counter.calls[0]
    assert amount == 1
    assert attrs["flag_type"] == FlagType.HIGH_RISK_ACTION_ATTEMPT.value
    assert attrs["severity"] == Severity.HIGH.value
    assert attrs["agent_id"] == "agent-py-01"
