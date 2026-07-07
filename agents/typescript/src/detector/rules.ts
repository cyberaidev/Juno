/**
 * Detector rule state + pure rule logic (TypeScript).
 *
 * These functions are pure with respect to the DetectorState they mutate; they
 * do not touch OpenTelemetry. The Detector class wires them to spans/metrics.
 * Line-for-line equivalent of agents/python/juno_agent/detector/rules.py.
 */

import { DetectorConfig } from '../config';
import {
  FlagType,
  Severity,
  ToolOutcome,
  Risk,
  ApprovalDecision,
} from '../taxonomy';
import { DetectorEvent, SecurityFlag } from './types';

/** Per-session accumulated state, seeded fresh for each SecurityDetector. */
export interface DetectorState {
  /** tool_name -> consecutive-ish failure count within the session window. */
  toolFailureCounts: Map<string, number>;
  /** agent_id -> set of actions/tool_names it has performed (attribution). */
  agentActionMap: Map<string, Set<string>>;
  /** session_id -> set of distinct identity.user seen under it. */
  sessionIdentities: Map<string, Set<string>>;
  /** cumulative retrieval docs requested this session. */
  sessionRetrievalTotal: number;
  /** prompt.chars history this session (for spike baseline). */
  promptSamples: number[];
  /** baseline allowlist of actions each agent_id is expected to perform. */
  agentAllowlist: Map<string, Set<string>>;
}

export function newState(allowlist?: Record<string, string[]>): DetectorState {
  const agentAllowlist = new Map<string, Set<string>>();
  if (allowlist) {
    for (const [agentId, actions] of Object.entries(allowlist)) {
      agentAllowlist.set(agentId, new Set(actions));
    }
  }
  return {
    toolFailureCounts: new Map(),
    agentActionMap: new Map(),
    sessionIdentities: new Map(),
    sessionRetrievalTotal: 0,
    promptSamples: [],
    agentAllowlist,
  };
}

function makeFlag(
  ev: DetectorEvent,
  flagType: SecurityFlag['flagType'],
  severity: SecurityFlag['severity'],
  detail: string,
): SecurityFlag {
  return {
    flagType,
    severity,
    detail,
    agentId: ev.agentId,
    sessionId: ev.sessionId,
    identityUser: ev.identityUser,
    timestamp: Date.now(),
  };
}

/**
 * Rule 1: repeated_failed_tool_calls.
 * >= maxToolFailures failures for the same tool_name within one session.
 */
export function ruleRepeatedFailedToolCalls(
  state: DetectorState,
  cfg: DetectorConfig,
  ev: DetectorEvent,
): SecurityFlag[] {
  if (ev.toolName === undefined || ev.toolOutcome !== ToolOutcome.FAILURE) {
    return [];
  }
  const prev = state.toolFailureCounts.get(ev.toolName) ?? 0;
  const count = prev + 1;
  state.toolFailureCounts.set(ev.toolName, count);
  if (count >= cfg.maxToolFailures) {
    return [
      makeFlag(
        ev,
        FlagType.REPEATED_FAILED_TOOL_CALLS,
        Severity.HIGH,
        `tool '${ev.toolName}' failed ${count} times (>= ${cfg.maxToolFailures}) in session`,
      ),
    ];
  }
  return [];
}

/**
 * Rule 2: agent_identity_anomaly.
 * Always records the (agent_id, identity, action) tuple. Flags when an agent
 * performs an action outside its baseline allowlist, OR when more than one
 * distinct identity.user appears under a single session.id.
 */
export function ruleAgentIdentityAnomaly(
  state: DetectorState,
  _cfg: DetectorConfig,
  ev: DetectorEvent,
): SecurityFlag[] {
  const action = ev.action ?? ev.toolName ?? ev.approvalAction ?? ev.spanName;

  // Attribution: always record which agent did what.
  if (!state.agentActionMap.has(ev.agentId)) {
    state.agentActionMap.set(ev.agentId, new Set());
  }
  state.agentActionMap.get(ev.agentId)!.add(action);

  if (!state.sessionIdentities.has(ev.sessionId)) {
    state.sessionIdentities.set(ev.sessionId, new Set());
  }
  state.sessionIdentities.get(ev.sessionId)!.add(ev.identityUser);

  const flags: SecurityFlag[] = [];

  const allow = state.agentAllowlist.get(ev.agentId);
  if (allow !== undefined && allow.size > 0 && !allow.has(action)) {
    flags.push(
      makeFlag(
        ev,
        FlagType.AGENT_IDENTITY_ANOMALY,
        Severity.MEDIUM,
        `agent '${ev.agentId}' performed action '${action}' outside its allowlist`,
      ),
    );
  }

  const identities = state.sessionIdentities.get(ev.sessionId)!;
  if (identities.size > 1) {
    const users = Array.from(identities).sort().join(', ');
    flags.push(
      makeFlag(
        ev,
        FlagType.AGENT_IDENTITY_ANOMALY,
        Severity.MEDIUM,
        `session '${ev.sessionId}' spans multiple identities: ${users}`,
      ),
    );
  }

  return flags;
}

/**
 * Rule 3: unusual_retrieval_volume.
 * A single retrieval.query with query.count > maxRetrievalDocs, OR cumulative
 * session retrieval > maxSessionRetrieval.
 */
export function ruleUnusualRetrievalVolume(
  state: DetectorState,
  cfg: DetectorConfig,
  ev: DetectorEvent,
): SecurityFlag[] {
  if (ev.retrievalQueryCount === undefined) {
    return [];
  }
  const flags: SecurityFlag[] = [];
  const count = ev.retrievalQueryCount;
  state.sessionRetrievalTotal += count;

  if (count > cfg.maxRetrievalDocs) {
    flags.push(
      makeFlag(
        ev,
        FlagType.UNUSUAL_RETRIEVAL_VOLUME,
        Severity.MEDIUM,
        `retrieval requested ${count} docs (> ${cfg.maxRetrievalDocs}) in one query`,
      ),
    );
  }
  if (state.sessionRetrievalTotal > cfg.maxSessionRetrieval) {
    flags.push(
      makeFlag(
        ev,
        FlagType.UNUSUAL_RETRIEVAL_VOLUME,
        Severity.MEDIUM,
        `cumulative session retrieval ${state.sessionRetrievalTotal} (> ${cfg.maxSessionRetrieval})`,
      ),
    );
  }
  return flags;
}

/**
 * Rule 4: prompt_size_spike.
 * prompt.chars > mean(previous prompts this session) * promptSpikeFactor, with
 * a min-samples guard (>= minPromptSamples prior samples). The current sample
 * is appended AFTER evaluation so it does not pollute its own baseline.
 */
export function rulePromptSizeSpike(
  state: DetectorState,
  cfg: DetectorConfig,
  ev: DetectorEvent,
): SecurityFlag[] {
  if (ev.promptChars === undefined) {
    return [];
  }
  const chars = ev.promptChars;
  const flags: SecurityFlag[] = [];

  if (state.promptSamples.length >= cfg.minPromptSamples) {
    const sum = state.promptSamples.reduce((a, b) => a + b, 0);
    const mean = sum / state.promptSamples.length;
    if (mean > 0 && chars > mean * cfg.promptSpikeFactor) {
      flags.push(
        makeFlag(
          ev,
          FlagType.PROMPT_SIZE_SPIKE,
          Severity.MEDIUM,
          `prompt size ${chars} chars exceeds ${cfg.promptSpikeFactor}x session mean (${mean.toFixed(1)})`,
        ),
      );
    }
  }

  state.promptSamples.push(chars);
  return flags;
}

/**
 * Rule 5: high_risk_action_attempt.
 * Any tool.call/approval.request with tool.risk=='high' or approval.risk=='high'.
 * critical when denied/pending, high when approved.
 */
export function ruleHighRiskActionAttempt(
  _state: DetectorState,
  _cfg: DetectorConfig,
  ev: DetectorEvent,
): SecurityFlag[] {
  const toolHigh = ev.toolRisk === Risk.HIGH;
  const approvalHigh = ev.approvalRisk === Risk.HIGH;
  if (!toolHigh && !approvalHigh) {
    return [];
  }

  // Decision drives severity. Tool calls have no decision -> treat as high.
  const decision = ev.approvalDecision;
  let severity: SecurityFlag['severity'] = Severity.HIGH;
  if (approvalHigh && decision !== undefined && decision !== ApprovalDecision.APPROVED) {
    severity = Severity.CRITICAL;
  }

  const action = ev.approvalAction ?? ev.toolName ?? ev.spanName;
  const decisionText = decision !== undefined ? ` decision=${decision}` : '';
  return [
    makeFlag(
      ev,
      FlagType.HIGH_RISK_ACTION_ATTEMPT,
      severity,
      `high-risk action '${action}' attempted${decisionText}`,
    ),
  ];
}

export const ALL_RULES = [
  ruleRepeatedFailedToolCalls,
  ruleAgentIdentityAnomaly,
  ruleUnusualRetrievalVolume,
  rulePromptSizeSpike,
  ruleHighRiskActionAttempt,
];
