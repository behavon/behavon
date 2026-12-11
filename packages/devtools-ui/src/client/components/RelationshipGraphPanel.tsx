import { EditorButton } from "./EditorButton.js";
import { useLayoutEffect, useMemo, useRef, useState, type ReactElement } from "react";
import type {
  ModelId,
  ModelRelation,
  OperationId,
  RelationshipGraph,
} from "behavon/inspector";
import {
  layoutRelationshipGraph,
  scrollToReveal,
  visibleRelationshipBadges,
  visibleRelationshipEdges,
  visibleRelationshipNodes,
  type PositionedRelationshipNode,
  type PositionedRelationshipEdge,
  type RelationshipGraphLayout,
} from "../layout/graph-layout.js";
import type {
  ModelActivityRole,
  RecentActivityOverlay,
} from "../models/recent-activity.js";
import { describeExecutionCause } from "./ValueTreeView.js";
import { formatHookSlot, lookupHookName, type HookNamesByModel } from "../models/hook-names.js";

export interface RelationshipGraphPanelProps {
  readonly graph: RelationshipGraph;
  readonly hookNamesByModel?: HookNamesByModel;
  readonly selectedModelId: ModelId | null;
  readonly neighborhoodOnly: boolean;
  readonly enabledKinds: readonly ModelRelation["kind"][];
  readonly showActivityOverlay: boolean;
  readonly recentActivity: RecentActivityOverlay;
  readonly onSelectModel: (modelId: ModelId) => void;
  readonly onOpenInInspector: (modelId: ModelId) => void;
  readonly onOpenSignalStructure?: (modelId: ModelId) => void;
  readonly onNeighborhoodOnlyChange: (onlyNeighborhood: boolean) => void;
  readonly onToggleKind: (kind: ModelRelation["kind"]) => void;
  readonly onShowActivityOverlayChange: (enabled: boolean) => void;
  readonly onTraceOperation: (operationId: OperationId, direction: "backward" | "forward") => void;
}

const RELATION_KIND_ITEMS: readonly {
  readonly kind: ModelRelation["kind"];
  readonly label: string;
  readonly color: string;
}[] = [
  { kind: "observation", label: "useModel (Observation · non-owning)", color: "var(--green)" },
  { kind: "port-reference", label: "usePort (Interface Ref)", color: "var(--violet)" },
  { kind: "connection", label: "useConnect (Signal → Slot + 3rd-party Owner)", color: "var(--accent)" },
  { kind: "snapshot-channel", label: "useSnapshot Channel", color: "var(--pink)" },
  { kind: "external-store", label: "External Store", color: "var(--amber)" },
  { kind: "listener", label: "useListen (Signal → Listener)", color: "var(--cyan)" },
  { kind: "rule-input", label: "useRules (Signal → Rules Input)", color: "var(--rel-rule-input)" },
];

function strokeForEdgeKind(kind: PositionedRelationshipEdge["kind"]): string {
  switch (kind) {
    case "observation":
      return "var(--green)";
    case "port-reference":
      return "var(--violet)";
    case "connection":
      return "var(--accent)";
    case "connection-owner":
      return "var(--text-2)";
    case "snapshot-channel":
      return "var(--pink)";
    case "listener":
      return "var(--cyan)";
    case "rule-input":
      return "var(--rel-rule-input)";
    case "external-store":
      return "var(--amber)";
  }
}

function dashForEdge(edge: PositionedRelationshipEdge): string | undefined {
  if (edge.kind === "listener") return "10 3 2 3";
  if (edge.kind === "rule-input") return "2 4";
  return edge.dashed ? "6 4" : undefined;
}

function truncateSvgText(value: string, maxChars: number): string {
  if (value.length <= maxChars) return value;
  return `${value.slice(0, Math.max(1, maxChars - 1))}…`;
}

function activityRoleSvgClass(role: ModelActivityRole): string {
  switch (role) {
    case "entry-commit":
    case "entry":
      return "svg-rel-entry";
    case "committed":
      return "svg-rel-committed";
    case "rolled-back":
    case "discarded":
      return "svg-rel-rollback";
    case "invoked":
      return "svg-rel-invoked";
  }
}

function activityRolePillClass(role: ModelActivityRole): string {
  switch (role) {
    case "entry-commit":
    case "entry":
      return "activity-pill-entry";
    case "committed":
      return "activity-pill-committed";
    case "rolled-back":
    case "discarded":
      return "activity-pill-rollback";
    case "invoked":
      return "activity-pill-invoked";
  }
}

function compactSvgRoleLabel(role: ModelActivityRole): string {
  switch (role) {
    case "entry-commit":
      return "ENTRY+COMMIT";
    case "entry":
      return "ENTRY";
    case "committed":
      return "UPDATED";
    case "rolled-back":
      return "ROLLBACK";
    case "discarded":
      return "DISCARD";
    case "invoked":
      return "CALLED";
  }
}

const INITIAL_SIDEBAR_RELATIONS_LIMIT = 100;

function RelationshipViewportLayers({
  layout,
  zoom,
  renderEdge,
  renderNode,
}: {
  readonly layout: RelationshipGraphLayout;
  readonly zoom: number;
  readonly renderEdge: (edge: PositionedRelationshipEdge) => ReactElement;
  readonly renderNode: (node: PositionedRelationshipNode) => ReactElement;
}): ReactElement {
  const layer = useRef<SVGGElement>(null);
  const [viewport, setViewport] = useState({ left: 0, top: 0, width: 0, height: 0 });
  const needsCulling =
    layout.nodes.length > 64 || layout.edges.length > 128 || layout.externalBadges.length > 64;

  useLayoutEffect(() => {
    const canvas = layer.current?.ownerSVGElement?.parentElement;
    if (!canvas || !needsCulling) return;
    const measure = () => {
      const { scrollLeft: left, scrollTop: top, clientWidth: width, clientHeight: height } = canvas;
      setViewport((prev) =>
        prev.left === left && prev.top === top && prev.width === width && prev.height === height
          ? prev
          : { left, top, width, height },
      );
    };
    measure();
    const resize = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(measure);
    resize?.observe(canvas);
    canvas.addEventListener("scroll", measure, { passive: true });
    return () => {
      resize?.disconnect();
      canvas.removeEventListener("scroll", measure);
    };
  }, [needsCulling, layout.width, layout.height, zoom]);

  const edges = visibleRelationshipEdges(layout.edges, viewport, zoom);
  const nodes = visibleRelationshipNodes(layout.nodes, viewport, zoom);
  const badges = visibleRelationshipBadges(layout.externalBadges, viewport, zoom);

  return (
    <g ref={layer}>
      {edges.map(renderEdge)}
      <g>{nodes.map(renderNode)}</g>
      {badges.map((badge) => (
        <text key={badge.key} x={badge.x} y={badge.y} className="svg-ext-badge">
          ◈ {badge.label}
        </text>
      ))}
    </g>
  );
}

export function RelationshipGraphPanel({
  graph,
  hookNamesByModel,
  selectedModelId,
  neighborhoodOnly,
  enabledKinds,
  showActivityOverlay,
  recentActivity,
  onSelectModel,
  onOpenInInspector,
  onOpenSignalStructure,
  onNeighborhoodOnlyChange,
  onToggleKind,
  onShowActivityOverlayChange,
  onTraceOperation,
}: RelationshipGraphPanelProps): ReactElement {
  const [zoom, setZoom] = useState(1);
  const [visibleEdgeLimit, setVisibleEdgeLimit] = useState(INITIAL_SIDEBAR_RELATIONS_LIMIT);
  const enabledSet = useMemo(() => new Set(enabledKinds), [enabledKinds]);

  const layout = useMemo(
    () =>
      layoutRelationshipGraph(graph, {
        selectedModelId,
        neighborhoodOnly,
        enabledKinds: enabledSet,
      }),
    [graph, selectedModelId, neighborhoodOnly, enabledSet],
  );

  // Show the selected Model with its self loops once per selection. A click inside the graph
  // records its Model first, so the canvas does not move under the pointer.
  const svgRef = useRef<SVGSVGElement>(null);
  const revealedId = useRef<ModelId | null>(null);
  useLayoutEffect(() => {
    if (selectedModelId === null) revealedId.current = null;
    if (selectedModelId === revealedId.current) return;
    const canvas = svgRef.current?.parentElement;
    const node = layout.nodes.find((n) => n.id === selectedModelId);
    if (!canvas || node === undefined) return;
    revealedId.current = selectedModelId;
    if (canvas.clientWidth === 0) return;
    const box = { left: node.x, top: node.y, right: node.x + node.width, bottom: node.y + node.height };
    for (const edge of layout.edges) {
      if (edge.fromId !== node.id || edge.toId !== node.id) continue;
      box.left = Math.min(box.left, edge.minX);
      box.top = Math.min(box.top, edge.minY);
      box.right = Math.max(box.right, edge.maxX);
    }
    const margin = 16;
    const { left, top } = scrollToReveal(
      { left: box.left - margin, top: box.top - margin, right: box.right + margin, bottom: box.bottom + margin },
      { left: canvas.scrollLeft, top: canvas.scrollTop, width: canvas.clientWidth, height: canvas.clientHeight },
      zoom,
    );
    canvas.scrollLeft = left;
    canvas.scrollTop = top;
  }, [layout, selectedModelId, zoom]);

  const activeConnSet = useMemo(
    () => new Set(recentActivity.activeConnectionIds),
    [recentActivity.activeConnectionIds],
  );
  const activeRuleInputSet = useMemo(
    () => new Set(recentActivity.activeRuleInputKeys),
    [recentActivity.activeRuleInputKeys],
  );
  const activePortSet = useMemo(
    () => new Set(recentActivity.activePortPairs),
    [recentActivity.activePortPairs],
  );
  const activeObsSet = useMemo(
    () => new Set(recentActivity.activeObservationPairs),
    [recentActivity.activeObservationPairs],
  );
  const activeSnapSet = useMemo(
    () => new Set(recentActivity.activeSnapshotOwnerIds),
    [recentActivity.activeSnapshotOwnerIds],
  );

  const overlayActive = showActivityOverlay && recentActivity.hasPostMountActivity;

  const isEdgeActiveInWave = (edge: PositionedRelationshipEdge): boolean => {
    if (!overlayActive) return false;
    if ((edge.kind === "connection" || edge.kind === "listener") && edge.connectionId !== undefined) {
      return activeConnSet.has(edge.connectionId);
    }
    if (edge.kind === "rule-input" && edge.ruleInputKey !== undefined) {
      return activeRuleInputSet.has(edge.ruleInputKey);
    }
    if (edge.kind === "port-reference" && edge.toId !== undefined) {
      return activePortSet.has(`${edge.fromId}->${edge.toId}`);
    }
    if (edge.kind === "observation" && edge.toId !== undefined) {
      return activeObsSet.has(`${edge.fromId}->${edge.toId}`);
    }
    if (edge.kind === "snapshot-channel") {
      return activeSnapSet.has(edge.fromId);
    }
    return false;
  };

  const selectedModel = graph.models.find((m) => m.id === selectedModelId);
  const selectedWaveActivity =
    selectedModelId !== null ? recentActivity.byModelId[selectedModelId] : undefined;
  const selectedLastKnown =
    selectedModelId !== null ? recentActivity.lastKnownByModelId[selectedModelId] : undefined;

  const waveParticipants = useMemo(() => {
    const entries = Object.values(recentActivity.byModelId);
    entries.sort((a, b) => {
      const rank = (r: ModelActivityRole): number =>
        r === "entry-commit" || r === "entry" ? 0 : r === "committed" ? 1 : r === "rolled-back" ? 2 : 3;
      return rank(a.role) - rank(b.role) || a.modelId - b.modelId;
    });
    return entries;
  }, [recentActivity.byModelId]);

  const modelNameOf = (id: ModelId): string =>
    graph.models.find((m) => m.id === id)?.name ?? `Model`;

  return (
    <div className="split-panel" data-testid="relationship-panel">
      <div className="split-main">
        <div className="toolbar">
          <div className="filter-pills">
            {RELATION_KIND_ITEMS.map((item) => {
              const active = enabledSet.has(item.kind);
              return (
                <button
                  key={item.kind}
                  type="button"
                  className={`pill-btn ${active ? "active" : ""}`}
                  style={active ? { borderColor: item.color } : undefined}
                  onClick={() => onToggleKind(item.kind)}
                >
                  <span
                    className="inline-color-dot"
                    style={{ backgroundColor: item.color }}
                  />
                  {item.label}
                </button>
              );
            })}
          </div>

          <div className="toolbar-inputs">
            <label className="checkbox-inline">
              <input
                type="checkbox"
                checked={showActivityOverlay}
                onChange={(e) => onShowActivityOverlayChange(e.target.checked)}
              />
              <span>Highlight latest activity &amp; causes</span>
            </label>

            <label className="checkbox-inline">
              <input
                type="checkbox"
                checked={neighborhoodOnly}
                onChange={(e) => onNeighborhoodOnlyChange(e.target.checked)}
              />
              <span>
                Focus neighborhood of selected Model
                {selectedModelId !== null ? ` (#${selectedModelId})` : ""}
              </span>
            </label>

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

          {showActivityOverlay && (
            <div className="wave-banner" data-testid="latest-wave-banner">
              {recentActivity.hasPostMountActivity ? (
                <>
                  <div className="wave-banner-head">
                    <span className="wave-label">Latest Request / Wave:</span>
                    <strong className="wave-trigger">
                      {recentActivity.waveTriggerLabel ?? "Recent update"}
                    </strong>
                    <span className="wave-legend">
                      <span className="activity-pill activity-pill-entry">▶ Entry</span>
                      <span className="activity-pill activity-pill-committed">● Updated</span>
                      <span className="activity-pill activity-pill-rollback">✕ Rollback/Discard</span>
                      <span className="activity-pill activity-pill-invoked">→ Called</span>
                    </span>
                    {recentActivity.waveOperationId !== null && (
                      <button
                        type="button"
                        className="trace-btn"
                        onClick={() =>
                          onTraceOperation(
                            recentActivity.waveOperationId!,
                            recentActivity.entryModelId !== null ? "forward" : "backward",
                          )
                        }
                      >
                        Trace Wave (DAG)
                      </button>
                    )}
                  </div>
                  <div className="wave-participants">
                    {waveParticipants.map((item) => (
                      <button
                        key={item.modelId}
                        type="button"
                        className={`wave-chip ${activityRolePillClass(item.role)} ${selectedModelId === item.modelId ? "wave-chip-selected" : ""}`}
                        title={item.headline}
                        onClick={() => onSelectModel(item.modelId)}
                      >
                        <strong>
                          {modelNameOf(item.modelId)} #{item.modelId}
                        </strong>
                        <span>{item.headline}</span>
                      </button>
                    ))}
                  </div>
                </>
              ) : (
                <div className="wave-banner-idle">
                  <span className="wave-label">Activity Overlay:</span>
                  <span className="vt-muted">
                    Initial mount only — interact with the app to highlight entry &amp; updated Models and their causes.
                  </span>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="graph-canvas-wrap">
          {layout.nodes.length === 0 ? (
            <div className="empty-panel">
              No live Models in the current Relationship Graph view.
            </div>
          ) : (
            <svg
              ref={svgRef}
              className="dag-svg"
              data-testid="relationship-graph-svg"
              width={layout.width * zoom}
              height={layout.height * zoom}
              viewBox={`0 0 ${layout.width} ${layout.height}`}
            >
              <defs>
                <marker
                  id="rel-arrow"
                  viewBox="0 0 10 10"
                  refX="9"
                  refY="5"
                  markerWidth="7"
                  markerHeight="7"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--text-2)" />
                </marker>
                <marker
                  id="rel-arrow-active"
                  viewBox="0 0 10 10"
                  refX="9"
                  refY="5"
                  markerWidth="8"
                  markerHeight="8"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--svg-selection)" />
                </marker>
              </defs>

              <g data-testid="rel-groups">
                {layout.groups.map((group) => (
                  <g key={group.key} data-testid={`rel-group-${group.key}`}>
                    <rect
                      x={group.x}
                      y={group.y}
                      width={group.width}
                      height={group.height}
                      rx={12}
                      ry={12}
                      fill="none"
                      stroke="var(--border-hover)"
                      strokeWidth={1.5}
                      strokeDasharray="6 4"
                    />
                    <text x={group.x + 12} y={group.y + 18} fill="var(--text-2)" className="svg-edge-label">
                      useModel group
                    </text>
                  </g>
                ))}
              </g>

              <RelationshipViewportLayers
                layout={layout}
                zoom={zoom}
                renderEdge={(edge) => {
                  const color = strokeForEdgeKind(edge.kind);
                  const edgeActive = isEdgeActiveInWave(edge);
                  const edgeMuted = overlayActive && !edgeActive;
                  return (
                    <g
                      key={edge.key}
                      className={edgeActive ? "svg-edge-active" : edgeMuted ? "svg-edge-muted" : undefined}
                      opacity={edgeMuted ? 0.36 : 1}
                    >
                      <path
                        d={edge.path}
                        fill="none"
                        stroke={color}
                        strokeWidth={edgeActive ? 3 : edge.kind === "connection" ? 2.2 : 1.75}
                        strokeDasharray={dashForEdge(edge)}
                        markerEnd={edgeActive ? "url(#rel-arrow-active)" : "url(#rel-arrow)"}
                      />
                      <text
                        x={edge.labelX}
                        y={edge.labelY}
                        textAnchor="middle"
                        fill={color}
                        className="svg-edge-label"
                      >
                        {edge.label}
                      </text>
                    </g>
                  );
                }}
                renderNode={(node) => {
                  const activity = showActivityOverlay
                    ? recentActivity.byModelId[node.id]
                    : undefined;
                  const roleClass =
                    activity !== undefined
                      ? activityRoleSvgClass(activity.role)
                      : overlayActive
                        ? "svg-rel-idle"
                        : "svg-cat-evaluation";
                  const maxTitleChars = activity !== undefined ? 19 : 28;
                  const titleText = truncateSvgText(
                    `${node.model.name} #${node.id}`,
                    maxTitleChars,
                  );
                  return (
                    <g
                      key={node.id}
                      data-testid={`rel-node-${node.id}`}
                      transform={`translate(${node.x}, ${node.y})`}
                      className={`svg-node ${roleClass} ${node.selected ? "svg-node-selected" : ""}`}
                      onClick={() => {
                        revealedId.current = node.id;
                        onSelectModel(node.id);
                      }}
                    >
                      <title>
                        {`${node.model.name} #${node.id} (${node.model.status})` +
                          (activity !== undefined
                            ? `\n[${activity.badgeLabel}] ${activity.headline}`
                            : "")}
                      </title>
                      <rect width={node.width} height={node.height} rx={10} ry={10} />
                      <text x={13} y={24} className="svg-node-title">
                        {titleText}
                      </text>
                      {activity !== undefined && (
                        <text
                          x={node.width - 11}
                          y={23}
                          textAnchor="end"
                          className={`svg-role-tag svg-role-${activity.role}`}
                        >
                          {compactSvgRoleLabel(activity.role)}
                        </text>
                      )}
                      <text x={13} y={46} className="svg-node-sub">
                        {node.model.status} · evals {node.model.evaluationCount} · commits{" "}
                        {node.model.commitCount}
                      </text>
                      {activity !== undefined ? (
                        <text
                          x={13}
                          y={69}
                          className={`svg-node-cause svg-role-${activity.role}`}
                        >
                          {truncateSvgText(activity.headline, 34)}
                        </text>
                      ) : (
                        <text x={13} y={69} className="svg-node-sub-faint">
                          {overlayActive ? "idle in latest wave" : "static live instance"}
                        </text>
                      )}
                    </g>
                  );
                }}
              />
            </svg>
          )}
        </div>
      </div>

      <aside className="split-detail">
        <div className="detail-scroll">
          {selectedModel !== undefined && (
            <div className="sub-card" data-testid="rel-selected-activity" style={{ marginTop: 0, marginBottom: 12 }}>
              <div className="hook-tags">
                <strong>
                  {selectedModel.name} #{selectedModel.id}
                </strong>
                <EditorButton modelId={selectedModel.id} />
                <span className={`status-badge status-${selectedModel.status}`}>
                  {selectedModel.status}
                </span>
                {selectedWaveActivity !== undefined && (
                  <span className={`activity-pill ${activityRolePillClass(selectedWaveActivity.role)}`}>
                    {selectedWaveActivity.badgeLabel}
                  </span>
                )}
              </div>

              {selectedWaveActivity !== undefined ? (
                <div className="detail-section">
                  <h4 className="sub-heading">Latest Wave Activity &amp; Cause</h4>
                  <div className="detail-headline">{selectedWaveActivity.headline}</div>
                  {selectedWaveActivity.inboundSummary !== undefined && (
                    <div className="sub-card-line">
                      <span className="vt-muted">Request: </span>
                      <code>{selectedWaveActivity.inboundSummary}</code>
                    </div>
                  )}
                  {selectedWaveActivity.causes.length > 0 && (
                    <div className="cause-list" style={{ marginTop: 6 }}>
                      {selectedWaveActivity.causes.map((c, idx) => (
                        <span key={idx} className="cause-chip">
                          {describeExecutionCause(c, hookNamesByModel)}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ) : selectedLastKnown !== undefined ? (
                <div className="detail-section">
                  <h4 className="sub-heading">Last Recorded Activity (Earlier Wave)</h4>
                  {selectedLastKnown.lastInboundSummary !== undefined && (
                    <div className="sub-card-line">
                      <span className="vt-muted">Last Request: </span>
                      <code>{selectedLastKnown.lastInboundSummary}</code>
                    </div>
                  )}
                  {selectedLastKnown.lastRollbackSummary !== undefined && (
                    <div className="sub-card-line" style={{ color: "var(--red)" }}>
                      {selectedLastKnown.lastRollbackSummary}
                    </div>
                  )}
                  {selectedLastKnown.lastCauses.length > 0 && (
                    <div className="cause-list" style={{ marginTop: 6 }}>
                      {selectedLastKnown.lastCauses.map((c, idx) => (
                        <span key={idx} className="cause-chip">
                          {describeExecutionCause(c, hookNamesByModel)}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ) : null}

              <div className="action-row" style={{ marginTop: 10, marginBottom: 0 }}>
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => onOpenInInspector(selectedModel.id)}
                >
                  Inspect Hooks &amp; Ports
                </button>
                {onOpenSignalStructure !== undefined && (
                  <button
                    type="button"
                    className="btn-secondary"
                    data-testid="rel-open-signal-structure"
                    onClick={() => onOpenSignalStructure(selectedModel.id)}
                  >
                    Signal Structure
                  </button>
                )}
                {selectedWaveActivity !== undefined ? (
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() =>
                      onTraceOperation(
                        selectedWaveActivity.traceOperationId,
                        selectedWaveActivity.traceDirection,
                      )
                    }
                  >
                    {selectedWaveActivity.traceDirection === "backward"
                      ? "Trace Why (DAG)"
                      : "Trace Impact (DAG)"}
                  </button>
                ) : selectedLastKnown?.lastEvaluationOperationId !== undefined ? (
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() =>
                      onTraceOperation(selectedLastKnown.lastEvaluationOperationId!, "backward")
                    }
                  >
                    Trace Last Eval (DAG)
                  </button>
                ) : selectedLastKnown?.lastInboundOperationId !== undefined ? (
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() =>
                      onTraceOperation(selectedLastKnown.lastInboundOperationId!, "forward")
                    }
                  >
                    Trace Last Request (DAG)
                  </button>
                ) : null}
              </div>
            </div>
          )}

          <h3 className="card-title">Static Structural Relations ({graph.relations.length})</h3>
          <p className="vt-muted">
            Static relationships show how live Models are wired right now. Note that <code>useModel</code> is non-owning observation, and 3rd-party <code>useConnect</code> distinguishes the connection owner from Signal/Slot endpoints.
          </p>

          <div className="detail-section">
            <h4 className="sub-heading">All Active Edges</h4>
            {graph.relations.length === 0 ? (
              <div className="empty-hint">No structural relations registered among live Models.</div>
            ) : (
              <>
                {graph.relations.slice(0, visibleEdgeLimit).map((rel, idx) => (
                  <div key={idx} className="sub-card">
                    <span className="tag-code">{rel.kind}</span>
                    {rel.kind === "observation" && <EditorButton modelId={rel.observerModelId} hookIndex={rel.hookIndex} />}
                    {rel.kind === "listener" && <EditorButton modelId={rel.listenerModelId} hookIndex={rel.hookIndex} />}
                    {rel.kind === "rule-input" && <EditorButton modelId={rel.ownerModelId} hookIndex={rel.hookIndex} />}
                    {rel.kind === "external-store" && <EditorButton modelId={rel.consumerModelId} hookIndex={rel.hookIndex} />}
                    {rel.kind === "observation" && (
                      <div className="sub-card-line">
                        Model #{rel.observerModelId} observes Model #{rel.targetModelId} ({formatHookSlot("hook", rel.hookIndex, lookupHookName(hookNamesByModel, rel.observerModelId, rel.hookIndex))})
                      </div>
                    )}
                    {rel.kind === "port-reference" && (
                      <div className="sub-card-line">
                        Model #{rel.consumerModelId} → usePort(Model #{rel.targetModelId})
                      </div>
                    )}
                    {rel.kind === "connection" && (
                      <div className="sub-card-line">
                        Connection #{rel.connectionId}: Model #{rel.sourceModelId}.{rel.signal} → Model #{rel.destinationModelId}.{rel.slot} (configured by Owner #{rel.ownerModelId})
                      </div>
                    )}
                    {rel.kind === "snapshot-channel" && (
                      <div className="sub-card-line">
                        {rel.rootPath}: owner Model #{rel.ownerModelId} → consumers [{rel.consumerModelIds.map((id) => `#${id}`).join(", ") || "none"}], total subs: {rel.subscriberCount}
                      </div>
                    )}
                    {rel.kind === "listener" && (
                      <div className="sub-card-line">
                        Model #{rel.sourceModelId}.{rel.signal} → useListen in Model #{rel.listenerModelId} ({rel.callbackName}, {formatHookSlot("hook", rel.hookIndex, lookupHookName(hookNamesByModel, rel.listenerModelId, rel.hookIndex))})
                      </div>
                    )}
                    {rel.kind === "rule-input" && (
                      <div className="sub-card-line">
                        Model #{rel.sourceModelId}.{rel.signal} → useRules input {rel.input} in Model #{rel.ownerModelId} ({formatHookSlot("hook", rel.hookIndex, lookupHookName(hookNamesByModel, rel.ownerModelId, rel.hookIndex))})
                      </div>
                    )}
                    {rel.kind === "external-store" && (
                      <div className="sub-card-line">
                        Model #{rel.consumerModelId} {formatHookSlot("useSyncExternalStore", rel.hookIndex, lookupHookName(hookNamesByModel, rel.consumerModelId, rel.hookIndex))} ({rel.subscribed ? "active" : "inactive"})
                      </div>
                    )}
                  </div>
                ))}
                {graph.relations.length > visibleEdgeLimit && (
                  <button
                    type="button"
                    className="btn-secondary"
                    data-testid="rel-show-more-edges"
                    onClick={() => setVisibleEdgeLimit((prev) => prev + INITIAL_SIDEBAR_RELATIONS_LIMIT)}
                  >
                    Show more ({visibleEdgeLimit}/{graph.relations.length})
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
}
