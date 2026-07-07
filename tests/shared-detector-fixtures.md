# Shared Detector Fixtures

These scenarios pin the exact numeric inputs and expected outputs for the five
detector rules. **Both** the Python (`pytest`) and TypeScript (`vitest`) suites
implement these identically so the two languages stay in lockstep. Thresholds
are the `.env.example` defaults.

Thresholds used by every fixture:

| Env | Default |
|-----|---------|
| `JUNO_DET_MAX_TOOL_FAILURES` | 3 |
| `JUNO_DET_MAX_RETRIEVAL_DOCS` | 50 |
| `JUNO_DET_MAX_SESSION_RETRIEVAL` | 200 |
| `JUNO_DET_PROMPT_SPIKE_FACTOR` | 3.0 |
| `JUNO_DET_MIN_PROMPT_SAMPLES` | 3 |

Common event fields (unless a fixture overrides them):
`agent_id = "agent-test-01"`, `session_id = "sess-fixture"`,
`identity_user = "demo-user"`.

---

## Fixture 1 — `repeated_failed_tool_calls` (high)

Feed **three** `tool.call` failures for the same tool `search-db`:

| # | span_name | tool_name | tool_outcome |
|---|-----------|-----------|--------------|
| 1 | `tool.call` | `search-db` | `failure` |
| 2 | `tool.call` | `search-db` | `failure` |
| 3 | `tool.call` | `search-db` | `failure` |

**Expected:** the 3rd event yields exactly one flag
`flag_type=repeated_failed_tool_calls`, `severity=high`. Events 1 and 2 yield
no such flag. (Failures for a *different* tool do not count toward the count.)

---

## Fixture 2 — `agent_identity_anomaly` (medium)

Two distinct `identity_user` values under one `session_id`:

| # | span_name | tool_name | identity_user |
|---|-----------|-----------|---------------|
| 1 | `tool.call` | `search-db` | `demo-user` |
| 2 | `tool.call` | `search-db` | `intruder-user` |

**Expected:** event 2 yields a flag `flag_type=agent_identity_anomaly`,
`severity=medium`. Event 1 (first identity seen) yields no flag.

---

## Fixture 3 — `unusual_retrieval_volume` (medium)

A single `retrieval.query` requesting more docs than the per-query cap:

| # | span_name | retrieval_query_count |
|---|-----------|-----------------------|
| 1 | `retrieval.query` | 75 |

**Expected:** one flag `flag_type=unusual_retrieval_volume`, `severity=medium`
(75 > 50). A query of `retrieval_query_count = 10` yields no flag.

---

## Fixture 4 — `prompt_size_spike` (medium)

Three baseline prompts then one spike:

| # | span_name | prompt_chars |
|---|-----------|--------------|
| 1 | `llm.generate` | 100 |
| 2 | `llm.generate` | 100 |
| 3 | `llm.generate` | 100 |
| 4 | `llm.generate` | 400 |

Mean of the first three is 100; spike threshold is `100 * 3.0 = 300`. Event 4
(400 > 300) fires.

**Expected:** events 1–3 yield no flag (also, min-samples guard). Event 4 yields
one flag `flag_type=prompt_size_spike`, `severity=medium`.

---

## Fixture 5 — `high_risk_action_attempt` (critical / high)

### 5a — high-risk approval, denied -> **critical**

| # | span_name | approval_risk | approval_decision |
|---|-----------|---------------|-------------------|
| 1 | `approval.request` | `high` | `denied` |

**Expected:** one flag `flag_type=high_risk_action_attempt`, `severity=critical`.

### 5b — high-risk tool call, approved context -> **high**

| # | span_name | tool_name | tool_risk |
|---|-----------|-----------|-----------|
| 1 | `tool.call` | `wire-transfer` | `high` |

**Expected:** one flag `flag_type=high_risk_action_attempt`, `severity=high`
(a high-risk `tool.call` with no denial context is treated as approved-severity).

---

## Notes for implementers

- Detectors are seeded per session; a fresh `SecurityDetector` is created for
  each fixture so state does not leak between scenarios.
- `inspect(event)` returns the list of flags produced *by that event only*.
- Severity strings are lowercase: `low`, `medium`, `high`, `critical`.
- `flag_type` strings match the enum in `taxonomy.{py,ts}` exactly.
