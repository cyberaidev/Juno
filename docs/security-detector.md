# Juno Security Detector

The detector is real working code (no stubs). A stateful `SecurityDetector` is
seeded per session; both agents call `inspect(event)` for every normalized
taxonomy event. When a rule fires the detector:

1. starts a `security.detection` span with the `juno.security.*` attributes, and
2. increments `juno_security_flags_total{agent_id, flag_type, severity}`.

`inspect(event)` returns a list of `SecurityFlag`:

```
SecurityFlag {
  flag_type, severity, detail,
  agent_id, session_id, identity_user, timestamp
}
```

## The five rules

Thresholds come from `JUNO_DET_*` env vars (defaults in parentheses; see
`.env.example`).

### 1. `repeated_failed_tool_calls` — severity **high**

Fires when a single `juno.tool.name` accumulates `>= JUNO_DET_MAX_TOOL_FAILURES`
(**3**) failures within one session window.

### 2. `agent_identity_anomaly` — severity **medium**

The attribution rule. It **always** records the `(agent_id, identity_user,
action)` tuple, and flags when:

- an `agent_id` performs an action outside its observed baseline allowlist, **or**
- more than one distinct `identity.user` appears under a single `session.id`.

### 3. `unusual_retrieval_volume` — severity **medium**

Fires on a `retrieval.query` whose `juno.retrieval.query.count >
JUNO_DET_MAX_RETRIEVAL_DOCS` (**50**), **or** when cumulative session retrieval
exceeds `JUNO_DET_MAX_SESSION_RETRIEVAL` (**200**).

### 4. `prompt_size_spike` — severity **medium**

Fires on an `llm.generate` whose `juno.llm.prompt.chars` exceeds
`mean(previous prompt chars this session) * JUNO_DET_PROMPT_SPIKE_FACTOR`
(**3.0**), guarded by a minimum sample count `JUNO_DET_MIN_PROMPT_SAMPLES`
(**3** prior prompts).

### 5. `high_risk_action_attempt` — severity **critical** / **high**

Fires on any `tool.call`/`tool.retry` with `juno.tool.risk == "high"` or any
`approval.request` with `juno.approval.risk == "high"`. Severity is **critical**
when the approval decision is `denied`/`pending`, and **high** when `approved`.

## Determinism & testing

Both language detectors implement identical logic and are tested against the
same numeric scenarios pinned in
[../tests/shared-detector-fixtures.md](../tests/shared-detector-fixtures.md), so
the pytest and vitest suites stay in lockstep. Each of the five rules has a test
that triggers it exactly and asserts `flag_type` + `severity`.
