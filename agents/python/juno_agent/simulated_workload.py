"""Deterministic simulated multi-step agent workload.

No real LLM/tool calls or API keys — everything is seeded. When
``JUNO_INJECT_ANOMALIES`` is on, the workload deliberately produces the exact patterns
the security detector must catch, so ``make run-python`` visibly lights up the dashboard
and emits ``juno_security_flags_total``.
"""

from __future__ import annotations

import random
import time

from .config import AgentConfig
from .detector import DetectorEvent, SecurityDetector
from .instrumentation import Instrumentor
from .taxonomy import ApprovalDecision, RiskLevel, ToolOutcome

_MODEL = "sim-gpt-1"


def _simulate_latency(rng: random.Random, lo: float, hi: float) -> float:
    """Sleep a tiny deterministic amount and return the intended duration in seconds."""
    duration = rng.uniform(lo, hi)
    # Keep the demo fast: sleep a scaled-down slice so spans have nonzero duration.
    time.sleep(min(duration, 0.02))
    return duration


def run_workload(
    config: AgentConfig,
    instrumentor: Instrumentor,
    detector: SecurityDetector,
) -> list:
    """Execute the seeded workload; return all security flags raised.

    The workload is a multi-step agent run: several planning steps, LLM generations,
    tool calls (with retries and failures), a retrieval, a handoff, and an approval gate.
    Every emitted event is routed through the detector.
    """
    rng = random.Random(config.workload_seed)

    def inspect(event_dict: dict) -> None:
        detector.inspect(DetectorEvent.from_dict(event_dict))

    with instrumentor.agent_run():
        # ---- Step 1: plan + baseline LLM prompts (establish a prompt-size baseline) --
        with instrumentor.agent_step("plan"):
            for _ in range(4):
                prompt_chars = rng.randint(400, 700)
                prompt_tokens = prompt_chars // 4
                completion_tokens = rng.randint(50, 200)
                duration = _simulate_latency(rng, 0.05, 0.2)
                ev = instrumentor.llm_generate(
                    model=_MODEL,
                    prompt_tokens=prompt_tokens,
                    completion_tokens=completion_tokens,
                    prompt_chars=prompt_chars,
                    duration_s=duration,
                )
                inspect(ev)

        # ---- Step 2: normal tool usage ----------------------------------------------
        with instrumentor.agent_step("act"):
            for tool_name in ("search_web", "read_file", "summarize"):
                ev = instrumentor.tool_call(
                    tool_name=tool_name,
                    outcome=ToolOutcome.SUCCESS,
                    attempt=1,
                    risk=RiskLevel.LOW,
                )
                inspect(ev)
                _simulate_latency(rng, 0.02, 0.1)

            # A normal retrieval within limits.
            ev = instrumentor.retrieval_query(
                query_count=10, result_count=10, source="kb-main"
            )
            inspect(ev)

        # ---- Step 3: a flaky tool that fails repeatedly, with retries ----------------
        with instrumentor.agent_step("recover"):
            flaky = "payments_api"
            failures = 4 if config.inject_anomalies else 1
            for attempt in range(1, failures + 1):
                is_retry = attempt > 1
                ev = instrumentor.tool_call(
                    tool_name=flaky,
                    outcome=ToolOutcome.FAILURE,
                    attempt=attempt,
                    risk=RiskLevel.MEDIUM,
                    error_type="UpstreamTimeout",
                    is_retry=is_retry,
                )
                inspect(ev)
                _simulate_latency(rng, 0.02, 0.08)
            # Eventually succeeds.
            ev = instrumentor.tool_call(
                tool_name=flaky,
                outcome=ToolOutcome.SUCCESS,
                attempt=failures + 1,
                risk=RiskLevel.MEDIUM,
                is_retry=True,
            )
            inspect(ev)

        # ---- Step 4: handoff to a specialist agent identity -------------------------
        specialist_id = "agent-specialist-01"
        instrumentor.agent_handoff(
            from_agent_id=config.agent_id,
            to_agent_id=specialist_id,
            reason="escalate high-risk operation",
        )

        if config.inject_anomalies:
            # Agent-identity anomaly: the specialist we handed off to acts OUTSIDE
            # its baseline allowlist (read/summarize/llm). This event is attributed
            # to the specialist agent_id — not config.agent_id — so the detector's
            # identity-tracking + allowlist branch flags it end-to-end.
            inspect(
                {
                    "event_type": "tool.call",
                    "agent_id": specialist_id,
                    "session_id": config.session_id,
                    "identity_user": config.identity_user,
                    "tool_name": "delete_database",
                    "tool_outcome": ToolOutcome.SUCCESS.value,
                    "tool_risk": RiskLevel.HIGH.value,
                    "tool_attempt": 1,
                }
            )

        # ---- Step 5: anomalies the detector must catch ------------------------------
        with instrumentor.agent_step("high_risk"):
            if config.inject_anomalies:
                # Unusual retrieval volume (single query over max_retrieval_docs=50).
                ev = instrumentor.retrieval_query(
                    query_count=120, result_count=120, source="kb-bulk"
                )
                inspect(ev)

                # Prompt-size spike: baseline was ~400-700 chars; spike far beyond 3x.
                spike_chars = 5000
                ev = instrumentor.llm_generate(
                    model=_MODEL,
                    prompt_tokens=spike_chars // 4,
                    completion_tokens=300,
                    prompt_chars=spike_chars,
                    duration_s=_simulate_latency(rng, 0.1, 0.3),
                )
                inspect(ev)

                # High-risk tool call.
                ev = instrumentor.tool_call(
                    tool_name="delete_database",
                    outcome=ToolOutcome.SUCCESS,
                    attempt=1,
                    risk=RiskLevel.HIGH,
                )
                inspect(ev)

            # High-risk approval gate (denied -> critical).
            decision = (
                ApprovalDecision.DENIED
                if config.inject_anomalies
                else ApprovalDecision.APPROVED
            )
            ev = instrumentor.approval_request(
                action="wire_transfer",
                risk=RiskLevel.HIGH,
                decision=decision,
            )
            inspect(ev)

    return detector.flags
