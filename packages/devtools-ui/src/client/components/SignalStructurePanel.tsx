import { useCallback, useMemo, useState, type ReactElement } from "react";
import type { ModelId, RecordedModelSummary, RelationshipGraph } from "behavon/inspector";
import type { InspectModelQueryResult } from "../api/devtools-client.js";
import {
  INPUT_LABEL_CHARS,
  layoutSignalStructure,
  type SignalStructureEdge,
  type SignalStructureNode,
} from "../layout/signal-structure-layout.js";
import { formatHookSlot, lookupHookName, type HookNamesByModel } from "../models/hook-names.js";

export interface SignalStructurePanelProps {
  readonly detail: InspectModelQueryResult | undefined;
  readonly selectedModelId: ModelId | null;
  readonly graph: RelationshipGraph;
  readonly models: readonly RecordedModelSummary[];
  readonly hookNamesByModel?: HookNamesByModel;
  readonly loading: boolean;
  /** `missing`: the live session does not advertise `rules-v1`. `by-data`: only its data can tell. */
  readonly ruleRecords: "supported" | "missing" | "by-data";
  readonly onSelectModel: (modelId: ModelId) => void;
}

const EDGE_STROKE: Readonly<Record<SignalStructureEdge["kind"], string>> = {
  connection: "var(--accent)",
  listener: "var(--cyan)",
  "rule-input": "var(--rel-rule-input, var(--amber))",
  rule: "var(--text-2)",
};

/** Smallest scale of the drawing; a narrower canvas scrolls. */
const MIN_SCALE = 0.75;

const truncate = (value: string, max: number): string => (value.length <= max ? value : `${value.slice(0, max - 1)}…`);

function StructureNode({
  node,
  onSelectModel,
}: {
  readonly node: SignalStructureNode;
  readonly onSelectModel: (modelId: ModelId) => void;
}): ReactElement {
  const select = (): void => onSelectModel(node.modelId);
  return (
    <g
      transform={`translate(${node.x}, ${node.y})`}
      className={node.foreign ? "svg-node" : "svg-node svg-node-static"}
      opacity={node.state === undefined ? 1 : 0.6}
      data-structure-node={node.id}
      {...(node.foreign
        ? {
            "data-model-tag": node.modelId,
            role: "button",
            tabIndex: 0,
            "aria-label": `Select ${node.title}`,
            onClick: select,
            onKeyDown: (event: React.KeyboardEvent) => {
              if (event.key !== "Enter" && event.key !== " ") return;
              event.preventDefault();
              select();
            },
          }
        : {})}
    >
      <title>{[node.title, ...node.lines].join("\n")}</title>
      <rect
        width={node.width}
        height={node.height}
        rx={node.foreign ? 14 : 6}
        strokeDasharray={node.foreign || node.state !== undefined ? "4 3" : undefined}
      />
      <text x={12} y={19} className="svg-node-title">{truncate(node.title, 28)}</text>
      {node.lines.map((line, index) => (
        <text key={index} x={12} y={36 + index * 16} className="svg-node-sub">{truncate(line, 34)}</text>
      ))}
    </g>
  );
}

export function SignalStructurePanel({
  detail,
  selectedModelId,
  graph,
  models,
  hookNamesByModel,
  loading,
  ruleRecords,
  onSelectModel,
}: SignalStructurePanelProps): ReactElement {
  const model = detail?.model?.id === selectedModelId ? detail?.model : undefined;
  const [availableWidth, setAvailableWidth] = useState<number>();
  const canvasRef = useCallback((canvas: HTMLDivElement | null) => {
    if (canvas === null) return;
    const measure = (): void => {
      if (canvas.clientWidth > 0) setAvailableWidth(canvas.clientWidth);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);
  const layout = useMemo(() => {
    if (model === undefined) return undefined;
    const listed = new Map(models.map((entry) => [entry.id, entry]));
    const live = new Map(graph.models.map((entry) => [entry.id, entry]));
    return layoutSignalStructure({
      model,
      relations: graph.relations,
      nameOf: (id) => live.get(id)?.name ?? listed.get(id)?.name ?? "Model",
      // The list is cut and filtered, so a Model absent from it is live only when the graph has it.
      isDisposed: (id) => {
        const status = listed.get(id)?.status;
        return status !== undefined ? status === "disposed" : id !== model.id && !live.has(id);
      },
      ...(availableWidth !== undefined ? { availableWidth } : {}),
    });
  }, [model, models, graph, availableWidth]);

  if (model === undefined || layout === undefined) {
    const disposed = detail?.recorded !== undefined && detail.recorded.id === selectedModelId;
    return (
      <div className="empty-panel" data-testid="signal-structure-panel">
        {disposed
          ? `${detail.recorded!.name} #${detail.recorded!.id} is disposed. Its Signals and rules are no longer held.`
          : loading
            ? "Loading the Signal structure…"
            : "Select a live Model to see its Signals and who receives them."}
      </div>
    );
  }

  const rulesHooks = model.hooks.flatMap((hook) => (hook.kind === "rules" ? [hook] : []));
  const noRuleData = ruleRecords === "by-data" && rulesHooks.length === 0
    && !graph.relations.some((relation) => relation.kind === "rule-input");
  const scale = availableWidth === undefined ? 1 : Math.max(MIN_SCALE, Math.min(1, availableWidth / layout.width));
  return (
    <div className="inspector-scroll" data-testid="signal-structure-panel">
      <section className="card">
        <h2 className="hero-title">
          Signal structure of {model.name} <span className="hero-id">#{model.id}</span>
        </h2>
        <p className="vt-muted">
          Dashed name tags are other Models; click one to select it. Live Poll updates call and Fact counts. Receivers in
          other Models are read again on Refresh or when this Model's wiring changes.
        </p>
        {ruleRecords === "missing" && (
          <div className="empty-hint" role="status" data-testid="signal-structure-no-rules">
            This Behavon does not export rule records (<code>rules-v1</code>), so <code>useRules</code> inputs and Listeners in
            other Models are not shown here.
          </div>
        )}
        {noRuleData && (
          <div className="empty-hint" role="status" data-testid="signal-structure-no-rule-data">
            This session holds no rule records for this Model.
          </div>
        )}
        {layout.nodes.length === 0 ? (
          <div className="empty-hint">This Model has no Signals, Listeners or rules.</div>
        ) : (
          <div ref={canvasRef} className="graph-canvas-wrap" style={{ overflow: "auto" }}>
            <svg
              className="dag-svg"
              width={layout.width * scale}
              // Not scaled: a height that follows the width could toggle the page scrollbar and with it the width.
              height={layout.height}
              viewBox={`0 0 ${layout.width} ${layout.height}`}
              preserveAspectRatio="xMinYMin meet"
              role="group"
              aria-label={`Signal structure of ${model.name} #${model.id}`}
              data-testid="signal-structure-svg"
            >
              {layout.columns.map((column) => (
                <text key={column.label} x={column.x} y={24} className="svg-node-sub">{column.label}</text>
              ))}
              {layout.edges.map((edge) => (
                <g key={edge.id} data-structure-edge={edge.id}>
                  <path
                    d={edge.path}
                    fill="none"
                    stroke={EDGE_STROKE[edge.kind]}
                    strokeWidth={1.6}
                    strokeDasharray={edge.ended ? "3 4" : undefined}
                  />
                  {edge.label !== undefined && (
                    <text x={edge.labelX} y={edge.labelY} textAnchor="end" className="svg-node-sub">
                      {truncate(edge.label, INPUT_LABEL_CHARS)}
                    </text>
                  )}
                </g>
              ))}
              {layout.nodes.map((node) => (
                <StructureNode key={node.id} node={node} onSelectModel={onSelectModel} />
              ))}
            </svg>
          </div>
        )}
      </section>
      {rulesHooks.map((hook) => (
        <section key={hook.index} className="card">
          <h3 className="card-title">
            {formatHookSlot("useRules", hook.index, lookupHookName(hookNamesByModel, model.id, hook.index))}
          </h3>
          <div className="vt-muted">
            {hook.clock.custom ? "Custom clock" : "Default clock"} · last read: {hook.clock.last ?? "never"}
          </div>
          {Object.entries(hook.rules).flatMap(([ruleName, rule]) =>
            Object.entries(rule.facts).map(([factName, fact]) => fact.kind === "fold" ? null : (
              <div key={`${ruleName}.${factName}`} className="sub-card-line">
                <code>{ruleName}.{factName}</code> loaded at: {fact.items.map((item) => item.at).join(", ") || "none"}
                {fact.itemCount > fact.items.length ? ` … (${fact.itemCount} items)` : ""}
              </div>
            )))}
        </section>
      ))}
    </div>
  );
}
