# Juno Python Sample Agent

A deterministic, genuinely OpenTelemetry-instrumented simulated multi-step agent. It
emits the canonical Juno span and metric taxonomy with `session_id` / `agent_id` /
identity attributes, simulates tool calls, retries, handoffs, retrievals, approvals and
high-risk actions, and feeds every event through the shared **security detector**.

No real LLM/tool API keys are required — the workload is seeded and simulated. The
instrumentation, however, is real: spans and metrics are exported over OTLP/gRPC to the
Juno OTel Collector.

## Install

```bash
cd agents/python
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
pip install -e .
```

Or, from the repo root: `make install-python`.

## Run

Bring up the full stack first (from the repo root):

```bash
make up
```

Then run the agent:

```bash
cd agents/python
python -m juno_agent.main
# or, after `pip install -e .`
juno-agent
```

Or, from the repo root: `make run-python`.

On startup the agent prints the resolved `session_id` and the collector endpoint. It runs
the seeded workload, exports spans + metrics, and flushes/shuts down the providers before
exit so short-lived runs still export everything.

## Configuration

The agent reads only `OTEL_EXPORTER_OTLP_ENDPOINT` and `JUNO_*` environment variables. See
the repo root `.env.example` for the full list. Key ones:

| Variable | Default | Meaning |
| --- | --- | --- |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | `http://localhost:4317` | Collector OTLP/gRPC endpoint |
| `JUNO_SERVICE_NAMESPACE` | `juno` | `service.namespace` resource attr |
| `JUNO_DEPLOYMENT_ENVIRONMENT` | `demo` | `deployment.environment` resource attr |
| `JUNO_AGENT_ID_PYTHON` | `agent-py-01` | `juno.agent.id` |
| `JUNO_SESSION_ID` | *(blank -> uuid4)* | session correlation id |
| `JUNO_IDENTITY_USER` | `demo-user` | identity user |
| `JUNO_IDENTITY_TENANT` | `demo-tenant` | identity tenant |
| `JUNO_IDENTITY_ROLE` | `analyst` | identity role |
| `JUNO_WORKLOAD_SEED` | `42` | determinism seed |
| `JUNO_INJECT_ANOMALIES` | `true` | inject the patterns the detector must catch |
| `JUNO_DET_MAX_TOOL_FAILURES` | `3` | detector threshold |
| `JUNO_DET_MAX_RETRIEVAL_DOCS` | `50` | detector threshold |
| `JUNO_DET_MAX_SESSION_RETRIEVAL` | `200` | detector threshold |
| `JUNO_DET_PROMPT_SPIKE_FACTOR` | `3.0` | detector threshold |
| `JUNO_DET_MIN_PROMPT_SAMPLES` | `3` | detector min prior samples |

## Test

```bash
cd agents/python
pytest
```

Or, from the repo root: `make test-python`.

The pytest suite exercises each of the five detector rules with the deterministic
scenarios pinned in [`tests/shared-detector-fixtures.md`](../../tests/shared-detector-fixtures.md),
keeping the Python and TypeScript detectors in lockstep.
