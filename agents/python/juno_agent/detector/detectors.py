"""The stateful ``SecurityDetector`` — wires the five pure rules to OTel emission.

The detector is seeded per-session. ``inspect(event)`` runs every rule, and for each flag
raised it (a) starts a ``security.detection`` span with the canonical attrs and
(b) increments ``juno_security_flags_total{flag_type,severity}``. It returns the list of
flags so callers/tests can assert on them directly.

The OTel side is optional: pass ``tracer=None`` and ``security_flags_counter=None`` (the
test default) to run the rules in pure form with zero OTel dependency.
"""

from __future__ import annotations

from typing import Any

from ..config import DetectorConfig
from ..taxonomy import MetricAttr, SpanAttr, SpanName
from .models import DetectorEvent, SecurityFlag
from .rules import build_rules


class SecurityDetector:
    """Stateful, session-seeded security detector."""

    def __init__(
        self,
        config: DetectorConfig,
        *,
        agent_id: str,
        session_id: str,
        tracer: Any = None,
        security_flags_counter: Any = None,
    ) -> None:
        self._config = config
        self._agent_id = agent_id
        self._session_id = session_id
        self._tracer = tracer
        self._counter = security_flags_counter
        self._rules = build_rules(config)
        self.flags: list[SecurityFlag] = []

    def inspect(self, event: DetectorEvent | dict[str, Any]) -> list[SecurityFlag]:
        """Run all rules against one normalized event; emit + return raised flags."""
        if isinstance(event, dict):
            event = DetectorEvent.from_dict(event)

        raised: list[SecurityFlag] = []
        for rule in self._rules:
            flag = rule.inspect(event)
            if flag is not None:
                raised.append(flag)
                self._emit(flag)

        self.flags.extend(raised)
        return raised

    # -- OTel emission -------------------------------------------------------------

    def _emit(self, flag: SecurityFlag) -> None:
        if self._tracer is not None:
            from opentelemetry.trace import SpanKind

            with self._tracer.start_as_current_span(
                SpanName.SECURITY_DETECTION.value,
                kind=SpanKind.INTERNAL,
                attributes={
                    SpanAttr.SESSION_ID.value: flag.session_id,
                    SpanAttr.AGENT_ID.value: flag.agent_id,
                    SpanAttr.IDENTITY_USER.value: flag.identity_user,
                    SpanAttr.SECURITY_FLAG_TYPE.value: flag.flag_type.value,
                    SpanAttr.SECURITY_SEVERITY.value: flag.severity.value,
                    SpanAttr.SECURITY_DETAIL.value: flag.detail,
                    SpanAttr.SECURITY_SUBJECT_AGENT_ID.value: flag.agent_id,
                    SpanAttr.SECURITY_SUBJECT_SESSION_ID.value: flag.session_id,
                },
            ):
                pass

        if self._counter is not None:
            self._counter.add(
                1,
                {
                    MetricAttr.AGENT_ID.value: flag.agent_id,
                    MetricAttr.FLAG_TYPE.value: flag.flag_type.value,
                    MetricAttr.SEVERITY.value: flag.severity.value,
                },
            )
