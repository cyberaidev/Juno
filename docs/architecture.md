# Juno Architecture

Juno demonstrates end-to-end agent observability with the OTel Collector as the
fan-out hub. Everything downstream references the canonical service names and
ports defined in `docker-compose.yml`.

## Data flow

```
  +---------------------+          +---------------------+
  | juno-agent-python   |          | juno-agent-typescript|
  | (host, OTel SDK)    |          | (host, OTel SDK)    |
  +----------+----------+          +----------+----------+
             |  OTLP/gRPC 4317 (or HTTP 4318) |
             +---------------+----------------+
                             v
                  +---------------------+
                  |   otel-collector    |
                  | 4317 / 4318 / 8889  |
                  +----+----+-----+-----+
           traces |    |    |     | metrics (:8889)
          +-------+    |    |     +-----------+
          v            v    v                 v
     tempo:4317  phoenix:4317  langfuse:3000   prometheus (scrape 8889)
     (3200 UI)   (6006 UI)     /api/public/otel      |
                               (3001 UI)             v
                                              grafana (3000)
```

## Components

### Sample agents (Python + TypeScript)

Both agents are genuinely OTel-instrumented and emit an **identical** span and
metric taxonomy (see [taxonomy.md](taxonomy.md)). Their workload is deterministic
and seeded (`JUNO_WORKLOAD_SEED`) so runs are reproducible and require no real
LLM/tool API keys. They:

1. Set OTel resource attributes (`service.name`, `service.namespace=juno`,
   `service.version`, `deployment.environment`, `juno.agent.id`).
2. Emit `agent.run` -> `agent.step` -> {`llm.generate`, `tool.call`(+`tool.retry`),
   `retrieval.query`, `agent.handoff`, `approval.request`} spans, each carrying
   the correlation attributes `juno.session.id`, `juno.agent.id`,
   `juno.identity.{user,tenant,role}`.
3. Record the matching metrics with **bounded-cardinality** labels only.
4. Feed every normalized event into the shared `SecurityDetector`, which may emit
   `security.detection` spans and `juno_security_flags_total`.
5. Flush + shut down the tracer/meter providers on exit.

### OTel Collector

See `configs/otel-collector/config.yaml`. Receives OTLP (gRPC 4317, HTTP 4318),
applies `memory_limiter` + `resource` (upserts namespace/env) + `batch`
processors, then:

- **traces** -> `otlp/tempo` (`tempo:4317`), `otlp/phoenix` (`phoenix:4317`),
  `otlphttp/langfuse` (`http://langfuse:3000/api/public/otel`), `debug`.
- **metrics** -> `prometheus` exporter on `:8889` with
  `resource_to_telemetry_conversion` enabled so resource attrs become labels.

Extensions: `health_check` (13133), `zpages` (55679). Self-telemetry on 8888.

### Backends

- **Tempo** stores traces; queried through Grafana Explore.
- **Prometheus** scrapes `otel-collector:8889`.
- **Grafana** is provisioned with two datasources (`juno-prometheus`,
  `juno-tempo`) and the *Juno Agent Observability* dashboard.
- **Phoenix** and **Langfuse** provide LLM-specific tracing/eval views over the
  same trace stream.

## Why these ports

Grafana and Langfuse both default to container port 3000, so Langfuse is
published on host **3001**. Tempo's OTLP receiver stays internal (`tempo:4317`)
to avoid clashing with the collector's published 4317; only Tempo's query API
(**3200**) is exposed. Phoenix's OTLP receiver is likewise internal; only its UI
(**6006**) is published.
