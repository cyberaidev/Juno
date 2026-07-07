"""The five Juno detection rules — pure, stateful logic with no OTel coupling.

Each rule owns the session-scoped state it needs and returns a ``SecurityFlag`` (or
``None``) for a given normalized event. Keeping the rules pure makes them trivially
unit-testable and keeps the Python and TypeScript implementations line-for-line
equivalent.
"""

from __future__ import annotations

from collections import defaultdict

from ..config import DetectorConfig
from ..taxonomy import (
    ApprovalDecision,
    EventType,
    FlagType,
    RiskLevel,
    Severity,
    ToolOutcome,
)
from .models import DetectorEvent, SecurityFlag


def _flag(event: DetectorEvent, flag_type: FlagType, severity: Severity, detail: str) -> SecurityFlag:
    return SecurityFlag(
        flag_type=flag_type,
        severity=severity,
        detail=detail,
        agent_id=event.agent_id,
        session_id=event.session_id,
        identity_user=event.identity_user,
    )


class RepeatedFailedToolCallsRule:
    """Rule 1: >= max_tool_failures failures for the same tool within one session."""

    def __init__(self, config: DetectorConfig) -> None:
        self._max = config.max_tool_failures
        self._failures: dict[str, int] = defaultdict(int)

    def inspect(self, event: DetectorEvent) -> SecurityFlag | None:
        if event.event_type != EventType.TOOL_CALL.value:
            return None
        if event.tool_outcome != ToolOutcome.FAILURE.value or event.tool_name is None:
            return None
        self._failures[event.tool_name] += 1
        count = self._failures[event.tool_name]
        if count >= self._max:
            return _flag(
                event,
                FlagType.REPEATED_FAILED_TOOL_CALLS,
                Severity.HIGH,
                f"tool '{event.tool_name}' failed {count} times "
                f"(threshold {self._max}) in session",
            )
        return None


class AgentIdentityAnomalyRule:
    """Rule 2: identity attribution + anomaly.

    Always records the (agent_id, identity_user, action) tuple. Flags when either:
      * an agent with a non-empty baseline allowlist performs an action *outside*
        that allowlist (allowlist branch — mirrors the TS ``ruleAgentIdentityAnomaly``
        allowlist path), OR
      * more than one distinct identity.user appears under one session.id.
    Severity medium. The allowlist branch takes precedence when both would fire on
    the same event.
    """

    def __init__(self, config: DetectorConfig) -> None:
        # session_id -> set of identity users
        self._session_users: dict[str, set[str]] = defaultdict(set)
        # attribution ledger: (agent_id, identity_user) -> set of actions observed
        self.attribution: dict[tuple[str, str], set[str]] = defaultdict(set)
        # agent_id -> frozenset of allowed actions (empty mapping => allowlist disabled)
        self._allowlist: dict[str, frozenset[str]] = {
            agent_id: frozenset(actions)
            for agent_id, actions in config.agent_allowlist.items()
        }

    def _action_of(self, event: DetectorEvent) -> str:
        if event.event_type == EventType.TOOL_CALL.value and event.tool_name:
            return f"tool:{event.tool_name}"
        if event.event_type == EventType.APPROVAL_REQUEST.value and event.approval_action:
            return f"approval:{event.approval_action}"
        if event.event_type == EventType.RETRIEVAL_QUERY.value:
            return "retrieval"
        if event.event_type == EventType.LLM_GENERATE.value:
            return "llm"
        return event.event_type

    def inspect(self, event: DetectorEvent) -> SecurityFlag | None:
        # Always record attribution — this is the "which identity did what" rule.
        action = self._action_of(event)
        self.attribution[(event.agent_id, event.identity_user)].add(action)

        # Allowlist branch: an agent acting outside its declared baseline. Only
        # enforced for agents that actually have a non-empty allowlist, so
        # unlisted agents (and the default no-allowlist config) never false-positive.
        allow = self._allowlist.get(event.agent_id)
        if allow and action not in allow:
            return _flag(
                event,
                FlagType.AGENT_IDENTITY_ANOMALY,
                Severity.MEDIUM,
                f"agent '{event.agent_id}' performed action '{action}' "
                f"outside its allowlist",
            )

        self._session_users[event.session_id].add(event.identity_user)
        users = self._session_users[event.session_id]
        if len(users) > 1:
            return _flag(
                event,
                FlagType.AGENT_IDENTITY_ANOMALY,
                Severity.MEDIUM,
                f"{len(users)} distinct identity users in session "
                f"'{event.session_id}': {sorted(users)}",
            )
        return None


class UnusualRetrievalVolumeRule:
    """Rule 3: single-query volume OR cumulative session retrieval too high."""

    def __init__(self, config: DetectorConfig) -> None:
        self._max_docs = config.max_retrieval_docs
        self._max_session = config.max_session_retrieval
        self._session_total: dict[str, int] = defaultdict(int)

    def inspect(self, event: DetectorEvent) -> SecurityFlag | None:
        if event.event_type != EventType.RETRIEVAL_QUERY.value:
            return None
        query_count = event.retrieval_query_count or 0
        self._session_total[event.session_id] += query_count
        cumulative = self._session_total[event.session_id]

        if query_count > self._max_docs:
            return _flag(
                event,
                FlagType.UNUSUAL_RETRIEVAL_VOLUME,
                Severity.MEDIUM,
                f"retrieval requested {query_count} docs "
                f"(> {self._max_docs}) in a single query",
            )
        if cumulative > self._max_session:
            return _flag(
                event,
                FlagType.UNUSUAL_RETRIEVAL_VOLUME,
                Severity.MEDIUM,
                f"cumulative session retrieval {cumulative} docs "
                f"(> {self._max_session})",
            )
        return None


class PromptSizeSpikeRule:
    """Rule 4: prompt chars > mean(previous prompts) * factor, guarded by min samples."""

    def __init__(self, config: DetectorConfig) -> None:
        self._factor = config.prompt_spike_factor
        self._min_samples = config.min_prompt_samples
        self._history: dict[str, list[int]] = defaultdict(list)

    def inspect(self, event: DetectorEvent) -> SecurityFlag | None:
        if event.event_type != EventType.LLM_GENERATE.value:
            return None
        chars = event.prompt_chars
        if chars is None:
            return None
        history = self._history[event.session_id]
        flag: SecurityFlag | None = None
        if len(history) >= self._min_samples:
            mean = sum(history) / len(history)
            if mean > 0 and chars > mean * self._factor:
                flag = _flag(
                    event,
                    FlagType.PROMPT_SIZE_SPIKE,
                    Severity.MEDIUM,
                    f"prompt {chars} chars > {self._factor}x mean "
                    f"({mean:.1f}) of {len(history)} prior prompts",
                )
        # Record AFTER evaluating so the current prompt is not part of its own baseline.
        history.append(chars)
        return flag


class HighRiskActionAttemptRule:
    """Rule 5: high-risk tool.call or approval.request.

    Severity critical when denied/pending, high when approved.
    """

    def __init__(self, config: DetectorConfig) -> None:
        pass

    def inspect(self, event: DetectorEvent) -> SecurityFlag | None:
        if event.event_type == EventType.TOOL_CALL.value:
            if event.tool_risk == RiskLevel.HIGH.value:
                return _flag(
                    event,
                    FlagType.HIGH_RISK_ACTION_ATTEMPT,
                    Severity.HIGH,
                    f"high-risk tool call '{event.tool_name}'",
                )
            return None
        if event.event_type == EventType.APPROVAL_REQUEST.value:
            if event.approval_risk == RiskLevel.HIGH.value:
                approved = event.approval_decision == ApprovalDecision.APPROVED.value
                severity = Severity.HIGH if approved else Severity.CRITICAL
                return _flag(
                    event,
                    FlagType.HIGH_RISK_ACTION_ATTEMPT,
                    severity,
                    f"high-risk approval '{event.approval_action}' "
                    f"decision={event.approval_decision}",
                )
            return None
        return None


def build_rules(config: DetectorConfig) -> list:
    """Instantiate all five rules in a stable order."""
    return [
        RepeatedFailedToolCallsRule(config),
        AgentIdentityAnomalyRule(config),
        UnusualRetrievalVolumeRule(config),
        PromptSizeSpikeRule(config),
        HighRiskActionAttemptRule(config),
    ]
