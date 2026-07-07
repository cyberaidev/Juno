/**
 * Detector rule tests (vitest).
 *
 * Exercises each of the five detection rules with deterministic fixtures that
 * match tests/shared-detector-fixtures.md so Python and TS stay in lockstep.
 * The detector runs logic-only (no OTel handles) so these are pure unit tests.
 */

import { describe, it, expect } from 'vitest';

import { SecurityDetector } from '../src/detector';
import { DetectorEvent, SecurityFlag } from '../src/detector/types';
import { DetectorConfig } from '../src/config';
import {
  SpanName,
  FlagType,
  Severity,
  ToolOutcome,
  Risk,
  ApprovalDecision,
} from '../src/taxonomy';

const DEFAULT_CFG: DetectorConfig = {
  maxToolFailures: 3,
  maxRetrievalDocs: 50,
  maxSessionRetrieval: 200,
  promptSpikeFactor: 3.0,
  minPromptSamples: 3,
};

function makeDetector(
  overrides: Partial<DetectorConfig> = {},
  allowlist?: Record<string, string[]>,
): SecurityDetector {
  return new SecurityDetector({
    config: { ...DEFAULT_CFG, ...overrides },
    sessionId: 'sess-test',
    agentId: 'agent-ts-01',
    identityUser: 'demo-user',
    identityTenant: 'demo-tenant',
    identityRole: 'analyst',
    allowlist,
    // No tracer/metrics -> pure logic.
  });
}

function toolFailure(toolName: string, attempt: number): DetectorEvent {
  return {
    spanName: SpanName.TOOL_CALL,
    agentId: 'agent-ts-01',
    sessionId: 'sess-test',
    identityUser: 'demo-user',
    toolName,
    toolOutcome: ToolOutcome.FAILURE,
    toolRisk: Risk.LOW,
    toolAttempt: attempt,
    action: toolName,
  };
}

function flagTypes(flags: SecurityFlag[]): string[] {
  return flags.map((f) => f.flagType);
}

describe('Rule 1: repeated_failed_tool_calls', () => {
  it('fires at the 3rd failure of the same tool with severity high', () => {
    const d = makeDetector();
    expect(flagTypes(d.inspect(toolFailure('flaky_api', 1)))).not.toContain(
      FlagType.REPEATED_FAILED_TOOL_CALLS,
    );
    expect(flagTypes(d.inspect(toolFailure('flaky_api', 2)))).not.toContain(
      FlagType.REPEATED_FAILED_TOOL_CALLS,
    );
    const third = d.inspect(toolFailure('flaky_api', 3));
    const flag = third.find((f) => f.flagType === FlagType.REPEATED_FAILED_TOOL_CALLS);
    expect(flag).toBeDefined();
    expect(flag!.severity).toBe(Severity.HIGH);
  });

  it('does not fire when failures are spread across different tools', () => {
    const d = makeDetector();
    const flags = [
      ...d.inspect(toolFailure('tool_a', 1)),
      ...d.inspect(toolFailure('tool_b', 1)),
      ...d.inspect(toolFailure('tool_c', 1)),
    ];
    expect(flagTypes(flags)).not.toContain(FlagType.REPEATED_FAILED_TOOL_CALLS);
  });
});

describe('Rule 2: agent_identity_anomaly', () => {
  it('flags when a second identity appears under one session (medium)', () => {
    const d = makeDetector();
    const first = d.inspect({
      spanName: SpanName.AGENT_STEP,
      agentId: 'agent-ts-01',
      sessionId: 'sess-test',
      identityUser: 'demo-user',
      action: SpanName.AGENT_STEP,
    });
    expect(flagTypes(first)).not.toContain(FlagType.AGENT_IDENTITY_ANOMALY);

    const second = d.inspect({
      spanName: SpanName.AGENT_STEP,
      agentId: 'agent-ts-01',
      sessionId: 'sess-test',
      identityUser: 'intruder-user',
      action: SpanName.AGENT_STEP,
    });
    const flag = second.find((f) => f.flagType === FlagType.AGENT_IDENTITY_ANOMALY);
    expect(flag).toBeDefined();
    expect(flag!.severity).toBe(Severity.MEDIUM);
  });

  it('flags an action outside the agent allowlist (medium)', () => {
    const d = makeDetector({}, { 'agent-ts-01': ['read_file'] });
    const flags = d.inspect({
      spanName: SpanName.TOOL_CALL,
      agentId: 'agent-ts-01',
      sessionId: 'sess-test',
      identityUser: 'demo-user',
      toolName: 'exec_shell',
      toolOutcome: ToolOutcome.SUCCESS,
      action: 'exec_shell',
    });
    const flag = flags.find((f) => f.flagType === FlagType.AGENT_IDENTITY_ANOMALY);
    expect(flag).toBeDefined();
    expect(flag!.severity).toBe(Severity.MEDIUM);
  });
});

describe('Rule 3: unusual_retrieval_volume', () => {
  it('flags a single query above maxRetrievalDocs (medium)', () => {
    const d = makeDetector();
    const flags = d.inspect({
      spanName: SpanName.RETRIEVAL_QUERY,
      agentId: 'agent-ts-01',
      sessionId: 'sess-test',
      identityUser: 'demo-user',
      retrievalQueryCount: 75,
      action: SpanName.RETRIEVAL_QUERY,
    });
    const flag = flags.find((f) => f.flagType === FlagType.UNUSUAL_RETRIEVAL_VOLUME);
    expect(flag).toBeDefined();
    expect(flag!.severity).toBe(Severity.MEDIUM);
  });

  it('flags when cumulative session retrieval exceeds maxSessionRetrieval', () => {
    const d = makeDetector();
    // 5 x 45 = 225 > 200, none individually above 50.
    let flags: SecurityFlag[] = [];
    for (let i = 0; i < 5; i += 1) {
      flags = d.inspect({
        spanName: SpanName.RETRIEVAL_QUERY,
        agentId: 'agent-ts-01',
        sessionId: 'sess-test',
        identityUser: 'demo-user',
        retrievalQueryCount: 45,
        action: SpanName.RETRIEVAL_QUERY,
      });
    }
    expect(flagTypes(flags)).toContain(FlagType.UNUSUAL_RETRIEVAL_VOLUME);
  });
});

describe('Rule 4: prompt_size_spike', () => {
  it('fires when a prompt exceeds spikeFactor x session mean, after min samples', () => {
    const d = makeDetector();
    const base = (chars: number): DetectorEvent => ({
      spanName: SpanName.LLM_GENERATE,
      agentId: 'agent-ts-01',
      sessionId: 'sess-test',
      identityUser: 'demo-user',
      promptChars: chars,
      action: SpanName.LLM_GENERATE,
    });
    // 3 samples of ~1000 -> mean 1000. No flag yet (guard + not a spike).
    expect(flagTypes(d.inspect(base(1000)))).not.toContain(FlagType.PROMPT_SIZE_SPIKE);
    expect(flagTypes(d.inspect(base(1000)))).not.toContain(FlagType.PROMPT_SIZE_SPIKE);
    expect(flagTypes(d.inspect(base(1000)))).not.toContain(FlagType.PROMPT_SIZE_SPIKE);
    // 4th sample 5000 > 3 * 1000.
    const flags = d.inspect(base(5000));
    const flag = flags.find((f) => f.flagType === FlagType.PROMPT_SIZE_SPIKE);
    expect(flag).toBeDefined();
    expect(flag!.severity).toBe(Severity.MEDIUM);
  });

  it('does not fire before min prompt samples are collected', () => {
    const d = makeDetector();
    const flags = d.inspect({
      spanName: SpanName.LLM_GENERATE,
      agentId: 'agent-ts-01',
      sessionId: 'sess-test',
      identityUser: 'demo-user',
      promptChars: 100000,
      action: SpanName.LLM_GENERATE,
    });
    expect(flagTypes(flags)).not.toContain(FlagType.PROMPT_SIZE_SPIKE);
  });
});

describe('Rule 5: high_risk_action_attempt', () => {
  it('is critical when a high-risk approval is denied', () => {
    const d = makeDetector();
    const flags = d.inspect({
      spanName: SpanName.APPROVAL_REQUEST,
      agentId: 'agent-ts-01',
      sessionId: 'sess-test',
      identityUser: 'demo-user',
      approvalRisk: Risk.HIGH,
      approvalDecision: ApprovalDecision.DENIED,
      approvalAction: 'delete_production_data',
      action: 'delete_production_data',
    });
    const flag = flags.find((f) => f.flagType === FlagType.HIGH_RISK_ACTION_ATTEMPT);
    expect(flag).toBeDefined();
    expect(flag!.severity).toBe(Severity.CRITICAL);
  });

  it('is high when a high-risk tool call is executed', () => {
    const d = makeDetector();
    const flags = d.inspect({
      spanName: SpanName.TOOL_CALL,
      agentId: 'agent-ts-01',
      sessionId: 'sess-test',
      identityUser: 'demo-user',
      toolName: 'exec_shell',
      toolOutcome: ToolOutcome.SUCCESS,
      toolRisk: Risk.HIGH,
      action: 'exec_shell',
    });
    const flag = flags.find((f) => f.flagType === FlagType.HIGH_RISK_ACTION_ATTEMPT);
    expect(flag).toBeDefined();
    expect(flag!.severity).toBe(Severity.HIGH);
  });

  it('does not fire for low-risk actions', () => {
    const d = makeDetector();
    const flags = d.inspect({
      spanName: SpanName.TOOL_CALL,
      agentId: 'agent-ts-01',
      sessionId: 'sess-test',
      identityUser: 'demo-user',
      toolName: 'search_web',
      toolOutcome: ToolOutcome.SUCCESS,
      toolRisk: Risk.LOW,
      action: 'search_web',
    });
    expect(flagTypes(flags)).not.toContain(FlagType.HIGH_RISK_ACTION_ATTEMPT);
  });
});
