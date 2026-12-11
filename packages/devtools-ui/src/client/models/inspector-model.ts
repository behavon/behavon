import Behavon, {
  type Model,
  type Signal,
  type SnapshotRootId,
} from "behavon";
import type {
  CausalityGraph,
  AnomaliesReport,
  DiagnosticsSummary,
  FailureContextReport,
  PendingOperationsReport,
  PerformanceProfile,
  LongTermStatsReport,
  DroppedEventRange,
  InspectionRecordingInterval,
  EvaluationRecord,
  ExportedInspectionSession,
  InspectionEvent,
  ModelId,
  ModelRelation,
  OperationId,
  RecordedModelSummary,
  RelationshipGraph,
  RuleFactsLoadedEvent,
  SignalInvocationRecord,
  TransactionRecord,
} from "behavon/inspector";
import type { UiSessionInfo } from "../../shared/protocol.js";
import type {
  DevToolsClientAdapter,
  InspectModelQueryResult,
  InspectorSnapshotBundle,
  GetSignalsQueryResult,
  ModelStatusCounts,
} from "../api/devtools-client.js";
import {
  deriveRecentActivity,
  type RecentActivityOverlay,
} from "./recent-activity.js";
import { formatHookSlot, lookupHookName, type HookNamesByModel } from "./hook-names.js";
import {
  loadPersistedInspectorContext,
  savePersistedInspectorContext,
  type DeepLinkContext,
} from "./ui-persistence.js";

export type InspectorWorkspaceTab =
  | "inspector"
  | "timeline"
  | "causality"
  | "relationships"
  | "signal-structure"
  | "signals-transactions"
  | "diagnostics";

export type CausalityDiagramMode = "dag" | "sequence" | "timing";

export type ModelStatusFilter = "all" | "active" | "disposed" | "error";

export type TimelineCategoryFilter =
  | "all"
  | "lifecycle"
  | "signal-slot"
  | "rules"
  | "state"
  | "evaluation"
  | "effect-snapshot"
  | "transaction"
  | "async-machine"
  | "external";

export interface InspectorViewState {
  readonly sessions: readonly UiSessionInfo[];
  readonly activeSessionId: string | null;
  readonly bridgeUrls: readonly string[];
  readonly serverReachable: boolean;
  readonly loading: boolean;
  readonly errorMessage: string | null;
  readonly autoRefresh: boolean;
  readonly evaluationHistory?: boolean;
  readonly watchAnomalies?: boolean;
  readonly activeTab: InspectorWorkspaceTab;

  // Model Explorer & Model Inspector
  readonly models: readonly RecordedModelSummary[];
  /** Models matching the search in the session; `models` holds at most the list limit of them. */
  readonly modelTotalCount: number;
  /** Active and disposed Models among all matches, not only the listed ones. */
  readonly modelStatusCounts: ModelStatusCounts;
  readonly filteredModels: readonly RecordedModelSummary[];
  readonly selectedModelId: ModelId | null;
  readonly modelDetail: InspectModelQueryResult | undefined;
  readonly hookNamesByModel?: HookNamesByModel;
  readonly modelSearch: string;
  readonly modelStatusFilter: ModelStatusFilter;
  readonly includeDisposed: boolean;

  // Timeline & Evaluation History
  readonly events: readonly InspectionEvent[];
  readonly filteredEvents: readonly InspectionEvent[];
  readonly drops: readonly DroppedEventRange[];
  readonly recordingIntervals?: readonly InspectionRecordingInterval[] | undefined;
  readonly evaluations: readonly EvaluationRecord[];
  readonly timelineCategory: TimelineCategoryFilter;
  readonly timelineSourceFilter: string;
  readonly timelineSearch: string;
  readonly timelineOnlySelectedModel: boolean;
  readonly selectedField?: string | null;
  readonly selectedEventSequence: number | null;

  // Causality DAG / UML Sequence / UML Timing
  readonly causalityRootOperationId: OperationId | null;
  readonly causalityDirection: "backward" | "forward";
  readonly causalityViewMode: CausalityDiagramMode;
  readonly timingCompressGaps: boolean;
  readonly causalityGraph: CausalityGraph | undefined;
  readonly selectedCausalityOperationId: OperationId | null;

  // Relationship Graph & Recent Activity Overlay
  readonly relationshipGraph: RelationshipGraph;
  readonly relationshipNeighborhoodOnly: boolean;
  readonly enabledRelationKinds: readonly ModelRelation["kind"][];
  readonly showActivityOverlay: boolean;
  readonly recentActivity: RecentActivityOverlay;

  // Signals & Transactions
  readonly signals: readonly SignalInvocationRecord[];
  readonly ruleFactLoads?: readonly RuleFactsLoadedEvent[] | undefined;
  readonly transactions: readonly TransactionRecord[];
  readonly signalsSubTab: "signals" | "transactions";

  // Diagnostics, Focus Window & Watch Signal
  readonly diagnosticsSummary: DiagnosticsSummary | undefined;
  /** Experimental reports; `undefined` when the session lacks the capability or they were not read. */
  readonly anomalies: AnomaliesReport | undefined;
  readonly pendingOperations: PendingOperationsReport | undefined;
  readonly failureContext: FailureContextReport | undefined;
  readonly performanceProfile: PerformanceProfile | undefined;
  readonly longTermStats: LongTermStatsReport | undefined;
  readonly focusFromSequence: number | null;
  readonly focusToSequence: number | null;
  readonly watchedSignal: { readonly modelId?: ModelId; readonly signal: string } | null;
  readonly watchedSignals: readonly SignalInvocationRecord[];
  /** Effective paths for the displayed Model, including declarations. */
  readonly watchedPaths?: readonly string[];
  readonly declaredPaths?: ReadonlySet<string>;
  readonly declaredWatchCount?: number;
  readonly unmatchedDefaults?: number;
  /** Manual paths by instance, retained across tab and session changes. */
  readonly watchedPathsByModel: Readonly<Record<string, readonly string[]>>;
}

/**
 * Key of one Model's Watch list. Model ids restart at 1 in every Behavon runtime, so the id alone
 * does not name a Model; the runtime id does, and the session id stands in when no runtime id is known.
 */
export function watchListKey(runtimeId: string | undefined, sessionId: string | null, modelId: ModelId): string {
  return `${runtimeId ?? `session:${sessionId ?? ""}`}#${modelId}`;
}

export interface InspectorPort {
  readonly view: SnapshotRootId<InspectorViewState>;
  readonly selectSession: Signal<readonly [sessionId: string, location?: DeepLinkContext]>;
  readonly closeSession: Signal<readonly [sessionId: string]>;
  readonly importOfflineSession: Signal<readonly [session: ExportedInspectionSession, label?: string]>;
  readonly refreshNow: Signal<readonly []>;
  readonly setEvaluationHistory: Signal<readonly [enabled: boolean]>;
  readonly setWatchAnomalies: Signal<readonly [enabled: boolean]>;
  readonly setAutoRefresh: Signal<readonly [enabled: boolean]>;
  readonly controlRecording: Signal<readonly [action: "start" | "stop" | "pause" | "resume" | "clear", includeValues?: boolean]>;
  readonly controlLongTermStats: Signal<
    readonly [
      action: "startLongTermStats" | "stopLongTermStats" | "resetLongTermStats",
      options?: { readonly lightweightCapture?: boolean },
    ]
  >;
  readonly setActiveTab: Signal<readonly [tab: InspectorWorkspaceTab]>;
  readonly selectModel: Signal<readonly [modelId: ModelId | null, openInspector?: boolean]>;
  readonly openSignalStructure: Signal<readonly [modelId: ModelId]>;
  readonly setModelSearch: Signal<readonly [query: string]>;
  readonly setModelStatusFilter: Signal<readonly [filter: ModelStatusFilter]>;
  readonly setIncludeDisposed: Signal<readonly [include: boolean]>;
  readonly setTimelineCategory: Signal<readonly [category: TimelineCategoryFilter]>;
  readonly setTimelineSourceFilter: Signal<readonly [source: string]>;
  readonly setTimelineSearch: Signal<readonly [search: string]>;
  readonly setTimelineOnlySelectedModel: Signal<readonly [onlySelected: boolean]>;
  readonly selectField: Signal<readonly [path: string | null]>;
  readonly selectTimelineEvent: Signal<readonly [sequence: number | null]>;
  readonly traceOperation: Signal<readonly [operationId: OperationId, direction: "backward" | "forward"]>;
  readonly selectCausalityNode: Signal<readonly [operationId: OperationId | null]>;
  readonly setCausalityViewMode: Signal<readonly [mode: CausalityDiagramMode]>;
  readonly setTimingCompressGaps: Signal<readonly [compress: boolean]>;
  readonly setRelationshipNeighborhoodOnly: Signal<readonly [onlyNeighborhood: boolean]>;
  readonly toggleRelationKind: Signal<readonly [kind: ModelRelation["kind"]]>;
  readonly setShowActivityOverlay: Signal<readonly [enabled: boolean]>;
  readonly setSignalsSubTab: Signal<readonly [subTab: "signals" | "transactions"]>;
  readonly setFocusWindow: Signal<readonly [fromSequence: number | null, toSequence: number | null]>;
  readonly configureCollector: Signal<readonly [update: { readonly maxEvents?: number; readonly maxDepth?: number; readonly trackDisposedAccess?: boolean }]>;
  readonly setWatchedSignal: Signal<readonly [target: { readonly modelId?: ModelId; readonly signal: string } | null]>;
  readonly toggleWatchedPath: Signal<readonly [key: string, path: string]>;
}

export const inspectorPort = Behavon.createPort<InspectorPort>({
  view: Behavon.SnapshotType(),
  selectSession: Behavon.SignalType(),
  closeSession: Behavon.SignalType(),
  importOfflineSession: Behavon.SignalType(),
  refreshNow: Behavon.SignalType(),
  setEvaluationHistory: Behavon.SignalType(),
  setWatchAnomalies: Behavon.SignalType(),
  setAutoRefresh: Behavon.SignalType(),
  controlRecording: Behavon.SignalType(),
  controlLongTermStats: Behavon.SignalType(),
  setActiveTab: Behavon.SignalType(),
  selectModel: Behavon.SignalType(),
  openSignalStructure: Behavon.SignalType(),
  setModelSearch: Behavon.SignalType(),
  setModelStatusFilter: Behavon.SignalType(),
  setIncludeDisposed: Behavon.SignalType(),
  setTimelineCategory: Behavon.SignalType(),
  setTimelineSourceFilter: Behavon.SignalType(),
  setTimelineSearch: Behavon.SignalType(),
  setTimelineOnlySelectedModel: Behavon.SignalType(),
  selectField: Behavon.SignalType(),
  selectTimelineEvent: Behavon.SignalType(),
  traceOperation: Behavon.SignalType(),
  selectCausalityNode: Behavon.SignalType(),
  setCausalityViewMode: Behavon.SignalType(),
  setTimingCompressGaps: Behavon.SignalType(),
  setRelationshipNeighborhoodOnly: Behavon.SignalType(),
  toggleRelationKind: Behavon.SignalType(),
  setShowActivityOverlay: Behavon.SignalType(),
  setSignalsSubTab: Behavon.SignalType(),
  setFocusWindow: Behavon.SignalType(),
  configureCollector: Behavon.SignalType(),
  setWatchedSignal: Behavon.SignalType(),
  toggleWatchedPath: Behavon.SignalType(),
});

const ALL_RELATION_KINDS: readonly ModelRelation["kind"][] = Object.freeze([
  "observation",
  "port-reference",
  "connection",
  "snapshot-channel",
  "external-store",
  "listener",
  "rule-input",
]);

export function classifyEventCategory(event: InspectionEvent): Exclude<TimelineCategoryFilter, "all"> {
  switch (event.type) {
    case "model-created":
    case "model-disposed":
    case "disposed-access":
      return "lifecycle";
    case "signal-invoked":
    case "signal-returned":
    case "signal-thrown":
    case "slot-delivered":
    case "slot-returned":
    case "slot-thrown":
    case "listener-delivered":
    case "listener-returned":
    case "listener-thrown":
    case "connection-changed":
      return "signal-slot";
    case "rule-facts-loaded":
    case "rule-asked":
    case "rule-decided":
    case "rule-bindings-changed":
      return "rules";
    case "state-enqueued":
    case "input-enqueued":
      return "state";
    case "model-scheduled":
    case "flush-started":
    case "flush-completed":
    case "evaluation-started":
    case "evaluation-completed":
    case "model-committed":
      return "evaluation";
    case "effect-executed":
    case "snapshot-published":
      return "effect-snapshot";
    case "transaction-started":
    case "transaction-staged":
    case "transaction-committed":
    case "transaction-rolledback":
      return "transaction";
    case "future-transition":
    case "resource-transition":
    case "machine-event":
      return "async-machine";
    case "external-operation":
      return "external";
    default:
      // A type sent by another Behavon version.
      void (event satisfies never);
      return "external";
  }
}

export function summarizeEventLine(event: InspectionEvent, hookNamesByModel?: HookNamesByModel): string {
  switch (event.type) {
    case "model-created":
      return `${event.modelName}#${event.modelId} created`;
    case "model-disposed":
      return `${event.modelName}#${event.modelId} disposed (${event.reason}, ${event.lifetimeMs.toFixed(1)}ms)`;
    case "signal-invoked":
      return `Model#${event.modelId}.${event.signal}(${event.args.length} args) invoked`;
    case "signal-returned":
      return `Model#${event.modelId}.${event.signal} returned (${event.durationMs.toFixed(2)}ms)`;
    case "signal-thrown":
      return `Model#${event.modelId}.${event.signal} threw`;
    case "slot-delivered":
      return `Slot Model#${event.modelId}.${event.slot} ← ${event.delivery}${event.signal !== undefined ? ` (${event.signal})` : ""}`;
    case "slot-returned":
      return `Slot Model#${event.modelId}.${event.slot} completed (${event.durationMs.toFixed(2)}ms)`;
    case "slot-thrown":
      return `Slot Model#${event.modelId}.${event.slot} threw`;
    case "listener-delivered":
      return `Listener Model#${event.modelId} ${event.callbackName} ← #${event.sourceModelId}.${event.signal}`;
    case "listener-returned":
      return `Listener Model#${event.modelId} ${event.callbackName} completed (${event.durationMs.toFixed(2)}ms)`;
    case "listener-thrown":
      return `Listener Model#${event.modelId} ${event.callbackName} threw`;
    case "rule-facts-loaded":
      return `Model#${event.modelId} rule Facts loaded from #${event.sourceModelId}.${event.signal}: ${event.facts.map((fact) => `${fact.rule}.${fact.fact}`).join(", ")}`;
    case "rule-asked": {
      const hookName = lookupHookName(hookNamesByModel, event.modelId, event.hookIndex);
      return `Model#${event.modelId} ${formatHookSlot("useRules", event.hookIndex, hookName)} ask ${event.rule} → ${event.matched ? "matched" : `no match (${event.reason})`}`;
    }
    case "rule-decided": {
      const hookName = lookupHookName(hookNamesByModel, event.modelId, event.hookIndex);
      return `Model#${event.modelId} ${formatHookSlot("useRules", event.hookIndex, hookName)} decide ${event.decision} → ${event.evaluated.filter((entry) => entry.matched).length}/${event.evaluated.length} matched, ${event.consumed.reduce((sum, entry) => sum + entry.itemCount, 0)} consumed`;
    }
    case "rule-bindings-changed": {
      const hookName = lookupHookName(hookNamesByModel, event.modelId, event.hookIndex);
      return `Model#${event.modelId} ${formatHookSlot("useRules", event.hookIndex, hookName)} bindings changed (${event.resetFacts.length} Facts reset)`;
    }
    case "state-enqueued": {
      const hookName = lookupHookName(hookNamesByModel, event.modelId, event.hookIndex);
      return `Model#${event.modelId} ${formatHookSlot(event.hookKind, event.hookIndex, hookName)}${event.stateIdPath !== undefined ? ` (${event.stateIdPath})` : ""} (${event.disposition})`;
    }
    case "input-enqueued":
      return `Model#${event.modelId} input update (${event.disposition})`;
    case "model-scheduled":
      return `Model#${event.modelId} scheduled`;
    case "flush-started":
      return `Flush started (${event.scheduledCount} scheduled)`;
    case "flush-completed":
      return `Flush completed (${event.durationMs.toFixed(2)}ms)`;
    case "evaluation-started":
      return `${event.modelName}#${event.modelId} evaluation started (attempt ${event.attempt})`;
    case "evaluation-completed":
      return `${event.modelName}#${event.modelId} evaluation → ${event.outcome} (${event.durationMs.toFixed(2)}ms)`;
    case "model-committed":
      return `${event.modelName}#${event.modelId} committed${event.outputChanged ? " (output changed)" : ""}`;
    case "effect-executed": {
      const hookName = lookupHookName(hookNamesByModel, event.modelId, event.hookIndex);
      return `Model#${event.modelId} ${formatHookSlot("useEffect", event.hookIndex, hookName)} ${event.phase} (${event.durationMs.toFixed(2)}ms)`;
    }
    case "connection-changed":
      return `Connection#${event.connectionId} #${event.sourceModelId}.${event.signal} → #${event.destinationModelId}.${event.slot} (${event.change})`;
    case "snapshot-published":
      return `Snapshot ${event.path} published by Model#${event.modelId} (${event.subscriberCount} subs)`;
    case "transaction-started":
      return `Transaction#${event.transactionKey} started by Model#${event.modelId} (${event.lockedStates.length} locks)`;
    case "transaction-staged": {
      const hookName = lookupHookName(hookNamesByModel, event.modelId, event.hookIndex);
      return `Transaction#${event.transactionKey} staged ${formatHookSlot("Hook", event.hookIndex, hookName)}${event.stateIdPath !== undefined ? ` (${event.stateIdPath})` : ""}`;
    }
    case "transaction-committed":
      return `Transaction#${event.transactionKey} committed (${event.changes.length} changes, ${event.durationMs.toFixed(2)}ms)`;
    case "transaction-rolledback":
      return `Transaction#${event.transactionKey} rolled back (${event.reason})`;
    case "future-transition": {
      const hookName = lookupHookName(hookNamesByModel, event.modelId, event.hookIndex);
      return `Model#${event.modelId} ${formatHookSlot("useFuture", event.hookIndex, hookName)} run#${event.runKey} → ${event.transition}`;
    }
    case "resource-transition": {
      const hookName = lookupHookName(hookNamesByModel, event.modelId, event.hookIndex);
      return `Model#${event.modelId} ${formatHookSlot("useResource", event.hookIndex, hookName)} → ${event.transition} (phase=${event.phase})`;
    }
    case "machine-event": {
      const hookName = lookupHookName(hookNamesByModel, event.modelId, event.hookIndex);
      return `Model#${event.modelId} ${formatHookSlot("useMachine", event.hookIndex, hookName)}${event.machineName !== undefined ? ` (${event.machineName})` : ""} ${event.eventKind}${event.command !== undefined ? `:${event.command}` : ""}`;
    }
    case "external-operation":
      return `[${event.source}] ${event.label}`;
    case "disposed-access": {
      const hookName = lookupHookName(hookNamesByModel, event.modelId, event.hookIndex);
      return `${event.modelName}#${event.modelId} ${formatHookSlot(event.api, event.hookIndex, hookName)} called after dispose (×${event.accessCount})`;
    }
    default:
      return (event satisfies never as InspectionEvent).type;
  }
}

export interface InspectorModelInput {
  readonly adapter: DevToolsClientAdapter;
  readonly pollIntervalMs?: number;
  readonly defaultAutoRefresh?: boolean;
  /** Opt-in: persist UI tab & filter context in `localStorage`. Default `false` to keep tests isolated. */
  readonly persistState?: boolean;
  /** Optional deep-link context parsed from URL query params; takes precedence over persisted state. */
  readonly initialDeepLink?: DeepLinkContext;
}

type WatchedSignal = InspectorViewState["watchedSignal"];

interface SnapshotDataState {
  readonly viewDefaults?: InspectorSnapshotBundle["viewDefaults"];
  readonly loadedSignal?: WatchedSignal;
  readonly retainedSignal?: WatchedSignal;
  readonly listSearch?: string;
  readonly listIncludeDisposed?: boolean;
  readonly sessions: readonly UiSessionInfo[];
  readonly activeSessionId: string | null;
  readonly bridgeUrls: readonly string[];
  readonly serverReachable: boolean;
  readonly models: readonly RecordedModelSummary[];
  readonly modelTotalCount: number;
  readonly modelStatusCounts: ModelStatusCounts;
  readonly relationshipGraph: RelationshipGraph;
  readonly events: readonly InspectionEvent[];
  readonly drops: readonly DroppedEventRange[];
  readonly recordingIntervals?: readonly InspectionRecordingInterval[] | undefined;
  readonly evaluations: readonly EvaluationRecord[];
  readonly signals: readonly SignalInvocationRecord[];
  readonly ruleFactLoads?: readonly RuleFactsLoadedEvent[] | undefined;
  readonly transactions: readonly TransactionRecord[];
  readonly diagnosticsSummary: DiagnosticsSummary | undefined;
  readonly anomalies: AnomaliesReport | undefined;
  readonly pendingOperations: PendingOperationsReport | undefined;
  readonly failureContext: FailureContextReport | undefined;
  readonly performanceProfile: PerformanceProfile | undefined;
  readonly longTermStats: LongTermStatsReport | undefined;
  readonly watchedSignals: readonly SignalInvocationRecord[];
  readonly modelDetail: InspectModelQueryResult | undefined;
  readonly hookNamesByModel: HookNamesByModel;
  readonly causalityGraph: CausalityGraph | undefined;
}

const EMPTY_DATA_STATE: SnapshotDataState = Object.freeze({
  sessions: [],
  activeSessionId: null,
  bridgeUrls: [],
  serverReachable: false,
  models: [],
  modelTotalCount: 0,
  modelStatusCounts: { active: 0, disposed: 0 },
  relationshipGraph: { models: [], relations: [] },
  events: [],
  drops: [],
  evaluations: [],
  signals: [],
  transactions: [],
  diagnosticsSummary: undefined,
  anomalies: undefined,
  pendingOperations: undefined,
  failureContext: undefined,
  performanceProfile: undefined,
  longTermStats: undefined,
  watchedSignals: [],
  modelDetail: undefined,
  hookNamesByModel: {},
  causalityGraph: undefined,
});

function detailModelId(detail: InspectModelQueryResult | undefined): ModelId | undefined {
  if (detail === undefined || !detail.found) return undefined;
  return detail.model?.id ?? detail.recorded?.id ?? detail.modelId;
}

interface RefreshRequestArgs {
  readonly preferredSessionId: string | null;
  readonly includeDisposed: boolean;
  readonly modelSearch: string;
  readonly selectedModelId: ModelId | null;
  readonly causalityTarget: {
    readonly operationId: OperationId;
    readonly direction: "backward" | "forward";
  } | null;
  readonly fromSequence: number | null;
  readonly toSequence: number | null;
  readonly watchedSignal: { readonly modelId?: ModelId; readonly signal: string } | null;
  readonly diagnosticsDetail: boolean;
  readonly tab: InspectorWorkspaceTab;
  readonly signalsSubTab: "signals" | "transactions";
  readonly showActivityOverlay: boolean;
  readonly evaluationHistory: boolean;
  readonly sidebarOnly?: { readonly sessionId: string; readonly runtimeId: string };
  readonly existingList?: Pick<SnapshotDataState, "activeSessionId" | "sessions" | "models" | "modelTotalCount" | "modelStatusCounts">;
  readonly existingStructure?: Pick<SnapshotDataState, "activeSessionId" | "sessions" | "relationshipGraph" | "modelDetail">;
}

export const InspectorAppModel: Model<InspectorModelInput, InspectorViewState, InspectorPort> = (input) => {
  const { adapter } = input;
  const pollIntervalMs = input.pollIntervalMs ?? 1200;
  const persistState = input.persistState === true;
  const persistedInit = Behavon.useMemo(
    () => (persistState ? loadPersistedInspectorContext() : {}),
    [persistState],
  );
  const deepLink = input.initialDeepLink;

  const [data, setData] = Behavon.useState<SnapshotDataState>(EMPTY_DATA_STATE);
  const [errorMessage, setErrorMessage] = Behavon.useState<string | null>(null);
  const [preferredSessionId, setPreferredSessionId] = Behavon.useState<string | null>(
    deepLink?.bridgeId !== undefined ? "bridge:" + deepLink.bridgeId : null,
  );
  const [evaluationHistory, setHistory] = Behavon.useState(false);
  const [watchReport, setWatchReport] = Behavon.useState<AnomaliesReport | undefined>(undefined);
  const [watchAnomalies, setWatch] = Behavon.useState(false);
  const [autoRefresh, setAutoRefreshState] = Behavon.useState<boolean>(input.defaultAutoRefresh ?? false);
  const [activeTab, setActiveTabState] = Behavon.useState<InspectorWorkspaceTab>(
    deepLink?.tab ?? persistedInit.activeTab ?? "inspector",
  );

  const [selectedModelId, setSelectedModelId] = Behavon.useState<ModelId | null>(
    deepLink?.modelId ?? null,
  );
  const [modelSearch, setModelSearchState] = Behavon.useState<string>("");
  const [modelStatusFilter, setModelStatusFilterState] = Behavon.useState<ModelStatusFilter>(
    persistedInit.modelStatusFilter ?? "all",
  );
  const [includeDisposed, setIncludeDisposedState] = Behavon.useState<boolean>(
    persistedInit.includeDisposed ?? true,
  );

  const [timelineCategory, setTimelineCategoryState] = Behavon.useState<TimelineCategoryFilter>(
    deepLink?.eventSequence ? "all" : persistedInit.timelineCategory ?? "all",
  );
  const [timelineSourceFilter, setTimelineSourceFilterState] = Behavon.useState<string>("");
  const [timelineSearch, setTimelineSearchState] = Behavon.useState<string>("");
  const [timelineOnlySelectedModel, setTimelineOnlySelectedModelState] = Behavon.useState<boolean>(
    deepLink?.eventSequence ? false : persistedInit.timelineOnlySelectedModel ?? false,
  );
  const [selectedField, setSelectedField] = Behavon.useState<string | null>(deepLink?.field ?? null);
  const [selectedEventSequence, setSelectedEventSequence] = Behavon.useState<number | null>(deepLink?.eventSequence ?? null);

  const [causalityTarget, setCausalityTarget] = Behavon.useState<{
    readonly operationId: OperationId;
    readonly direction: "backward" | "forward";
  } | null>(
    deepLink?.operationId !== undefined
      ? { operationId: deepLink.operationId, direction: deepLink.direction ?? "backward" }
      : null,
  );
  const [selectedCausalityOperationId, setSelectedCausalityOperationId] = Behavon.useState<OperationId | null>(
    deepLink?.operationId ?? null,
  );
  const [causalityViewMode, setCausalityViewModeState] = Behavon.useState<CausalityDiagramMode>(
    persistedInit.causalityViewMode ?? "dag",
  );
  const [timingCompressGaps, setTimingCompressGapsState] = Behavon.useState<boolean>(
    persistedInit.timingCompressGaps ?? true,
  );

  const [relationshipNeighborhoodOnly, setRelationshipNeighborhoodOnlyState] = Behavon.useState<boolean>(
    persistedInit.relationshipNeighborhoodOnly ?? false,
  );
  const [enabledRelationKinds, setEnabledRelationKinds] = Behavon.useState<readonly ModelRelation["kind"][]>(
    persistedInit.enabledRelationKinds ?? ALL_RELATION_KINDS,
  );
  const [showActivityOverlay, setShowActivityOverlayState] = Behavon.useState<boolean>(
    persistedInit.showActivityOverlay ?? true,
  );
  const [signalsSubTab, setSignalsSubTabState] = Behavon.useState<"signals" | "transactions">(
    persistedInit.signalsSubTab ?? "signals",
  );
  const [focusFromSequence, setFocusFromSequence] = Behavon.useState<number | null>(
    deepLink?.fromSequence ?? null,
  );
  const [focusToSequence, setFocusToSequence] = Behavon.useState<number | null>(
    deepLink?.toSequence ?? null,
  );
  // Undefined follows the declaration. Explicit null is the user's "All recorded signals".
  const [manualSignal, setManualSignal] = Behavon.useState<WatchedSignal | undefined>(undefined);
  const signalChoices = Behavon.useMutable(new Map<string, WatchedSignal>());
  const dismissedPaths = Behavon.useMutable(new Map<string, Set<string>>());
  const [watchedPathsByModel, setWatchedPathsByModel] = Behavon.useState<
    Readonly<Record<string, readonly string[]>>
  >({});

  Behavon.useEffect(() => {
    if (!persistState) return;
    savePersistedInspectorContext({
      activeTab,
      modelStatusFilter,
      includeDisposed,
      timelineCategory,
      timelineOnlySelectedModel,
      causalityViewMode,
      timingCompressGaps,
      relationshipNeighborhoodOnly,
      enabledRelationKinds,
      showActivityOverlay,
      signalsSubTab,
    });
  }, [
    persistState,
    activeTab,
    modelStatusFilter,
    includeDisposed,
    timelineCategory,
    timelineOnlySelectedModel,
    causalityViewMode,
    timingCompressGaps,
    relationshipNeighborhoodOnly,
    enabledRelationKinds,
    showActivityOverlay,
    signalsSubTab,
  ]);

  const loader = Behavon.useFuture(
    async (req: RefreshRequestArgs, { signal }) => {
      const bundle = await adapter.fetchWorkspaceSnapshot({
        preferredSessionId: req.preferredSessionId,
        includeDisposed: req.includeDisposed,
        modelSearch: req.modelSearch,
        selectedModelId: req.selectedModelId,
        causalityTarget: req.causalityTarget,
        fromSequence: req.fromSequence,
        toSequence: req.toSequence,
        watchedSignal: req.watchedSignal,
        diagnosticsDetail: req.diagnosticsDetail,
        tab: req.tab,
        signalsSubTab: req.signalsSubTab,
        showActivityOverlay: req.showActivityOverlay,
        evaluationHistory: req.evaluationHistory,
        signal,
        ...(req.sidebarOnly ? { sidebarOnly: req.sidebarOnly } : {}),
        ...(req.existingList ? { existingList: req.existingList } : {}),
        ...(req.existingStructure ? { existingStructure: req.existingStructure } : {}),
      });
      return bundle;
    },
    { concurrency: "latest" },
  );

  const pendingFullLoad = Behavon.useMutable(true);
  const runtimeId = data.sessions.find((s) => s.sessionId === data.activeSessionId)?.runtimeId;
  const { filteredModels, defaultSignal, unmatchedDefaults } = Behavon.useMemo(() => {
    const declaration = data.viewDefaults?.watchSignal;
    const declarations = data.viewDefaults?.watch ?? [];
    const unmatched = new Set(declarations.map((entry) => entry.model));
    // A search may exclude the already resolved instance from the server's list.
    let defaultSignal: WatchedSignal = data.listSearch?.trim() ? data.retainedSignal ?? null : null;
    const queryText = modelSearch.trim().toLowerCase();
    const filteredModels = data.models.filter((model) => {
      unmatched.delete(model.name);
      if (defaultSignal === null && declaration?.model === model.name && model.status === "active") {
        defaultSignal = { modelId: model.id, signal: declaration.signal };
      }
      if (!includeDisposed && model.status === "disposed") return false;
      if (modelStatusFilter === "active" && model.status !== "active") return false;
      if (modelStatusFilter === "disposed" && model.status !== "disposed") return false;
      if (modelStatusFilter === "error" && !model.hasTerminalError && model.disposeReason !== "error") return false;
      if (queryText.length > 0) {
        const matchesName = model.name.toLowerCase().includes(queryText);
        const matchesId = `#${model.id}`.includes(queryText) || String(model.id) === queryText;
        if (!matchesName && !matchesId) return false;
      }
      return true;
    });
    const unmatchedDefaults = declarations.filter((entry) => unmatched.has(entry.model)).length;
    return { filteredModels, defaultSignal, unmatchedDefaults };
  }, [data.viewDefaults, data.retainedSignal, data.listSearch, data.models, includeDisposed, modelStatusFilter, modelSearch]);

  const watchedSignal = manualSignal === undefined ? defaultSignal : manualSignal;
  const signalMatches = watchedSignal?.modelId === data.loadedSignal?.modelId &&
    watchedSignal?.signal === data.loadedSignal?.signal;
  const triggerLoad = Behavon.useCallback(
    (overrides?: Partial<RefreshRequestArgs>, polling = false) => {
      const tab = overrides?.tab ?? activeTab;
      if (overrides && "preferredSessionId" in overrides) {
        setWatch(false);
        setData(EMPTY_DATA_STATE);
        setManualSignal(undefined);
        pendingFullLoad.set(true);
      }
      const filtering = overrides && ("modelSearch" in overrides || "includeDisposed" in overrides);
      const sidebarOnly =
        filtering && tab !== "inspector" && runtimeId && data.activeSessionId && !pendingFullLoad.get()
          ? { sessionId: data.activeSessionId, runtimeId }
          : undefined;
      if (!sidebarOnly) {
        pendingFullLoad.set(true);
      }
      const args: RefreshRequestArgs = {
        ...(sidebarOnly ? { sidebarOnly } : {}),
        tab,
        ...(polling && tab === "signal-structure" ? { existingStructure: data } : {}),
        signalsSubTab: overrides?.signalsSubTab ?? signalsSubTab,
        showActivityOverlay: overrides?.showActivityOverlay ?? showActivityOverlay,
        evaluationHistory: overrides?.evaluationHistory ?? evaluationHistory,
        ...(overrides && !("preferredSessionId" in overrides) && !("modelSearch" in overrides) &&
          !("includeDisposed" in overrides) && data.activeSessionId !== null &&
          data.listSearch === modelSearch && data.listIncludeDisposed === includeDisposed
          ? { existingList: {
              activeSessionId: data.activeSessionId, sessions: data.sessions,
              models: data.models, modelTotalCount: data.modelTotalCount, modelStatusCounts: data.modelStatusCounts,
            } }
          : {}),
        preferredSessionId: overrides && "preferredSessionId" in overrides
          ? (overrides.preferredSessionId ?? null)
          : (preferredSessionId ?? data.activeSessionId),
        includeDisposed: overrides?.includeDisposed ?? includeDisposed,
        modelSearch: overrides?.modelSearch ?? modelSearch,
        selectedModelId: overrides && "selectedModelId" in overrides
          ? (overrides.selectedModelId ?? null)
          : selectedModelId,
        causalityTarget: overrides && "causalityTarget" in overrides
          ? (overrides.causalityTarget ?? null)
          : causalityTarget,
        fromSequence: overrides && "fromSequence" in overrides
          ? (overrides.fromSequence ?? null)
          : focusFromSequence,
        toSequence: overrides && "toSequence" in overrides
          ? (overrides.toSequence ?? null)
          : focusToSequence,
        watchedSignal: overrides && "watchedSignal" in overrides
          ? (overrides.watchedSignal ?? null)
          : watchedSignal,
        diagnosticsDetail: tab === "diagnostics",
      };
      loader
        .start(args)
        .then((bundle) => {
          setErrorMessage(null);
          if (bundle.sidebarOnly) {
            setData((prev) => ({
              ...prev, sessions: bundle.sessions, models: bundle.models, modelTotalCount: bundle.modelTotalCount,
              retainedSignal: defaultSignal,
              modelStatusCounts: bundle.modelStatusCounts,
              listSearch: args.modelSearch, listIncludeDisposed: args.includeDisposed,
            }));
            return;
          }
          pendingFullLoad.set(false);
          const nextRuntime = bundle.sessions.find((session) => session.sessionId === bundle.activeSessionId)?.runtimeId;
          const nextKey = nextRuntime ?? `session:${bundle.activeSessionId ?? ""}`;
          setManualSignal(signalChoices.get().get(nextKey));
          const sameRuntime = nextRuntime === runtimeId && bundle.activeSessionId === data.activeSessionId;
          if (args.diagnosticsDetail) setWatchReport(undefined);
          setData({
            listSearch: args.modelSearch,
            listIncludeDisposed: args.includeDisposed,
            sessions: bundle.sessions,
            activeSessionId: bundle.activeSessionId,
            bridgeUrls: bundle.bridgeUrls,
            serverReachable: bundle.serverReachable,
            models: bundle.models,
            modelTotalCount: bundle.modelTotalCount,
            modelStatusCounts: bundle.modelStatusCounts,
            relationshipGraph: bundle.relationshipGraph,
            events: bundle.events,
            drops: bundle.drops,
            recordingIntervals: bundle.recordingIntervals,
            evaluations: bundle.evaluations,
            signals: bundle.signals,
            ruleFactLoads: bundle.ruleFactLoads,
            transactions: bundle.transactions,
            diagnosticsSummary: bundle.diagnosticsSummary,
            anomalies: bundle.anomalies,
            // Detail reports are read only for the Diagnostics tab; other tabs drop them.
            pendingOperations: args.diagnosticsDetail ? bundle.pendingOperations : undefined,
            failureContext: args.diagnosticsDetail ? bundle.failureContext : undefined,
            performanceProfile: args.diagnosticsDetail ? bundle.performanceProfile : undefined,
            longTermStats: args.diagnosticsDetail ? bundle.longTermStats : undefined,
            viewDefaults: bundle.viewDefaults,
            retainedSignal: sameRuntime && bundle.viewDefaults?.watchSignal?.model === data.viewDefaults?.watchSignal?.model &&
              bundle.viewDefaults?.watchSignal?.signal === data.viewDefaults?.watchSignal?.signal ? defaultSignal : null,
            loadedSignal: args.tab === "timeline" && sameRuntime ? args.watchedSignal : undefined,
            watchedSignals: sameRuntime ? (bundle.watchedSignals ?? []) : [],
            modelDetail: bundle.modelDetail,
            hookNamesByModel: bundle.hookNamesByModel ?? {},
            causalityGraph: bundle.causalityGraph,
          });
          // The adapter inspected the selection, or its fallback when the session does not know it.
          const inspectedModelId = detailModelId(bundle.modelDetail);
          if (inspectedModelId !== undefined && inspectedModelId !== args.selectedModelId) {
            setSelectedModelId(inspectedModelId);
          }
          if (args.tab === "causality" && args.causalityTarget === null && bundle.evaluations.length > 0) {
            const latestEval = bundle.evaluations[bundle.evaluations.length - 1]!;
            setCausalityTarget({ operationId: latestEval.operationId, direction: "backward" });
            setSelectedCausalityOperationId(latestEval.operationId);
          }
        })
        .catch((err: unknown) => {
          const msg = err instanceof Error ? err.message : String(err);
          if (!msg.includes("FutureCancellationError") && !msg.includes("superseded")) {
            setErrorMessage(msg);
          }
        });
    },
    [
      loader,
      pendingFullLoad,
      setManualSignal,
      signalChoices,
      preferredSessionId,
      data,
      runtimeId,
      showActivityOverlay,
      evaluationHistory,
      signalsSubTab,
      includeDisposed,
      modelSearch,
      selectedModelId,
      causalityTarget,
      focusFromSequence,
      focusToSequence,
      watchedSignal,
      defaultSignal,
      activeTab,
      setErrorMessage,
      setWatchReport,
      setWatch,
      setData,
      setSelectedModelId,
      setCausalityTarget,
      setSelectedCausalityOperationId,
    ],
  );

  // Only the signal history is missing when a declaration resolves after a workspace load.
  const loadStatus = loader.snapshot().status;
  const watchedModelId = watchedSignal?.modelId;
  const watchedName = watchedSignal?.signal;
  Behavon.useEffect(() => {
    const sessionId = data.activeSessionId;
    if (activeTab !== "timeline" || watchedName === undefined || signalMatches || sessionId === null ||
        loadStatus !== "fulfilled" || pendingFullLoad.get()) return;
    let disposed = false;
    const target = { ...(watchedModelId !== undefined ? { modelId: watchedModelId } : {}), signal: watchedName };
    adapter.query<GetSignalsQueryResult>(sessionId, "getSignalHistory", {
      ...target,
      limit: 300,
      ...(Number.isFinite(focusFromSequence) ? { fromSequence: focusFromSequence } : {}),
      ...(Number.isFinite(focusToSequence) ? { toSequence: focusToSequence } : {}),
    }).then((result) => {
      if (!disposed) setData((prev) => ({ ...prev, loadedSignal: target, watchedSignals: result.signals }));
    }).catch(() => {
      if (!disposed) setData((prev) => ({ ...prev, loadedSignal: target, watchedSignals: [] }));
    });
    return () => { disposed = true; };
  }, [adapter, activeTab, data.activeSessionId, runtimeId, watchedModelId, watchedName,
    signalMatches, loadStatus, pendingFullLoad, focusFromSequence, focusToSequence, setData]);

  // Initial fetch on mount
  const [initialized, setInitialized] = Behavon.useState(false);
  Behavon.useEffect(() => {
    if (!initialized) {
      setInitialized(true);
      triggerLoad();
    }
  }, [initialized, setInitialized, triggerLoad]);

  // Optional auto-refresh polling
  Behavon.useEffect(() => {
    if (!autoRefresh || activeTab === "relationships" || activeTab === "diagnostics") return undefined;
    const timer = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      // No overrides: the poll reads the Model list again, as a manual Refresh does.
      if (loader.snapshot().status !== "pending") triggerLoad(undefined, true);
    }, pollIntervalMs);
    return () => {
      clearInterval(timer);
    };
  }, [autoRefresh, activeTab, loader, pollIntervalMs, triggerLoad]);

  // Watching is independent of Live Poll and never starts event recording.
  Behavon.useEffect(() => {
    const id = data.activeSessionId;
    setWatchReport(undefined);
    if (!watchAnomalies || id === null) return undefined;
    let disposed = false;
    let pending = false;
    const timer = setInterval(() => {
      if (pending || (typeof document !== "undefined" && document.hidden)) return;
      pending = true;
      adapter.query<AnomaliesReport>(id, "getAnomalies", {
        limit: 50,
        ...(focusFromSequence !== null ? { fromSequence: focusFromSequence } : {}),
        ...(focusToSequence !== null ? { toSequence: focusToSequence } : {}),
      }).then((anomalies) => {
        if (!disposed) setWatchReport(anomalies);
      }).catch(() => {
        if (!disposed) {
          setWatch(false);
          setErrorMessage("Anomaly watch stopped because the query failed.");
        }
      }).finally(() => { pending = false; });
    }, pollIntervalMs);
    return () => { disposed = true; clearInterval(timer); };
  }, [adapter, data.activeSessionId, runtimeId, watchAnomalies, focusFromSequence, focusToSequence, pollIntervalMs, setWatchReport, setWatch, setErrorMessage]);

  const resolvedModelId =
    selectedModelId !== null && activeTab !== "inspector" ? selectedModelId :
    selectedModelId !== null &&
    (data.models.some((m) => m.id === selectedModelId) || detailModelId(data.modelDetail) === selectedModelId)
      ? selectedModelId
      : data.models[0]?.id ?? null;

  const filteredEvents = Behavon.useMemo(() => {
    const searchLower = timelineSearch.trim().toLowerCase();
    const sourceLower = timelineSourceFilter.trim().toLowerCase();
    return data.events.filter((event) => {
      if (timelineOnlySelectedModel && resolvedModelId !== null && event.modelId !== resolvedModelId) {
        return false;
      }
      if (timelineCategory !== "all" && classifyEventCategory(event) !== timelineCategory) {
        return false;
      }
      if (sourceLower.length > 0) {
        if (event.type !== "external-operation" || !event.source.toLowerCase().includes(sourceLower)) {
          return false;
        }
      }
      if (searchLower.length > 0) {
        const line = summarizeEventLine(event, data.hookNamesByModel).toLowerCase();
        const opMatch = `#${event.operationId}`.includes(searchLower);
        if (!line.includes(searchLower) && !opMatch && !event.type.toLowerCase().includes(searchLower)) {
          return false;
        }
      }
      return true;
    });
  }, [
    data.events,
    data.hookNamesByModel,
    timelineOnlySelectedModel,
    resolvedModelId,
    timelineCategory,
    timelineSourceFilter,
    timelineSearch,
  ]);

  const recentActivity = Behavon.useMemo(
    () => deriveRecentActivity(data.events, data.models, data.hookNamesByModel),
    [data.events, data.models, data.hookNamesByModel],
  );

  const loaderSnap = loader.snapshot();

  const detail = data.modelDetail?.model;
  const { watchedPaths, declaredPaths } = Behavon.useMemo(() => {
    if (!detail) return { watchedPaths: undefined, declaredPaths: undefined };
    const key = watchListKey(runtimeId, data.activeSessionId, detail.id);
    const manual = watchedPathsByModel[key] ?? [];
    const hidden = dismissedPaths.get().get(key);
    const declaredPaths = new Set<string>();
    for (const entry of data.viewDefaults?.watch ?? []) {
      if (entry.model === detail.name && !hidden?.has(entry.path)) declaredPaths.add(entry.path);
    }
    const watchedPaths = declaredPaths.size === 0 ? manual :
      [...declaredPaths, ...manual.filter((path) => !declaredPaths.has(path))];
    return { watchedPaths, declaredPaths };
  }, [detail, runtimeId, data.activeSessionId, data.viewDefaults, watchedPathsByModel, dismissedPaths]);

  const viewState: InspectorViewState = Behavon.useMemo(
    () => ({
      sessions: data.sessions,
      activeSessionId: data.activeSessionId,
      bridgeUrls: data.bridgeUrls,
      serverReachable: data.serverReachable,
      loading: loaderSnap.status === "pending",
      errorMessage,
      autoRefresh,
      evaluationHistory,
      watchAnomalies,
      activeTab,
      models: data.models,
      modelTotalCount: data.modelTotalCount,
      modelStatusCounts: data.modelStatusCounts,
      filteredModels,
      selectedModelId: resolvedModelId,
      modelDetail: data.modelDetail,
      hookNamesByModel: data.hookNamesByModel,
      modelSearch,
      modelStatusFilter,
      includeDisposed,
      events: data.events,
      filteredEvents,
      drops: data.drops,
      recordingIntervals: data.recordingIntervals,
      evaluations: data.evaluations,
      timelineCategory,
      timelineSourceFilter,
      timelineSearch,
      timelineOnlySelectedModel,
      selectedField,
      selectedEventSequence,
      causalityRootOperationId: causalityTarget?.operationId ?? null,
      causalityDirection: causalityTarget?.direction ?? "backward",
      causalityViewMode,
      timingCompressGaps,
      causalityGraph: data.causalityGraph,
      selectedCausalityOperationId,
      relationshipGraph: data.relationshipGraph,
      relationshipNeighborhoodOnly,
      enabledRelationKinds,
      showActivityOverlay,
      recentActivity,
      signals: data.signals,
      ruleFactLoads: data.ruleFactLoads,
      transactions: data.transactions,
      signalsSubTab,
      diagnosticsSummary: data.diagnosticsSummary,
      anomalies: (watchAnomalies ? watchReport : undefined) ?? data.anomalies,
      pendingOperations: data.pendingOperations,
      failureContext: data.failureContext,
      performanceProfile: data.performanceProfile,
      longTermStats: data.longTermStats,
      focusFromSequence,
      focusToSequence,
      watchedSignal,
      watchedSignals: signalMatches ? data.watchedSignals : [],
      declaredWatchCount: data.viewDefaults?.watch?.length ?? 0,
      unmatchedDefaults,
      watchedPaths,
      declaredPaths,
      watchedPathsByModel,
    }),
    [
      data,
      watchReport,
      loaderSnap.status,
      errorMessage,
      autoRefresh,
      evaluationHistory,
      watchAnomalies,
      activeTab,
      filteredModels,
      resolvedModelId,
      modelSearch,
      modelStatusFilter,
      includeDisposed,
      filteredEvents,
      timelineCategory,
      timelineSourceFilter,
      timelineSearch,
      timelineOnlySelectedModel,
      selectedField,
      selectedEventSequence,
      causalityTarget,
      causalityViewMode,
      timingCompressGaps,
      selectedCausalityOperationId,
      relationshipNeighborhoodOnly,
      enabledRelationKinds,
      showActivityOverlay,
      recentActivity,
      signalsSubTab,
      focusFromSequence,
      focusToSequence,
      watchedSignal,
      signalMatches,
      unmatchedDefaults,
      watchedPaths,
      declaredPaths,
      watchedPathsByModel,
    ],
  );

  const viewId = Behavon.useExport(inspectorPort, "view");
  const [, publishView] = Behavon.useSnapshot(viewId);
  Behavon.useEffect(() => {
    publishView(viewState);
  }, [publishView, viewState]);

  const selectSession = Behavon.useCallback(
    (sessionId: string, location?: DeepLinkContext) => {
      const target = location?.operationId !== undefined
        ? { operationId: location.operationId, direction: location.direction ?? "backward" as const } : null;
      const from = location?.fromSequence ?? null;
      const to = location?.toSequence ?? null;
      if (location?.tab) setActiveTabState(location.tab);
      if (location?.eventSequence) {
        setTimelineCategoryState("all");
        setTimelineSourceFilterState("");
        setTimelineSearchState("");
        setTimelineOnlySelectedModelState(false);
      }
      setPreferredSessionId(sessionId);
      setSelectedModelId(location?.modelId ?? null);
      setCausalityTarget(target);
      setSelectedCausalityOperationId(target?.operationId ?? null);
      setSelectedField(location?.field ?? null);
      setSelectedEventSequence(location?.eventSequence ?? null);
      setFocusFromSequence(from);
      setFocusToSequence(to);
      triggerLoad({
        ...(location?.tab ? { tab: location.tab } : {}),
        preferredSessionId: sessionId,
        selectedModelId: location?.modelId ?? null,
        causalityTarget: target,
        fromSequence: from,
        toSequence: to,
        watchedSignal: null,
      });
    },
    [
      setActiveTabState, setTimelineCategoryState, setTimelineSourceFilterState,
      setTimelineSearchState, setTimelineOnlySelectedModelState,
      setPreferredSessionId,
      setSelectedModelId,
      setCausalityTarget,
      setSelectedCausalityOperationId,
      setSelectedField,
      setSelectedEventSequence,
      setFocusFromSequence,
      setFocusToSequence,
      triggerLoad,
    ],
  );
  Behavon.useSignal(inspectorPort, "selectSession", selectSession);
  Behavon.useExport(inspectorPort, "selectSession");

  // Closed sessions wait here so the reload reads the session and tab chosen by the time the response arrived.
  const [closedSessions, setClosedSessions] = Behavon.useState<
    readonly { readonly sessionId: string; readonly bridgeId: string | undefined }[]
  >([]);
  Behavon.useEffect(() => {
    if (closedSessions.length === 0) return;
    setClosedSessions([]);
    const matchesClosing = closedSessions.some(
      (closed) =>
        preferredSessionId === closed.sessionId ||
        (closed.bridgeId !== undefined && preferredSessionId === `bridge:${closed.bridgeId}`),
    );
    const nextPref = matchesClosing ? null : preferredSessionId;
    setPreferredSessionId(nextPref);
    triggerLoad({ preferredSessionId: nextPref });
  }, [closedSessions, preferredSessionId, setClosedSessions, setPreferredSessionId, triggerLoad]);
  const closeSession = Behavon.useCallback(
    (sessionId: string) => {
      const closingBridgeId = data.sessions.find((s) => s.sessionId === sessionId)?.status?.bridgeId;
      adapter
        .closeSession(sessionId)
        .then(() => {
          setClosedSessions((prev) => [...prev, { sessionId, bridgeId: closingBridgeId }]);
        })
        .catch((err: unknown) => {
          setErrorMessage(err instanceof Error ? err.message : String(err));
        });
    },
    [adapter, data.sessions, setClosedSessions, setErrorMessage],
  );
  Behavon.useSignal(inspectorPort, "closeSession", closeSession);
  Behavon.useExport(inspectorPort, "closeSession");

  const importOfflineSession = Behavon.useCallback(
    (session: ExportedInspectionSession, label?: string) => {
      const info = adapter.importBrowserOfflineSession(session, label);
      setPreferredSessionId(info.sessionId);
      setSelectedModelId(null);
      setCausalityTarget(null);
      setSelectedCausalityOperationId(null);
      setSelectedField(null);
      setSelectedEventSequence(null);
      setFocusFromSequence(null);
      setFocusToSequence(null);
      triggerLoad({
        preferredSessionId: info.sessionId,
        selectedModelId: null,
        causalityTarget: null,
        fromSequence: null,
        toSequence: null,
        watchedSignal: null,
      });
    },
    [
      adapter,
      setPreferredSessionId,
      setSelectedModelId,
      setCausalityTarget,
      setSelectedCausalityOperationId,
      setSelectedField,
      setSelectedEventSequence,
      setFocusFromSequence,
      setFocusToSequence,
      triggerLoad,
    ],
  );
  Behavon.useSignal(inspectorPort, "importOfflineSession", importOfflineSession);
  Behavon.useExport(inspectorPort, "importOfflineSession");

  const [refreshQueued, setRefreshQueued] = Behavon.useState(false);
  Behavon.useEffect(() => {
    if (refreshQueued && loaderSnap.status !== "pending") {
      setRefreshQueued(false);
      triggerLoad();
    }
  }, [refreshQueued, loaderSnap.status, triggerLoad, setRefreshQueued]);
  const refreshNow = Behavon.useCallback(() => {
    if (loader.snapshot().status === "pending") setRefreshQueued(true);
    else triggerLoad();
  }, [loader, triggerLoad, setRefreshQueued]);
  // A finished control request reloads at once, from an effect, so the reload reads the tab and session
  // current when the response arrived and a load already in flight does not delay the controlled state.
  const [controlReloads, setControlReloads] = Behavon.useState(0);
  Behavon.useEffect(() => {
    if (controlReloads === 0) return;
    setControlReloads(0);
    triggerLoad();
  }, [controlReloads, setControlReloads, triggerLoad]);
  Behavon.useSignal(inspectorPort, "refreshNow", refreshNow);
  Behavon.useExport(inspectorPort, "refreshNow");

  const setEvaluationHistory = Behavon.useCallback((enabled: boolean) => {
    setHistory(enabled);
    triggerLoad({ evaluationHistory: enabled });
  }, [setHistory, triggerLoad]);
  Behavon.useSignal(inspectorPort, "setEvaluationHistory", setEvaluationHistory);
  Behavon.useExport(inspectorPort, "setEvaluationHistory");
  const setWatchAnomalies = Behavon.useCallback((enabled: boolean) => setWatch(enabled), [setWatch]);
  Behavon.useSignal(inspectorPort, "setWatchAnomalies", setWatchAnomalies);
  Behavon.useExport(inspectorPort, "setWatchAnomalies");

  const setAutoRefresh = Behavon.useCallback(
    (enabled: boolean) => {
      setAutoRefreshState(enabled);
    },
    [setAutoRefreshState],
  );
  Behavon.useSignal(inspectorPort, "setAutoRefresh", setAutoRefresh);
  Behavon.useExport(inspectorPort, "setAutoRefresh");

  const recordingRevision = data.sessions.find((s) => s.sessionId === data.activeSessionId)?.status?.recording?.revision;
  const controlRecording = Behavon.useCallback(
    (action: "start" | "stop" | "pause" | "resume" | "clear", includeValues?: boolean) => {
      const sessionId = data.activeSessionId;
      if (sessionId === null) return;
      adapter
        .query(sessionId, "control", {
          action, expectedRevision: recordingRevision,
          ...(action === "start" ? { includeValues: includeValues ?? true } : {}),
          ...(action === "clear" ? { confirmClear: true } : {}),
        })
        .then(() => {
          setControlReloads((count) => count + 1);
        })
        .catch((err: unknown) => {
          setErrorMessage(err instanceof Error ? err.message : String(err));
        });
    },
    [adapter, data.activeSessionId, recordingRevision, setControlReloads, setErrorMessage],
  );
  Behavon.useSignal(inspectorPort, "controlRecording", controlRecording);
  Behavon.useExport(inspectorPort, "controlRecording");

  const controlLongTermStats = Behavon.useCallback(
    (
      action: "startLongTermStats" | "stopLongTermStats" | "resetLongTermStats",
      controlOptions?: { readonly lightweightCapture?: boolean },
    ) => {
      const sessionId = data.activeSessionId;
      if (sessionId === null) return;
      adapter
        .query(sessionId, "control", {
          expectedRevision: recordingRevision,
          action,
          ...(controlOptions?.lightweightCapture !== undefined
            ? { lightweightCapture: controlOptions.lightweightCapture }
            : {}),
        })
        .then(() => {
          setControlReloads((count) => count + 1);
        })
        .catch((err: unknown) => {
          setErrorMessage(err instanceof Error ? err.message : String(err));
        });
    },
    [adapter, data.activeSessionId, recordingRevision, setControlReloads, setErrorMessage],
  );
  Behavon.useSignal(inspectorPort, "controlLongTermStats", controlLongTermStats);
  Behavon.useExport(inspectorPort, "controlLongTermStats");

  const setActiveTab = Behavon.useCallback(
    (tab: InspectorWorkspaceTab) => {
      setActiveTabState(tab);
      triggerLoad({ tab });
    },
    [setActiveTabState, triggerLoad],
  );
  Behavon.useSignal(inspectorPort, "setActiveTab", setActiveTab);
  Behavon.useExport(inspectorPort, "setActiveTab");

  const selectModel = Behavon.useCallback(
    (modelId: ModelId | null, openInspector = false) => {
      setSelectedField(null);
      setSelectedModelId(modelId);
      if (openInspector) setActiveTabState("inspector");
      if (openInspector || activeTab === "inspector") triggerLoad({ selectedModelId: modelId, tab: "inspector" });
      else if (activeTab === "signal-structure") triggerLoad({ selectedModelId: modelId });
    },
    [setSelectedField, setSelectedModelId, setActiveTabState, activeTab, triggerLoad],
  );
  Behavon.useSignal(inspectorPort, "selectModel", selectModel);
  Behavon.useExport(inspectorPort, "selectModel");

  const openSignalStructure = Behavon.useCallback(
    (modelId: ModelId) => {
      setSelectedField(null);
      setSelectedModelId(modelId);
      setActiveTabState("signal-structure");
      triggerLoad({ selectedModelId: modelId, tab: "signal-structure" });
    },
    [setSelectedField, setSelectedModelId, setActiveTabState, triggerLoad],
  );
  Behavon.useSignal(inspectorPort, "openSignalStructure", openSignalStructure);
  Behavon.useExport(inspectorPort, "openSignalStructure");

  const setModelSearch = Behavon.useCallback(
    (query: string) => {
      setModelSearchState(query);
      triggerLoad({ modelSearch: query });
    },
    [setModelSearchState, triggerLoad],
  );
  Behavon.useSignal(inspectorPort, "setModelSearch", setModelSearch);
  Behavon.useExport(inspectorPort, "setModelSearch");

  const setModelStatusFilter = Behavon.useCallback(
    (filter: ModelStatusFilter) => {
      setModelStatusFilterState(filter);
    },
    [setModelStatusFilterState],
  );
  Behavon.useSignal(inspectorPort, "setModelStatusFilter", setModelStatusFilter);
  Behavon.useExport(inspectorPort, "setModelStatusFilter");

  const setIncludeDisposed = Behavon.useCallback(
    (include: boolean) => {
      setIncludeDisposedState(include);
      triggerLoad({ includeDisposed: include });
    },
    [setIncludeDisposedState, triggerLoad],
  );
  Behavon.useSignal(inspectorPort, "setIncludeDisposed", setIncludeDisposed);
  Behavon.useExport(inspectorPort, "setIncludeDisposed");

  const setTimelineCategory = Behavon.useCallback(
    (category: TimelineCategoryFilter) => {
      setTimelineCategoryState(category);
    },
    [setTimelineCategoryState],
  );
  Behavon.useSignal(inspectorPort, "setTimelineCategory", setTimelineCategory);
  Behavon.useExport(inspectorPort, "setTimelineCategory");

  const setTimelineSourceFilter = Behavon.useCallback(
    (source: string) => {
      setTimelineSourceFilterState(source);
    },
    [setTimelineSourceFilterState],
  );
  Behavon.useSignal(inspectorPort, "setTimelineSourceFilter", setTimelineSourceFilter);
  Behavon.useExport(inspectorPort, "setTimelineSourceFilter");

  const setTimelineSearch = Behavon.useCallback(
    (search: string) => {
      setTimelineSearchState(search);
    },
    [setTimelineSearchState],
  );
  Behavon.useSignal(inspectorPort, "setTimelineSearch", setTimelineSearch);
  Behavon.useExport(inspectorPort, "setTimelineSearch");

  const setTimelineOnlySelectedModel = Behavon.useCallback(
    (onlySelected: boolean) => {
      setTimelineOnlySelectedModelState(onlySelected);
    },
    [setTimelineOnlySelectedModelState],
  );
  Behavon.useSignal(inspectorPort, "setTimelineOnlySelectedModel", setTimelineOnlySelectedModel);
  Behavon.useExport(inspectorPort, "setTimelineOnlySelectedModel");

  const selectField = Behavon.useCallback((path: string | null) => {
    setSelectedField(path);
  }, [setSelectedField]);
  Behavon.useSignal(inspectorPort, "selectField", selectField);
  Behavon.useExport(inspectorPort, "selectField");

  const selectTimelineEvent = Behavon.useCallback(
    (sequence: number | null) => {
      setSelectedEventSequence(sequence);
    },
    [setSelectedEventSequence],
  );
  Behavon.useSignal(inspectorPort, "selectTimelineEvent", selectTimelineEvent);
  Behavon.useExport(inspectorPort, "selectTimelineEvent");

  const traceOperation = Behavon.useCallback(
    (operationId: OperationId, direction: "backward" | "forward") => {
      const target = { operationId, direction };
      setCausalityTarget(target);
      setSelectedCausalityOperationId(operationId);
      setActiveTabState("causality");
      triggerLoad({ tab: "causality", causalityTarget: target });
    },
    [setCausalityTarget, setSelectedCausalityOperationId, setActiveTabState, triggerLoad],
  );
  Behavon.useSignal(inspectorPort, "traceOperation", traceOperation);
  Behavon.useExport(inspectorPort, "traceOperation");

  const selectCausalityNode = Behavon.useCallback(
    (operationId: OperationId | null) => {
      setSelectedCausalityOperationId(operationId);
    },
    [setSelectedCausalityOperationId],
  );
  Behavon.useSignal(inspectorPort, "selectCausalityNode", selectCausalityNode);
  Behavon.useExport(inspectorPort, "selectCausalityNode");

  const setCausalityViewMode = Behavon.useCallback(
    (mode: CausalityDiagramMode) => {
      setCausalityViewModeState(mode);
    },
    [setCausalityViewModeState],
  );
  Behavon.useSignal(inspectorPort, "setCausalityViewMode", setCausalityViewMode);
  Behavon.useExport(inspectorPort, "setCausalityViewMode");

  const setTimingCompressGaps = Behavon.useCallback(
    (compress: boolean) => {
      setTimingCompressGapsState(compress);
    },
    [setTimingCompressGapsState],
  );
  Behavon.useSignal(inspectorPort, "setTimingCompressGaps", setTimingCompressGaps);
  Behavon.useExport(inspectorPort, "setTimingCompressGaps");

  const setRelationshipNeighborhoodOnly = Behavon.useCallback(
    (onlyNeighborhood: boolean) => {
      setRelationshipNeighborhoodOnlyState(onlyNeighborhood);
    },
    [setRelationshipNeighborhoodOnlyState],
  );
  Behavon.useSignal(inspectorPort, "setRelationshipNeighborhoodOnly", setRelationshipNeighborhoodOnly);
  Behavon.useExport(inspectorPort, "setRelationshipNeighborhoodOnly");

  const toggleRelationKind = Behavon.useCallback(
    (kind: ModelRelation["kind"]) => {
      setEnabledRelationKinds((prev) =>
        prev.includes(kind) ? prev.filter((item) => item !== kind) : [...prev, kind]);
    },
    [setEnabledRelationKinds],
  );
  Behavon.useSignal(inspectorPort, "toggleRelationKind", toggleRelationKind);
  Behavon.useExport(inspectorPort, "toggleRelationKind");

  const setShowActivityOverlay = Behavon.useCallback(
    (enabled: boolean) => {
      setShowActivityOverlayState(enabled);
      if (enabled) triggerLoad({ showActivityOverlay: true });
    },
    [setShowActivityOverlayState, triggerLoad],
  );
  Behavon.useSignal(inspectorPort, "setShowActivityOverlay", setShowActivityOverlay);
  Behavon.useExport(inspectorPort, "setShowActivityOverlay");

  const setSignalsSubTab = Behavon.useCallback(
    (subTab: "signals" | "transactions") => {
      setSignalsSubTabState(subTab);
      triggerLoad({ tab: "signals-transactions", signalsSubTab: subTab });
    },
    [setSignalsSubTabState, triggerLoad],
  );
  Behavon.useSignal(inspectorPort, "setSignalsSubTab", setSignalsSubTab);
  Behavon.useExport(inspectorPort, "setSignalsSubTab");

  const setFocusWindow = Behavon.useCallback(
    (fromSequence: number | null, toSequence: number | null) => {
      setFocusFromSequence(fromSequence);
      setFocusToSequence(toSequence);
      triggerLoad({ fromSequence, toSequence });
    },
    [setFocusFromSequence, setFocusToSequence, triggerLoad],
  );
  Behavon.useSignal(inspectorPort, "setFocusWindow", setFocusWindow);
  Behavon.useExport(inspectorPort, "setFocusWindow");

  const configureCollector = Behavon.useCallback(
    (update: { readonly maxEvents?: number; readonly maxDepth?: number; readonly trackDisposedAccess?: boolean }) => {
      const sessionId = data.activeSessionId;
      if (sessionId === null) return;
      adapter
        .query(sessionId, "control", {
          action: "configure",
          expectedRevision: recordingRevision,
          ...(update.maxEvents !== undefined ? { maxEvents: update.maxEvents } : {}),
          ...(update.maxDepth !== undefined ? { maxDepth: update.maxDepth } : {}),
          ...(update.trackDisposedAccess !== undefined ? { trackDisposedAccess: update.trackDisposedAccess } : {}),
        })
        .then(() => {
          setControlReloads((count) => count + 1);
        })
        .catch((err: unknown) => {
          setErrorMessage(err instanceof Error ? err.message : String(err));
        });
    },
    [adapter, data.activeSessionId, recordingRevision, setControlReloads, setErrorMessage],
  );
  Behavon.useSignal(inspectorPort, "configureCollector", configureCollector);
  Behavon.useExport(inspectorPort, "configureCollector");

  const setWatchedSignal = Behavon.useCallback(
    (target: { readonly modelId?: ModelId; readonly signal: string } | null) => {
      signalChoices.get().set(runtimeId ?? `session:${data.activeSessionId ?? ""}`, target);
      setManualSignal(target);
      triggerLoad({ watchedSignal: target });
    },
    [signalChoices, runtimeId, data.activeSessionId, setManualSignal, triggerLoad],
  );
  Behavon.useSignal(inspectorPort, "setWatchedSignal", setWatchedSignal);
  Behavon.useExport(inspectorPort, "setWatchedSignal");

  const toggleWatchedPath = Behavon.useCallback(
    (key: string, path: string) => {
      const hidden = dismissedPaths.get().get(key) ?? new Set<string>();
      const declared = detail !== undefined && key === watchListKey(runtimeId, data.activeSessionId, detail.id)
        && declaredPaths?.has(path) === true;
      if (declared) hidden.add(path);
      else hidden.delete(path);
      dismissedPaths.get().set(key, hidden);
      setWatchedPathsByModel((prev) => {
        const cur = prev[key] ?? [];
        const next = declared || cur.includes(path) ? cur.filter((p) => p !== path) : [...cur, path];
        return { ...prev, [key]: next };
      });
    },
    [dismissedPaths, declaredPaths, detail, runtimeId, data.activeSessionId, setWatchedPathsByModel],
  );
  Behavon.useSignal(inspectorPort, "toggleWatchedPath", toggleWatchedPath);
  Behavon.useExport(inspectorPort, "toggleWatchedPath");

  return viewState;
};
