/**
 * Juno TypeScript agent configuration.
 *
 * All values are read from environment variables that are documented in the
 * repo-root `.env.example` (the single source of truth). Agents READ only
 * OTEL_EXPORTER_OTLP_ENDPOINT + JUNO_* — the collector owns the Langfuse auth.
 */

import { randomUUID } from 'node:crypto';

/** Detector thresholds (JUNO_DET_*). Mirror agents/python config exactly. */
export interface DetectorConfig {
  maxToolFailures: number;
  maxRetrievalDocs: number;
  maxSessionRetrieval: number;
  promptSpikeFactor: number;
  minPromptSamples: number;
}

export interface JunoConfig {
  // OTLP export
  otlpEndpoint: string;
  otlpProtocol: string;

  // Resource / identity
  serviceNamespace: string;
  deploymentEnvironment: string;
  serviceVersion: string;
  agentId: string;
  sessionId: string;
  identityUser: string;
  identityTenant: string;
  identityRole: string;

  // Workload
  workloadSeed: number;
  injectAnomalies: boolean;

  // Detector
  detector: DetectorConfig;
}

function envStr(key: string, fallback: string): string {
  const v = process.env[key];
  return v === undefined || v === '' ? fallback : v;
}

function envInt(key: string, fallback: number): number {
  const v = process.env[key];
  if (v === undefined || v === '') return fallback;
  const parsed = parseInt(v, 10);
  return Number.isNaN(parsed) ? fallback : parsed;
}

function envFloat(key: string, fallback: number): number {
  const v = process.env[key];
  if (v === undefined || v === '') return fallback;
  const parsed = parseFloat(v);
  return Number.isNaN(parsed) ? fallback : parsed;
}

function envBool(key: string, fallback: boolean): boolean {
  const v = process.env[key];
  if (v === undefined || v === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(v.toLowerCase());
}

export function loadConfig(): JunoConfig {
  const rawSession = envStr('JUNO_SESSION_ID', '');
  const sessionId = rawSession !== '' ? rawSession : randomUUID();

  return {
    otlpEndpoint: envStr('OTEL_EXPORTER_OTLP_ENDPOINT', 'http://localhost:4317'),
    otlpProtocol: envStr('OTEL_EXPORTER_OTLP_PROTOCOL', 'grpc'),

    serviceNamespace: envStr('JUNO_SERVICE_NAMESPACE', 'juno'),
    deploymentEnvironment: envStr('JUNO_DEPLOYMENT_ENVIRONMENT', 'demo'),
    serviceVersion: '0.1.0',
    agentId: envStr('JUNO_AGENT_ID_TS', 'agent-ts-01'),
    sessionId,
    identityUser: envStr('JUNO_IDENTITY_USER', 'demo-user'),
    identityTenant: envStr('JUNO_IDENTITY_TENANT', 'demo-tenant'),
    identityRole: envStr('JUNO_IDENTITY_ROLE', 'analyst'),

    workloadSeed: envInt('JUNO_WORKLOAD_SEED', 42),
    injectAnomalies: envBool('JUNO_INJECT_ANOMALIES', true),

    detector: {
      maxToolFailures: envInt('JUNO_DET_MAX_TOOL_FAILURES', 3),
      maxRetrievalDocs: envInt('JUNO_DET_MAX_RETRIEVAL_DOCS', 50),
      maxSessionRetrieval: envInt('JUNO_DET_MAX_SESSION_RETRIEVAL', 200),
      promptSpikeFactor: envFloat('JUNO_DET_PROMPT_SPIKE_FACTOR', 3.0),
      minPromptSamples: envInt('JUNO_DET_MIN_PROMPT_SAMPLES', 3),
    },
  };
}
