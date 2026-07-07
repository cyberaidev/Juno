#!/usr/bin/env node
/**
 * Juno TypeScript sample agent entrypoint.
 *
 * On startup: resolves config, prints the session_id + collector endpoint,
 * boots OTel, runs the seeded simulated workload (feeding the detector), then
 * flushes and shuts down the providers so short-lived runs still export.
 */

import { loadConfig } from './config';
import { initOtel } from './otelSetup';
import { createMetrics } from './instrumentation';
import { SecurityDetector } from './detector';
import { SimulatedWorkload } from './simulatedWorkload';

async function main(): Promise<void> {
  const config = loadConfig();

  // Startup banner (required by blueprint).
  console.log('[juno-agent-typescript] starting');
  console.log(`  session_id        = ${config.sessionId}`);
  console.log(`  agent_id          = ${config.agentId}`);
  console.log(`  identity.user     = ${config.identityUser}`);
  console.log(`  otlp endpoint     = ${config.otlpEndpoint}`);
  console.log(`  inject_anomalies  = ${config.injectAnomalies}`);
  console.log(`  workload_seed     = ${config.workloadSeed}`);

  const { tracer, meter, shutdown } = initOtel(config);
  const metrics = createMetrics(meter);

  const detector = new SecurityDetector({
    config: config.detector,
    sessionId: config.sessionId,
    agentId: config.agentId,
    identityUser: config.identityUser,
    identityTenant: config.identityTenant,
    identityRole: config.identityRole,
    // Baseline allowlist: keeps identity-attribution rule meaningful.
    allowlist: {
      [config.agentId]: [
        'retrieval.query',
        'llm.generate',
        'agent.step',
        'agent.handoff',
        'search_web',
        'read_file',
        'summarize_docs',
        'flaky_api',
      ],
    },
    tracer,
    metrics,
  });

  const workload = new SimulatedWorkload(config, tracer, metrics, detector);
  const result = workload.run();

  console.log('[juno-agent-typescript] workload complete');
  console.log(`  steps      = ${result.steps}`);
  console.log(`  tool_calls = ${result.toolCalls}`);
  console.log(`  retries    = ${result.retries}`);
  console.log(`  flags      = ${result.flags.length}`);
  for (const f of result.flags) {
    console.log(`    [${f.severity}] ${f.flagType}: ${f.detail}`);
  }

  // Flush + shutdown so the short-lived run exports everything.
  await shutdown();
  console.log('[juno-agent-typescript] providers flushed; exiting');
}

main().catch((err) => {
  console.error('[juno-agent-typescript] fatal error:', err);
  process.exitCode = 1;
});
