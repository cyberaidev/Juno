/**
 * Juno canonical span + metric taxonomy (TypeScript).
 *
 * This is the SINGLE source of taxonomy strings for the TS agent. Every span
 * name, attribute key, and metric instrument name lives here and is imported
 * everywhere else — no string literals scattered across the codebase.
 *
 * These strings are line-for-line identical to agents/python/juno_agent/taxonomy.py.
 */

import { SpanKind } from '@opentelemetry/api';

/* ------------------------------------------------------------------ */
/* Span names (dot.case, verb.noun)                                    */
/* ------------------------------------------------------------------ */
export const SpanName = {
  AGENT_RUN: 'agent.run',
  AGENT_STEP: 'agent.step',
  LLM_GENERATE: 'llm.generate',
  TOOL_CALL: 'tool.call',
  TOOL_RETRY: 'tool.retry',
  AGENT_HANDOFF: 'agent.handoff',
  RETRIEVAL_QUERY: 'retrieval.query',
  APPROVAL_REQUEST: 'approval.request',
  SECURITY_DETECTION: 'security.detection',
} as const;

/** SpanKind mapping for each span name. */
export const SPAN_KINDS: Record<string, SpanKind> = {
  [SpanName.AGENT_RUN]: SpanKind.INTERNAL,
  [SpanName.AGENT_STEP]: SpanKind.INTERNAL,
  [SpanName.LLM_GENERATE]: SpanKind.CLIENT,
  [SpanName.TOOL_CALL]: SpanKind.CLIENT,
  [SpanName.TOOL_RETRY]: SpanKind.CLIENT,
  [SpanName.AGENT_HANDOFF]: SpanKind.INTERNAL,
  [SpanName.RETRIEVAL_QUERY]: SpanKind.CLIENT,
  [SpanName.APPROVAL_REQUEST]: SpanKind.INTERNAL,
  [SpanName.SECURITY_DETECTION]: SpanKind.INTERNAL,
};

/* ------------------------------------------------------------------ */
/* Span attribute keys (namespaced juno.*)                             */
/* ------------------------------------------------------------------ */
export const Attr = {
  // Correlation (on ALL spans where sane)
  SESSION_ID: 'juno.session.id',
  AGENT_ID: 'juno.agent.id',
  IDENTITY_USER: 'juno.identity.user',
  IDENTITY_TENANT: 'juno.identity.tenant',
  IDENTITY_ROLE: 'juno.identity.role',

  // llm.generate
  LLM_MODEL: 'juno.llm.model',
  LLM_PROMPT_TOKENS: 'juno.llm.prompt.tokens',
  LLM_COMPLETION_TOKENS: 'juno.llm.completion.tokens',
  LLM_TOTAL_TOKENS: 'juno.llm.total.tokens',
  LLM_PROMPT_CHARS: 'juno.llm.prompt.chars',

  // tool.call / tool.retry
  TOOL_NAME: 'juno.tool.name',
  TOOL_OUTCOME: 'juno.tool.outcome',
  TOOL_ATTEMPT: 'juno.tool.attempt',
  TOOL_RETRY: 'juno.tool.retry',
  TOOL_ERROR_TYPE: 'juno.tool.error.type',
  TOOL_RISK: 'juno.tool.risk',

  // retrieval.query
  RETRIEVAL_QUERY_COUNT: 'juno.retrieval.query.count',
  RETRIEVAL_RESULT_COUNT: 'juno.retrieval.result.count',
  RETRIEVAL_SOURCE: 'juno.retrieval.source',

  // agent.handoff
  HANDOFF_FROM_AGENT_ID: 'juno.handoff.from.agent.id',
  HANDOFF_TO_AGENT_ID: 'juno.handoff.to.agent.id',
  HANDOFF_REASON: 'juno.handoff.reason',

  // approval.request
  APPROVAL_ACTION: 'juno.approval.action',
  APPROVAL_RISK: 'juno.approval.risk',
  APPROVAL_DECISION: 'juno.approval.decision',

  // security.detection
  SECURITY_FLAG_TYPE: 'juno.security.flag.type',
  SECURITY_SEVERITY: 'juno.security.severity',
  SECURITY_DETAIL: 'juno.security.detail',
  SECURITY_SUBJECT_AGENT_ID: 'juno.security.subject.agent.id',
  SECURITY_SUBJECT_SESSION_ID: 'juno.security.subject.session.id',
} as const;

/* ------------------------------------------------------------------ */
/* Resource attribute keys                                             */
/* ------------------------------------------------------------------ */
export const ResourceAttr = {
  SERVICE_NAME: 'service.name',
  SERVICE_NAMESPACE: 'service.namespace',
  SERVICE_VERSION: 'service.version',
  DEPLOYMENT_ENVIRONMENT: 'deployment.environment',
  JUNO_AGENT_ID: 'juno.agent.id',
} as const;

export const SERVICE_NAME_TS = 'juno-agent-typescript';

/* ------------------------------------------------------------------ */
/* Metric instrument names                                             */
/* ------------------------------------------------------------------ */
export const Metric = {
  AGENT_RUNS_TOTAL: 'juno_agent_runs_total',
  AGENT_STEPS_TOTAL: 'juno_agent_steps_total',
  LLM_TOKENS_TOTAL: 'juno_llm_tokens_total',
  TOOL_CALLS_TOTAL: 'juno_tool_calls_total',
  TOOL_RETRIES_TOTAL: 'juno_tool_retries_total',
  TOOL_FAILURES_TOTAL: 'juno_tool_failures_total',
  APPROVALS_TOTAL: 'juno_approvals_total',
  RETRIEVAL_DOCS_TOTAL: 'juno_retrieval_docs_total',
  STEP_LATENCY_SECONDS: 'juno_step_latency_seconds',
  LLM_LATENCY_SECONDS: 'juno_llm_latency_seconds',
  PROMPT_SIZE_CHARS: 'juno_prompt_size_chars',
  SECURITY_FLAGS_TOTAL: 'juno_security_flags_total',
} as const;

/**
 * Metric attribute (label) keys — bounded cardinality ONLY.
 * session_id / user MUST NOT appear on metrics (they live on spans only).
 */
export const MetricAttr = {
  AGENT_ID: 'agent_id',
  IDENTITY_ROLE: 'identity_role',
  TOOL_NAME: 'tool_name',
  TOOL_OUTCOME: 'tool_outcome',
  TOKEN_TYPE: 'token_type',
  DECISION: 'decision',
  SPAN_NAME: 'span_name',
  FLAG_TYPE: 'flag_type',
  SEVERITY: 'severity',
} as const;

/* ------------------------------------------------------------------ */
/* Enumerations                                                        */
/* ------------------------------------------------------------------ */
export const ToolOutcome = {
  SUCCESS: 'success',
  FAILURE: 'failure',
} as const;

export const Risk = {
  LOW: 'low',
  MEDIUM: 'medium',
  HIGH: 'high',
} as const;

export const ApprovalDecision = {
  APPROVED: 'approved',
  DENIED: 'denied',
  PENDING: 'pending',
} as const;

export const Severity = {
  LOW: 'low',
  MEDIUM: 'medium',
  HIGH: 'high',
  CRITICAL: 'critical',
} as const;

export const TokenType = {
  PROMPT: 'prompt',
  COMPLETION: 'completion',
} as const;

/** The five security flag types (shared enum; used as flag_type values). */
export const FlagType = {
  REPEATED_FAILED_TOOL_CALLS: 'repeated_failed_tool_calls',
  AGENT_IDENTITY_ANOMALY: 'agent_identity_anomaly',
  UNUSUAL_RETRIEVAL_VOLUME: 'unusual_retrieval_volume',
  PROMPT_SIZE_SPIKE: 'prompt_size_spike',
  HIGH_RISK_ACTION_ATTEMPT: 'high_risk_action_attempt',
} as const;

export type FlagTypeValue = (typeof FlagType)[keyof typeof FlagType];
export type SeverityValue = (typeof Severity)[keyof typeof Severity];
