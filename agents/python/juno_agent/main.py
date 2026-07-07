"""Entrypoint for the Juno Python sample agent.

Run with ``python -m juno_agent.main`` or the ``juno-agent`` console script. Sets up
OTel, prints the resolved session id + collector endpoint, runs the seeded workload
through the detector, and flushes/shuts down providers so short-lived runs still export.
"""

from __future__ import annotations

import sys

from .config import AgentConfig
from .detector import SecurityDetector
from .instrumentation import Instrumentor
from .otel_setup import setup_otel
from .simulated_workload import run_workload


def main() -> int:
    config = AgentConfig.from_env()

    print("=" * 60)
    print("Juno Python sample agent")
    print(f"  service.name        : juno-agent-python")
    print(f"  juno.agent.id       : {config.agent_id}")
    print(f"  session_id          : {config.session_id}")
    print(f"  collector endpoint  : {config.otlp_endpoint}")
    print(f"  identity user/role  : {config.identity_user} / {config.identity_role}")
    print(f"  inject anomalies    : {config.inject_anomalies}")
    print(f"  workload seed       : {config.workload_seed}")
    print("=" * 60)

    otel = setup_otel(config)
    try:
        instrumentor = Instrumentor(config, otel.tracer, otel.instruments)
        detector = SecurityDetector(
            config.detector,
            agent_id=config.agent_id,
            session_id=config.session_id,
            tracer=otel.tracer,
            security_flags_counter=otel.instruments.security_flags_total,
        )
        flags = run_workload(config, instrumentor, detector)

        print(f"\nWorkload complete. Security flags raised: {len(flags)}")
        for flag in flags:
            print(
                f"  [{flag.severity.value.upper():8}] "
                f"{flag.flag_type.value}: {flag.detail}"
            )
    finally:
        # Flush + shutdown so a short-lived run still exports its spans/metrics.
        otel.shutdown()

    print("\nExported spans + metrics to the collector and shut down cleanly.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
