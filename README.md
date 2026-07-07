# Juno

A practical, runnable **observability reference project for AI agents**. Juno
traces every agent step, tool call, retry, and handoff; measures latency, token
usage, tool failures, retries, and approval rates; flags suspicious patterns via
a real security detector; and correlates all activity with identity and session
data.

It ships a **Python** and a **TypeScript** sample agent that emit the *same*
OpenTelemetry span/metric taxonomy, plus a Docker Compose stack that wires the
full backend together through a single OTel Collector.

## Stack

| Component | Role | Host URL |
|-----------|------|----------|
| OTel Collector (`otel-collector`) | Fan-out hub. OTLP gRPC **4317**, OTLP HTTP **4318**, Prometheus exporter **8889** | — |
| Grafana Tempo (`tempo`) | Trace storage/query | http://localhost:3200 (via Grafana Explore) |
| Prometheus (`prometheus`) | Scrapes `otel-collector:8889` | http://localhost:9090 |
| Grafana (`grafana`) | Dashboards (provisioned) | http://localhost:3000 |
| Arize Phoenix (`phoenix`) | LLM tracing / eval | http://localhost:6006 |
| Langfuse (`langfuse`) | LLM tracing | http://localhost:3001 |
| Langfuse Postgres (`langfuse-db`) | Langfuse storage (internal) | — |

Traces fan out from the collector to **Tempo + Phoenix + Langfuse**; metrics are
exposed on **:8889** and scraped by **Prometheus**, then visualised in
**Grafana** (dashboard *Juno Agent Observability*).

```mermaid
flowchart LR
  py["Python agent<br/>(OTel SDK)"]
  ts["TypeScript agent<br/>(OTel SDK)"]
  col["OTel Collector<br/>OTLP 4317/4318 · metrics :8889"]
  tempo["Tempo<br/>:3200"]
  phoenix["Phoenix<br/>:6006"]
  langfuse["Langfuse<br/>:3001"]
  prom["Prometheus<br/>:9090"]
  graf["Grafana<br/>:3000"]

  py -- OTLP gRPC --> col
  ts -- OTLP gRPC --> col
  col -- traces --> tempo
  col -- traces --> phoenix
  col -- traces --> langfuse
  col -- "metrics (scrape :8889)" --> prom
  tempo --> graf
  prom --> graf
```

<details><summary>ASCII fallback</summary>

```
            +------------------+        traces
  agents ---> OTel Collector    +----> Tempo (3200)
  (4317)    | (4317/4318/8889) |----> Phoenix (6006)
            +---------+--------+----> Langfuse (3001)
                      | metrics (:8889)
                      v
                Prometheus (9090) ---> Grafana (3000)
```

</details>

## Quick start

```bash
cp .env.example .env          # single source of truth for config
make up                       # docker compose up -d
make install-python           # one-time: install the Python agent
make run-python               # run the Python sample agent
# or, in another shell:
make install-ts && make run-ts
```

Then:

- **Grafana** http://localhost:3000 -> dashboard **"Juno Agent Observability"**
- **Traces** via Grafana **Explore** -> Tempo datasource (`juno-tempo`)
- **Prometheus** http://localhost:9090
- **Phoenix** http://localhost:6006
- **Langfuse** http://localhost:3001

Tear down with `make down`, or `make clean` to also drop volumes.

## Running the agents directly

Both agents read `OTEL_EXPORTER_OTLP_ENDPOINT` (default `http://localhost:4317`)
and the `JUNO_*` env vars. They print the resolved `session_id` and collector
endpoint on startup, run a seeded deterministic workload, feed events to the
shared security detector, then flush and shut down the OTel providers so even a
short run exports fully.

```bash
# Python
cd agents/python && python -m juno_agent.main      # or: juno-agent

# TypeScript
cd agents/typescript && npm run dev                 # or: npm run build && npm start
```

Set `JUNO_INJECT_ANOMALIES=true` (the default in `.env.example`) to make the
workload emit the five patterns the detector catches. In particular the seeded
run hands work off to a specialist agent (`agent-specialist-01`) which then
attempts an action outside its baseline allowlist — that fires
`agent_identity_anomaly` end-to-end, so you can see all five flag types light up
in one run. Tune the specialist's allowlist with `JUNO_DET_AGENT_ALLOWLIST`
(JSON, e.g. `{"agent-specialist-01": ["tool:read_file", "tool:summarize"]}`).

> **⚠️ Demo-only security posture.** This stack ships with anonymous Grafana admin
> access and placeholder secrets in `.env.example` (`LANGFUSE_ENCRYPTION_KEY`,
> `NEXTAUTH_SECRET`, `SALT`, DB passwords). They exist to make `docker compose up`
> work with zero setup. **Never** reuse these values or this configuration on a
> shared or internet-reachable deployment — generate real secrets
> (`openssl rand -hex 32`) and lock down Grafana auth first.

## Langfuse OTLP auth (optional)

The collector posts traces to `http://langfuse:3000/api/public/otel` using a
Basic auth header built from your Langfuse keys. Compute it and put it in `.env`:

```bash
printf '%s' "$LANGFUSE_PUBLIC_KEY:$LANGFUSE_SECRET_KEY" | base64
# -> paste into LANGFUSE_OTEL_BASIC_AUTH
```

Leaving it blank is fine for a demo — the collector still boots and every other
backend receives traces; only the Langfuse export 401s harmlessly.

## Security detector

A real (non-stub) stateful detector runs inside each agent and flags five
patterns, emitting `security.detection` spans and the `juno_security_flags_total`
metric:

1. `repeated_failed_tool_calls` (high)
2. `agent_identity_anomaly` (medium)
3. `unusual_retrieval_volume` (medium)
4. `prompt_size_spike` (medium)
5. `high_risk_action_attempt` (critical when denied/pending, high when approved)

See [docs/security-detector.md](docs/security-detector.md). Both languages are
tested against the shared fixtures in
[tests/shared-detector-fixtures.md](tests/shared-detector-fixtures.md):

```bash
make test          # runs both suites
make test-python
make test-ts
```

## Documentation

- [docs/quickstart.md](docs/quickstart.md) — end-to-end walkthrough
- [docs/architecture.md](docs/architecture.md) — how the pieces fit
- [docs/architecture.mmd](docs/architecture.mmd) — Mermaid source for the data-flow diagram
- [docs/taxonomy.md](docs/taxonomy.md) — the pinned span/metric taxonomy
- [docs/security-detector.md](docs/security-detector.md) — the detection rules

## License

MIT — see [LICENSE](LICENSE).
