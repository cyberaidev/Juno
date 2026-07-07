/**
 * Shared detector types (TypeScript). Equivalent to
 * agents/python/juno_agent/detector/models.py.
 */

import { FlagTypeValue, SeverityValue } from '../taxonomy';

/**
 * Normalized detector event derived from the taxonomy span attributes.
 * Each simulated step produces one of these and feeds it to the detector.
 */
export interface DetectorEvent {
  /** One of the SpanName.* values, e.g. 'tool.call'. */
  spanName: string;
  agentId: string;
  sessionId: string;
  identityUser: string;

  // tool.call / tool.retry
  toolName?: string;
  toolOutcome?: string;
  toolRisk?: string;
  toolAttempt?: number;

  // retrieval.query
  retrievalQueryCount?: number;

  // llm.generate
  promptChars?: number;

  // approval.request
  approvalRisk?: string;
  approvalDecision?: string;
  approvalAction?: string;

  // generic action label (used by identity attribution)
  action?: string;
}

/** Structured security flag emitted by the detector. */
export interface SecurityFlag {
  flagType: FlagTypeValue;
  severity: SeverityValue;
  detail: string;
  agentId: string;
  sessionId: string;
  identityUser: string;
  /** Epoch milliseconds. */
  timestamp: number;
}
