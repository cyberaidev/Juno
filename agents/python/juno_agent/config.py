"""Configuration for the Juno Python sample agent.

The agent reads ONLY ``OTEL_EXPORTER_OTLP_ENDPOINT`` and ``JUNO_*`` environment
variables (per the blueprint). All values have sane defaults so the agent runs without a
``.env`` file.
"""

from __future__ import annotations

import json
import os
import uuid
from dataclasses import dataclass, field

SERVICE_NAME = "juno-agent-python"
SERVICE_VERSION = "0.1.0"


def _env(name: str, default: str) -> str:
    value = os.environ.get(name)
    if value is None or value == "":
        return default
    return value


def _env_bool(name: str, default: bool) -> bool:
    raw = os.environ.get(name)
    if raw is None or raw == "":
        return default
    return raw.strip().lower() in ("1", "true", "yes", "on")


def _env_int(name: str, default: int) -> int:
    raw = os.environ.get(name)
    if raw is None or raw == "":
        return default
    try:
        return int(raw)
    except ValueError:
        return default


def _env_float(name: str, default: float) -> float:
    raw = os.environ.get(name)
    if raw is None or raw == "":
        return default
    try:
        return float(raw)
    except ValueError:
        return default


def _env_allowlist(name: str) -> dict[str, tuple[str, ...]]:
    """Parse a per-agent action allowlist from a JSON env var.

    Expected form: ``{"agent-id": ["action1", "action2"], ...}``. Returns an empty
    mapping (allowlist disabled) when unset or malformed.
    """
    raw = os.environ.get(name)
    if raw is None or raw.strip() == "":
        return {}
    try:
        parsed = json.loads(raw)
    except (ValueError, TypeError):
        return {}
    if not isinstance(parsed, dict):
        return {}
    result: dict[str, tuple[str, ...]] = {}
    for agent_id, actions in parsed.items():
        if isinstance(actions, (list, tuple)):
            result[str(agent_id)] = tuple(str(a) for a in actions)
    return result


@dataclass(frozen=True)
class DetectorConfig:
    """Thresholds for the security detector, sourced from ``JUNO_DET_*`` env vars."""

    max_tool_failures: int = 3
    max_retrieval_docs: int = 50
    max_session_retrieval: int = 200
    prompt_spike_factor: float = 3.0
    min_prompt_samples: int = 3
    # Per-agent baseline allowlist of actions. When an agent has a non-empty
    # allowlist and performs an action outside it, the identity-anomaly rule flags
    # it. Mirrors the TypeScript DetectorDeps.allowlist for cross-language parity.
    # Keyed by agent_id -> tuple of allowed action strings (see
    # AgentIdentityAnomalyRule._action_of for the action-string format).
    agent_allowlist: dict[str, tuple[str, ...]] = field(default_factory=dict)

    @classmethod
    def from_env(cls) -> "DetectorConfig":
        # Demo baseline: the specialist agent that work is handed off to is only
        # expected to read + summarize. If it attempts anything else (the injected
        # anomaly does exactly that), the identity-anomaly rule flags it. Overridable
        # via JUNO_DET_AGENT_ALLOWLIST (JSON: {"agent-id": ["tool:read_file", ...]}).
        default_allowlist = {
            "agent-specialist-01": ("tool:read_file", "tool:summarize", "llm"),
        }
        return cls(
            max_tool_failures=_env_int("JUNO_DET_MAX_TOOL_FAILURES", 3),
            max_retrieval_docs=_env_int("JUNO_DET_MAX_RETRIEVAL_DOCS", 50),
            max_session_retrieval=_env_int("JUNO_DET_MAX_SESSION_RETRIEVAL", 200),
            prompt_spike_factor=_env_float("JUNO_DET_PROMPT_SPIKE_FACTOR", 3.0),
            min_prompt_samples=_env_int("JUNO_DET_MIN_PROMPT_SAMPLES", 3),
            agent_allowlist=_env_allowlist("JUNO_DET_AGENT_ALLOWLIST") or default_allowlist,
        )


@dataclass(frozen=True)
class AgentConfig:
    """Resolved runtime configuration for the agent."""

    otlp_endpoint: str = "http://localhost:4317"
    otlp_protocol: str = "grpc"
    service_namespace: str = "juno"
    deployment_environment: str = "demo"
    agent_id: str = "agent-py-01"
    session_id: str = ""
    identity_user: str = "demo-user"
    identity_tenant: str = "demo-tenant"
    identity_role: str = "analyst"
    workload_seed: int = 42
    inject_anomalies: bool = True
    detector: DetectorConfig = field(default_factory=DetectorConfig)

    @classmethod
    def from_env(cls) -> "AgentConfig":
        session_id = _env("JUNO_SESSION_ID", "")
        if session_id == "":
            session_id = str(uuid.uuid4())
        return cls(
            otlp_endpoint=_env("OTEL_EXPORTER_OTLP_ENDPOINT", "http://localhost:4317"),
            otlp_protocol=_env("OTEL_EXPORTER_OTLP_PROTOCOL", "grpc"),
            service_namespace=_env("JUNO_SERVICE_NAMESPACE", "juno"),
            deployment_environment=_env("JUNO_DEPLOYMENT_ENVIRONMENT", "demo"),
            agent_id=_env("JUNO_AGENT_ID_PYTHON", "agent-py-01"),
            session_id=session_id,
            identity_user=_env("JUNO_IDENTITY_USER", "demo-user"),
            identity_tenant=_env("JUNO_IDENTITY_TENANT", "demo-tenant"),
            identity_role=_env("JUNO_IDENTITY_ROLE", "analyst"),
            workload_seed=_env_int("JUNO_WORKLOAD_SEED", 42),
            inject_anomalies=_env_bool("JUNO_INJECT_ANOMALIES", True),
            detector=DetectorConfig.from_env(),
        )
