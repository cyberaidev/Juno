# Juno Telemetry Taxonomy (pinned)

These strings are **normative**. They live in exactly one constants module per
language — `taxonomy.py` and `taxonomy.ts` — and are imported everywhere else.
No span/metric name or attribute key is written as a scattered literal.

## Resource attributes (on both agents' providers)

| Key | Value |
|-----|-------|
| `service.name` | `juno-agent-python` \| `juno-agent-typescript` |
| `service.namespace` | `juno` |
| `service.version` | `0.1.0` |
| `deployment.environment` | `${JUNO_DEPLOYMENT_ENVIRONMENT}` |
| `juno.agent.id` | `${JUNO_AGENT_ID_PYTHON}` \| `${JUNO_AGENT_ID_TS}` |

## Span names (dot.case, verb.noun) + SpanKind

| Span | Kind | Meaning |
|------|------|---------|
| `agent.run` | INTERNAL | root span for one agent invocation |
| `agent.step` | INTERNAL | one reasoning/planning step |
| `llm.generate` | CLIENT | a simulated LLM completion |
| `tool.call` | CLIENT | a simulated tool invocation |
| `tool.retry` | CLIENT | a retry attempt (child of the failing `tool.call`) |
| `agent.handoff` | INTERNAL | control transfer to another agent identity |
| `retrieval.query` | CLIENT | a RAG/context retrieval |
| `approval.request` | INTERNAL | a human/policy approval gate |
| `security.detection` | INTERNAL | emitted by the detector when a flag fires |

**Status**: tool failures set span status `ERROR` plus an exception event;
successful spans set `OK`.

## Span attributes (`juno.*`)

### Correlation — on **every** span

`juno.session.id`, `juno.agent.id`, `juno.identity.user`,
`juno.identity.tenant`, `juno.identity.role`

### `llm.generate`

`juno.llm.model`, `juno.llm.prompt.tokens` (int), `juno.llm.completion.tokens`
(int), `juno.llm.total.tokens` (int), `juno.llm.prompt.chars` (int — drives the
prompt-size-spike rule)

### `tool.call` / `tool.retry`

`juno.tool.name`, `juno.tool.outcome` (`success`\|`failure`),
`juno.tool.attempt` (int, 1-based), `juno.tool.retry` (bool),
`juno.tool.error.type` (string, on failure), `juno.tool.risk`
(`low`\|`medium`\|`high`)

### `retrieval.query`

`juno.retrieval.query.count` (int), `juno.retrieval.result.count` (int),
`juno.retrieval.source`

### `agent.handoff`

`juno.handoff.from.agent.id`, `juno.handoff.to.agent.id`, `juno.handoff.reason`

### `approval.request`

`juno.approval.action`, `juno.approval.risk`, `juno.approval.decision`
(`approved`\|`denied`\|`pending`)

### `security.detection`

`juno.security.flag.type`, `juno.security.severity`
(`low`\|`medium`\|`high`\|`critical`), `juno.security.detail`,
`juno.security.subject.agent.id`, `juno.security.subject.session.id`

## Metrics

> **Cardinality rule (normative):** metric labels are limited to
> `agent_id`, `identity_role`, `tool_name`, `tool_outcome`, `flag_type`,
> `severity`, plus the instrument-specific `token_type`, `decision`, and
> `span_name`. **`session_id` and `user` are NEVER metric labels** — they would
> blow up cardinality. Session and user identity live on spans only.

| Instrument | Type | Attributes |
|------------|------|------------|
| `juno_agent_runs_total` | Counter | `agent_id` |
| `juno_agent_steps_total` | Counter | `agent_id` |
| `juno_llm_tokens_total` | Counter | `agent_id`, `token_type` (`prompt`\|`completion`) |
| `juno_tool_calls_total` | Counter | `agent_id`, `tool_name`, `tool_outcome` |
| `juno_tool_retries_total` | Counter | `agent_id`, `tool_name` |
| `juno_tool_failures_total` | Counter | `agent_id`, `tool_name` |
| `juno_approvals_total` | Counter | `agent_id`, `decision` (`approved`\|`denied`\|`pending`) |
| `juno_retrieval_docs_total` | Counter | `agent_id` |
| `juno_step_latency_seconds` | Histogram | `agent_id`, `span_name` |
| `juno_llm_latency_seconds` | Histogram | `agent_id` |
| `juno_prompt_size_chars` | Histogram | `agent_id` |
| `juno_security_flags_total` | Counter | `agent_id`, `flag_type`, `severity` |

After the Prometheus exporter, dots become underscores and the `_total` suffix
is preserved (`juno_tool_failures_total`), and histograms gain `_bucket`,
`_sum`, `_count`. The Grafana dashboard queries use exactly these names.

Derived panels:

- **Approval rate** = `sum(juno_approvals_total{decision="approved"}) / sum(juno_approvals_total)`
- **Tool-failure rate** = `rate(juno_tool_failures_total[5m]) / rate(juno_tool_calls_total[5m])`
