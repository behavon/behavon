import { EditorButton } from "./EditorButton.js";
import { useEffect, useMemo, useState, type ReactElement } from "react";
import {
  diffInspectionValues,
  type DroppedEventRange,
  type InspectionRecordingInterval,
  type InspectionEvent,
  type ModelId,
  type OperationId,
  type RecordedModelSummary,
  type SignalInvocationRecord,
} from "behavon/inspector";
import type { UiSessionInfo } from "../../shared/protocol.js";
import { layoutSessionTimeline } from "../layout/session-timeline-layout.js";
import {
  classifyEventCategory,
  summarizeEventLine,
  type TimelineCategoryFilter,
} from "../models/inspector-model.js";
import { describeExecutionCause, ValueTreeView } from "./ValueTreeView.js";
import type { HookNamesByModel } from "../models/hook-names.js";

export interface TimelinePanelProps {
  readonly events: readonly InspectionEvent[];
  readonly drops: readonly DroppedEventRange[];
  readonly recordingIntervals?: readonly InspectionRecordingInterval[] | undefined;
  readonly models?: readonly RecordedModelSummary[];
  readonly signals?: readonly SignalInvocationRecord[];
  readonly hookNamesByModel?: HookNamesByModel;
  readonly category: TimelineCategoryFilter;
  readonly sourceFilter: string;
  readonly search: string;
  readonly onlySelectedModel: boolean;
  readonly selectedModelId: ModelId | null;
  readonly selectedSequence: number | null;
  readonly focusFromSequence?: number | null;
  readonly focusToSequence?: number | null;
  readonly watchedSignal?: { readonly modelId?: ModelId; readonly signal: string } | null;
  readonly watchedSignals?: readonly SignalInvocationRecord[];
  readonly activeSession?: UiSessionInfo;
  readonly onCategoryChange: (category: TimelineCategoryFilter) => void;
  readonly onSourceFilterChange: (source: string) => void;
  readonly onSearchChange: (search: string) => void;
  readonly onOnlySelectedModelChange: (onlySelected: boolean) => void;
  readonly onSelectEvent: (sequence: number | null) => void;
  readonly onSelectModel: (modelId: ModelId) => void;
  readonly onTraceOperation: (operationId: OperationId, direction: "backward" | "forward") => void;
  readonly onSetFocusWindow?: (fromSequence: number | null, toSequence: number | null) => void;
  readonly onConfigureCollector?: (update: { readonly maxEvents?: number; readonly maxDepth?: number }) => void;
  readonly onSetWatchedSignal?: (target: { readonly modelId?: ModelId; readonly signal: string } | null) => void;
}

const CATEGORIES: readonly { readonly id: TimelineCategoryFilter; readonly label: string }[] = [
  { id: "all", label: "All" },
  { id: "signal-slot", label: "Signal / Slot" },
  { id: "rules", label: "Rules" },
  { id: "state", label: "State / Input" },
  { id: "evaluation", label: "Eval / Commit" },
  { id: "effect-snapshot", label: "Effect / Snapshot" },
  { id: "transaction", label: "Transaction" },
  { id: "async-machine", label: "Future / Resource / Machine" },
  { id: "external", label: "External / Query" },
  { id: "lifecycle", label: "Lifecycle" },
];

export function TimelinePanel({
  events,
  drops,
  recordingIntervals,
  models = [],
  signals = [],
  hookNamesByModel,
  category,
  sourceFilter,
  search,
  onlySelectedModel,
  selectedModelId,
  selectedSequence,
  focusFromSequence = null,
  focusToSequence = null,
  watchedSignal = null,
  watchedSignals = [],
  activeSession,
  onCategoryChange,
  onSourceFilterChange,
  onSearchChange,
  onOnlySelectedModelChange,
  onSelectEvent,
  onSelectModel,
  onTraceOperation,
  onSetFocusWindow,
  onConfigureCollector,
  onSetWatchedSignal,
}: TimelinePanelProps): ReactElement {
  const [viewMode, setViewMode] = useState<"events" | "lifecycle">("events");
  const [fromDraft, setFromDraft] = useState(focusFromSequence !== null ? String(focusFromSequence) : "");
  const [toDraft, setToDraft] = useState(focusToSequence !== null ? String(focusToSequence) : "");
  const [showConfig, setShowConfig] = useState(false);
  const [maxEventsDraft, setMaxEventsDraft] = useState(String(activeSession?.status?.maxEvents ?? 2000));
  const [maxDepthDraft, setMaxDepthDraft] = useState(String(activeSession?.status?.maxDepth ?? 6));
  const [focusWindowError, setFocusWindowError] = useState<string | null>(null);
  const [maxEventsError, setMaxEventsError] = useState<string | null>(null);
  const [maxDepthError, setMaxDepthError] = useState<string | null>(null);

  useEffect(() => {
    setFromDraft(focusFromSequence !== null ? String(focusFromSequence) : "");
  }, [focusFromSequence]);

  useEffect(() => {
    setToDraft(focusToSequence !== null ? String(focusToSequence) : "");
  }, [focusToSequence]);

  const isOffline = activeSession?.kind === "offline";
  const captureValuesEnabled = activeSession?.status?.captureValues !== false;

  const selectedEvent =
    selectedSequence !== null
      ? events.find((e) => e.sequence === selectedSequence)
      : events[events.length - 1];

  const firstTimestamp = events[0]?.timestamp ?? 0;

  const commitDiff = useMemo(() => {
    if (selectedEvent === undefined || selectedEvent.type !== "model-committed") return undefined;
    return diffInspectionValues(selectedEvent.previousOutput, selectedEvent.output, {
      basePath: "output",
      maxEntries: 50,
    });
  }, [selectedEvent]);

  const availableSignals = useMemo(() => {
    const seen = new Map<string, { readonly modelId: ModelId; readonly signal: string }>();
    const visit = (rec: SignalInvocationRecord) => {
      const key = `${rec.modelId}:${rec.signal}`;
      if (!seen.has(key)) seen.set(key, { modelId: rec.modelId, signal: rec.signal });
      for (const d of rec.deliveries) {
        for (const n of d.nestedSignals) visit(n);
      }
      for (const n of rec.nestedSignals) visit(n);
    };
    for (const s of signals) visit(s);
    if (watchedSignal?.modelId !== undefined) {
      const key = `${watchedSignal.modelId}:${watchedSignal.signal}`;
      if (!seen.has(key)) seen.set(key, { modelId: watchedSignal.modelId, signal: watchedSignal.signal });
    }
    return [...seen.values()];
  }, [signals, watchedSignal]);

  const sessionLayout = useMemo(() => {
    const plotSignals = watchedSignal !== null ? watchedSignals : signals;
    return layoutSessionTimeline({
      models,
      watchedSignals: plotSignals,
    });
  }, [models, signals, watchedSignal, watchedSignals]);

  const applyFocusWindow = () => {
    if (onSetFocusWindow === undefined) return;
    const f = fromDraft.trim().length > 0 ? Number(fromDraft.trim()) : null;
    const t = toDraft.trim().length > 0 ? Number(toDraft.trim()) : null;
    const isSequence = (v: number | null) => v === null || (Number.isInteger(v) && v >= 1);
    if (!isSequence(f) || !isSequence(t)) {
      setFocusWindowError("Focus sequence must be an integer of 1 or more, or empty for no limit.");
      return;
    }
    if (f !== null && t !== null && f > t) {
      setFocusWindowError("Focus 'from' must not be greater than 'to'.");
      return;
    }
    setFocusWindowError(null);
    onSetFocusWindow(f, t);
  };

  const isIntegerInRange = (draft: string, min: number, max: number) => {
    const trimmed = draft.trim();
    if (trimmed.length === 0) return false;
    const n = Number(trimmed);
    return Number.isInteger(n) && n >= min && n <= max;
  };

  const applyCollectorConfig = () => {
    if (onConfigureCollector === undefined || isOffline) return;
    const eventsOk = isIntegerInRange(maxEventsDraft, 1, 100000);
    const depthOk = !captureValuesEnabled || isIntegerInRange(maxDepthDraft, 1, 32);
    setMaxEventsError(eventsOk ? null : "maxEvents must be an integer from 1 to 100000.");
    setMaxDepthError(depthOk ? null : "maxDepth must be an integer from 1 to 32.");
    if (!eventsOk || !depthOk) return;
    const update: { maxEvents?: number; maxDepth?: number } = { maxEvents: Number(maxEventsDraft.trim()) };
    if (captureValuesEnabled) update.maxDepth = Number(maxDepthDraft.trim());
    onConfigureCollector(update);
    setShowConfig(false);
  };

  return (
    <div className="split-panel" data-testid="timeline-panel">
      <div className="split-main">
        <div className="toolbar">
          <div className="timeline-mode-bar">
            <button
              type="button"
              className={`pill-btn ${viewMode === "events" ? "active" : ""}`}
              data-testid="timeline-mode-events"
              onClick={() => setViewMode("events")}
            >
              Events ({events.length})
            </button>
            <button
              type="button"
              className={`pill-btn ${viewMode === "lifecycle" ? "active" : ""}`}
              data-testid="timeline-mode-lifecycle"
              onClick={() => setViewMode("lifecycle")}
            >
              Lifecycle & Signals ({models.length})
            </button>

            {onSetFocusWindow !== undefined && (
              <div className="focus-window-controls" data-testid="focus-window-controls">
                <span className="tag-muted">Focus seq:</span>
                <input
                  type="number"
                  min={1}
                  className="input-compact input-seq"
                  placeholder="from"
                  aria-label="Focus from sequence"
                  aria-invalid={focusWindowError !== null ? true : undefined}
                  value={fromDraft}
                  onChange={(e) => setFromDraft(e.target.value)}
                />
                <span>..</span>
                <input
                  type="number"
                  min={1}
                  className="input-compact input-seq"
                  placeholder="to"
                  aria-label="Focus to sequence"
                  aria-invalid={focusWindowError !== null ? true : undefined}
                  value={toDraft}
                  onChange={(e) => setToDraft(e.target.value)}
                />
                <button type="button" className="vt-mini-btn" onClick={applyFocusWindow}>
                  Apply
                </button>
                {focusWindowError !== null && (
                  <span className="badge-warn" role="alert" data-testid="focus-window-error">
                    {focusWindowError}
                  </span>
                )}
                {(focusFromSequence !== null || focusToSequence !== null) && (
                  <button
                    type="button"
                    className="vt-mini-btn"
                    onClick={() => {
                      setFromDraft("");
                      setToDraft("");
                      onSetFocusWindow(null, null);
                    }}
                  >
                    Reset
                  </button>
                )}
              </div>
            )}

            {onConfigureCollector !== undefined && (
              <button
                type="button"
                className="vt-mini-btn"
                data-testid="toggle-buffer-config-btn"
                onClick={() => {
                  setMaxEventsDraft(String(activeSession?.status?.maxEvents ?? 2000));
                  setMaxDepthDraft(String(activeSession?.status?.maxDepth ?? 6));
                  setMaxEventsError(null);
                  setMaxDepthError(null);
                  setShowConfig((v) => !v);
                }}
              >
                Buffer ({activeSession?.status?.maxEvents ?? "?"} / d={activeSession?.status?.maxDepth ?? "?"})
              </button>
            )}
          </div>

          {showConfig && (
            <div className="config-popover" data-testid="buffer-config-popover">
              <div className="config-row">
                <label>
                  <span>maxEvents:</span>
                  <input
                    type="number"
                    min={1}
                    max={100000}
                    className="input-compact input-seq"
                    disabled={isOffline}
                    aria-label="maxEvents"
                    aria-invalid={maxEventsError !== null ? true : undefined}
                    value={maxEventsDraft}
                    onChange={(e) => setMaxEventsDraft(e.target.value)}
                  />
                </label>
                <label>
                  <span>maxDepth:</span>
                  <input
                    type="number"
                    min={1}
                    max={32}
                    className="input-compact input-seq"
                    disabled={isOffline || !captureValuesEnabled}
                    aria-label="maxDepth"
                    aria-invalid={maxDepthError !== null ? true : undefined}
                    value={maxDepthDraft}
                    onChange={(e) => setMaxDepthDraft(e.target.value)}
                  />
                </label>
                {!isOffline ? (
                  <button type="button" className="btn-primary" onClick={applyCollectorConfig}>
                    Save Policy
                  </button>
                ) : (
                  <span className="vt-muted">Read-only in offline session</span>
                )}
                {!captureValuesEnabled && (
                  <span className="badge-warn">captureValues=false (maxDepth locked)</span>
                )}
              </div>
              {maxEventsError !== null && (
                <div className="badge-warn" role="alert" data-testid="max-events-error">
                  {maxEventsError}
                </div>
              )}
              {maxDepthError !== null && (
                <div className="badge-warn" role="alert" data-testid="max-depth-error">
                  {maxDepthError}
                </div>
              )}
              <div className="vt-muted">
                Changes to maxDepth apply to newly recorded events and subsequent inspectModel queries.
              </div>
            </div>
          )}

          {viewMode === "events" && (
            <>
              <div className="filter-pills">
                {CATEGORIES.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    className={`pill-btn ${category === cat.id ? "active" : ""}`}
                    onClick={() => onCategoryChange(cat.id)}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
              <div className="toolbar-inputs">
                <input
                  type="search"
                  className="input-compact"
                  placeholder="Filter text or op #id…"
                  aria-label="Filter timeline text"
                  value={search}
                  onChange={(e) => onSearchChange(e.target.value)}
                />
                <input
                  type="search"
                  className="input-compact"
                  placeholder="External source (e.g. behavon-query)"
                  aria-label="Filter external source"
                  value={sourceFilter}
                  onChange={(e) => onSourceFilterChange(e.target.value)}
                />
                <label className="checkbox-inline">
                  <input
                    type="checkbox"
                    checked={onlySelectedModel}
                    onChange={(e) => onOnlySelectedModelChange(e.target.checked)}
                  />
                  <span>
                    Only selected Model{selectedModelId !== null ? ` (#${selectedModelId})` : ""}
                  </span>
                </label>
              </div>
            </>
          )}

          {viewMode === "lifecycle" && onSetWatchedSignal !== undefined && (
            <div className="toolbar-inputs">
              <label className="checkbox-inline">
                <span>Watch Signal:</span>
                <select
                  className="input-compact"
                  aria-label="Watch Signal selector"
                  value={watchedSignal ? `${watchedSignal.modelId ?? ""}:${watchedSignal.signal}` : ""}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val.length === 0) {
                      onSetWatchedSignal(null);
                      return;
                    }
                    const sep = val.indexOf(":");
                    const mId = sep > 0 ? Number(val.slice(0, sep)) : undefined;
                    const sigName = val.slice(sep + 1);
                    onSetWatchedSignal({
                      ...(mId !== undefined && Number.isInteger(mId) ? { modelId: mId } : {}),
                      signal: sigName,
                    });
                  }}
                >
                  <option value="">All recorded signals ({signals.length})</option>
                  {availableSignals.map((item) => (
                    <option key={`${item.modelId}:${item.signal}`} value={`${item.modelId}:${item.signal}`}>
                      Model #{item.modelId}.{item.signal}
                    </option>
                  ))}
                </select>
              </label>
              {watchedSignal !== null && (
                <span className="tag-accent" data-testid="watched-signal-count">
                  {watchedSignals.length} invocations plotted
                </span>
              )}
            </div>
          )}
        </div>

        {recordingIntervals === undefined ? (
          <div className="empty-hint">Recording intervals unavailable. Coverage is unknown.</div>
        ) : recordingIntervals.length > 0 ? (
          <details data-testid="recording-intervals">
            <summary>Retained recording intervals ({recordingIntervals.length}) · gaps have unknown event counts</summary>
            <div style={{ maxHeight: "12rem", overflowY: "auto" }}>
              {recordingIntervals.map(([id, first, last, start, stop], index) => {
                const previousStop = recordingIntervals[index - 1]?.[4];
                return (
                  <div key={id}>
                    {previousStop != null && (
                      <div className="badge-warn">Unrecorded gap: {previousStop}–{start} ms</div>
                    )}
                    Interval {id} · events #{first}–#{last} · {start}–{stop ?? (isOffline ? "export" : "now")} ms
                  </div>
                );
              })}
            </div>
          </details>
        ) : <div className="empty-hint">No retained recording intervals.</div>}
        {drops.length > 0 && (
          <div className="drop-banner">
            Dropped events recorded:{" "}
            {drops
              .map((d) => `${d.count} ${d.kind} (seq #${d.fromSequence}..#${d.toSequence})`)
              .join(" · ")}
          </div>
        )}

        {selectedSequence !== null && !selectedEvent && (
          <div role="status">Event #{selectedSequence} is missing from this view. Check filters, recording gaps or eviction.</div>
        )}
        {viewMode === "events" ? (
          <div className="timeline-list">
            {events.length === 0 ? (
              <div className="empty-hint">No matching execution events.</div>
            ) : (
              events.map((event) => {
                const cat = classifyEventCategory(event);
                const isSelected = selectedEvent?.sequence === event.sequence;
                const relTime = Math.max(0, event.timestamp - firstTimestamp).toFixed(1);
                return (
                  <button
                    key={event.sequence}
                    type="button"
                    data-testid={`timeline-event-${event.sequence}`}
                    className={`timeline-row ${isSelected ? "selected" : ""}`}
                    onClick={() => onSelectEvent(event.sequence)}
                  >
                    <span className="tl-seq">#{event.sequence}</span>
                    <span className="tl-time">+{relTime}ms</span>
                    <span className={`cat-badge cat-${cat}`}>{event.type}</span>
                    <span className="tl-summary">{summarizeEventLine(event, hookNamesByModel)}</span>
                    <span className="tl-op">op #{event.operationId}</span>
                  </button>
                );
              })
            )}
          </div>
        ) : (
          <div className="lifecycle-canvas-wrap" data-testid="lifecycle-plotter-view">
            {models.length === 0 ? (
              <div className="empty-hint">No Models recorded in this session.</div>
            ) : (
              <svg
                width={sessionLayout.width}
                height={sessionLayout.height}
                role="img"
                aria-label="Session Model Lifecycle Bars and Signal Plotter"
              >
                {sessionLayout.lifecycleBars.map((bar) => (
                  <g
                    key={bar.modelId}
                    className="lifecycle-bar-group"
                    onClick={() => onSelectModel(bar.modelId)}
                    style={{ cursor: "pointer" }}
                  >
                    <text
                      x={8}
                      y={bar.y + 14}
                      fill="var(--text-0)"
                      fontSize={11}
                    >
                      {bar.clippedLeft ? "◀ " : ""}
                      {bar.modelName} #{bar.modelId}
                    </text>
                    <rect
                      x={bar.x}
                      y={bar.y + 3}
                      width={bar.width}
                      height={16}
                      rx={3}
                      fill={bar.openEnded ? "var(--green)" : "var(--text-2)"}
                      opacity={0.85}
                    />
                    {bar.openEnded && (
                      <polygon
                        points={`${bar.x + bar.width},${bar.y + 3} ${bar.x + bar.width + 6},${bar.y + 11} ${bar.x + bar.width},${bar.y + 19}`}
                        fill="var(--green)"
                      />
                    )}
                  </g>
                ))}

                <line
                  x1={sessionLayout.plotLeft}
                  y1={sessionLayout.height - 32}
                  x2={sessionLayout.plotRight}
                  y2={sessionLayout.height - 32}
                  stroke="var(--border)"
                  strokeWidth={1.2}
                />
                <text x={8} y={sessionLayout.height - 28} fill="var(--text-2)" fontSize={11}>
                  {watchedSignal ? `Signal: ${watchedSignal.signal}` : "Signals"}
                </text>
                {sessionLayout.signalMarkers.map((marker) => (
                  <g
                    key={marker.operationId}
                    onClick={() => onTraceOperation(marker.operationId, "forward")}
                    style={{ cursor: "pointer" }}
                  >
                    <title>
                      {`op #${marker.operationId} Model#${marker.modelId}.${marker.signal} (${marker.argsCount} args, ${marker.deliveriesCount} deliveries)`}
                    </title>
                    <circle
                      cx={marker.x}
                      cy={sessionLayout.height - 32}
                      r={5}
                      fill={marker.status === "thrown" ? "var(--red)" : "var(--accent)"}
                    />
                  </g>
                ))}
              </svg>
            )}
          </div>
        )}
      </div>

      <aside className="split-detail">
        {selectedEvent === undefined ? (
          <div className="empty-hint">Select an event to inspect details and trace causality.</div>
        ) : (
          <div className="detail-scroll" data-testid="timeline-event-detail">
            <h3 className="card-title">
              Event #{selectedEvent.sequence} · <span className="tag-code">{selectedEvent.type}</span>
            </h3>
            <p className="detail-headline">{summarizeEventLine(selectedEvent, hookNamesByModel)}</p>

            <EditorButton modelId={selectedEvent.modelId} hookIndex={"hookIndex" in selectedEvent ? selectedEvent.hookIndex : undefined} />
            <div className="action-row">
              <button
                type="button"
                className="btn-primary"
                onClick={() => onTraceOperation(selectedEvent.operationId, "backward")}
              >
                Trace Backward (Why?)
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => onTraceOperation(selectedEvent.operationId, "forward")}
              >
                Trace Forward (Impact)
              </button>
              {selectedEvent.modelId !== undefined && (
                <button
                  type="button"
                  className="chip chip-model"
                  onClick={() => onSelectModel(selectedEvent.modelId!)}
                >
                  Model #{selectedEvent.modelId}
                </button>
              )}
            </div>

            {commitDiff !== undefined && (
              <div className="detail-section" data-testid="timeline-commit-diff">
                <h4 className="sub-heading">
                  Output Diff ({commitDiff.entries.length}{commitDiff.truncated ? "+" : ""})
                </h4>
                {commitDiff.omitted ? (
                  <div className="vt-muted">Output values omitted (captureValues: false).</div>
                ) : commitDiff.entries.length === 0 ? (
                  <div className="vt-muted">No structural output changes.</div>
                ) : (
                  <div className="diff-entry-list">
                    {commitDiff.entries.slice(0, 20).map((entry, idx) => (
                      <div key={`${entry.path}-${idx}`} className={`diff-entry-row vt-diff-${entry.kind}`}>
                        <span className={`vt-diff-badge vt-diff-badge-${entry.kind}`}>{entry.kind}</span>
                        <span className="tag-code">{entry.path || "(root)"}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="detail-section">
              <h4 className="sub-heading">Direct Local Causes ({selectedEvent.causes.length})</h4>
              {selectedEvent.causes.length === 0 ? (
                <div className="vt-muted">
                  {selectedEvent.parentOperationId !== undefined
                    ? `Spawned inside parent op #${selectedEvent.parentOperationId}`
                    : "Root / direct invocation"}
                </div>
              ) : (
                <div className="cause-list">
                  {selectedEvent.causes.map((c, idx) => (
                    <span key={idx} className="cause-chip">
                      {describeExecutionCause(c, hookNamesByModel)}
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="detail-section">
              <h4 className="sub-heading">Raw Event Payload</h4>
              <ValueTreeView
                value={selectedEvent}
                defaultExpandDepth={2}
                onSelectModel={onSelectModel}
              />
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}
