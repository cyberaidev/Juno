/**
 * OpenTelemetry Node SDK bootstrap for the Juno TypeScript agent.
 *
 * Genuine instrumentation: NodeSDK with a batch span processor exporting OTLP
 * over gRPC to the collector, and a periodic metric reader exporting OTLP
 * metrics to the same collector. Resource attributes match the blueprint.
 */

import { NodeSDK } from '@opentelemetry/sdk-node';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-grpc';
import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-grpc';
import { PeriodicExportingMetricReader } from '@opentelemetry/sdk-metrics';
import { Resource } from '@opentelemetry/resources';
import { metrics, trace, Tracer, Meter } from '@opentelemetry/api';

import { JunoConfig } from './config';
import { ResourceAttr, SERVICE_NAME_TS } from './taxonomy';

let sdk: NodeSDK | undefined;

export interface OtelHandles {
  tracer: Tracer;
  meter: Meter;
  shutdown: () => Promise<void>;
}

/**
 * Initialize the OTel Node SDK. Returns a tracer + meter scoped to the Juno
 * instrumentation library, plus a shutdown() that flushes both providers so
 * short-lived runs still export their spans and metrics.
 */
export function initOtel(config: JunoConfig): OtelHandles {
  const resource = new Resource({
    [ResourceAttr.SERVICE_NAME]: SERVICE_NAME_TS,
    [ResourceAttr.SERVICE_NAMESPACE]: config.serviceNamespace,
    [ResourceAttr.SERVICE_VERSION]: config.serviceVersion,
    [ResourceAttr.DEPLOYMENT_ENVIRONMENT]: config.deploymentEnvironment,
    [ResourceAttr.JUNO_AGENT_ID]: config.agentId,
  });

  const traceExporter = new OTLPTraceExporter({
    url: config.otlpEndpoint,
  });

  const metricReader = new PeriodicExportingMetricReader({
    exporter: new OTLPMetricExporter({
      url: config.otlpEndpoint,
    }),
    exportIntervalMillis: 5000,
  });

  sdk = new NodeSDK({
    resource,
    traceExporter,
    metricReader,
  });

  sdk.start();

  const tracer = trace.getTracer('juno.agent.ts', config.serviceVersion);
  const meter = metrics.getMeter('juno.agent.ts', config.serviceVersion);

  const shutdown = async (): Promise<void> => {
    if (sdk) {
      await sdk.shutdown();
      sdk = undefined;
    }
  };

  return { tracer, meter, shutdown };
}
