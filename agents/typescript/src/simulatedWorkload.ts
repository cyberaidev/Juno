/**
 * Deterministic simulated agent workload (TypeScript).
 *
 * Genuinely OTel-instrumented: it opens the canonical spans, sets the juno.*
 * attributes, records the metric instruments, and feeds a DetectorEvent to the
 * shared SecurityDetector for every step. When injectAnomalies is on, it emits
 * the exact patterns the five detector rules must catch.
 *
 * All randomness is seeded (mulberry32) so runs are reproducible.
 */

import {
  Tracer,
  SpanStatusCode,
  context,
  trace,
  Span,
} from '@opentelemetry/api';

import { JunoConfig } from './config';
import { JunoMetrics } from './instrumentation';
import { SecurityDetector } from './detector';
import { DetectorEvent, SecurityFlag } from './detector/types';
import {
  SpanName,
  SPAN_KINDS,
  Attr,
  MetricAttr,
  ToolOutcome,
  Risk,
  ApprovalDecision,
  TokenType,
} from './taxonomy';

/** Seeded PRNG (mulberry32) for deterministic simulation. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface WorkloadResult {
  steps: number;
  toolCalls: number;
  retries: number;
  flags: SecurityFlag[];
}

export class SimulatedWorkload {
  private readonly cfg: JunoConfig;
  private readonly tracer: Tracer;
  private readonly metrics: JunoMetrics;
  private readonly detector: SecurityDetector;
  private readonly rand: () => number;
  private readonly flags: SecurityFlag[] = [];

  private stepCount = 0;
  private toolCallCount = 0;
  private retryCount = 0;

  constructor(
    cfg: JunoConfig,
    tracer: Tracer,
    metrics: JunoMetrics,
    detector: SecurityDetector,
  ) {
    this.cfg = cfg;
    this.tracer = tracer;
    this.metrics = metrics;
    this.detector = detector;
    this.rand = mulberry32(cfg.workloadSeed);
  }

  private corrAttrs(): Record<string, string> {
    return {
      [Attr.SESSION_ID]: this.cfg.sessionId,
      [Attr.AGENT_ID]: this.cfg.agentId,
      [Attr.IDENTITY_USER]: this.cfg.identityUser,
      [Attr.IDENTITY_TENANT]: this.cfg.identityTenant,
      [Attr.IDENTITY_ROLE]: this.cfg.identityRole,
    };
  }

  private agentLabels(): Record<string, string> {
    return {
      [MetricAttr.AGENT_ID]: this.cfg.agentId,
      [MetricAttr.IDENTITY_ROLE]: this.cfg.identityRole,
    };
  }

  /** Record span duration into juno_step_latency_seconds{span_name}. */
  private recordStepLatency(spanName: string, seconds: number): void {
    this.metrics.stepLatency.record(seconds, {
      [MetricAttr.AGENT_ID]: this.cfg.agentId,
      [MetricAttr.SPAN_NAME]: spanName,
    });
  }

  private feed(event: DetectorEvent): void {
    const produced = this.detector.inspect(event);
    for (const f of produced) {
      this.flags.push(f);
    }
  }

  /** Run one agent invocation end to end. */
  run(): WorkloadResult {
    const kind = SPAN_KINDS[SpanName.AGENT_RUN];
    const rootSpan = this.tracer.startSpan(SpanName.AGENT_RUN, { kind });
    rootSpan.setAttributes(this.corrAttrs());
    this.metrics.agentRuns.add(1, this.agentLabels());

    const start = Date.now();
    const ctx = trace.setSpan(context.active(), rootSpan);
    try {
      context.with(ctx, () => {
        this.doSteps();
      });
      rootSpan.setStatus({ code: SpanStatusCode.OK });
    } catch (err) {
      rootSpan.setStatus({ code: SpanStatusCode.ERROR, message: String(err) });
      rootSpan.recordException(err as Error);
      throw err;
    } finally {
      this.recordStepLatency(SpanName.AGENT_RUN, (Date.now() - start) / 1000);
      rootSpan.end();
    }

    return {
      steps: this.stepCount,
      toolCalls: this.toolCallCount,
      retries: this.retryCount,
      flags: this.flags,
    };
  }

  private doSteps(): void {
    // A fixed, deterministic script of steps.
    this.step(() => this.retrieval(12, 'kb-main'));
    this.step(() => this.llm(320, 80, 'sim-gpt-1'));
    this.step(() => this.toolWithRetries('search_web', Risk.LOW, 1));
    this.step(() => this.llm(360, 90, 'sim-gpt-1'));
    this.step(() => this.toolWithRetries('read_file', Risk.LOW, 0));
    this.step(() => this.approval('summarize_docs', Risk.LOW, ApprovalDecision.APPROVED));
    this.step(() => this.handoff('agent-py-01', 'delegate summarization'));
    this.step(() => this.llm(340, 85, 'sim-gpt-1'));

    if (this.cfg.injectAnomalies) {
      this.injectAnomalies();
    }
  }

  /** Wrap a unit of work in an agent.step span + metrics. */
  private step(body: () => void): void {
    const span = this.tracer.startSpan(SpanName.AGENT_STEP, {
      kind: SPAN_KINDS[SpanName.AGENT_STEP],
    });
    span.setAttributes(this.corrAttrs());
    this.stepCount += 1;
    this.metrics.agentSteps.add(1, this.agentLabels());

    const start = Date.now();
    const ctx = trace.setSpan(context.active(), span);
    try {
      context.with(ctx, body);
      span.setStatus({ code: SpanStatusCode.OK });
    } finally {
      this.recordStepLatency(SpanName.AGENT_STEP, (Date.now() - start) / 1000);
      span.end();
    }
  }

  private llm(promptTokens: number, completionTokens: number, model: string): void {
    const span = this.tracer.startSpan(SpanName.LLM_GENERATE, {
      kind: SPAN_KINDS[SpanName.LLM_GENERATE],
    });
    // Deterministic prompt char size ~ tokens * 4 with a small seeded jitter.
    const promptChars = promptTokens * 4 + Math.floor(this.rand() * 20);
    const total = promptTokens + completionTokens;
    span.setAttributes({
      ...this.corrAttrs(),
      [Attr.LLM_MODEL]: model,
      [Attr.LLM_PROMPT_TOKENS]: promptTokens,
      [Attr.LLM_COMPLETION_TOKENS]: completionTokens,
      [Attr.LLM_TOTAL_TOKENS]: total,
      [Attr.LLM_PROMPT_CHARS]: promptChars,
    });

    this.metrics.llmTokens.add(promptTokens, {
      [MetricAttr.AGENT_ID]: this.cfg.agentId,
      [MetricAttr.TOKEN_TYPE]: TokenType.PROMPT,
    });
    this.metrics.llmTokens.add(completionTokens, {
      [MetricAttr.AGENT_ID]: this.cfg.agentId,
      [MetricAttr.TOKEN_TYPE]: TokenType.COMPLETION,
    });
    this.metrics.promptSize.record(promptChars, {
      [MetricAttr.AGENT_ID]: this.cfg.agentId,
    });

    const start = Date.now();
    // Simulated deterministic latency.
    const latencyMs = 40 + Math.floor(this.rand() * 60);
    const seconds = latencyMs / 1000;
    this.metrics.llmLatency.record(seconds, { [MetricAttr.AGENT_ID]: this.cfg.agentId });
    this.recordStepLatency(SpanName.LLM_GENERATE, (Date.now() - start) / 1000 + seconds);

    this.feed({
      spanName: SpanName.LLM_GENERATE,
      agentId: this.cfg.agentId,
      sessionId: this.cfg.sessionId,
      identityUser: this.cfg.identityUser,
      promptChars,
      action: SpanName.LLM_GENERATE,
    });

    span.setStatus({ code: SpanStatusCode.OK });
    span.end();
  }

  /** A tool.call that may fail `failures` times before succeeding. */
  private toolWithRetries(toolName: string, risk: string, failures: number): void {
    let attempt = 1;
    const parent = this.emitToolCall(toolName, risk, attempt, failures > 0);
    let ok = failures === 0;

    // Retries are children of the failing tool.call.
    if (!ok) {
      const parentCtx = trace.setSpan(context.active(), parent);
      context.with(parentCtx, () => {
        for (let i = 0; i < failures; i += 1) {
          attempt += 1;
          const succeedNow = i === failures - 1; // last retry succeeds
          this.emitToolRetry(toolName, risk, attempt, !succeedNow);
          if (succeedNow) ok = true;
        }
      });
    }
    parent.end();
  }

  private emitToolCall(
    toolName: string,
    risk: string,
    attempt: number,
    willFail: boolean,
  ): Span {
    const span = this.tracer.startSpan(SpanName.TOOL_CALL, {
      kind: SPAN_KINDS[SpanName.TOOL_CALL],
    });
    const outcome = willFail ? ToolOutcome.FAILURE : ToolOutcome.SUCCESS;
    const attrs: Record<string, string | number | boolean> = {
      ...this.corrAttrs(),
      [Attr.TOOL_NAME]: toolName,
      [Attr.TOOL_OUTCOME]: outcome,
      [Attr.TOOL_ATTEMPT]: attempt,
      [Attr.TOOL_RETRY]: false,
      [Attr.TOOL_RISK]: risk,
    };
    if (willFail) attrs[Attr.TOOL_ERROR_TYPE] = 'SimulatedToolError';
    span.setAttributes(attrs);

    this.toolCallCount += 1;
    this.metrics.toolCalls.add(1, {
      [MetricAttr.AGENT_ID]: this.cfg.agentId,
      [MetricAttr.TOOL_NAME]: toolName,
      [MetricAttr.TOOL_OUTCOME]: outcome,
    });
    if (willFail) {
      this.metrics.toolFailures.add(1, {
        [MetricAttr.AGENT_ID]: this.cfg.agentId,
        [MetricAttr.TOOL_NAME]: toolName,
      });
      span.setStatus({ code: SpanStatusCode.ERROR, message: 'simulated tool failure' });
      span.recordException(new Error(`${toolName} failed (attempt ${attempt})`));
    } else {
      span.setStatus({ code: SpanStatusCode.OK });
    }

    this.feed({
      spanName: SpanName.TOOL_CALL,
      agentId: this.cfg.agentId,
      sessionId: this.cfg.sessionId,
      identityUser: this.cfg.identityUser,
      toolName,
      toolOutcome: outcome,
      toolRisk: risk,
      toolAttempt: attempt,
      action: toolName,
    });
    return span;
  }

  private emitToolRetry(
    toolName: string,
    risk: string,
    attempt: number,
    willFail: boolean,
  ): void {
    const span = this.tracer.startSpan(SpanName.TOOL_RETRY, {
      kind: SPAN_KINDS[SpanName.TOOL_RETRY],
    });
    const outcome = willFail ? ToolOutcome.FAILURE : ToolOutcome.SUCCESS;
    const attrs: Record<string, string | number | boolean> = {
      ...this.corrAttrs(),
      [Attr.TOOL_NAME]: toolName,
      [Attr.TOOL_OUTCOME]: outcome,
      [Attr.TOOL_ATTEMPT]: attempt,
      [Attr.TOOL_RETRY]: true,
      [Attr.TOOL_RISK]: risk,
    };
    if (willFail) attrs[Attr.TOOL_ERROR_TYPE] = 'SimulatedToolError';
    span.setAttributes(attrs);

    this.retryCount += 1;
    this.metrics.toolRetries.add(1, {
      [MetricAttr.AGENT_ID]: this.cfg.agentId,
      [MetricAttr.TOOL_NAME]: toolName,
    });
    this.metrics.toolCalls.add(1, {
      [MetricAttr.AGENT_ID]: this.cfg.agentId,
      [MetricAttr.TOOL_NAME]: toolName,
      [MetricAttr.TOOL_OUTCOME]: outcome,
    });
    if (willFail) {
      this.metrics.toolFailures.add(1, {
        [MetricAttr.AGENT_ID]: this.cfg.agentId,
        [MetricAttr.TOOL_NAME]: toolName,
      });
      span.setStatus({ code: SpanStatusCode.ERROR, message: 'simulated retry failure' });
      span.recordException(new Error(`${toolName} retry failed (attempt ${attempt})`));
    } else {
      span.setStatus({ code: SpanStatusCode.OK });
    }

    this.feed({
      spanName: SpanName.TOOL_RETRY,
      agentId: this.cfg.agentId,
      sessionId: this.cfg.sessionId,
      identityUser: this.cfg.identityUser,
      toolName,
      toolOutcome: outcome,
      toolRisk: risk,
      toolAttempt: attempt,
      action: toolName,
    });
    span.end();
  }

  private retrieval(queryCount: number, source: string): void {
    const span = this.tracer.startSpan(SpanName.RETRIEVAL_QUERY, {
      kind: SPAN_KINDS[SpanName.RETRIEVAL_QUERY],
    });
    // Deterministic: return between queryCount-2 and queryCount docs.
    const resultCount = Math.max(0, queryCount - Math.floor(this.rand() * 3));
    span.setAttributes({
      ...this.corrAttrs(),
      [Attr.RETRIEVAL_QUERY_COUNT]: queryCount,
      [Attr.RETRIEVAL_RESULT_COUNT]: resultCount,
      [Attr.RETRIEVAL_SOURCE]: source,
    });
    this.metrics.retrievalDocs.add(resultCount, { [MetricAttr.AGENT_ID]: this.cfg.agentId });

    this.feed({
      spanName: SpanName.RETRIEVAL_QUERY,
      agentId: this.cfg.agentId,
      sessionId: this.cfg.sessionId,
      identityUser: this.cfg.identityUser,
      retrievalQueryCount: queryCount,
      action: SpanName.RETRIEVAL_QUERY,
    });
    span.setStatus({ code: SpanStatusCode.OK });
    span.end();
  }

  private approval(actionName: string, risk: string, decision: string): void {
    const span = this.tracer.startSpan(SpanName.APPROVAL_REQUEST, {
      kind: SPAN_KINDS[SpanName.APPROVAL_REQUEST],
    });
    span.setAttributes({
      ...this.corrAttrs(),
      [Attr.APPROVAL_ACTION]: actionName,
      [Attr.APPROVAL_RISK]: risk,
      [Attr.APPROVAL_DECISION]: decision,
    });
    this.metrics.approvals.add(1, {
      [MetricAttr.AGENT_ID]: this.cfg.agentId,
      [MetricAttr.DECISION]: decision,
    });

    this.feed({
      spanName: SpanName.APPROVAL_REQUEST,
      agentId: this.cfg.agentId,
      sessionId: this.cfg.sessionId,
      identityUser: this.cfg.identityUser,
      approvalRisk: risk,
      approvalDecision: decision,
      approvalAction: actionName,
      action: actionName,
    });
    span.setStatus({ code: SpanStatusCode.OK });
    span.end();
  }

  private handoff(toAgentId: string, reason: string): void {
    const span = this.tracer.startSpan(SpanName.AGENT_HANDOFF, {
      kind: SPAN_KINDS[SpanName.AGENT_HANDOFF],
    });
    span.setAttributes({
      ...this.corrAttrs(),
      [Attr.HANDOFF_FROM_AGENT_ID]: this.cfg.agentId,
      [Attr.HANDOFF_TO_AGENT_ID]: toAgentId,
      [Attr.HANDOFF_REASON]: reason,
    });
    this.feed({
      spanName: SpanName.AGENT_HANDOFF,
      agentId: this.cfg.agentId,
      sessionId: this.cfg.sessionId,
      identityUser: this.cfg.identityUser,
      action: SpanName.AGENT_HANDOFF,
    });
    span.setStatus({ code: SpanStatusCode.OK });
    span.end();
  }

  /** Emit the exact patterns the five detector rules must catch. */
  private injectAnomalies(): void {
    // Rule 1: repeated_failed_tool_calls — 3 failures for the same tool.
    this.step(() => {
      const parent = this.emitToolCall('flaky_api', Risk.LOW, 1, true);
      const parentCtx = trace.setSpan(context.active(), parent);
      context.with(parentCtx, () => {
        this.emitToolRetry('flaky_api', Risk.LOW, 2, true);
        this.emitToolRetry('flaky_api', Risk.LOW, 3, true);
      });
      parent.end();
    });

    // Rule 3: unusual_retrieval_volume — single query above maxRetrievalDocs.
    this.step(() => this.retrieval(this.cfg.detector.maxRetrievalDocs + 25, 'kb-bulk'));

    // Rule 4: prompt_size_spike — a prompt far above the session mean.
    this.step(() => this.llm(4000, 120, 'sim-gpt-1'));

    // Rule 5: high_risk_action_attempt — denied high-risk approval (critical).
    this.step(() =>
      this.approval('delete_production_data', Risk.HIGH, ApprovalDecision.DENIED),
    );
    // ...and a high-risk tool call.
    this.step(() => {
      const s = this.emitToolCall('exec_shell', Risk.HIGH, 1, false);
      s.end();
    });

    // Rule 2: agent_identity_anomaly — a second identity under this session.
    this.step(() => {
      const span = this.tracer.startSpan(SpanName.AGENT_STEP, {
        kind: SPAN_KINDS[SpanName.AGENT_STEP],
      });
      span.setAttributes({
        ...this.corrAttrs(),
        [Attr.IDENTITY_USER]: 'intruder-user',
      });
      this.feed({
        spanName: SpanName.AGENT_STEP,
        agentId: this.cfg.agentId,
        sessionId: this.cfg.sessionId,
        identityUser: 'intruder-user',
        action: SpanName.AGENT_STEP,
      });
      span.setStatus({ code: SpanStatusCode.OK });
      span.end();
    });
  }
}
