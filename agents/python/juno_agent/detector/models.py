"""Data models for the Juno security detector.

``DetectorEvent`` is the normalized event derived from taxonomy attrs. ``SecurityFlag``
is the structured output of the detector.
"""

from __future__ import annotations

import time
from dataclasses import dataclass, field
from typing import Any

from ..taxonomy import FlagType, Severity


@dataclass(frozen=True)
class SecurityFlag:
    """A raised security flag. Shape is identical to the TypeScript detector."""

    flag_type: FlagType
    severity: Severity
    detail: str
    agent_id: str
    session_id: str
    identity_user: str
    timestamp: float = field(default_factory=time.time)

    def to_dict(self) -> dict[str, Any]:
        return {
            "flag_type": self.flag_type.value,
            "severity": self.severity.value,
            "detail": self.detail,
            "agent_id": self.agent_id,
            "session_id": self.session_id,
            "identity_user": self.identity_user,
            "timestamp": self.timestamp,
        }


@dataclass
class DetectorEvent:
    """Normalized event fed to ``SecurityDetector.inspect``.

    Fields map directly onto taxonomy span attributes. Only the fields relevant to the
    event type are populated; the rest stay ``None``.
    """

    event_type: str
    agent_id: str
    session_id: str
    identity_user: str

    # tool.call / tool.retry
    tool_name: str | None = None
    tool_outcome: str | None = None
    tool_risk: str | None = None
    tool_attempt: int | None = None

    # retrieval.query
    retrieval_query_count: int | None = None
    retrieval_result_count: int | None = None

    # llm.generate
    prompt_chars: int | None = None

    # approval.request
    approval_action: str | None = None
    approval_risk: str | None = None
    approval_decision: str | None = None

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "DetectorEvent":
        return cls(
            event_type=data["event_type"],
            agent_id=data["agent_id"],
            session_id=data["session_id"],
            identity_user=data["identity_user"],
            tool_name=data.get("tool_name"),
            tool_outcome=data.get("tool_outcome"),
            tool_risk=data.get("tool_risk"),
            tool_attempt=data.get("tool_attempt"),
            retrieval_query_count=data.get("retrieval_query_count"),
            retrieval_result_count=data.get("retrieval_result_count"),
            prompt_chars=data.get("prompt_chars"),
            approval_action=data.get("approval_action"),
            approval_risk=data.get("approval_risk"),
            approval_decision=data.get("approval_decision"),
        )
