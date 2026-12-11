import { EditorButton } from "./EditorButton.js";
import { useCallback, useEffect, useRef, useState, type ReactElement } from "react";
import type {
  AnomaliesReport,
  DiagnosticsSummary,
  DurationDistribution,
  FailureContextReport,
  LongTermDurationStats,
  LongTermSpikeSample,
  LongTermStatsReport,
  ModelId,
  OperationId,
  PendingOperation,
  PendingOperationsReport,
  PerformanceProfile,
} from "behavon/inspector";
import { copyTextToClipboard } from "../models/clipboard.js";
import { formatHookSlot, lookupHookName, type HookNamesByModel } from "../models/hook-names.js";

export interface DiagnosticsPanelProps {
  readonly summary: DiagnosticsSummary | undefined;
  readonly hookNamesByModel?: HookNamesByModel;
  readonly onSelectModel: (modelId: ModelId) => void;
  readonly onTraceOperation: (operationId: OperationId, direction: "backward" | "forward") => void;
  /** Live sessions only: current disposed-access tracking and the switch for it. */
  readonly trackDisposedAccess?: boolean;
  readonly onToggleDisposedAccess?: (enabled: boolean) => void;
  /** Experimental reports; each section is hidden when its report is absent (older bridge). */
  readonly anomalies?: AnomaliesReport | undefined;
  readonly pendingOperations?: PendingOperationsReport | undefined;
  readonly failureContext?: FailureContextReport | undefined;
  readonly performanceProfile?: PerformanceProfile | undefined;
  readonly longTermStats?: LongTermStatsReport | undefined;
  readonly onControlLongTermStats?: (
    action: "startLongTermStats" | "stopLongTermStats" | "resetLongTermStats",
    options?: { readonly lightweightCapture?: boolean },
  ) => void;
  /** Injected in tests; defaults to the shared clipboard helper. */
  readonly copyText?: (text: string) => Promise<boolean>;
}

/**
 * Number shown on the Diagnostics tab: anomalies of warning or critical severity active now. An
 * offline session has no "now", so it adds nothing.
 */
export function countActiveAnomalies(report: AnomaliesReport | undefined): number {
  if (report === undefined || !report.live) return 0;
  return report.incidents.filter((incident) => incident.activeNow && incident.severity !== "info").length;
}

function formatMs(value: number | undefined): string {
  return value === undefined ? "–" : `${value < 10 ? value.toFixed(2) : value.toFixed(1)}ms`;
}

function formatDistribution(distribution: DurationDistribution): string {
  if (distribution.count === 0) return "no samples";
  return `p50 ${formatMs(distribution.p50Ms)} · p95 ${formatMs(distribution.p95Ms)} · max ${formatMs(distribution.maxMs)} (${distribution.count})`;
}

function formatLongTermStats(stats: LongTermDurationStats): string {
  if (stats.count === 0) return "no samples";
  return `p50 ${formatMs(stats.p50Ms)} · p90 ${formatMs(stats.p90Ms)} · p95 ${formatMs(stats.p95Ms)} · mean ${formatMs(stats.meanMs)} · σ ${formatMs(stats.stdDevMs)} · max ${formatMs(stats.maxMs)} (${stats.count})`;
}

function formatDelta(delta: number): string {
  return delta > 0 ? `+${delta}` : String(delta);
}

function formatPercent(ratio: number | undefined): string {
  return ratio === undefined ? "–" : `${Math.round(ratio * 100)}%`;
}

function describePending(operation: PendingOperation, hookNamesByModel?: HookNamesByModel): string {
  switch (operation.kind) {
    case "future": {
      const hookName = lookupHookName(hookNamesByModel, operation.modelId, operation.hookIndex);
      return `${formatHookSlot("useFuture", operation.hookIndex ?? "?", hookName)} ${operation.phase ?? "pending"}${operation.queuedRunCount ? ` · ${operation.queuedRunCount} queued` : ""}`;
    }
    case "resource": {
      const hookName = lookupHookName(hookNamesByModel, operation.modelId, operation.hookIndex);
      return `${formatHookSlot("useResource", operation.hookIndex ?? "?", hookName)} ${operation.operationKind}${operation.closeWaitingForActions ? " · waiting for actions" : ""}`;
    }
    case "transaction":
      return `Transaction#${operation.transactionKey} · ${operation.lockedStates.length} locked · ${operation.deferredUpdateCount} deferred`;
    case "external":
      return `[${operation.source}] ${operation.label} (${operation.status})`;
  }
}

/** How long "Copied" or "Copy failed" stays on the button; the same as the top bar's copy mark. */
const COPY_MARK_MS = 1800;

export function DiagnosticsPanel({
  summary,
  hookNamesByModel,
  onSelectModel,
  onTraceOperation,
  trackDisposedAccess,
  onToggleDisposedAccess,
  anomalies,
  pendingOperations,
  failureContext,
  performanceProfile,
  longTermStats,
  onControlLongTermStats,
  copyText = copyTextToClipboard,
}: DiagnosticsPanelProps): ReactElement {
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const [lightweightPref, setLightweightPref] = useState<boolean>(
    longTermStats?.status.lightweightCapture ?? true,
  );
  /** Number of the latest copy whose result may still be shown; raised to withdraw it. */
  const copyAttemptRef = useRef(0);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const failureBrief = failureContext?.contexts[0]?.markdownBrief;

  const withdrawCopyMark = useCallback(() => {
    copyAttemptRef.current += 1;
    if (copyTimerRef.current !== null) {
      clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
    setCopyState("idle");
  }, []);

  // The mark belongs to the brief that was copied: it goes when the brief changes or the panel does.
  useEffect(() => withdrawCopyMark, [failureBrief, withdrawCopyMark]);

  const copyFailureBrief = (brief: string): void => {
    withdrawCopyMark();
    const attempt = copyAttemptRef.current;
    void copyText(brief).then((ok) => {
      if (attempt !== copyAttemptRef.current) return;
      setCopyState(ok ? "copied" : "failed");
      copyTimerRef.current = setTimeout(() => {
        copyTimerRef.current = null;
        if (attempt === copyAttemptRef.current) setCopyState("idle");
      }, COPY_MARK_MS);
    });
  };
  if (summary === undefined) {
    return (
      <div className="empty-panel" data-testid="diagnostics-panel-empty">
        Diagnostics summary is unavailable for this session.
      </div>
    );
  }

  const problemCount =
    summary.duplicateConnections.length + summary.errorModels.length + summary.retryModels.length;

  return (
    <div className="inspector-scroll" data-testid="diagnostics-panel">
      <div className="inspector-hero">
        <div>
          <h2 className="hero-title">Problems & Performance Diagnostics</h2>
          <div className="hero-stats">
            <span>Evaluations: <strong>{summary.totalEvaluations}</strong></span>
            <span>Wasted Commits: <strong>{summary.totalWastedCommits}</strong></span>
            <span>Retries: <strong>{summary.totalRetries}</strong></span>
            <span>Errors: <strong>{summary.totalErrors}</strong></span>
            <span>Signals: <strong>{summary.totalSignalInvocations}</strong></span>
            {problemCount > 0 && <span className="badge-warn">{problemCount} warnings</span>}
            {summary.truncated && (
              <span className="badge-warn" data-testid="diagnostics-truncated-badge">
                windowed ({summary.droppedEventCount} dropped)
              </span>
            )}
          </div>
        </div>
        {onToggleDisposedAccess !== undefined && (
          <label
            className="diag-toggle"
            title="Experimental. Record calls to setters and dispatches of disposed Models, with the caller stack of the first calls."
          >
            <input
              type="checkbox"
              data-testid="diagnostics-track-disposed-access"
              checked={trackDisposedAccess === true}
              onChange={(event) => onToggleDisposedAccess(event.currentTarget.checked)}
            />
            Track Disposed Access
          </label>
        )}
      </div>

      {anomalies !== undefined && (
        <section className="card" data-testid="diagnostics-anomalies">
          <h3 className="card-title">
            Anomalies ({anomalies.totalIncidents}) <span className="tag-muted">experimental</span>
          </h3>
          {anomalies.incidents.length === 0 ? (
            <div className="empty-hint">No anomalies in the current buffer.</div>
          ) : (
            <div className="diag-list">
              {anomalies.incidents.map((incident) => (
                <div key={incident.incidentId} className="diag-row" title={incident.suggestion}>
                  <span className={incident.severity === "info" ? "tag-muted" : "badge-warn"}>{incident.severity}</span>
                  {incident.activeNow && anomalies.live && <span className="badge-warn">active</span>}
                  <span className="tag-code">{incident.ruleId}</span>
                  {incident.modelId !== undefined ? (
                    <button type="button" className="chip chip-model" onClick={() => onSelectModel(incident.modelId!)}>
                      {incident.title}
                    </button>
                  ) : (
                    <span>{incident.title}</span>
                  )}
                  {incident.completeness === "lower-bound" && <span className="tag-muted">lower bound</span>}
                  {incident.sampleOperationIds[0] !== undefined && (
                    <button
                      type="button"
                      className="trace-btn"
                      onClick={() => onTraceOperation(incident.sampleOperationIds[0]!, "backward")}
                    >
                      Trace
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {pendingOperations !== undefined &&
        (pendingOperations.operations.length > 0 || pendingOperations.lateRejections.length > 0) && (
          <section className="card" data-testid="diagnostics-pending">
            <h3 className="card-title">
              Pending & Stalled Operations ({pendingOperations.operations.length}){" "}
              <span className="tag-muted">experimental</span>
            </h3>
            <div className="diag-list">
              {pendingOperations.operations.map((operation, index) => (
                <div key={`${operation.kind}:${operation.startedSequence ?? index}:${index}`} className="diag-row">
                  {operation.stalled && <span className="badge-warn">stalled</span>}
                  {operation.modelId !== undefined && (
                    <button type="button" className="chip chip-model" onClick={() => onSelectModel(operation.modelId!)}>
                      {operation.modelName ?? "Model"} #{operation.modelId}
                    </button>
                  )}
                  <EditorButton modelId={operation.modelId} hookIndex={"hookIndex" in operation ? operation.hookIndex : undefined} />
                  <span>{describePending(operation, hookNamesByModel)}</span>
                  <span className="tag-muted">{formatMs(operation.elapsedMs)}</span>
                  {operation.startedByOperationId !== undefined && (
                    <button
                      type="button"
                      className="trace-btn"
                      onClick={() => onTraceOperation(operation.startedByOperationId!, "backward")}
                    >
                      Trace
                    </button>
                  )}
                </div>
              ))}
              {pendingOperations.lateRejections.map((rejection) => (
                <div key={`late:${rejection.sequence}`} className="diag-row">
                  <span className="badge-warn">late rejection</span>
                  <button type="button" className="chip chip-model" onClick={() => onSelectModel(rejection.modelId)}>
                    Model #{rejection.modelId}
                  </button>
                  <EditorButton modelId={rejection.modelId} hookIndex={rejection.hookIndex} />
                  <span>{formatHookSlot("useFuture", rejection.hookIndex, lookupHookName(hookNamesByModel, rejection.modelId, rejection.hookIndex))} run {String(rejection.runKey)}</span>
                  <button
                    type="button"
                    className="trace-btn"
                    onClick={() => onTraceOperation(rejection.operationId, "backward")}
                  >
                    Trace
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}

      {failureContext !== undefined && failureContext.contexts[0] !== undefined && (
        <section className="card" data-testid="diagnostics-failure">
          <h3 className="card-title">
            Latest Failure ({failureContext.totalFailures} in buffer){" "}
            <span className="tag-muted">experimental</span>
          </h3>
          {(() => {
            const context = failureContext.contexts[0]!;
            return (
              <div className="diag-list">
                <div className="diag-row">
                  <span className="badge-warn">{context.failure.kind}</span>
                  {context.failure.modelId !== undefined && (
                    <button
                      type="button"
                      className="chip chip-model"
                      onClick={() => onSelectModel(context.failure.modelId!)}
                    >
                      {context.failure.modelName ?? "Model"} #{context.failure.modelId}
                    </button>
                  )}
                  <span className="tag-code">{context.failure.message ?? context.failure.label ?? context.failure.eventType}</span>
                </div>
                <div className="diag-row">
                  <span className="tag-muted">
                    {context.causalChain.steps.length} causal steps · {context.recentEvaluations.length} recent evaluations ·{" "}
                    {context.relatedAnomalies.length} related anomalies
                    {context.completeness === "lower-bound" ? " · lower bound" : ""}
                  </span>
                  <button
                    type="button"
                    className="trace-btn"
                    onClick={() => onTraceOperation(context.failure.operationId, "backward")}
                  >
                    Trace
                  </button>
                  <button
                    type="button"
                    className="trace-btn"
                    data-testid="diagnostics-copy-failure-brief"
                    title="Copies a Markdown brief with captured values and error messages"
                    onClick={() => copyFailureBrief(context.markdownBrief)}
                  >
                    {copyState === "copied" ? "Copied" : copyState === "failed" ? "Copy failed" : "Copy AI Failure Brief"}
                  </button>
                </div>
              </div>
            );
          })()}
        </section>
      )}

      {longTermStats !== undefined && (
        <section className="card" data-testid="diagnostics-long-term">
          <h3 className="card-title">
            Long-Term Distribution & Leak Analysis{" "}
            <span className="tag-muted">experimental</span>
          </h3>
          <div className="diag-list">
            <div className="diag-row">
              <span
                className={longTermStats.status.active ? "tag-accent" : "tag-muted"}
                data-testid="long-term-status-badge"
              >
                {longTermStats.status.active ? "recording" : "stopped"}
              </span>
              <span className="tag-muted">
                events: {longTermStats.status.totalEventCount} · runs: {longTermStats.mergedRunCount}
                {longTermStats.status.excludedPausedCount + longTermStats.status.excludedFilteredCount > 0
                  ? ` · excluded: ${longTermStats.status.excludedPausedCount + longTermStats.status.excludedFilteredCount}`
                  : ""}
              </span>
              <span
                className={longTermStats.status.valueCaptureIncludedInOverhead ? "badge-warn" : "tag-muted"}
                data-testid="long-term-overhead-badge"
              >
                {longTermStats.status.valueCaptureIncludedInOverhead
                  ? "value capture overhead included"
                  : "lightweight timing-only capture"}
              </span>
              {longTermStats.persisted !== undefined && (
                <span className="tag-muted" data-testid="long-term-persisted-badge">
                  persisted ({longTermStats.persisted.storageKey} · {longTermStats.persisted.archivedRunCount} archived
                  {longTermStats.persisted.corruptLineCount > 0
                    ? ` · ${longTermStats.persisted.corruptLineCount} corrupt skipped`
                    : ""})
                </span>
              )}
            </div>
            {onControlLongTermStats !== undefined && (
              <div className="diag-row">
                {!longTermStats.status.active ? (
                  <button
                    type="button"
                    className="trace-btn"
                    data-testid="long-term-start-btn"
                    onClick={() =>
                      onControlLongTermStats("startLongTermStats", {
                        lightweightCapture: lightweightPref,
                      })
                    }
                  >
                    Start Analysis
                  </button>
                ) : (
                  <button
                    type="button"
                    className="trace-btn"
                    data-testid="long-term-stop-btn"
                    onClick={() => onControlLongTermStats("stopLongTermStats")}
                  >
                    Stop Analysis
                  </button>
                )}
                <button
                  type="button"
                  className="trace-btn"
                  data-testid="long-term-reset-btn"
                  onClick={() => onControlLongTermStats("resetLongTermStats")}
                >
                  Reset Accumulated Stats
                </button>
                <label className="diag-toggle" title="Skip deep user-value cloning while recording long-term timings">
                  <input
                    type="checkbox"
                    data-testid="long-term-lightweight-toggle"
                    checked={
                      longTermStats.status.active ? longTermStats.status.lightweightCapture : lightweightPref
                    }
                    disabled={longTermStats.status.active}
                    onChange={(e) => setLightweightPref(e.currentTarget.checked)}
                  />
                  Lightweight timing-only capture
                </label>
              </div>
            )}
          </div>

          {longTermStats.phases.some((p) => p.durationMs.count > 0) && (
            <div className="diag-list" data-testid="long-term-phases">
              {longTermStats.phases.map((phase) => {
                const topSpike: LongTermSpikeSample | undefined = phase.durationMs.spikes[0];
                return (
                  <div key={phase.key} className="diag-row">
                    <span className="tag-code">{phase.phase}</span>
                    <span>{formatLongTermStats(phase.durationMs)}</span>
                    {phase.durationMs.subResolutionCount > 0 && (
                      <span className="tag-muted" title="Samples <= 0.1ms quantized by browser timer resolution">
                        ≤0.1ms: {phase.durationMs.subResolutionCount}
                      </span>
                    )}
                    {topSpike !== undefined && topSpike.runtimeId === longTermStats.runtimeId && (
                      <button
                        type="button"
                        className="trace-btn"
                        onClick={() => onTraceOperation(topSpike.operationId, "backward")}
                      >
                        Spike ({formatMs(topSpike.durationMs)})
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {longTermStats.models.length > 0 && (
            <div className="diag-list" data-testid="long-term-models">
              {longTermStats.models.slice(0, 10).map((model) => {
                const topSpike = model.evaluationMs.spikes[0];
                return (
                  <div key={`lt-model:${model.key}`} className="diag-row">
                    <span className="tag-code">Model</span>
                    {model.lastModelId !== undefined ? (
                      <button
                        type="button"
                        className="chip chip-model"
                        onClick={() => onSelectModel(model.lastModelId!)}
                      >
                        {model.key}
                      </button>
                    ) : (
                      <span>{model.key}</span>
                    )}
                    <span>{formatLongTermStats(model.evaluationMs)}</span>
                    <span className="tag-muted">
                      wasted {model.wastedCommits}/{model.commits}
                      {model.evaluationMs.subResolutionCount > 0
                        ? ` · ≤0.1ms: ${model.evaluationMs.subResolutionCount}`
                        : ""}
                    </span>
                    {topSpike !== undefined && topSpike.runtimeId === longTermStats.runtimeId && (
                      <button
                        type="button"
                        className="trace-btn"
                        data-testid={`long-term-spike-${topSpike.operationId}`}
                        onClick={() => onTraceOperation(topSpike.operationId, "backward")}
                      >
                        Spike ({formatMs(topSpike.durationMs)})
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {(longTermStats.signals.length > 0 || longTermStats.slots.length > 0 || longTermStats.effects.length > 0) && (
            <div className="diag-list" data-testid="long-term-endpoints">
              {longTermStats.signals.slice(0, 8).map((sig) => {
                const topSpike = sig.signalMs.spikes[0];
                return (
                  <div key={`lt-sig:${sig.key}`} className="diag-row">
                    <span className="tag-code">Signal</span>
                    <span>{sig.key}</span>
                    <span>{formatLongTermStats(sig.signalMs)}</span>
                    {topSpike !== undefined && topSpike.runtimeId === longTermStats.runtimeId && (
                      <button
                        type="button"
                        className="trace-btn"
                        onClick={() => onTraceOperation(topSpike.operationId, "backward")}
                      >
                        Spike ({formatMs(topSpike.durationMs)})
                      </button>
                    )}
                  </div>
                );
              })}
              {longTermStats.slots.slice(0, 6).map((slot) => {
                const topSpike = slot.slotMs.spikes[0];
                return (
                  <div key={`lt-slot:${slot.key}`} className="diag-row">
                    <span className="tag-code">Slot</span>
                    <span>{slot.key}</span>
                    <span>{formatLongTermStats(slot.slotMs)}</span>
                    {topSpike !== undefined && topSpike.runtimeId === longTermStats.runtimeId && (
                      <button
                        type="button"
                        className="trace-btn"
                        onClick={() => onTraceOperation(topSpike.operationId, "backward")}
                      >
                        Spike ({formatMs(topSpike.durationMs)})
                      </button>
                    )}
                  </div>
                );
              })}
              {longTermStats.effects.slice(0, 6).map((eff) => {
                const topSpike = eff.effectMs.spikes[0];
                return (
                  <div key={`lt-eff:${eff.key}`} className="diag-row">
                    <span className="tag-code">Effect {eff.phase}</span>
                    <span>{eff.key}</span>
                    <span>{formatLongTermStats(eff.effectMs)}</span>
                    {topSpike !== undefined && topSpike.runtimeId === longTermStats.runtimeId && (
                      <button
                        type="button"
                        className="trace-btn"
                        onClick={() => onTraceOperation(topSpike.operationId, "backward")}
                      >
                        Spike ({formatMs(topSpike.durationMs)})
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {longTermStats.io.length > 0 && (
            <div className="diag-list" data-testid="long-term-io">
              {longTermStats.io.slice(0, 10).map((item) => {
                const topSpike = item.waitMs.spikes[0];
                return (
                  <div key={`lt-io:${item.key}`} className="diag-row">
                    <span className="tag-code">IO ({item.kind})</span>
                    <span>{item.targetLabel}</span>
                    <span>{formatLongTermStats(item.waitMs)}</span>
                    <span className="tag-muted">
                      ok {item.succeeded} · fail {item.failed} · cancel {item.cancelled}
                    </span>
                    {topSpike !== undefined && topSpike.runtimeId === longTermStats.runtimeId && (
                      <button
                        type="button"
                        className="trace-btn"
                        onClick={() => onTraceOperation(topSpike.operationId, "backward")}
                      >
                        Spike ({formatMs(topSpike.durationMs)})
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {longTermStats.resourceTrendSummary !== undefined && (
            <div className="diag-list" data-testid="long-term-leak-trend">
              {(() => {
                const t = longTermStats.resourceTrendSummary;
                const rows: readonly {
                  readonly label: string;
                  readonly base: number;
                  readonly cur: number;
                  readonly peak: number;
                  readonly delta: number;
                }[] = [
                  {
                    label: "Live Models",
                    base: t.baseline.liveModels,
                    cur: t.current.liveModels,
                    peak: t.peak.liveModels,
                    delta: t.netDelta.liveModels,
                  },
                  {
                    label: "Active Connections",
                    base: t.baseline.activeConnections,
                    cur: t.current.activeConnections,
                    peak: t.peak.activeConnections,
                    delta: t.netDelta.activeConnections,
                  },
                  {
                    label: "Snapshot Subscribers",
                    base: t.baseline.snapshotSubscribers,
                    cur: t.current.snapshotSubscribers,
                    peak: t.peak.snapshotSubscribers,
                    delta: t.netDelta.snapshotSubscribers,
                  },
                  {
                    label: "Pending Futures",
                    base: t.baseline.pendingFutures,
                    cur: t.current.pendingFutures,
                    peak: t.peak.pendingFutures,
                    delta: t.netDelta.pendingFutures,
                  },
                  {
                    label: "Open Resources",
                    base: t.baseline.openResources,
                    cur: t.current.openResources,
                    peak: t.peak.openResources,
                    delta: t.netDelta.openResources,
                  },
                ];
                return rows.map((row) => (
                  <div key={row.label} className="diag-row">
                    <span className="tag-code">Trend · {row.label}</span>
                    <span>
                      {row.base} → {row.cur} (peak {row.peak})
                    </span>
                    <span className={row.delta > 0 ? "badge-warn" : "tag-muted"}>
                      Δ {formatDelta(row.delta)}
                    </span>
                  </div>
                ));
              })()}
            </div>
          )}
        </section>
      )}

      {performanceProfile !== undefined && (
        <section className="card" data-testid="diagnostics-performance">
          <h3 className="card-title">
            Phase Performance <span className="tag-muted">experimental</span>
          </h3>
          <div className="diag-list">
            <div className="diag-row">
              <span className="tag-code">flush</span>
              <span>{formatDistribution(performanceProfile.flush.flushMs)}</span>
            </div>
            <div className="diag-row">
              <span className="tag-code">schedule → flush</span>
              <span>{formatDistribution(performanceProfile.flush.scheduleLatencyMs)}</span>
            </div>
            <div className="diag-row">
              <span className="tag-code">evaluation share</span>
              <span>{formatPercent(performanceProfile.flush.evaluationShare)}</span>
              <span className="tag-muted">
                avg {performanceProfile.flush.averageScheduledModels.toFixed(1)} Models per flush
              </span>
            </div>
            <div className="diag-row">
              <span className="tag-code">transaction lock</span>
              <span>{formatDistribution(performanceProfile.transactions.lockMs)}</span>
              <span className="tag-muted">
                {performanceProfile.transactions.committed} committed · {performanceProfile.transactions.rolledBack} rolled back
              </span>
            </div>
            {performanceProfile.signals.slice(0, 5).map((signal) => (
              <div key={`signal:${signal.modelId}:${signal.signal}`} className="diag-row">
                <span className="tag-code">Signal</span>
                <button type="button" className="chip chip-model" onClick={() => onSelectModel(signal.modelId)}>
                  #{signal.modelId}.{signal.signal}
                </button>
                <span>{formatDistribution(signal.signalMs)}</span>
                <span className="tag-muted">fan-out {signal.averageFanOut.toFixed(1)}</span>
              </div>
            ))}
            {performanceProfile.effects.slice(0, 5).map((effect) => (
              <div key={`effect:${effect.modelId}:${effect.hookIndex}:${effect.phase}`} className="diag-row">
                <span className="tag-code">Effect {effect.phase}</span>
                <button type="button" className="chip chip-model" onClick={() => onSelectModel(effect.modelId)}>
                  #{effect.modelId} {formatHookSlot("useEffect", effect.hookIndex, lookupHookName(hookNamesByModel, effect.modelId, effect.hookIndex))}
                </button>
                <EditorButton modelId={effect.modelId} hookIndex={effect.hookIndex} />
                <span>{formatDistribution(effect.effectMs)}</span>
              </div>
            ))}
            {performanceProfile.async.slice(0, 5).map((entry) => (
              <div key={`async:${entry.kind}:${entry.modelId}:${entry.hookIndex}`} className="diag-row">
                <span className="tag-code">{entry.kind === "future" ? "useFuture" : "useResource"} wait</span>
                <button type="button" className="chip chip-model" onClick={() => onSelectModel(entry.modelId)}>
                  {formatHookSlot(`#${entry.modelId}`, entry.hookIndex, lookupHookName(hookNamesByModel, entry.modelId, entry.hookIndex))}
                </button>
                <EditorButton modelId={entry.modelId} hookIndex={entry.hookIndex} />
                <span>{formatDistribution(entry.waitMs)}</span>
                <span className="tag-muted">cancelled {formatPercent(entry.cancelRate)}</span>
              </div>
            ))}
          </div>
          {performanceProfile.memo.length > 0 && (
            <div className="diag-list" data-testid="diagnostics-memo">
              {performanceProfile.memo.slice(0, 8).map((memo) => (
                <div key={`memo:${memo.modelId}:${memo.hookIndex}`} className="diag-row">
                  <span className="tag-code">useMemo hit</span>
                  <button type="button" className="chip chip-model" onClick={() => onSelectModel(memo.modelId)}>
                    {memo.modelName} {formatHookSlot(`#${memo.modelId}`, memo.hookIndex, lookupHookName(hookNamesByModel, memo.modelId, memo.hookIndex))}
                  </button>
                  <EditorButton modelId={memo.modelId} hookIndex={memo.hookIndex} />
                  <span>{formatPercent(memo.hitRate)}</span>
                  <span className="tag-muted">
                    {memo.recomputeCount} recomputes / {memo.commitCount} commits
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {summary.duplicateConnections.length > 0 && (
        <section className="card" data-testid="diagnostics-duplicate-connections">
          <h3 className="card-title">
            Duplicate Active Signal → Slot Connections ({summary.duplicateConnections.length})
          </h3>
          <div className="diag-list">
            {summary.duplicateConnections.map((dup) => (
              <div
                key={`${dup.sourceModelId}:${dup.signal}->${dup.destinationModelId}:${dup.slot}`}
                className="diag-row"
              >
                <span className="badge-warn">×{dup.count}</span>
                <button
                  type="button"
                  className="chip chip-model"
                  onClick={() => onSelectModel(dup.sourceModelId)}
                >
                  {dup.sourceModelName} #{dup.sourceModelId}.{dup.signal}
                </button>
                <span className="wire-arrow">→</span>
                <button
                  type="button"
                  className="chip chip-model"
                  onClick={() => onSelectModel(dup.destinationModelId)}
                >
                  {dup.destinationModelName} #{dup.destinationModelId}.{dup.slot}
                </button>
                <span className="tag-muted">
                  conns: {dup.connectionIds.map((id) => `#${id}`).join(", ")}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {(summary.errorModels.length > 0 || summary.retryModels.length > 0) && (
        <div className="two-col-grid">
          <section className="card">
            <h3 className="card-title">Evaluation Errors ({summary.errorModels.length})</h3>
            {summary.errorModels.length === 0 ? (
              <div className="empty-hint">No evaluation errors recorded.</div>
            ) : (
              <div className="diag-list">
                {summary.errorModels.map((m) => (
                  <div key={m.modelId} className="diag-row">
                    <button
                      type="button"
                      className="chip chip-model"
                      onClick={() => onSelectModel(m.modelId)}
                    >
                      {m.modelName} #{m.modelId}
                    </button>
                    <span className="badge-warn">{m.errorCount} errors</span>
                    {m.lastOperationId !== undefined && (
                      <button
                        type="button"
                        className="trace-btn"
                        onClick={() => onTraceOperation(m.lastOperationId!, "backward")}
                      >
                        Trace
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="card">
            <h3 className="card-title">Render-Phase Retries ({summary.retryModels.length})</h3>
            {summary.retryModels.length === 0 ? (
              <div className="empty-hint">No retries recorded.</div>
            ) : (
              <div className="diag-list">
                {summary.retryModels.map((m) => (
                  <div key={m.modelId} className="diag-row">
                    <button
                      type="button"
                      className="chip chip-model"
                      onClick={() => onSelectModel(m.modelId)}
                    >
                      {m.modelName} #{m.modelId}
                    </button>
                    <span className="badge-warn">{m.retryCount} retries</span>
                    {m.lastOperationId !== undefined && (
                      <button
                        type="button"
                        className="trace-btn"
                        onClick={() => onTraceOperation(m.lastOperationId!, "backward")}
                      >
                        Trace
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      <div className="two-col-grid">
        <section className="card" data-testid="diagnostics-slow-models">
          <h3 className="card-title">Slowest Models ({summary.slowModels.length})</h3>
          {summary.slowModels.length === 0 ? (
            <div className="empty-hint">No evaluations recorded in current buffer.</div>
          ) : (
            <div className="diag-list">
              {summary.slowModels.map((m) => (
                <div key={m.modelId} className="diag-row">
                  <button
                    type="button"
                    className="chip chip-model"
                    onClick={() => onSelectModel(m.modelId)}
                  >
                    {m.modelName} #{m.modelId}
                  </button>
                  <span className="tag-code">{m.totalDurationMs.toFixed(2)}ms total</span>
                  <span className="tag-muted">
                    avg {m.averageDurationMs.toFixed(2)}ms · {m.evaluationCount} evals
                  </span>
                  {m.lastOperationId !== undefined && (
                    <button
                      type="button"
                      className="trace-btn"
                      onClick={() => onTraceOperation(m.lastOperationId!, "backward")}
                    >
                      DAG
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="card" data-testid="diagnostics-wasted-models">
          <h3 className="card-title">Wasted Commits — outputChanged=false ({summary.wastedModels.length})</h3>
          {summary.wastedModels.length === 0 ? (
            <div className="empty-hint">No wasted commits detected.</div>
          ) : (
            <div className="diag-list">
              {summary.wastedModels.map((m) => (
                <div key={m.modelId} className="diag-row">
                  <button
                    type="button"
                    className="chip chip-model"
                    onClick={() => onSelectModel(m.modelId)}
                  >
                    {m.modelName} #{m.modelId}
                  </button>
                  <span className="badge-warn">{m.wastedCommitCount} wasted</span>
                  <span className="tag-muted">of {m.commitCount} commits</span>
                  {m.lastOperationId !== undefined && (
                    <button
                      type="button"
                      className="trace-btn"
                      onClick={() => onTraceOperation(m.lastOperationId!, "backward")}
                    >
                      DAG
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <section className="card" data-testid="diagnostics-top-signals">
        <h3 className="card-title">Top Signal Invocations ({summary.topSignals.length})</h3>
        {summary.topSignals.length === 0 ? (
          <div className="empty-hint">No signals recorded in current buffer.</div>
        ) : (
          <div className="diag-list">
            {summary.topSignals.map((sig) => (
              <div key={`${sig.modelId}:${sig.signal}`} className="diag-row">
                <button
                  type="button"
                  className="chip chip-model"
                  onClick={() => onSelectModel(sig.modelId)}
                >
                  {sig.modelName} #{sig.modelId}
                </button>
                <span className="tag-code">{sig.signal}</span>
                <span className="tag-accent">{sig.count} calls</span>
                {sig.thrownCount > 0 && <span className="badge-warn">{sig.thrownCount} threw</span>}
                <span className="tag-muted">{sig.totalDurationMs.toFixed(2)}ms</span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
