# Juno Quick Start

This is the fastest path from zero to seeing agent traces and metrics.

## Prerequisites

- Docker + Docker Compose v2 (`docker compose`)
- Python >= 3.10 (for the Python agent)
- Node >= 20 (for the TypeScript agent)

## 1. Configure

```bash
cp .env.example .env
```

`.env` is the single source of truth (loaded by `docker compose` via `env_file`
and by the `make run-*` targets). The defaults work out of the box: agents export
to `http://localhost:4317`, the workload is seeded (`JUNO_WORKLOAD_SEED=42`), and
anomaly injection is on (`JUNO_INJECT_ANOMALIES=true`).

Langfuse (pinned to `langfuse/langfuse:2.93.0`, a single container on Postgres)
requires `LANGFUSE_ENCRYPTION_KEY` to boot; `.env.example` ships a zeroed
placeholder so the demo starts immediately. For anything beyond a throwaway local
run, replace it with a real key:

```bash
openssl rand -hex 32   # -> LANGFUSE_ENCRYPTION_KEY
```

## 2. Bring up the stack

```bash
make up      # docker compose up -d
make ps      # confirm everything is healthy
```

Services and host ports:

| Service | URL |
|---------|-----|
| Grafana | http://localhost:3000 |
| Prometheus | http://localhost:9090 |
| Tempo (query) | http://localhost:3200 |
| Phoenix | http://localhost:6006 |
| Langfuse | http://localhost:3001 |
| Collector OTLP gRPC | localhost:4317 |
| Collector OTLP HTTP | localhost:4318 |
| Collector Prometheus exporter | localhost:8889 |

## 3. Run an agent

```bash
# Python
make install-python
make run-python

# TypeScript (separate shell / afterwards)
make install-ts
make run-ts
```

Each run prints something like:

```
[juno] session_id=6f1c... agent_id=agent-py-01 endpoint=http://localhost:4317
```

## 4. Look at the data

- **Metrics dashboard**: Grafana -> Dashboards -> Juno -> **Juno Agent Observability**.
  Latency, tokens, tool failures/retries, approval rate, and security flags.
- **Traces**: Grafana -> Explore -> datasource **Tempo** (`juno-tempo`). Search
  by service `juno-agent-python` / `juno-agent-typescript`, or filter on
  `juno.session.id`.
- **LLM views**: Phoenix (http://localhost:6006) and Langfuse
  (http://localhost:3001, if you configured `LANGFUSE_OTEL_BASIC_AUTH`).
- **Raw metrics**: Prometheus (http://localhost:9090), e.g.
  `juno_tool_failures_total`, `juno_security_flags_total`.

## 5. Verify the detector

```bash
make test
```

Both the pytest and vitest suites exercise all five detection rules against the
fixtures in [../tests/shared-detector-fixtures.md](../tests/shared-detector-fixtures.md).

## 6. Tear down

```bash
make down      # keep volumes
make clean     # also remove volumes
```
