/**
 * Taxonomy invariants (vitest).
 *
 * Guards that the canonical strings and span-kind mappings stay consistent and
 * complete — the same invariants the Python test_taxonomy.py asserts.
 */

import { describe, it, expect } from 'vitest';
import { SpanKind } from '@opentelemetry/api';

import {
  SpanName,
  SPAN_KINDS,
  Metric,
  FlagType,
  Severity,
  ToolOutcome,
  Risk,
  ApprovalDecision,
} from '../src/taxonomy';

describe('span taxonomy', () => {
  it('has a SpanKind mapping for every span name', () => {
    for (const name of Object.values(SpanName)) {
      expect(SPAN_KINDS[name]).toBeDefined();
    }
  });

  it('pins the exact canonical span names', () => {
    expect(Object.values(SpanName).sort()).toEqual(
      [
        'agent.handoff',
        'agent.run',
        'agent.step',
        'approval.request',
        'llm.generate',
        'retrieval.query',
        'security.detection',
        'tool.call',
        'tool.retry',
      ].sort(),
    );
  });

  it('assigns CLIENT kind to external-ish spans and INTERNAL to reasoning spans', () => {
    expect(SPAN_KINDS[SpanName.LLM_GENERATE]).toBe(SpanKind.CLIENT);
    expect(SPAN_KINDS[SpanName.TOOL_CALL]).toBe(SpanKind.CLIENT);
    expect(SPAN_KINDS[SpanName.TOOL_RETRY]).toBe(SpanKind.CLIENT);
    expect(SPAN_KINDS[SpanName.RETRIEVAL_QUERY]).toBe(SpanKind.CLIENT);
    expect(SPAN_KINDS[SpanName.AGENT_RUN]).toBe(SpanKind.INTERNAL);
    expect(SPAN_KINDS[SpanName.AGENT_STEP]).toBe(SpanKind.INTERNAL);
    expect(SPAN_KINDS[SpanName.AGENT_HANDOFF]).toBe(SpanKind.INTERNAL);
    expect(SPAN_KINDS[SpanName.APPROVAL_REQUEST]).toBe(SpanKind.INTERNAL);
    expect(SPAN_KINDS[SpanName.SECURITY_DETECTION]).toBe(SpanKind.INTERNAL);
  });
});

describe('metric taxonomy', () => {
  it('pins the exact metric instrument names', () => {
    expect(Object.values(Metric).sort()).toEqual(
      [
        'juno_agent_runs_total',
        'juno_agent_steps_total',
        'juno_llm_tokens_total',
        'juno_tool_calls_total',
        'juno_tool_retries_total',
        'juno_tool_failures_total',
        'juno_approvals_total',
        'juno_retrieval_docs_total',
        'juno_step_latency_seconds',
        'juno_llm_latency_seconds',
        'juno_prompt_size_chars',
        'juno_security_flags_total',
      ].sort(),
    );
  });
});

describe('enum taxonomy', () => {
  it('pins the five security flag types', () => {
    expect(Object.values(FlagType).sort()).toEqual(
      [
        'agent_identity_anomaly',
        'high_risk_action_attempt',
        'prompt_size_spike',
        'repeated_failed_tool_calls',
        'unusual_retrieval_volume',
      ].sort(),
    );
  });

  it('pins severity, outcome, risk, and decision enums', () => {
    expect(Object.values(Severity).sort()).toEqual(['critical', 'high', 'low', 'medium']);
    expect(Object.values(ToolOutcome).sort()).toEqual(['failure', 'success']);
    expect(Object.values(Risk).sort()).toEqual(['high', 'low', 'medium']);
    expect(Object.values(ApprovalDecision).sort()).toEqual([
      'approved',
      'denied',
      'pending',
    ]);
  });
});
