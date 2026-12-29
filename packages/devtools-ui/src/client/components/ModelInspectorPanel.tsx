import { EditorButton } from "./EditorButton.js";
import { useMemo, useRef, useState, type ReactElement } from "react";
import {
  diffInspectionValues,
  lookupInspectionPath,
  type DispatchSignalResult,
  type EvaluationRecord,
  type HookInspection,
  type InspectionDiffEntry,
  type InspectionDiffKind,
  type LiveObjectInspectOptions,
  type LiveObjectInspectionResult,
  type MachineHookInspection,
  type ModelId,
  type ModelInspection,
  type OperationId,
  type RulesHookInspection,
} from "behavon/inspector";
import type { InspectModelQueryResult } from "../api/devtools-client.js";
import { WatchHistory, type WatchHistoryQuery } from "./WatchHistory.js";
import { collectSearchMatchPaths, describeExecutionCause, joinTreePath, ValueTreeView } from "./ValueTreeView.js";
import { lookupHookName, type HookNamesByModel } from "../models/hook-names.js";

interface TreeContext {
  readonly objectIds?: Readonly<Record<string, number>>;
  readonly liveCache?: Readonly<Record<number, LiveObjectInspectionResult>>;
  readonly onInspectObject?: (
    objectId: number,
    options?: LiveObjectInspectOptions,
  ) => Promise<LiveObjectInspectionResult>;
  readonly onSelectModel: (modelId: ModelId) => void;
  readonly diffKindByPath?: ReadonlyMap<string, InspectionDiffKind>;
  readonly searchMatchedPaths?: ReadonlySet<string>;
  readonly searchAncestorPaths?: ReadonlySet<string>;
  readonly watchedPaths?: ReadonlySet<string>;
  readonly onToggleWatch?: (path: string) => void;
}

function summarizeTermCompact(term: unknown): string {
  if (term === null || term === undefined) return String(term);
  if (typeof term === "string" || typeof term === "number" || typeof term === "boolean") return JSON.stringify(term);
  if (typeof term === "object") {
    const rec = term as Record<string, unknown>;
    if (typeof rec.__behavonInspect__ === "string") return `[${rec.__behavonInspect__}]`;
    if (typeof rec.op === "string" && Array.isArray(rec.args)) {
      const args = rec.args.map((a) => summarizeTermCompact(a)).join(", ");
      return args.length > 0 ? `${rec.op}(${args})` : rec.op;
    }
    if (Array.isArray(rec.items)) {
      return `bag(${rec.items.map((a) => summarizeTermCompact(a)).join(", ")})`;
    }
    if (typeof rec.var === "string") return `$${rec.var}`;
  }
  try {
    const s = JSON.stringify(term);
    return s.length > 48 ? `${s.slice(0, 45)}…` : s;
  } catch {
    return String(term);
  }
}

function MachineDetailsView({
  hook,
  basePath,
  treeCtx,
}: {
  readonly hook: MachineHookInspection;
  readonly basePath: string;
  readonly treeCtx: TreeContext;
}): ReactElement {
  const [showGraph, setShowGraph] = useState(false);
  const candidateRuleLabels = useMemo(
    () => new Set((hook.candidates ?? []).map((c) => c.ruleLabel)),
    [hook.candidates],
  );
  const rules = hook.rules ?? [];
  const candidates = hook.candidates ?? [];
  const traces = hook.traceEntries ?? [];

  return (
    <div className="hook-body">
      <div className="hook-tags">
        {hook.machineName !== undefined && (
          <span className="tag-code">{hook.machineName}</span>
        )}
        <span className="tag-muted">rules: {hook.ruleCount}</span>
        <span className="tag-accent">candidates: {candidates.length}{hook.candidatesTruncated ? "+" : ""}</span>
        {hook.moduleNames.length > 0 && (
          <span className="tag-muted">modules: {hook.moduleNames.join(", ")}</span>
        )}
        <span className="tag-muted">trace: {hook.traceEnabled ? "on" : "off"}</span>
        <button
          type="button"
          className="vt-mini-btn"
          onClick={() => setShowGraph((v) => !v)}
        >
          {showGraph ? "Hide Rules & Diagram" : "Rules & Diagram"}
        </button>
      </div>
      <ValueTreeView
        label="term"
        value={hook.term}
        path={`${basePath}.term`}
        {...treeCtx}
      />
      {showGraph && (
        <div className="machine-details-box" data-testid={`machine-details-${hook.index}`}>
          {rules.length > 0 && (
            <div className="machine-section">
              <div className="machine-section-title">Rules ({rules.length})</div>
              <div className="machine-rules-list">
                {rules.map((r) => {
                  const isActiveCandidate = candidateRuleLabels.has(r.label);
                  return (
                    <div
                      key={r.label}
                      className={`machine-rule-row ${isActiveCandidate ? "machine-rule-active" : ""}`}
                    >
                      <span className="tag-code">{r.label}</span>
                      {r.conditional && <span className="badge-warn">crl (cond not evaluated)</span>}
                      {isActiveCandidate && <span className="tag-accent">matchable</span>}
                      <span className="machine-rule-sig">
                        {summarizeTermCompact(r.lhs)} → {summarizeTermCompact(r.rhs)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {candidates.length > 0 && (
            <div className="machine-section">
              <div className="machine-section-title">
                Active Candidates ({candidates.length}{hook.candidatesTruncated ? " truncated" : ""})
              </div>
              <div className="machine-rules-list">
                {candidates.slice(0, 12).map((cand, idx) => (
                  <div key={`${cand.ruleLabel}-${idx}`} className="machine-rule-row">
                    <span className="tag-code">{cand.ruleLabel}</span>
                    <span className="tag-muted">path=[{cand.path.join(",")}]</span>
                    {cand.conditional && <span className="badge-warn">crl</span>}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="machine-section">
            <div className="machine-section-title">Transition Diagram</div>
            {!hook.traceEnabled ? (
              <div className="vt-muted">
                Enable <code>trace: true</code> in <code>useMachine</code> options to record transition history diagram.
              </div>
            ) : traces.length === 0 ? (
              <div className="vt-muted">No transitions recorded yet.</div>
            ) : (
              <div className="machine-trace-diagram">
                <svg
                  width={Math.max(360, Math.min(traces.length, 10) * 160 + 80)}
                  height={72}
                  role="img"
                  aria-label="Machine transitions"
                >
                  {traces.slice(-10).map((entry, idx, arr) => {
                    const x = 16 + idx * 150;
                    const label = typeof (entry as { ruleLabel?: unknown }).ruleLabel === "string"
                      ? (entry as { ruleLabel: string }).ruleLabel
                      : `step ${idx + 1}`;
                    return (
                      <g key={idx}>
                        <rect
                          x={x}
                          y={16}
                          width={122}
                          height={36}
                          rx={6}
                          fill="var(--bg-2)"
                          stroke="var(--accent)"
                          strokeWidth={1.2}
                        />
                        <text x={x + 61} y={38} textAnchor="middle" fill="var(--text-0)" fontSize={11}>
                          {label.length > 15 ? `${label.slice(0, 13)}…` : label}
                        </text>
                        {idx < arr.length - 1 && (
                          <line
                            x1={x + 122}
                            y1={34}
                            x2={x + 150}
                            y2={34}
                            stroke="var(--text-2)"
                            strokeWidth={1.4}
                          />
                        )}
                      </g>
                    );
                  })}
                </svg>
              </div>
            )}
          </div>
        </div>
      )}
      {Array.isArray(hook.traceEntries) && hook.traceEntries.length > 0 && (
        <ValueTreeView
          label={`trace (${hook.traceEntries.length})`}
          value={hook.traceEntries}
          defaultExpandDepth={0}
          path={`${basePath}.traceEntries`}
          {...treeCtx}
        />
      )}
    </div>
  );
}

function RulesDetailsView({
  hook,
  basePath,
  treeCtx,
}: {
  readonly hook: RulesHookInspection;
  readonly basePath: string;
  readonly treeCtx: TreeContext;
}): ReactElement {
  return (
    <div className="hook-body" data-testid={`rules-details-${hook.index}`}>
      <div className="machine-section">
        <div className="machine-section-title">Inputs</div>
        <div className="machine-rules-list">
          {Object.entries(hook.signals).map(([input, binding]) => (
            <div key={input} className="machine-rule-row" data-testid={`rules-input-${input}`}>
              <span className="tag-code">{input}</span>
              <span className="wire-arrow">←</span>
              {binding === null ? (
                <span className="tag-muted">off (bound to null)</span>
              ) : (
                <button
                  type="button"
                  className="chip chip-model"
                  onClick={() => treeCtx.onSelectModel(binding.sourceModelId)}
                >
                  Model #{binding.sourceModelId}.{binding.signal}
                </button>
              )}
            </div>
          ))}
        </div>
      </div>
      {Object.entries(hook.rules).map(([ruleName, rule]) => (
        <div key={ruleName} className="machine-section">
          <div className="machine-section-title">Rule {ruleName}</div>
          {Object.entries(rule.facts).map(([factName, fact]) => {
            const factPath = joinTreePath(joinTreePath(joinTreePath(`${basePath}.rules`, ruleName), "facts"), factName);
            return (
              <div key={factName}>
                <div className="hook-tags">
                  <span className="tag-code">{factName}</span>
                  <span className="tag-muted">{fact.kind}</span>
                  <span className="tag-muted">← {fact.kind === "fold" ? fact.inputs.join(", ") : fact.input}</span>
                  {fact.kind !== "fold" && (
                    <>
                      <span className="tag-accent">{fact.itemCount} / {fact.max} items</span>
                      <span className="tag-muted">needs {fact.count}</span>
                      {fact.within !== null && <span className="tag-muted">within {fact.within}</span>}
                      {fact.itemCount > fact.items.length && (
                        <span className="tag-muted">oldest {fact.items.length} shown</span>
                      )}
                    </>
                  )}
                </div>
                {fact.kind === "fold" ? (
                  <ValueTreeView label="state" value={fact.state} path={`${factPath}.state`} {...treeCtx} />
                ) : (
                  <ValueTreeView label="items" value={fact.items} path={`${factPath}.items`} {...treeCtx} />
                )}
              </div>
            );
          })}
        </div>
      ))}
      {Object.entries(hook.decisions).map(([decision, rules]) => (
        <div key={decision} className="hook-tags">
          <span className="tag-muted">decision</span>
          <span className="tag-code">{decision}</span>
          <span className="tag-muted">selects among: {rules.join(", ")}</span>
        </div>
      ))}
      <div className="hook-tags">
        <span className="tag-muted">clock: {hook.clock.custom ? "custom" : "default"}</span>
        <span className="tag-muted">last read: {hook.clock.last ?? "never"}</span>
      </div>
      <div className="vt-muted">The useEffect in the next Hook slot is this Hook's cleanup.</div>
    </div>
  );
}

export interface ModelInspectorPanelProps {
  readonly detail: InspectModelQueryResult | undefined;
  readonly hookNamesByModel?: HookNamesByModel;
  readonly showHistory?: boolean;
  readonly historySessionId?: string;
  readonly onValueHistory?: WatchHistoryQuery;
  readonly evaluations: readonly EvaluationRecord[];
  readonly liveCache?: Readonly<Record<number, LiveObjectInspectionResult>>;
  readonly onInspectObject?: (
    objectId: number,
    options?: LiveObjectInspectOptions,
  ) => Promise<LiveObjectInspectionResult>;
  readonly canDispatch?: boolean;
  readonly onDispatchSignal?: (
    modelId: ModelId,
    signal: string,
    args: unknown[],
  ) => Promise<DispatchSignalResult>;
  readonly onSelectModel: (modelId: ModelId) => void;
  readonly onTraceOperation: (operationId: OperationId, direction: "backward" | "forward") => void;
  /**
   * Watch paths of the shown Model, owned by the caller so they outlive this panel (BUG-212).
   * Give both or neither; without them the panel keeps its own list while it stays mounted.
   */
  readonly declaredPaths?: ReadonlySet<string>;
  readonly watchedPaths?: readonly string[];
  readonly onToggleWatch?: (path: string) => void;
}

function renderHookBody(
  hook: HookInspection,
  treeCtx: TreeContext,
): ReactElement {
  const basePath = `hooks[${hook.index}]`;
  const { onSelectModel } = treeCtx;
  switch (hook.kind) {
    case "state":
      return (
        <div className="hook-body">
          {hook.queuedCount > 0 && (
            <span className="badge-warn">{hook.queuedCount} queued</span>
          )}
          <ValueTreeView label="value" value={hook.value} path={`${basePath}.value`} {...treeCtx} />
        </div>
      );
    case "labelState":
      return (
        <div className="hook-body">
          <div className="hook-tags">
            {hook.stateIdPath !== undefined && (
              <span className="tag-code">{hook.stateIdPath}</span>
            )}
            {hook.locked && <span className="badge-warn">tx locked</span>}
            {hook.queuedCount > 0 && (
              <span className="badge-warn">{hook.queuedCount} queued</span>
            )}
          </div>
          <ValueTreeView label="value" value={hook.value} path={`${basePath}.value`} {...treeCtx} />
        </div>
      );
    case "arrayState":
      return (
        <div className="hook-body">
          {hook.queuedCount > 0 && (
            <span className="badge-warn">{hook.queuedCount} queued</span>
          )}
          <ValueTreeView label="items" value={hook.value} path={`${basePath}.value`} {...treeCtx} />
        </div>
      );
    case "reducer":
      return (
        <div className="hook-body">
          {hook.queuedCount > 0 && (
            <span className="badge-warn">{hook.queuedCount} queued</span>
          )}
          <ValueTreeView label="state" value={hook.value} path={`${basePath}.value`} {...treeCtx} />
        </div>
      );
    case "mutable":
      return (
        <div className="hook-body">
          <ValueTreeView label="current" value={hook.value} path={`${basePath}.value`} {...treeCtx} />
        </div>
      );
    case "memo":
      return (
        <div className="hook-body">
          <div className="hook-tags">
            <span className="tag-muted">recomputes: {hook.recomputeCount}</span>
            <span className="tag-muted">deps: {hook.dependencies.length}</span>
          </div>
          <ValueTreeView label="value" value={hook.value} path={`${basePath}.value`} {...treeCtx} />
          <ValueTreeView
            label="dependencies"
            value={hook.dependencies}
            defaultExpandDepth={0}
            path={`${basePath}.dependencies`}
            {...treeCtx}
          />
        </div>
      );
    case "callback":
      return (
        <div className="hook-body">
          <div className="hook-tags">
            <span className="tag-code">ƒ {hook.callbackName || "anonymous"}</span>
            <span className="tag-muted">deps: {hook.dependencies.length}</span>
          </div>
          <ValueTreeView
            label="dependencies"
            value={hook.dependencies}
            defaultExpandDepth={0}
            path={`${basePath}.dependencies`}
            {...treeCtx}
          />
        </div>
      );
    case "effect":
      return (
        <div className="hook-body">
          <div className="hook-tags">
            <span className="tag-muted">runs: {hook.executionCount}</span>
            <span className="tag-muted">cleanup: {hook.hasActiveCleanup ? "active" : "none"}</span>
            <span className="tag-muted">
              deps: {hook.dependencies === undefined ? "every commit" : hook.dependencies.length}
            </span>
          </div>
          {hook.dependencies !== undefined && (
            <ValueTreeView
              label="dependencies"
              value={hook.dependencies}
              defaultExpandDepth={0}
              path={`${basePath}.dependencies`}
              {...treeCtx}
            />
          )}
        </div>
      );
    case "externalStore":
      return (
        <div className="hook-body">
          <div className="hook-tags">
            <span className="tag-muted">sub: {hook.subscribed ? "active" : "inactive"}</span>
            {hook.snapshotPath !== undefined && (
              <span className="tag-code">snapshot: {hook.snapshotPath}</span>
            )}
          </div>
          <ValueTreeView label="value" value={hook.value} path={`${basePath}.value`} {...treeCtx} />
        </div>
      );
    case "model":
      return (
        <div className="hook-body">
          <div className="hook-tags">
            <button
              type="button"
              className="chip chip-model"
              onClick={() => onSelectModel(hook.targetModelId)}
            >
              observes Model #{hook.targetModelId}
            </button>
            <span className="tag-muted">relation: {hook.relationStatus} (non-owning)</span>
          </div>
          <ValueTreeView
            label="cachedOutput"
            value={hook.cachedOutput}
            path={`${basePath}.cachedOutput`}
            {...treeCtx}
          />
        </div>
      );
    case "usePort":
      return (
        <div className="hook-body">
          <button
            type="button"
            className="chip chip-model"
            onClick={() => onSelectModel(hook.targetModelId)}
          >
            port of Model #{hook.targetModelId}
          </button>
        </div>
      );
    case "connect":
      return (
        <div className="hook-body">
          <div className="hook-tags">
            <span className="tag-code">Connection #{hook.connectionId}</span>
            <span className="tag-muted">status: {hook.status}</span>
            {hook.callbackName !== undefined && <span className="tag-muted">ƒ {hook.callbackName}</span>}
          </div>
          <div className="connect-wire">
            {hook.sourceModelId !== undefined ? (
              <button
                type="button"
                className="chip chip-model"
                onClick={() => onSelectModel(hook.sourceModelId!)}
              >
                Model #{hook.sourceModelId}.{hook.signal ?? "?"}
              </button>
            ) : (
              <span>unlinked</span>
            )}
            <span className="wire-arrow">→</span>
            {hook.destinationModelId !== undefined ? (
              <button
                type="button"
                className="chip chip-model"
                onClick={() => onSelectModel(hook.destinationModelId!)}
              >
                {hook.listener
                  ? `Model #${hook.destinationModelId} listener`
                  : `Model #${hook.destinationModelId}.${hook.slot ?? "?"}`}
              </button>
            ) : (
              <span>unlinked</span>
            )}
          </div>
        </div>
      );
    case "snapshot":
      return (
        <div className="hook-body">
          <div className="hook-tags">
            <span className="tag-code">{hook.rootPath}</span>
            <span className="tag-muted">subscribers: {hook.subscriberCount}</span>
            <span className="tag-muted">lease: {hook.leaseStatus}</span>
          </div>
          <ValueTreeView
            label="currentValue"
            value={hook.currentValue}
            path={`${basePath}.currentValue`}
            {...treeCtx}
          />
        </div>
      );
    case "signal":
    case "slot":
      return (
        <div className="hook-body">
          <div className="hook-tags">
            <span className="tag-code">{hook.name}</span>
            <span className="tag-muted">ƒ {hook.callbackName || "anonymous"}</span>
            <span className="tag-muted">invocations: {hook.invocationCount}</span>
          </div>
        </div>
      );
    case "future":
      return (
        <div className="hook-body">
          <div className="hook-tags">
            <span className="tag-code">status: {hook.snapshot?.status ?? "unknown"}</span>
            <span className="tag-muted">concurrency: {hook.concurrency}</span>
            {hook.hasActiveRun && (
              <span className="tag-accent">{hook.activeRunPhase ?? "running"}</span>
            )}
            {hook.queuedRunCount > 0 && (
              <span className="badge-warn">queued: {hook.queuedRunCount}</span>
            )}
          </div>
          <ValueTreeView label="snapshot" value={hook.snapshot} path={`${basePath}.snapshot`} {...treeCtx} />
        </div>
      );
    case "resource":
      return (
        <div className="hook-body">
          <div className="hook-tags">
            <span className="tag-code">phase: {hook.snapshot?.phase ?? "unknown"}</span>
            {hook.activeOperationKind !== undefined && (
              <span className="tag-accent">op: {hook.activeOperationKind}</span>
            )}
            {hook.queuedOperationKind !== undefined && (
              <span className="badge-warn">queued: {hook.queuedOperationKind}</span>
            )}
            <span className="tag-muted">active actions: {hook.activeActionCount}</span>
          </div>
          <ValueTreeView label="snapshot" value={hook.snapshot} path={`${basePath}.snapshot`} {...treeCtx} />
          <ValueTreeView
            label="input"
            value={hook.input}
            defaultExpandDepth={0}
            path={`${basePath}.input`}
            {...treeCtx}
          />
        </div>
      );
    case "rules":
      return <RulesDetailsView hook={hook} basePath={basePath} treeCtx={treeCtx} />;
    case "machine":
      return <MachineDetailsView hook={hook} basePath={basePath} treeCtx={treeCtx} />;
    case "export":
      return (
        <div className="hook-body">
          <div className="hook-tags">
            <span className="tag-code">{hook.exportedKind}</span>
            <span className="tag-muted">members: {hook.memberNames.join(", ") || "none"}</span>
            {hook.snapshotPath !== undefined && (
              <span className="tag-code">{hook.snapshotPath}</span>
            )}
          </div>
        </div>
      );
  }
}

function formatHookHeading(hook: HookInspection): string {
  switch (hook.kind) {
    case "state":
      return "useState";
    case "labelState":
      return "useLabelState";
    case "arrayState":
      return "useArrayState";
    case "reducer":
      return "useReducer";
    case "mutable":
      return "useMutable";
    case "memo":
      return "useMemo";
    case "callback":
      return "useCallback";
    case "effect":
      return "useEffect";
    case "externalStore":
      return "useSyncExternalStore";
    case "model":
      return "useModel";
    case "usePort":
      return "usePort";
    case "connect":
      return hook.listener ? "useListen" : "useConnect";
    case "snapshot":
      return "useSnapshot";
    case "signal":
      return `useSignal (${hook.name})`;
    case "slot":
      return `useSlot (${hook.name})`;
    case "future":
      return "useFuture";
    case "resource":
      return "useResource";
    case "machine":
      return `useMachine${hook.machineName !== undefined ? ` (${hook.machineName})` : ""}`;
    case "rules":
      return "useRules";
    case "export":
      return "useExport";
  }
}

const EMPTY_WATCH: readonly string[] = Object.freeze([]);

function LiveModelView({
  model,
  hookNamesByModel,
  historySessionId,
  onValueHistory,
  showHistory,
  modelEvaluations,
  liveCache,
  onInspectObject,
  canDispatch = false,
  onDispatchSignal,
  onSelectModel,
  onTraceOperation,
  declaredPaths,
  watchedPaths,
  onToggleWatch,
}: {
  readonly historySessionId?: string;
  readonly onValueHistory?: WatchHistoryQuery;
  readonly declaredPaths?: ReadonlySet<string>;
  readonly watchedPaths?: readonly string[];
  readonly onToggleWatch?: (path: string) => void;
  readonly model: ModelInspection;
  readonly hookNamesByModel?: HookNamesByModel;
  readonly showHistory: boolean;
  readonly modelEvaluations: readonly EvaluationRecord[];
  readonly liveCache?: Readonly<Record<number, LiveObjectInspectionResult>>;
  readonly onInspectObject?: (
    objectId: number,
    options?: LiveObjectInspectOptions,
  ) => Promise<LiveObjectInspectionResult>;
  readonly canDispatch?: boolean;
  readonly onDispatchSignal?: (
    modelId: ModelId,
    signal: string,
    args: unknown[],
  ) => Promise<DispatchSignalResult>;
  readonly onSelectModel: (modelId: ModelId) => void;
  readonly onTraceOperation: (operationId: OperationId, direction: "backward" | "forward") => void;
}): ReactElement {
  const [dataSearch, setDataSearch] = useState("");
  const [showDiffSummary, setShowDiffSummary] = useState(false);
  const [watchedPathsByModel, setWatchedPathsByModel] = useState<Readonly<Record<number, readonly string[]>>>({});
  const [watchDraft, setWatchDraft] = useState("");
  const [dispatchDrafts, setDispatchDrafts] = useState<Readonly<Record<string, string>>>({});
  const [dispatchStatus, setDispatchStatus] = useState<
    Readonly<Record<string, { readonly busy?: boolean; readonly error?: string; readonly result?: DispatchSignalResult }>>
  >({});

  // Retain previous live snapshot across 1.5s polls: only advance prevModel when commitCount/evaluationCount changes.
  const prevStateRef = useRef<{
    modelId: ModelId;
    commitCount: number;
    evaluationCount: number;
    current: ModelInspection;
    previous: ModelInspection | undefined;
  } | null>(null);

  if (prevStateRef.current === null || prevStateRef.current.modelId !== model.id) {
    prevStateRef.current = {
      modelId: model.id,
      commitCount: model.commitCount,
      evaluationCount: model.evaluationCount,
      current: model,
      previous: undefined,
    };
  } else if (
    prevStateRef.current.commitCount !== model.commitCount ||
    prevStateRef.current.evaluationCount !== model.evaluationCount
  ) {
    prevStateRef.current = {
      modelId: model.id,
      commitCount: model.commitCount,
      evaluationCount: model.evaluationCount,
      current: model,
      previous: prevStateRef.current.current,
    };
  }
  const previousModel = prevStateRef.current.previous;

  const latestCommittedEval = useMemo(() => {
    for (let i = modelEvaluations.length - 1; i >= 0; i -= 1) {
      const ev = modelEvaluations[i];
      if (ev !== undefined && ev.outcome === "commit" && "previousOutput" in ev) {
        return ev;
      }
    }
    return undefined;
  }, [modelEvaluations]);

  const { diffEntries, diffKindByPath } = useMemo(() => {
    const entries: InspectionDiffEntry[] = [];
    const kindMap = new Map<string, InspectionDiffKind>();
    if (previousModel !== undefined) {
      const inDiff = diffInspectionValues(previousModel.input, model.input, { basePath: "input" });
      const outDiff = diffInspectionValues(previousModel.output, model.output, { basePath: "output" });
      entries.push(...inDiff.entries, ...outDiff.entries);
      const hookCount = Math.min(previousModel.hooks.length, model.hooks.length);
      for (let i = 0; i < hookCount; i += 1) {
        const prevH = previousModel.hooks[i];
        const nextH = model.hooks[i];
        if (prevH !== undefined && nextH !== undefined && prevH.kind === nextH.kind) {
          if ("value" in prevH && "value" in nextH) {
            const hd = diffInspectionValues(prevH.value, nextH.value, { basePath: `hooks[${i}].value` });
            entries.push(...hd.entries);
          } else if (prevH.kind === "machine" && nextH.kind === "machine") {
            const md = diffInspectionValues(prevH.term, nextH.term, { basePath: `hooks[${i}].term` });
            entries.push(...md.entries);
          }
        }
      }
    } else if (latestCommittedEval !== undefined) {
      const outDiff = diffInspectionValues(latestCommittedEval.previousOutput, model.output, {
        basePath: "output",
      });
      entries.push(...outDiff.entries);
    }
    for (const e of entries) {
      kindMap.set(e.path, e.kind);
    }
    return { diffEntries: entries, diffKindByPath: kindMap };
  }, [model, previousModel, latestCommittedEval]);

  const { searchMatchedPaths, searchAncestorPaths } = useMemo(() => {
    const q = dataSearch.trim();
    if (q.length === 0) {
      return { searchMatchedPaths: undefined, searchAncestorPaths: undefined };
    }
    const matched = new Set<string>();
    const ancestors = new Set<string>();
    const merge = (res: { readonly matched: Set<string>; readonly ancestors: Set<string> }) => {
      for (const p of res.matched) matched.add(p);
      for (const p of res.ancestors) ancestors.add(p);
    };
    merge(collectSearchMatchPaths(model.input, "input", q));
    merge(collectSearchMatchPaths(model.output, "output", q));
    for (const hook of model.hooks) {
      const bp = `hooks[${hook.index}]`;
      if ("value" in hook) merge(collectSearchMatchPaths(hook.value, `${bp}.value`, q));
      if ("cachedOutput" in hook) merge(collectSearchMatchPaths(hook.cachedOutput, `${bp}.cachedOutput`, q));
      if ("currentValue" in hook) merge(collectSearchMatchPaths(hook.currentValue, `${bp}.currentValue`, q));
      if ("snapshot" in hook) merge(collectSearchMatchPaths(hook.snapshot, `${bp}.snapshot`, q));
      if ("term" in hook) merge(collectSearchMatchPaths(hook.term, `${bp}.term`, q));
    }
    for (let i = 0; i < model.ports.snapshots.length; i += 1) {
      merge(collectSearchMatchPaths(model.ports.snapshots[i]?.currentValue, `ports.snapshots[${i}].currentValue`, q));
    }
    return { searchMatchedPaths: matched, searchAncestorPaths: ancestors };
  }, [model, dataSearch]);

  const controlled = watchedPaths !== undefined && onToggleWatch !== undefined;
  const watchedList = controlled ? watchedPaths : (watchedPathsByModel[model.id] ?? EMPTY_WATCH);
  const watchedSet = useMemo(() => new Set(watchedList), [watchedList]);

  const handleToggleWatch = (targetPath: string) => {
    if (controlled) {
      onToggleWatch(targetPath);
      return;
    }
    setWatchedPathsByModel((prev) => {
      const cur = prev[model.id] ?? [];
      const next = cur.includes(targetPath)
        ? cur.filter((p) => p !== targetPath)
        : [...cur, targetPath];
      return { ...prev, [model.id]: next };
    });
  };

  const treeCtx: TreeContext = {
    objectIds: model.objectIds,
    liveCache,
    onInspectObject,
    onSelectModel,
    diffKindByPath,
    searchMatchedPaths,
    searchAncestorPaths,
    watchedPaths: watchedSet,
    onToggleWatch: handleToggleWatch,
  };

  const signalEndpoints = model.ports.endpoints.filter((e) => e.signalRegistrations > 0);
  const exportedSignalEndpoints = signalEndpoints.filter((e) => e.exported);
  const slotEndpoints = model.ports.endpoints.filter((e) => e.slotRegistrations > 0);

  const handleDispatch = async (signalName: string) => {
    if (!canDispatch || onDispatchSignal === undefined) return;
    const key = `${model.id}:${signalName}`;
    const rawText = (dispatchDrafts[key] ?? "").trim();
    let parsedArgs: unknown[] = [];
    if (rawText.length > 0) {
      try {
        const parsed: unknown = JSON.parse(rawText);
        if (!Array.isArray(parsed)) {
          setDispatchStatus((prev) => ({ ...prev, [key]: { error: "Arguments must be a JSON array, e.g. [1, \"ok\"]" } }));
          return;
        }
        parsedArgs = parsed;
      } catch (err: unknown) {
        setDispatchStatus((prev) => ({
          ...prev,
          [key]: { error: err instanceof Error ? err.message : "Invalid JSON" },
        }));
        return;
      }
    }
    setDispatchStatus((prev) => ({ ...prev, [key]: { busy: true } }));
    try {
      const res = await onDispatchSignal(model.id, signalName, parsedArgs);
      setDispatchStatus((prev) => ({ ...prev, [key]: { result: res } }));
    } catch (err: unknown) {
      setDispatchStatus((prev) => ({
        ...prev,
        [key]: { error: err instanceof Error ? err.message : String(err) },
      }));
    }
  };

  return (
    <div className="inspector-scroll" data-testid="model-inspector-detail">
      <div className="inspector-hero">
        <div>
          <h2 className="hero-title">
            {model.name} <span className="hero-id">#{model.id}</span>
          </h2>
          <EditorButton modelId={model.id} />
          <div className="hero-stats">
            <span className={`status-badge status-${model.status}`}>{model.status}</span>
            <span>Evaluations: <strong>{model.evaluationCount}</strong></span>
            <span>Commits: <strong>{model.commitCount}</strong></span>
            {model.scheduled && <span className="badge-warn">scheduled</span>}
            {model.evaluating && <span className="tag-accent">evaluating</span>}
          </div>
        </div>
        <div className="inspector-toolbar">
          <input
            type="search"
            className="text-input inspector-data-search"
            placeholder="Search data keys / values…"
            aria-label="Search model data"
            value={dataSearch}
            onChange={(e) => setDataSearch(e.target.value)}
          />
          {dataSearch.trim().length > 0 && (
            <span className="tag-accent" data-testid="data-search-count">
              {searchMatchedPaths?.size ?? 0} matches
            </span>
          )}
          <button
            type="button"
            className={`btn btn-sm ${showDiffSummary ? "btn-active" : ""}`}
            data-testid="toggle-diff-btn"
            onClick={() => setShowDiffSummary((v) => !v)}
          >
            Diff ({diffEntries.length})
          </button>
        </div>
      </div>

      {showDiffSummary && (
        <section className="card" data-testid="model-diff-summary">
          <h3 className="card-title">
            State Diff vs Previous ({diffEntries.length} {diffEntries.length === 1 ? "change" : "changes"})
          </h3>
          {diffEntries.length === 0 ? (
            <div className="empty-hint">No field-level changes detected against previous commit/snapshot.</div>
          ) : (
            <div className="diff-entry-list">
              {diffEntries.slice(0, 50).map((entry, idx) => (
                <div key={`${entry.path}-${idx}`} className={`diff-entry-row vt-diff-${entry.kind}`}>
                  <span className={`vt-diff-badge vt-diff-badge-${entry.kind}`}>{entry.kind}</span>
                  <span className="tag-code">{entry.path || "(root)"}</span>
                  {entry.kind === "changed" && (
                    <div className="vt-muted">
                      <ValueTreeView value={entry.before} defaultExpandDepth={0} />
                      <span>→</span>
                      <ValueTreeView value={entry.after} defaultExpandDepth={0} />
                    </div>
                  )}
                  {entry.kind === "added" && (
                    <div className="vt-muted"><ValueTreeView value={entry.after} defaultExpandDepth={0} /></div>
                  )}
                  {entry.kind === "removed" && (
                    <div className="vt-muted"><ValueTreeView value={entry.before} defaultExpandDepth={0} /></div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {(watchedList.length > 0 || watchDraft.length > 0) && (
        <section className="card" data-testid="watch-expressions-panel">
          <div className="watch-header">
            <h3 className="card-title">Watch ({watchedList.length})</h3>
            <form
              className="watch-add-form"
              onSubmit={(e) => {
                e.preventDefault();
                const trimmed = watchDraft.trim();
                if (trimmed.length > 0 && !watchedSet.has(trimmed)) {
                  handleToggleWatch(trimmed);
                }
                setWatchDraft("");
              }}
            >
              <input
                type="text"
                className="text-input watch-input"
                placeholder="Add path (e.g. output.count)"
                value={watchDraft}
                onChange={(e) => setWatchDraft(e.target.value)}
              />
              <button type="submit" className="btn btn-sm">Add</button>
            </form>
          </div>
          <div className="watch-list">
            {watchedList.map((wPath) => {
              const res = lookupInspectionPath(model, wPath);
              const wDiff = diffKindByPath.get(wPath);
              return (
                <div key={wPath} className={`watch-row ${wDiff ? `vt-diff-${wDiff}` : ""}`}>
                  <span className="tag-code">{wPath}</span>
                  {declaredPaths?.has(wPath) && <span className="vt-badge">Declared</span>}
                  {wDiff && <span className={`vt-diff-badge vt-diff-badge-${wDiff}`}>{wDiff}</span>}
                  {res.omitted ? (
                    <span className="vt-badge">[Omitted]</span>
                  ) : !res.pathFound ? (
                    <span className="vt-muted">(missing)</span>
                  ) : (
                    <ValueTreeView value={res.value} defaultExpandDepth={0} onSelectModel={onSelectModel} />
                  )}
                  {onValueHistory && (
                    <WatchHistory
                      key={JSON.stringify([historySessionId, model.id, wPath])}
                      modelId={model.id}
                      path={wPath}
                      query={onValueHistory}
                      onTraceOperation={onTraceOperation}
                    />
                  )}
                  <button
                    type="button"
                    className="vt-mini-btn"
                    onClick={() => handleToggleWatch(wPath)}
                  >
                    ×
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {model.hasTerminalError && (
        <div className="error-banner">
          <strong>Terminal Error:</strong>
          <ValueTreeView
            value={model.terminalError}
            path="terminalError"
            {...treeCtx}
          />
        </div>
      )}

      <div className="two-col-grid">
        <section className="card">
          <h3 className="card-title">Committed Input</h3>
          <ValueTreeView
            value={model.input}
            defaultExpandDepth={2}
            path="input"
            {...treeCtx}
          />
        </section>
        <section className="card">
          <h3 className="card-title">Committed Output</h3>
          <ValueTreeView
            value={model.output}
            defaultExpandDepth={2}
            path="output"
            {...treeCtx}
          />
        </section>
      </div>

      <section className="card">
        <h3 className="card-title">Hooks ({model.hooks.length})</h3>
        {model.hooks.length === 0 ? (
          <div className="empty-hint">Model declared no Hooks.</div>
        ) : (
          <div className="hooks-grid">
            {model.hooks.map((hook) => {
              const hookName = lookupHookName(hookNamesByModel, model.id, hook.index);
              return (
                <div key={hook.index} className="hook-item" data-testid={`hook-item-${hook.index}`}>
                  <div className="hook-header">
                    <span className="hook-index">[{hook.index}]</span>
                    {hookName !== undefined && (
                      <code className="hook-var-name" data-testid={`hook-name-${hook.index}`}>{hookName}</code>
                    )}
                    <EditorButton modelId={model.id} hookIndex={hook.index} />
                    <span className="hook-kind">{formatHookHeading(hook)}</span>
                  </div>
                  {renderHookBody(hook, treeCtx)}
                </div>
              );
            })}
          </div>
        )}
      </section>

      <div className="two-col-grid">
        <section className="card">
          <h3 className="card-title">Ports & Snapshots</h3>
          <div className="port-group">
            <div className="port-row">
              <span className="port-label">Signals:</span>
              {signalEndpoints.length === 0 ? (
                <span className="vt-muted">none</span>
              ) : (
                signalEndpoints.map((ep) => (
                  <span key={ep.name} className="tag-code">
                    {ep.name}
                    {ep.exported ? " (exported)" : ""}
                  </span>
                ))
              )}
            </div>
            {canDispatch && onDispatchSignal !== undefined && exportedSignalEndpoints.length > 0 && (
              <div className="dispatch-panel" data-testid="signal-dispatch-panel">
                <div className="dispatch-panel-title">
                  Dispatch Exported Signal <span className="vt-muted">(JSON array args; BigInt/Date/Map/Set/functions unsupported)</span>
                </div>
                {exportedSignalEndpoints.map((ep) => {
                  const key = `${model.id}:${ep.name}`;
                  const draft = dispatchDrafts[key] ?? "[]";
                  const st = dispatchStatus[key];
                  return (
                    <div key={ep.name} className="dispatch-row" data-testid={`dispatch-row-${ep.name}`}>
                      <span className="tag-code">{ep.name}</span>
                      <input
                        type="text"
                        className="input-compact dispatch-args-input"
                        aria-label={`JSON args for ${ep.name}`}
                        placeholder="[]"
                        disabled={st?.busy === true}
                        value={draft}
                        onChange={(e) => {
                          const val = e.target.value;
                          setDispatchDrafts((prev) => ({ ...prev, [key]: val }));
                        }}
                      />
                      <button
                        type="button"
                        className="btn-primary"
                        disabled={st?.busy === true}
                        onClick={() => void handleDispatch(ep.name)}
                      >
                        {st?.busy ? "Dispatching…" : "Dispatch"}
                      </button>
                      {st?.error !== undefined && (
                        <span className="vt-err" data-testid={`dispatch-error-${ep.name}`}>{st.error}</span>
                      )}
                      {st?.result !== undefined && (
                        <>
                          <span className={st.result.ok ? "tag-accent" : "vt-err"}>
                            {st.result.ok ? "dispatched" : "threw"}
                          </span>
                          {!st.result.ok && st.result.error !== undefined && (
                            <div data-testid={`dispatch-threw-${ep.name}`}>
                              <ValueTreeView value={st.result.error} />
                            </div>
                          )}
                          {st.result.operationId !== undefined && (
                            <button
                              type="button"
                              className="trace-btn"
                              onClick={() => onTraceOperation(st.result!.operationId!, "forward")}
                            >
                              Trace Impact (op #{st.result.operationId})
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
            <div className="port-row">
              <span className="port-label">Slots:</span>
              {slotEndpoints.length === 0 ? (
                <span className="vt-muted">none</span>
              ) : (
                slotEndpoints.map((ep) => (
                  <span key={ep.name} className="tag-code">
                    {ep.name}
                  </span>
                ))
              )}
            </div>
            <div className="port-row">
              <span className="port-label">Observers (useModel):</span>
              {model.observerModelIds.length === 0 ? (
                <span className="vt-muted">none</span>
              ) : (
                model.observerModelIds.map((obsId) => (
                  <button
                    key={obsId}
                    type="button"
                    className="chip chip-model"
                    onClick={() => onSelectModel(obsId)}
                  >
                    Model #{obsId}
                  </button>
                ))
              )}
            </div>
          </div>
          {model.ports.snapshots.length > 0 && (
            <div className="snapshots-sublist">
              {model.ports.snapshots.map((snap, snapIndex) => (
                <div key={snap.rootPath} className="snapshot-entry">
                  <div className="hook-tags">
                    <span className="tag-code">
                      {snap.exportName !== undefined ? `${snap.exportName} (${snap.rootPath})` : snap.rootPath}
                    </span>
                    <span className="tag-muted">subscribers: {snap.subscriberCount}</span>
                  </div>
                  <ValueTreeView
                    label="value"
                    value={snap.currentValue}
                    path={`ports.snapshots[${snapIndex}].currentValue`}
                    {...treeCtx}
                  />
                </div>
              ))}
            </div>
          )}
        </section>

        {showHistory && (
        <section className="card">
          <h3 className="card-title">Evaluation Reasons ({modelEvaluations.length})</h3>
          {modelEvaluations.length === 0 ? (
            <div className="empty-hint">No recorded evaluations in current buffer.</div>
          ) : (
            <div className="eval-list">
              {[...modelEvaluations].reverse().slice(0, 15).map((ev) => {
                const evDiff =
                  ev.outcome === "commit" && "previousOutput" in ev
                    ? diffInspectionValues(ev.previousOutput, ev.output, { basePath: "output", maxEntries: 10 })
                    : undefined;
                return (
                  <div key={ev.operationId} className="eval-row">
                    <div className="eval-row-header">
                      <span className="tag-code">op #{ev.operationId}</span>
                      <span className={`outcome-pill outcome-${ev.outcome}`}>{ev.outcome}</span>
                      {ev.outputChanged && <span className="tag-accent">output changed</span>}
                      {evDiff?.changed && (
                        <span className="tag-muted">
                          Δ {evDiff.entries.length}{evDiff.truncated ? "+" : ""}
                        </span>
                      )}
                      {ev.durationMs !== undefined && (
                        <span className="tag-muted">{ev.durationMs.toFixed(2)}ms</span>
                      )}
                      <button
                        type="button"
                        className="trace-btn"
                        onClick={() => onTraceOperation(ev.operationId, "backward")}
                      >
                        Trace Why (DAG)
                      </button>
                    </div>
                    <div className="cause-list">
                      {ev.causes.map((c, idx) => (
                        <span key={idx} className="cause-chip">
                          {describeExecutionCause(c, hookNamesByModel)}
                        </span>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
        )}
      </div>
    </div>
  );
}

export function ModelInspectorPanel({
  detail,
  hookNamesByModel,
  historySessionId,
  onValueHistory,
  showHistory = true,
  evaluations,
  liveCache,
  onInspectObject,
  canDispatch,
  onDispatchSignal,
  onSelectModel,
  onTraceOperation,
  declaredPaths,
  watchedPaths,
  onToggleWatch,
}: ModelInspectorPanelProps): ReactElement {
  if (detail === undefined || !detail.found) {
    return (
      <div className="empty-panel">
        Select an active or disposed Model instance from the left Model Explorer to inspect its state, Hooks, Ports, and evaluation reasons.
      </div>
    );
  }

  if (detail.model !== undefined) {
    const modelEvals = evaluations.filter((e) => e.modelId === detail.model!.id);
    return (
      <LiveModelView
        key={historySessionId}
        historySessionId={historySessionId}
        onValueHistory={onValueHistory}
        model={detail.model}
        hookNamesByModel={hookNamesByModel}
        showHistory={showHistory}
        modelEvaluations={modelEvals}
        liveCache={liveCache}
        onInspectObject={onInspectObject}
        canDispatch={canDispatch}
        onDispatchSignal={onDispatchSignal}
        onSelectModel={onSelectModel}
        onTraceOperation={onTraceOperation}
        declaredPaths={declaredPaths}
        watchedPaths={watchedPaths}
        onToggleWatch={onToggleWatch}
      />
    );
  }

  if (detail.recorded !== undefined) {
    const rec = detail.recorded;
    const modelEvals = evaluations.filter((e) => e.modelId === rec.id);
    return (
      <div className="inspector-scroll" data-testid="model-inspector-disposed">
        <div className="inspector-hero">
          <div>
            <h2 className="hero-title">
              {rec.name} <span className="hero-id">#{rec.id}</span>
            </h2>
            <EditorButton modelId={rec.id} />
            <div className="hero-stats">
              <span className="status-badge status-disposed">
                disposed ({rec.disposeReason ?? "explicit"})
              </span>
              <span>Evaluations: <strong>{rec.evaluationCount}</strong></span>
              <span>Commits: <strong>{rec.commitCount}</strong></span>
              {rec.lifetimeMs !== undefined && (
                <span>Lifetime: <strong>{rec.lifetimeMs.toFixed(2)}ms</strong></span>
              )}
            </div>
          </div>
        </div>
        <div className="card">
          <p className="vt-muted">
            Live references and Hook cells were immediately released upon disposal finalization so DevTools never retains garbage-collectable Model state. Historical evaluations remain available below.
          </p>
          {rec.terminalError !== undefined && (
            <div className="error-banner">
              <strong>Terminal Error at Disposal:</strong>
              <ValueTreeView value={rec.terminalError} onSelectModel={onSelectModel} />
            </div>
          )}
        </div>
        {showHistory && (
        <section className="card">
          <h3 className="card-title">Historical Evaluations ({modelEvals.length})</h3>
          <div className="eval-list">
            {[...modelEvals].reverse().map((ev) => (
              <div key={ev.operationId} className="eval-row">
                <div className="eval-row-header">
                  <span className="tag-code">op #{ev.operationId}</span>
                  <span className={`outcome-pill outcome-${ev.outcome}`}>{ev.outcome}</span>
                  <button
                    type="button"
                    className="trace-btn"
                    onClick={() => onTraceOperation(ev.operationId, "backward")}
                  >
                    Trace Why (DAG)
                  </button>
                </div>
                <div className="cause-list">
                  {ev.causes.map((c, idx) => (
                    <span key={idx} className="cause-chip">
                      {describeExecutionCause(c, hookNamesByModel)}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
        )}
      </div>
    );
  }

  return <div className="empty-panel">Model details unavailable.</div>;
}
