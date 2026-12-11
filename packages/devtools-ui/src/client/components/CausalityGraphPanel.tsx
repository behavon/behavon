import { EditorButton } from "./EditorButton.js";
import { useMemo, useState, type ReactElement } from "react";
import type {
  CausalityGraph,
  EvaluationRecord,
  InspectionEvent,
  ModelId,
  OperationId,
  RecordedModelSummary,
  SignalInvocationRecord,
} from "behavon/inspector";
import { causalityNodeLabel, layoutCausalityDag } from "../layout/graph-layout.js";
import {
  layoutCausalitySequence,
  layoutCausalityTiming,
  type TimingStateKind,
} from "../layout/uml-diagrams-layout.js";
import {
  summarizeEventLine,
  type CausalityDiagramMode,
} from "../models/inspector-model.js";
import { describeExecutionCause, ValueTreeView } from "./ValueTreeView.js";
import type { HookNamesByModel } from "../models/hook-names.js";

export interface CausalityGraphPanelProps {
  readonly graph: CausalityGraph | undefined;
  readonly hookNamesByModel?: HookNamesByModel;
  readonly rootOperationId: OperationId | null;
  readonly direction: "backward" | "forward";
  readonly viewMode: CausalityDiagramMode;
  readonly timingCompressGaps: boolean;
  readonly selectedOperationId: OperationId | null;
  readonly models: readonly RecordedModelSummary[];
  readonly evaluations: readonly EvaluationRecord[];
  readonly signals: readonly SignalInvocationRecord[];
  readonly events: readonly InspectionEvent[];
  readonly onTraceOperation: (operationId: OperationId, direction: "backward" | "forward") => void;
  readonly onSelectNode: (operationId: OperationId | null) => void;
  readonly onViewModeChange: (mode: CausalityDiagramMode) => void;
  readonly onTimingCompressGapsChange: (compress: boolean) => void;
  readonly onSelectModel: (modelId: ModelId) => void;
}

function truncateSvgText(text: string, maxChars: number): string {
  return text.length <= maxChars ? text : `${text.slice(0, Math.max(1, maxChars - 1))}…`;
}

function timingSegmentFill(state: TimingStateKind): {
  readonly fill: string;
  readonly stroke: string;
  readonly text: string;
} {
  switch (state) {
    case "idle":
      return { fill: "transparent", stroke: "transparent", text: "var(--text-2)" };
    case "dispatch":
      return {
        fill: "var(--timing-dispatch-bg)",
        stroke: "var(--accent)",
        text: "var(--timing-dispatch-text)",
      };
    case "queued":
      return {
        fill: "var(--timing-queued-bg)",
        stroke: "var(--amber)",
        text: "var(--timing-queued-text)",
      };
    case "evaluating":
      return {
        fill: "var(--timing-eval-bg)",
        stroke: "var(--green)",
        text: "var(--timing-eval-text)",
      };
    case "effect":
      return {
        fill: "var(--timing-effect-bg)",
        stroke: "var(--violet)",
        text: "var(--timing-effect-text)",
      };
    case "async-pending":
      return {
        fill: "var(--timing-async-bg)",
        stroke: "var(--pink)",
        text: "var(--timing-async-text)",
      };
    case "async-done":
      return {
        fill: "var(--timing-done-bg)",
        stroke: "var(--cyan)",
        text: "var(--timing-done-text)",
      };
    case "error":
      return {
        fill: "var(--timing-err-bg)",
        stroke: "var(--red)",
        text: "var(--timing-err-text)",
      };
  }
}

export function CausalityGraphPanel({
  graph,
  hookNamesByModel,
  rootOperationId,
  direction,
  viewMode,
  timingCompressGaps,
  selectedOperationId,
  models,
  evaluations,
  signals,
  events,
  onTraceOperation,
  onSelectNode,
  onViewModeChange,
  onTimingCompressGapsChange,
  onSelectModel,
}: CausalityGraphPanelProps): ReactElement {
  const [manualOpInput, setManualOpInput] = useState("");
  const [manualOpInvalid, setManualOpInvalid] = useState(false);
  const [zoom, setZoom] = useState(1);

  const dagLayout = useMemo(
    () =>
      viewMode === "dag" && graph !== undefined ? layoutCausalityDag(graph) : undefined,
    [viewMode, graph],
  );

  const sequenceLayout = useMemo(
    () =>
      viewMode === "sequence" && graph !== undefined
        ? layoutCausalitySequence(graph, models)
        : undefined,
    [viewMode, graph, models],
  );

  const timingLayout = useMemo(
    () =>
      viewMode === "timing" && graph !== undefined
        ? layoutCausalityTiming(graph, models, { compressGaps: timingCompressGaps })
        : undefined,
    [viewMode, graph, models, timingCompressGaps],
  );

  const externalOps = useMemo(() => {
    const seen = new Set<OperationId>();
    const list: Array<{ readonly operationId: OperationId; readonly label: string }> = [];
    for (let i = events.length - 1; i >= 0 && list.length < 15; i -= 1) {
      const ev = events[i]!;
      if (ev.type === "external-operation" && !seen.has(ev.operationId)) {
        seen.add(ev.operationId);
        list.push({ operationId: ev.operationId, label: `[${ev.source}] ${ev.label}` });
      }
    }
    return list;
  }, [events]);

  const activeNode = useMemo(() => {
    if (graph === undefined || graph.nodes.length === 0) return undefined;
    if (selectedOperationId !== null) {
      const exact = graph.nodes.find((n) => n.operationId === selectedOperationId);
      if (exact !== undefined) return exact;
    }
    return (
      graph.nodes.find((n) => n.operationId === graph.rootOperationId) ??
      graph.nodes[graph.nodes.length - 1]
    );
  }, [graph, selectedOperationId]);

  const graphOperationIds = useMemo(
    () => new Set<OperationId>(graph?.nodes.map((n) => n.operationId) ?? []),
    [graph],
  );

  const handleManualTrace = () => {
    // An operation ID is a positive whole number; a leading # is accepted because the panel prints IDs as "op #12".
    const text = manualOpInput.trim().replace(/^#/, "");
    const parsed = /^[1-9]\d*$/.test(text) ? Number(text) : Number.NaN;
    if (!Number.isSafeInteger(parsed)) {
      setManualOpInvalid(true);
      return;
    }
    setManualOpInvalid(false);
    onTraceOperation(parsed, direction);
  };

  const hasGraphNodes = graph !== undefined && graph.nodes.length > 0;

  return (
    <div className="split-panel" data-testid="causality-panel">
      <div className="split-main">
        <div className="toolbar">
          <div className="toolbar-inputs">
            <div className="segmented" role="group" aria-label="Causality diagram mode">
              <button
                type="button"
                data-testid="causality-mode-dag"
                className={`seg-btn ${viewMode === "dag" ? "active" : ""}`}
                onClick={() => onViewModeChange("dag")}
              >
                DAG
              </button>
              <button
                type="button"
                data-testid="causality-mode-sequence"
                className={`seg-btn ${viewMode === "sequence" ? "active" : ""}`}
                onClick={() => onViewModeChange("sequence")}
              >
                UML Sequence
              </button>
              <button
                type="button"
                data-testid="causality-mode-timing"
                className={`seg-btn ${viewMode === "timing" ? "active" : ""}`}
                onClick={() => onViewModeChange("timing")}
              >
                UML Timing
              </button>
            </div>

            <div className="segmented">
              <button
                type="button"
                className={`seg-btn ${rootOperationId !== null && direction === "backward" ? "active" : ""}`}
                disabled={rootOperationId === null}
                onClick={() => {
                  if (rootOperationId !== null) onTraceOperation(rootOperationId, "backward");
                }}
              >
                Backward — Why?
              </button>
              <button
                type="button"
                className={`seg-btn ${rootOperationId !== null && direction === "forward" ? "active" : ""}`}
                disabled={rootOperationId === null}
                onClick={() => {
                  if (rootOperationId !== null) onTraceOperation(rootOperationId, "forward");
                }}
              >
                Forward — Impact
              </button>
            </div>

            <select
              className="select-compact"
              aria-label="Quick pick operation to trace"
              value=""
              onChange={(e) => {
                const op = Number(e.target.value);
                if (Number.isInteger(op) && op >= 1) onTraceOperation(op, direction);
              }}
            >
              <option value="">Jump to recent operation…</option>
              {signals.length > 0 && (
                <optgroup label="Recent Signals">
                  {[...signals].reverse().slice(0, 12).map((sig) => (
                    <option key={`sig-${sig.operationId}`} value={sig.operationId}>
                      op #{sig.operationId} · Model#{sig.modelId}.{sig.signal}
                    </option>
                  ))}
                </optgroup>
              )}
              {evaluations.length > 0 && (
                <optgroup label="Recent Model Evaluations">
                  {[...evaluations].reverse().slice(0, 15).map((ev) => (
                    <option key={`ev-${ev.operationId}`} value={ev.operationId}>
                      op #{ev.operationId} · {ev.modelName}#{ev.modelId} ({ev.outcome})
                    </option>
                  ))}
                </optgroup>
              )}
              {externalOps.length > 0 && (
                <optgroup label="External / behavon-query Operations">
                  {externalOps.map((ext) => (
                    <option key={`ext-${ext.operationId}`} value={ext.operationId}>
                      op #{ext.operationId} · {ext.label}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>

            <div className="inline-group">
              <input
                type="text"
                className="input-compact input-narrow"
                placeholder={rootOperationId !== null ? `op #${rootOperationId}` : "op #id"}
                aria-label="Operation ID"
                value={manualOpInput}
                aria-invalid={manualOpInvalid ? true : undefined}
                onChange={(e) => {
                  setManualOpInput(e.target.value);
                  setManualOpInvalid(false);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleManualTrace();
                }}
              />
              <button type="button" className="btn-secondary" onClick={handleManualTrace}>
                Trace
              </button>
              {manualOpInvalid && (
                <span role="alert" className="vt-err" data-testid="trace-error">
                  Enter an operation ID: a positive whole number such as 12.
                </span>
              )}
            </div>

            {viewMode === "timing" && (
              <label className="checkbox-inline">
                <input
                  type="checkbox"
                  data-testid="timing-compress-gaps"
                  checked={timingCompressGaps}
                  onChange={(e) => onTimingCompressGapsChange(e.target.checked)}
                />
                <span>Compress Idle Gaps</span>
              </label>
            )}

            <div className="zoom-controls">
              <button
                type="button"
                className="pill-btn"
                onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.15).toFixed(2))))}
              >
                −
              </button>
              <button type="button" className="pill-btn" onClick={() => setZoom(1)}>
                {Math.round(zoom * 100)}%
              </button>
              <button
                type="button"
                className="pill-btn"
                onClick={() => setZoom((z) => Math.min(1.75, Number((z + 0.15).toFixed(2))))}
              >
                +
              </button>
            </div>
          </div>

          {viewMode === "dag" ? (
            <div className="graph-legend">
              <span className="legend-dot dot-signal">Signal/Slot</span>
              <span className="legend-dot dot-state">State/Tx</span>
              <span className="legend-dot dot-eval">Eval/Commit</span>
              <span className="legend-dot dot-effect">Effect/Snapshot</span>
              <span className="legend-dot dot-async">Future/Resource/Machine</span>
              <span className="legend-dot dot-external">External / behavon-query</span>
              <span className="legend-dot dot-boundary">External/Unobserved Boundary</span>
            </div>
          ) : viewMode === "sequence" ? (
            <div className="graph-legend">
              <span className="legend-dot dot-signal">━━▶ Sync Signal / Slot</span>
              <span className="legend-dot dot-boundary">╌╌▷ Return</span>
              <span className="legend-dot dot-external">╌╌▶ Async / Store / Snapshot</span>
              <span className="legend-dot dot-eval">█ Evaluation Activation</span>
              <span className="legend-dot dot-state">── Microtask Flush Boundary</span>
            </div>
          ) : (
            <div className="graph-legend">
              <span className="legend-dot dot-signal">Dispatch (High)</span>
              <span className="legend-dot dot-state">Queued Wait (Mid)</span>
              <span className="legend-dot dot-eval">Evaluating (High)</span>
              <span className="legend-dot dot-effect">Effect / Publish</span>
              <span className="legend-dot dot-external">Async / External</span>
              {timingLayout !== undefined && (
                <span className="tag-muted">
                  Total elapsed: {timingLayout.totalDurationMs.toFixed(2)}ms
                </span>
              )}
            </div>
          )}
        </div>

        <div className="graph-canvas-wrap">
          {!hasGraphNodes ? (
            <div className="empty-panel">
              Choose an Evaluation, Signal, or Timeline event (or enter an Operation #id above) to visualize its Causality DAG, UML Sequence, or UML Timing diagram.
            </div>
          ) : viewMode === "dag" && dagLayout !== undefined ? (
            <svg
              className="dag-svg"
              data-testid="causality-dag-svg"
              width={dagLayout.width * zoom}
              height={dagLayout.height * zoom}
              viewBox={`0 0 ${dagLayout.width} ${dagLayout.height}`}
            >
              <defs>
                <marker
                  id="dag-arrow"
                  viewBox="0 0 10 10"
                  refX="9"
                  refY="5"
                  markerWidth="7"
                  markerHeight="7"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="#7c8aa5" />
                </marker>
                <marker
                  id="dag-arrow-ext"
                  viewBox="0 0 10 10"
                  refX="9"
                  refY="5"
                  markerWidth="7"
                  markerHeight="7"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="#22d3ee" />
                </marker>
              </defs>

              {dagLayout.edges.map((edge) => {
                const isExternal = edge.relation === "external-origin" || edge.relation === "boundary";
                const isDashed =
                  edge.relation === "async-origin" ||
                  edge.relation === "external-origin" ||
                  edge.relation === "boundary";
                return (
                  <g key={edge.key}>
                    <path
                      d={edge.path}
                      fill="none"
                      stroke={isExternal ? "#22d3ee" : "#64748b"}
                      strokeWidth={edge.relation === "cause" || edge.relation === "external-origin" ? 2 : 1.5}
                      strokeDasharray={isDashed ? "5 3" : undefined}
                      markerEnd={isExternal ? "url(#dag-arrow-ext)" : "url(#dag-arrow)"}
                    />
                    <text
                      x={edge.labelX}
                      y={edge.labelY}
                      textAnchor="middle"
                      className="svg-edge-label"
                    >
                      {edge.label}
                    </text>
                  </g>
                );
              })}

              {dagLayout.nodes.map((pNode) => {
                const isSelected =
                  pNode.operationId !== undefined &&
                  pNode.operationId === activeNode?.operationId;
                return (
                  <g
                    key={pNode.key}
                    data-testid={
                      pNode.operationId !== undefined
                        ? `dag-node-${pNode.operationId}`
                        : `dag-boundary-${pNode.key}`
                    }
                    transform={`translate(${pNode.x}, ${pNode.y})`}
                    className={`svg-node svg-cat-${pNode.category} ${isSelected ? "svg-node-selected" : ""} ${pNode.isRoot ? "svg-node-root" : ""}`}
                    onClick={() => {
                      if (pNode.operationId !== undefined) {
                        onSelectNode(pNode.operationId);
                      }
                    }}
                  >
                    <title>{pNode.label}</title>
                    <rect
                      width={pNode.width}
                      height={pNode.height}
                      rx={10}
                      ry={10}
                      strokeDasharray={pNode.kind === "boundary" ? "5 3" : undefined}
                    />
                    <text x={12} y={26} className="svg-node-title">
                      {truncateSvgText(pNode.label, 38)}
                    </text>
                    <text x={12} y={48} className="svg-node-sub">
                      {truncateSvgText(pNode.subLabel, 40)}
                    </text>
                  </g>
                );
              })}
            </svg>
          ) : viewMode === "sequence" && sequenceLayout !== undefined ? (
            <svg
              className="dag-svg"
              data-testid="causality-sequence-svg"
              width={sequenceLayout.width * zoom}
              height={sequenceLayout.height * zoom}
              viewBox={`0 0 ${sequenceLayout.width} ${sequenceLayout.height}`}
            >
              <defs>
                <marker
                  id="seq-arrow-sync"
                  viewBox="0 0 10 10"
                  refX="9"
                  refY="5"
                  markerWidth="7"
                  markerHeight="7"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="#38bdf8" />
                </marker>
                <marker
                  id="seq-arrow-return"
                  viewBox="0 0 10 10"
                  refX="9"
                  refY="5"
                  markerWidth="7"
                  markerHeight="7"
                  orient="auto-start-reverse"
                >
                  <path d="M 1 1 L 9 5 L 1 9" fill="none" stroke="#94a3b8" strokeWidth="1.5" />
                </marker>
                <marker
                  id="seq-arrow-async"
                  viewBox="0 0 10 10"
                  refX="9"
                  refY="5"
                  markerWidth="7"
                  markerHeight="7"
                  orient="auto-start-reverse"
                >
                  <path d="M 1 1 L 9 5 L 1 9" fill="none" stroke="#22d3ee" strokeWidth="1.7" />
                </marker>
                <marker
                  id="seq-arrow-error"
                  viewBox="0 0 10 10"
                  refX="9"
                  refY="5"
                  markerWidth="7"
                  markerHeight="7"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="#f87171" />
                </marker>
              </defs>

              {/* Lifeline headers & vertical dashed stems */}
              {sequenceLayout.lifelines.map((ll) => {
                const boxX = ll.centerX - ll.headerWidth / 2;
                const strokeColor =
                  ll.kind === "model"
                    ? "#38bdf8"
                    : ll.kind === "external-source"
                      ? "#22d3ee"
                      : "#64748b";
                return (
                  <g key={ll.key} data-testid={`seq-lifeline-${ll.key}`}>
                    <line
                      x1={ll.centerX}
                      y1={ll.topY + 48}
                      x2={ll.centerX}
                      y2={ll.bottomY}
                      stroke="var(--svg-line)"
                      strokeWidth={1.5}
                      strokeDasharray="6 5"
                    />
                    <g
                      className={ll.modelId !== undefined ? "svg-node" : undefined}
                      onClick={() => {
                        if (ll.modelId !== undefined) onSelectModel(ll.modelId);
                      }}
                    >
                      <rect
                        x={boxX}
                        y={ll.topY}
                        width={ll.headerWidth}
                        height={46}
                        rx={8}
                        ry={8}
                        fill="var(--svg-surface)"
                        stroke={strokeColor}
                        strokeWidth={1.6}
                      />
                      <text
                        x={ll.centerX}
                        y={ll.topY + 20}
                        textAnchor="middle"
                        className="svg-node-title"
                      >
                        {truncateSvgText(ll.label, 22)}
                      </text>
                      <text
                        x={ll.centerX}
                        y={ll.topY + 36}
                        textAnchor="middle"
                        className="svg-node-sub"
                      >
                        {truncateSvgText(ll.subLabel, 24)}
                      </text>
                    </g>
                  </g>
                );
              })}

              {/* Microtask Scheduler Flush dividers */}
              {sequenceLayout.dividers.map((div) => (
                <g key={div.key}>
                  <line
                    x1={32}
                    y1={div.y}
                    x2={sequenceLayout.width - 32}
                    y2={div.y}
                    stroke="rgba(251, 191, 36, 0.45)"
                    strokeWidth={1.2}
                    strokeDasharray="8 5"
                  />
                  <rect
                    x={sequenceLayout.width / 2 - 116}
                    y={div.y - 10}
                    width={232}
                    height={20}
                    rx={10}
                    fill="var(--svg-pill)"
                    stroke="rgba(251, 191, 36, 0.55)"
                  />
                  <text
                    x={sequenceLayout.width / 2}
                    y={div.y + 4}
                    textAnchor="middle"
                    fill="var(--amber)"
                    className="svg-edge-label"
                  >
                    {div.label}
                  </text>
                </g>
              ))}

              {/* Activation Bars */}
              {sequenceLayout.activations.map((bar) => {
                const selected = bar.operationId === activeNode?.operationId;
                const fill =
                  bar.category === "evaluation"
                    ? "rgba(52, 211, 153, 0.28)"
                    : bar.category === "error"
                      ? "rgba(248, 113, 113, 0.32)"
                      : bar.category === "external"
                        ? "rgba(34, 211, 238, 0.28)"
                        : "rgba(56, 189, 248, 0.28)";
                const stroke =
                  selected
                    ? "var(--svg-selection)"
                    : bar.category === "evaluation"
                      ? "#34d399"
                      : bar.category === "error"
                        ? "#f87171"
                        : bar.category === "external"
                          ? "#22d3ee"
                          : "#38bdf8";
                return (
                  <g
                    key={bar.key}
                    data-testid={`seq-act-${bar.operationId}`}
                    className="svg-node"
                    onClick={() => onSelectNode(bar.operationId)}
                  >
                    <title>{`op #${bar.operationId}: ${bar.label}`}</title>
                    <rect
                      x={bar.x}
                      y={bar.y}
                      width={bar.width}
                      height={bar.height}
                      rx={3}
                      fill={fill}
                      stroke={stroke}
                      strokeWidth={selected ? 2.2 : 1.4}
                    />
                  </g>
                );
              })}

              {/* Messages (sync calls, returns, async notifications, self-calls) */}
              {sequenceLayout.messages.map((msg) => {
                const selected = msg.operationId === activeNode?.operationId;
                const stroke =
                  msg.style === "error"
                    ? "#f87171"
                    : msg.style === "return"
                      ? "#94a3b8"
                      : msg.style === "async"
                        ? "#22d3ee"
                        : "#38bdf8";
                const marker =
                  msg.style === "error"
                    ? "url(#seq-arrow-error)"
                    : msg.style === "return"
                      ? "url(#seq-arrow-return)"
                      : msg.style === "async"
                        ? "url(#seq-arrow-async)"
                        : "url(#seq-arrow-sync)";
                const dashed = msg.style === "return" || msg.style === "async" ? "5 3" : undefined;
                const fullText =
                  msg.durationLabel !== undefined
                    ? `${msg.label} (${msg.durationLabel})`
                    : msg.label;

                if (msg.isSelf) {
                  const loopW = 42;
                  const loopH = 16;
                  const d = `M ${msg.fromX + 6} ${msg.y} L ${msg.fromX + loopW} ${msg.y} L ${msg.fromX + loopW} ${msg.y + loopH} L ${msg.fromX + 8} ${msg.y + loopH}`;
                  return (
                    <g
                      key={msg.key}
                      data-testid={`seq-msg-${msg.operationId}`}
                      className="svg-node"
                      onClick={() => onSelectNode(msg.operationId)}
                    >
                      <title>{`op #${msg.operationId}: ${fullText}`}</title>
                      <path
                        d={d}
                        fill="none"
                        stroke={stroke}
                        strokeWidth={selected ? 2.4 : 1.7}
                        strokeDasharray={dashed}
                        markerEnd={marker}
                      />
                      <text
                        x={msg.fromX + loopW + 6}
                        y={msg.y + 11}
                        fill={selected ? "var(--svg-selection)" : stroke}
                        className="svg-edge-label"
                      >
                        {truncateSvgText(fullText, 36)}
                      </text>
                    </g>
                  );
                }

                const dir = msg.toX >= msg.fromX ? 1 : -1;
                const x1 = msg.fromX + dir * 6;
                const x2 = msg.toX - dir * 7;
                const midX = (x1 + x2) / 2;
                return (
                  <g
                    key={msg.key}
                    data-testid={`seq-msg-${msg.operationId}`}
                    className="svg-node"
                    onClick={() => onSelectNode(msg.operationId)}
                  >
                    <title>{`op #${msg.operationId}: ${fullText}`}</title>
                    <line
                      x1={x1}
                      y1={msg.y}
                      x2={x2}
                      y2={msg.y}
                      stroke={stroke}
                      strokeWidth={selected ? 2.5 : 1.75}
                      strokeDasharray={dashed}
                      markerEnd={marker}
                    />
                    <text
                      x={midX}
                      y={msg.y - 6}
                      textAnchor="middle"
                      fill={selected ? "var(--svg-selection)" : stroke}
                      className="svg-edge-label"
                    >
                      {truncateSvgText(fullText, 38)}
                    </text>
                  </g>
                );
              })}

              {/* Internal lifeline action pills (state enqueue, tx commit/rollback, eval outcome, future/resource) */}
              {sequenceLayout.notes.map((note) => {
                const selected = note.operationId === activeNode?.operationId;
                const pillW = Math.min(204, Math.max(118, note.label.length * 6.4 + 18));
                const stroke =
                  selected
                    ? "var(--svg-selection)"
                    : note.category === "tx-rollback"
                      ? "#f87171"
                      : note.category === "tx-commit"
                        ? "#34d399"
                        : note.category === "state"
                          ? "#fbbf24"
                          : note.category === "snapshot"
                            ? "#a78bfa"
                            : "#22d3ee";
                return (
                  <g
                    key={note.key}
                    data-testid={`seq-note-${note.operationId}`}
                    className="svg-node"
                    onClick={() => onSelectNode(note.operationId)}
                  >
                    <title>{`op #${note.operationId}: ${note.label}`}</title>
                    <rect
                      x={note.lifelineX - pillW / 2}
                      y={note.y - 10}
                      width={pillW}
                      height={20}
                      rx={5}
                      fill="var(--svg-pill)"
                      stroke={stroke}
                      strokeWidth={selected ? 2 : 1.2}
                    />
                    <text
                      x={note.lifelineX}
                      y={note.y + 3.5}
                      textAnchor="middle"
                      fill={stroke}
                      className="svg-edge-label"
                    >
                      {truncateSvgText(note.label, 31)}
                    </text>
                  </g>
                );
              })}
            </svg>
          ) : timingLayout !== undefined ? (
            <svg
              className="dag-svg"
              data-testid="causality-timing-svg"
              width={timingLayout.width * zoom}
              height={timingLayout.height * zoom}
              viewBox={`0 0 ${timingLayout.width} ${timingLayout.height}`}
            >
              <defs>
                <marker
                  id="tim-arrow"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="#cbd5e1" />
                </marker>
              </defs>

              {/* Top & Bottom Time Ruler */}
              <line
                x1={timingLayout.plotLeft}
                y1={timingLayout.rulerTopY}
                x2={timingLayout.plotRight}
                y2={timingLayout.rulerTopY}
                stroke="var(--svg-line)"
                strokeWidth={1.3}
              />
              <line
                x1={timingLayout.plotLeft}
                y1={timingLayout.rulerBottomY}
                x2={timingLayout.plotRight}
                y2={timingLayout.rulerBottomY}
                stroke="var(--svg-line)"
                strokeWidth={1.3}
              />

              {timingLayout.ticks.map((tick) => (
                <g key={tick.key}>
                  <line
                    x1={tick.x}
                    y1={timingLayout.rulerTopY - 5}
                    x2={tick.x}
                    y2={timingLayout.rulerBottomY + 5}
                    stroke="rgba(51, 65, 85, 0.45)"
                    strokeWidth={1}
                    strokeDasharray="3 4"
                  />
                  <text
                    x={tick.x}
                    y={timingLayout.rulerTopY - 9}
                    textAnchor="middle"
                    className="svg-edge-label"
                  >
                    {tick.label}
                  </text>
                  <text
                    x={tick.x}
                    y={timingLayout.rulerBottomY + 18}
                    textAnchor="middle"
                    className="svg-edge-label"
                  >
                    {tick.label}
                  </text>
                </g>
              ))}

              {/* Compressed idle gap indicators */}
              {timingLayout.gapBreaks.map((gap) => (
                <g key={gap.key}>
                  <rect
                    x={gap.x - 38}
                    y={timingLayout.rulerTopY - 20}
                    width={76}
                    height={16}
                    rx={4}
                    fill="var(--svg-pill)"
                    stroke="#475569"
                  />
                  <text
                    x={gap.x}
                    y={timingLayout.rulerTopY - 9}
                    textAnchor="middle"
                    fill="var(--amber)"
                    className="svg-edge-label"
                  >
                    {gap.label}
                  </text>
                </g>
              ))}

              {/* Swimlane Tracks + State Ribbons + UML Digital Step Waveform */}
              {timingLayout.tracks.map((track) => {
                const yHigh = track.y + 18;
                const yMid = track.y + 42;
                const yLow = track.y + 66;
                return (
                  <g key={track.key} data-testid={`timing-track-${track.key}`}>
                    {/* Track container */}
                    <rect
                      x={12}
                      y={track.y}
                      width={timingLayout.plotRight - 12}
                      height={track.height}
                      rx={8}
                      fill="var(--svg-track-bg)"
                      stroke="var(--border)"
                      strokeWidth={1.2}
                    />
                    {/* Track left header */}
                    <g
                      className={track.modelId !== undefined ? "svg-node" : undefined}
                      onClick={() => {
                        if (track.modelId !== undefined) onSelectModel(track.modelId);
                      }}
                    >
                      <text x={22} y={track.y + 28} className="svg-node-title">
                        {truncateSvgText(track.label, 20)}
                      </text>
                      <text x={22} y={track.y + 46} className="svg-node-sub">
                        {truncateSvgText(track.subLabel, 22)}
                      </text>
                    </g>
                    {/* Level labels (ACT / QUE / IDL) */}
                    <text x={timingLayout.headerWidth - 8} y={yHigh + 3} textAnchor="end" className="svg-timing-lvl">
                      ACT
                    </text>
                    <text x={timingLayout.headerWidth - 8} y={yMid + 3} textAnchor="end" className="svg-timing-lvl">
                      QUE
                    </text>
                    <text x={timingLayout.headerWidth - 8} y={yLow + 3} textAnchor="end" className="svg-timing-lvl">
                      IDL
                    </text>
                    <line
                      x1={timingLayout.headerWidth}
                      y1={track.y}
                      x2={timingLayout.headerWidth}
                      y2={track.y + track.height}
                      stroke="var(--svg-line)"
                    />

                    {/* Subtle horizontal level guide lines */}
                    <line x1={timingLayout.plotLeft} y1={yHigh} x2={timingLayout.plotRight} y2={yHigh} stroke="rgba(51, 65, 85, 0.35)" strokeDasharray="2 4" />
                    <line x1={timingLayout.plotLeft} y1={yMid} x2={timingLayout.plotRight} y2={yMid} stroke="rgba(51, 65, 85, 0.35)" strokeDasharray="2 4" />
                    <line x1={timingLayout.plotLeft} y1={yLow} x2={timingLayout.plotRight} y2={yLow} stroke="rgba(51, 65, 85, 0.5)" />

                    {/* Non-idle colored state segments */}
                    {track.segments.map((seg) => {
                      if (seg.state === "idle") return null;
                      const segW = Math.max(4, seg.x2 - seg.x1);
                      const colors = timingSegmentFill(seg.state);
                      const selected =
                        seg.operationId !== undefined &&
                        seg.operationId === activeNode?.operationId;
                      const boxTop = seg.level === 2 ? track.y + 10 : track.y + 30;
                      const boxH = seg.level === 2 ? 56 : 36;
                      const maxChars = Math.floor((segW - 10) / 6.2);
                      return (
                        <g
                          key={seg.key}
                          data-testid={
                            seg.operationId !== undefined
                              ? `timing-seg-${seg.operationId}`
                              : undefined
                          }
                          className={seg.operationId !== undefined ? "svg-node" : undefined}
                          onClick={() => {
                            if (seg.operationId !== undefined) onSelectNode(seg.operationId);
                          }}
                        >
                          <title>
                            {seg.operationId !== undefined
                              ? `op #${seg.operationId}: ${seg.detail}`
                              : seg.detail}
                          </title>
                          <rect
                            x={seg.x1}
                            y={boxTop}
                            width={segW}
                            height={boxH}
                            rx={4}
                            fill={colors.fill}
                            stroke={selected ? "var(--svg-selection)" : colors.stroke}
                            strokeWidth={selected ? 2.2 : 1.1}
                            strokeDasharray={seg.state === "queued" ? "4 2" : undefined}
                          />
                          {maxChars >= 4 && (
                            <text
                              x={seg.x1 + segW / 2}
                              y={boxTop + boxH / 2 + 4}
                              textAnchor="middle"
                              fill={colors.text}
                              className="svg-edge-label"
                            >
                              {truncateSvgText(seg.label, maxChars)}
                            </text>
                          )}
                        </g>
                      );
                    })}

                    {/* Continuous UML Digital Step Waveform */}
                    <path
                      d={track.waveformPath}
                      fill="none"
                      stroke="var(--text-0)"
                      strokeWidth={1.8}
                      strokeOpacity={0.85}
                      pointerEvents="none"
                    />
                  </g>
                );
              })}

              {/* Cross-track causal transition arrows */}
              {timingLayout.arrows.map((arr) => (
                <g
                  key={arr.key}
                  className="svg-node"
                  onClick={() => onSelectNode(arr.toOperationId)}
                >
                  <title>{`op #${arr.fromOperationId} → op #${arr.toOperationId} (${arr.label})`}</title>
                  <path
                    d={`M ${arr.x1} ${arr.y1} C ${arr.x1 + 14} ${(arr.y1 + arr.y2) / 2}, ${arr.x2 - 14} ${(arr.y1 + arr.y2) / 2}, ${arr.x2} ${arr.y2}`}
                    fill="none"
                    stroke="rgba(203, 213, 225, 0.7)"
                    strokeWidth={1.35}
                    strokeDasharray={arr.isAsync ? "4 3" : undefined}
                    markerEnd="url(#tim-arrow)"
                  />
                </g>
              ))}
            </svg>
          ) : null}
        </div>
      </div>

      <aside className="split-detail">
        {activeNode === undefined ? (
          <div className="empty-hint">
            Click any item in the diagram to inspect its joined causes and coalesced events.
          </div>
        ) : (
          <div className="detail-scroll" data-testid="causality-node-detail">
            <h3 className="card-title">Operation #{activeNode.operationId}</h3>
            <p className="detail-headline">{causalityNodeLabel(activeNode)}</p>

            <div className="action-row">
              <button
                type="button"
                className="btn-primary"
                onClick={() => onTraceOperation(activeNode.operationId, "backward")}
              >
                Re-root Backward
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => onTraceOperation(activeNode.operationId, "forward")}
              >
                Re-root Forward
              </button>
              <EditorButton modelId={activeNode.modelId} />
              {activeNode.modelId !== undefined && (
                <button
                  type="button"
                  className="chip chip-model"
                  onClick={() => onSelectModel(activeNode.modelId!)}
                >
                  Inspect Model #{activeNode.modelId}
                </button>
              )}
            </div>

            <div className="detail-section">
              <h4 className="sub-heading">Joined Local Causes ({activeNode.causes.length})</h4>
              {activeNode.causes.length === 0 ? (
                <span className="vt-muted">No pending causes (root or parent-frame operation).</span>
              ) : (
                <div className="cause-list">
                  {activeNode.causes.map((c, idx) => (
                    <span key={idx} className="cause-chip">
                      {describeExecutionCause(c, hookNamesByModel)}
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="detail-section">
              <h4 className="sub-heading">
                Direct Upstream Operations ({activeNode.directCauseOperationIds.length})
              </h4>
              <div className="chip-wrap">
                {activeNode.directCauseOperationIds.length === 0 ? (
                  <span className="vt-muted">none</span>
                ) : (
                  activeNode.directCauseOperationIds.map((upId) => {
                    const inGraph = graphOperationIds.has(upId);
                    return (
                      <button
                        key={upId}
                        type="button"
                        className={inGraph ? "chip" : "chip chip-retrace"}
                        data-in-graph={inGraph ? "true" : "false"}
                        title={inGraph ? undefined : "Not in the current trace. Click to trace from this operation."}
                        onClick={() => (inGraph ? onSelectNode(upId) : onTraceOperation(upId, direction))}
                      >
                        ← op #{upId}{inGraph ? "" : " ↻"}
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            <div className="detail-section">
              <h4 className="sub-heading">
                Direct Downstream Effects ({activeNode.directEffectOperationIds.length})
              </h4>
              <div className="chip-wrap">
                {activeNode.directEffectOperationIds.length === 0 ? (
                  <span className="vt-muted">none</span>
                ) : (
                  activeNode.directEffectOperationIds.map((downId) => {
                    const inGraph = graphOperationIds.has(downId);
                    return (
                      <button
                        key={downId}
                        type="button"
                        className={inGraph ? "chip" : "chip chip-retrace"}
                        data-in-graph={inGraph ? "true" : "false"}
                        title={inGraph ? undefined : "Not in the current trace. Click to trace from this operation."}
                        onClick={() => (inGraph ? onSelectNode(downId) : onTraceOperation(downId, direction))}
                      >
                        op #{downId} →{inGraph ? "" : " ↻"}
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            <div className="detail-section">
              <h4 className="sub-heading">
                Coalesced Events in op #{activeNode.operationId} ({activeNode.events.length})
              </h4>
              {activeNode.events.map((ev) => (
                <div key={ev.sequence} className="sub-card">
                  <div className="hook-tags">
                    <span className="tag-code">seq #{ev.sequence}</span>
                    <span className="tag-muted">{ev.type}</span>
                  </div>
                  <div className="sub-card-line">{summarizeEventLine(ev, hookNamesByModel)}</div>
                  <ValueTreeView value={ev} defaultExpandDepth={1} onSelectModel={onSelectModel} />
                </div>
              ))}
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}
