# Juno TypeScript Sample Agent (`@juno/agent-ts`)

A runnable, genuinely OpenTelemetry-instrumented sample agent that mirrors the
Juno Python agent: same simulated workload, the **same span/metric taxonomy**,
the same `session_id` / `agent_id` / identity correlation, and a line-for-line
equivalent of the five-rule security detector.

No real API keys are required — the LLM/tool/retrieval/handoff/approval steps
are simulated deterministically from a seed. The OpenTelemetry instrumentation
is real: spans and metrics are exported over OTLP/gRPC to the Juno OTel
Collector.

## Requirements

- Node.js >= 20
- The Juno stack running (`make up` from the repo root) so the collector is
  listening on `localhost:4317`.

## Install & run

```bash
cd agents/typescript
npm install
npm run build      # tsc -> dist/
npm start          # node dist/index.js
# or, without a build step:
npm run dev        # ts-node src/index.ts
```

From the repo root you can also use the Makefile:

```bash
make install-ts
make run-ts
```

On startup the agent prints the resolved `session_id` and the collector
endpoint, runs the seeded workload, prints any security flags it raised, then
flushes and shuts down the OTel providers so this short-lived run still exports
all spans and metrics.

## Configuration

All configuration comes from environment variables documented in the repo-root
`.env.example` (the single source of truth). The agent reads only
`OTEL_EXPORTER_OTLP_ENDPOINT` and the `JUNO_*` variables:

| Variable | Default | Purpose |
| --- | --- | --- |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | `http://localhost:4317` | Collector OTLP/gRPC endpoint |
| `JUNO_SERVICE_NAMESPACE` | `juno` | `service.namespace` resource attr |
| `JUNO_DEPLOYMENT_ENVIRONMENT` | `demo` | `deployment.environment` resource attr |
| `JUNO_AGENT_ID_TS` | `agent-ts-01` | `juno.agent.id` |
| `JUNO_SESSION_ID` | *(blank → uuid per run)* | correlation session id |
| `JUNO_IDENTITY_USER` | `demo-user` | identity attribution |
| `JUNO_IDENTITY_TENANT` | `demo-tenant` | identity attribution |
| `JUNO_IDENTITY_ROLE` | `analyst` | identity attribution / metric label |
| `JUNO_WORKLOAD_SEED` | `42` | deterministic simulation seed |
| `JUNO_INJECT_ANOMALIES` | `true` | emit the patterns the detector must catch |
| `JUNO_DET_MAX_TOOL_FAILURES` | `3` | rule 1 threshold |
| `JUNO_DET_MAX_RETRIEVAL_DOCS` | `50` | rule 3 per-query threshold |
| `JUNO_DET_MAX_SESSION_RETRIEVAL` | `200` | rule 3 cumulative threshold |
| `JUNO_DET_PROMPT_SPIKE_FACTOR` | `3.0` | rule 4 spike multiplier |
| `JUNO_DET_MIN_PROMPT_SAMPLES` | `3` | rule 4 minimum baseline samples |

## Where to look after a run

- **Grafana** — <http://localhost:3000> → dashboard *Juno Agent Observability*
- **Prometheus** — <http://localhost:9090> (metrics scraped from the collector)
- **Tempo** — via Grafana Explore (trace search)
- **Phoenix** — <http://localhost:6006>
- **Langfuse** — <http://localhost:3001>

## Tests

```bash
npm test           # vitest run
```

The suite proves the detector rules are real: `tests/detectors.test.ts`
triggers each of the five rules with the deterministic scenarios pinned in
`tests/shared-detector-fixtures.md`, and `tests/taxonomy.test.ts` guards the
canonical span/metric/enum strings.

## Taxonomy

Every span name, attribute key, and metric name lives in `src/taxonomy.ts` and
is imported everywhere else — no scattered string literals. These strings are
identical to `agents/python/juno_agent/taxonomy.py`. See `docs/taxonomy.md` at
the repo root for the full pinned reference.
