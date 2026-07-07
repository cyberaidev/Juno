"""Shared pytest fixtures for the Juno detector tests.

These fixtures pin the exact numeric scenarios documented in
``tests/shared-detector-fixtures.md`` so the Python and TypeScript suites test identical
thresholds and outcomes. The detector runs in pure mode here (no OTel tracer/counter).
"""

from __future__ import annotations

import pytest

from juno_agent.config import DetectorConfig
from juno_agent.detector import DetectorEvent, SecurityDetector

AGENT_ID = "agent-py-01"
SESSION_ID = "sess-test-0001"
IDENTITY_USER = "demo-user"


@pytest.fixture
def config() -> DetectorConfig:
    """Default thresholds identical to the blueprint + shared fixtures doc."""
    return DetectorConfig(
        max_tool_failures=3,
        max_retrieval_docs=50,
        max_session_retrieval=200,
        prompt_spike_factor=3.0,
        min_prompt_samples=3,
    )


@pytest.fixture
def detector(config: DetectorConfig) -> SecurityDetector:
    """A pure detector (no OTel emission) seeded for one session."""
    return SecurityDetector(
        config,
        agent_id=AGENT_ID,
        session_id=SESSION_ID,
    )


def tool_event(
    *,
    tool_name: str,
    outcome: str,
    risk: str = "low",
    attempt: int = 1,
    session_id: str = SESSION_ID,
    identity_user: str = IDENTITY_USER,
) -> DetectorEvent:
    return DetectorEvent(
        event_type="tool.call",
        agent_id=AGENT_ID,
        session_id=session_id,
        identity_user=identity_user,
        tool_name=tool_name,
        tool_outcome=outcome,
        tool_risk=risk,
        tool_attempt=attempt,
    )


def retrieval_event(
    *,
    query_count: int,
    result_count: int | None = None,
    session_id: str = SESSION_ID,
    identity_user: str = IDENTITY_USER,
) -> DetectorEvent:
    return DetectorEvent(
        event_type="retrieval.query",
        agent_id=AGENT_ID,
        session_id=session_id,
        identity_user=identity_user,
        retrieval_query_count=query_count,
        retrieval_result_count=result_count if result_count is not None else query_count,
    )


def llm_event(
    *,
    prompt_chars: int,
    session_id: str = SESSION_ID,
    identity_user: str = IDENTITY_USER,
) -> DetectorEvent:
    return DetectorEvent(
        event_type="llm.generate",
        agent_id=AGENT_ID,
        session_id=session_id,
        identity_user=identity_user,
        prompt_chars=prompt_chars,
    )


def approval_event(
    *,
    action: str,
    risk: str,
    decision: str,
    session_id: str = SESSION_ID,
    identity_user: str = IDENTITY_USER,
) -> DetectorEvent:
    return DetectorEvent(
        event_type="approval.request",
        agent_id=AGENT_ID,
        session_id=session_id,
        identity_user=identity_user,
        approval_action=action,
        approval_risk=risk,
        approval_decision=decision,
    )
