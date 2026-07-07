/**
 * SecurityDetector (TypeScript) — stateful, seeded per session.
 *
 * inspect(event) runs all five rules, and on any flag it:
 *   (a) starts a security.detection span carrying the security.* attributes,
 *   (b) increments juno_security_flags_total{flag_type,severity}.
 * Returns the structured SecurityFlag list.
 *
 * The OTel wiring is optional so the pure detection logic is unit-testable
 * without a live SDK (mirrors the Python detector).
 */

import { Tracer, SpanKind, SpanStatusCode } from '@opentelemetry/api';

import { DetectorConfig } from '../config';
import { JunoMetrics } from '../instrumentation';
import {
  SpanName,
  Attr,
  MetricAttr,
} from '../taxonomy';
import { DetectorEvent, SecurityFlag } from './types';
import { DetectorState, newState, ALL_RULES } from './rules';

export interface DetectorDeps {
  config: DetectorConfig;
  sessionId: string;
  agentId: string;
  identityUser: string;
  identityTenant: string;
  identityRole: string;
  /** Baseline allowlist: agent_id -> allowed actions/tool names. */
  allowlist?: Record<string, string[]>;
  /** Optional OTel handles; when omitted the detector runs logic-only. */
  tracer?: Tracer;
  metrics?: JunoMetrics;
}

export class SecurityDetector {
  private readonly cfg: DetectorConfig;
  private readonly state: DetectorState;
  private readonly deps: DetectorDeps;

  constructor(deps: DetectorDeps) {
    this.deps = deps;
    this.cfg = deps.config;
    this.state = newState(deps.allowlist);
  }

  /** Run every rule against one event; emit spans/metrics per flag. */
  inspect(event: DetectorEvent): SecurityFlag[] {
    const flags: SecurityFlag[] = [];
    for (const rule of ALL_RULES) {
      const produced = rule(this.state, this.cfg, event);
      for (const flag of produced) {
        flags.push(flag);
        this.emit(flag);
      }
    }
    return flags;
  }

  private emit(flag: SecurityFlag): void {
    if (this.deps.metrics) {
      this.deps.metrics.securityFlags.add(1, {
        [MetricAttr.AGENT_ID]: flag.agentId,
        [MetricAttr.FLAG_TYPE]: flag.flagType,
        [MetricAttr.SEVERITY]: flag.severity,
      });
    }

    if (this.deps.tracer) {
      const span = this.deps.tracer.startSpan(SpanName.SECURITY_DETECTION, {
        kind: SpanKind.INTERNAL,
      });
      span.setAttributes({
        [Attr.SESSION_ID]: this.deps.sessionId,
        [Attr.AGENT_ID]: this.deps.agentId,
        [Attr.IDENTITY_USER]: this.deps.identityUser,
        [Attr.IDENTITY_TENANT]: this.deps.identityTenant,
        [Attr.IDENTITY_ROLE]: this.deps.identityRole,
        [Attr.SECURITY_FLAG_TYPE]: flag.flagType,
        [Attr.SECURITY_SEVERITY]: flag.severity,
        [Attr.SECURITY_DETAIL]: flag.detail,
        [Attr.SECURITY_SUBJECT_AGENT_ID]: flag.agentId,
        [Attr.SECURITY_SUBJECT_SESSION_ID]: flag.sessionId,
      });
      span.setStatus({ code: SpanStatusCode.OK });
      span.end();
    }
  }
}
