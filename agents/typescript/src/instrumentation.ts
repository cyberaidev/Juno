/**
 * Juno metric instruments (TypeScript).
 *
 * Central factory that creates every instrument in the metric taxonomy from a
 * single Meter, so instrument names are declared exactly once and reused.
 */

import { Counter, Histogram, Meter } from '@opentelemetry/api';
import { Metric } from './taxonomy';

export interface JunoMetrics {
  agentRuns: Counter;
  agentSteps: Counter;
  llmTokens: Counter;
  toolCalls: Counter;
  toolRetries: Counter;
  toolFailures: Counter;
  approvals: Counter;
  retrievalDocs: Counter;
  stepLatency: Histogram;
  llmLatency: Histogram;
  promptSize: Histogram;
  securityFlags: Counter;
}

export function createMetrics(meter: Meter): JunoMetrics {
  return {
    agentRuns: meter.createCounter(Metric.AGENT_RUNS_TOTAL, {
      description: 'Total agent runs (root invocations).',
    }),
    agentSteps: meter.createCounter(Metric.AGENT_STEPS_TOTAL, {
      description: 'Total agent reasoning/planning steps.',
    }),
    llmTokens: meter.createCounter(Metric.LLM_TOKENS_TOTAL, {
      description: 'Total LLM tokens by token_type.',
    }),
    toolCalls: meter.createCounter(Metric.TOOL_CALLS_TOTAL, {
      description: 'Total tool calls by tool_name/tool_outcome.',
    }),
    toolRetries: meter.createCounter(Metric.TOOL_RETRIES_TOTAL, {
      description: 'Total tool retry attempts.',
    }),
    toolFailures: meter.createCounter(Metric.TOOL_FAILURES_TOTAL, {
      description: 'Total tool call failures.',
    }),
    approvals: meter.createCounter(Metric.APPROVALS_TOTAL, {
      description: 'Total approval requests by decision.',
    }),
    retrievalDocs: meter.createCounter(Metric.RETRIEVAL_DOCS_TOTAL, {
      description: 'Total retrieved documents.',
    }),
    stepLatency: meter.createHistogram(Metric.STEP_LATENCY_SECONDS, {
      description: 'Duration of each instrumented span in seconds.',
      unit: 's',
    }),
    llmLatency: meter.createHistogram(Metric.LLM_LATENCY_SECONDS, {
      description: 'Duration of llm.generate spans in seconds.',
      unit: 's',
    }),
    promptSize: meter.createHistogram(Metric.PROMPT_SIZE_CHARS, {
      description: 'Prompt size in characters.',
      // Unit MUST match the Python agent (unit='1') so both export the identical
      // Prometheus series juno_prompt_size_chars_* via the collector. Do not use 'By'.
      unit: '1',
    }),
    securityFlags: meter.createCounter(Metric.SECURITY_FLAGS_TOTAL, {
      description: 'Total security flags by flag_type/severity.',
    }),
  };
}
