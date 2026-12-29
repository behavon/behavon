import type { InspectorWorkspaceTab } from "../models/inspector-model.js";
import type { HookNamesByModel } from "../models/hook-names.js";
import {
  createOfflineInspectionCollector,
  executeInspectionQuery,
  type CausalityGraph,
  type AnomaliesReport,
  type DiagnosticsSummary,
  type FailureContextReport,
  type GetHookSitesQueryResult,
  type GetViewDefaultsQueryResult,
  type PendingOperationsReport,
  type PerformanceProfile,
  type LongTermStatsReport,
  type DroppedEventRange,
  type InspectionRecordingInterval,
  type EvaluationRecord,
  type ExportedInspectionSession,
  type InspectionBridgeQueryMethod,
  type InspectionBridgeSessionStatus,
  type InspectionCollector,
  type InspectionEvent,
  type InspectionViewDefaults,
  type ModelId,
  type ModelInspection,
  type OperationId,
  type RecordedModelSummary,
  type RelationshipGraph,
  type RuleFactsLoadedEvent,
  type SignalInvocationRecord,
  type TransactionRecord,
  type ValueHistoryOptions,
  type ValueHistoryResult,
} from "behavon/inspector";
import type {
  UiApiResponse,
  UiSessionInfo,
  UiSessionsListResponse,
} from "../../shared/protocol.js";

export interface InspectModelQueryResult {
  readonly found: boolean;
  readonly live?: boolean;
  readonly model?: ModelInspection;
  readonly recorded?: RecordedModelSummary;
  readonly modelId?: ModelId;
}

export interface ListModelsQueryResult {
  readonly totalCount: number;
  readonly returnedCount: number;
  readonly models: readonly RecordedModelSummary[];
}

export interface GetEventsQueryResult {
  readonly totalMatching: number;
  readonly returnedCount: number;
  readonly events: readonly InspectionEvent[];
  readonly drops: readonly DroppedEventRange[];
  readonly recordingIntervals?: readonly InspectionRecordingInterval[] | undefined;
}

export interface GetEvaluationsQueryResult {
  readonly totalMatching: number;
  readonly returnedCount: number;
  readonly evaluations: readonly EvaluationRecord[];
}

export interface GetSignalsQueryResult {
  readonly totalMatching: number;
  readonly returnedCount: number;
  readonly signals: readonly SignalInvocationRecord[];
}

export interface GetTransactionsQueryResult {
  readonly totalMatching: number;
  readonly returnedCount: number;
  readonly transactions: readonly TransactionRecord[];
}

export interface ModelStatusCounts {
  readonly active: number;
  readonly disposed: number;
}

export interface InspectorSnapshotBundle {
  readonly viewDefaults?: InspectionViewDefaults | null;
  readonly sidebarOnly?: boolean;
  readonly sessions: readonly UiSessionInfo[];
  readonly activeSessionId: string | null;
  readonly bridgeUrls: readonly string[];
  readonly serverReachable: boolean;
  /** At most `MODEL_LIST_LIMIT` Models matching the search; `modelTotalCount` counts all matches. */
  readonly models: readonly RecordedModelSummary[];
  readonly modelTotalCount: number;
  /** Active and disposed Models among all `modelTotalCount` matches, not only the listed ones. */
  readonly modelStatusCounts: ModelStatusCounts;
  readonly relationshipGraph: RelationshipGraph;
  readonly events: readonly InspectionEvent[];
  readonly drops: readonly DroppedEventRange[];
  readonly recordingIntervals?: readonly InspectionRecordingInterval[] | undefined;
  readonly evaluations: readonly EvaluationRecord[];
  readonly signals: readonly SignalInvocationRecord[];
  /** Fact loads of the listed Signal calls, by `operationId`. Read for the Signal history only. */
  readonly ruleFactLoads?: readonly RuleFactsLoadedEvent[];
  readonly transactions: readonly TransactionRecord[];
  readonly diagnosticsSummary?: DiagnosticsSummary;
  /** Experimental. Present when the session supports it (`anomalies-v1`). */
  readonly anomalies?: AnomaliesReport;
  /** Experimental. Read only when `diagnosticsDetail` was asked for and the session supports it. */
  readonly pendingOperations?: PendingOperationsReport;
  readonly failureContext?: FailureContextReport;
  readonly performanceProfile?: PerformanceProfile;
  readonly longTermStats?: LongTermStatsReport;
  readonly watchedSignals?: readonly SignalInvocationRecord[];
  readonly modelDetail?: InspectModelQueryResult;
  readonly causalityGraph?: CausalityGraph;
  readonly hookNamesByModel?: HookNamesByModel;
}

export const MODEL_LIST_LIMIT = 500;

function validText(value: unknown, maxLength: number): boolean {
  return typeof value === "string" && value.length <= maxLength && value.trim().length > 0;
}

function readViewDefaults(response: GetViewDefaultsQueryResult): InspectionViewDefaults | null {
  const defaults = response?.viewDefaults;
  if (!defaults || typeof defaults !== "object" || Array.isArray(defaults)) return null;
  const { watch, watchSignal } = defaults;
  if (watch !== undefined && (!Array.isArray(watch) || watch.length > 50 ||
    !watch.every((entry) => validText(entry?.model, 200) && validText(entry?.path, 512)))) return null;
  if (watchSignal !== undefined &&
    (!validText(watchSignal?.model, 200) || !validText(watchSignal?.signal, 200))) return null;
  return defaults;
}

/**
 * Whether a session answers a capability-gated query. Local offline and in-process sessions run this
 * build's behavon; a live or remote session must have advertised the capability.
 */
export function sessionSupports(session: UiSessionInfo, capability: string): boolean {
  if (session.capabilities?.includes(capability) === true) return true;
  return session.kind !== "live" && session.remote === undefined;
}

/** Which Signals this Model's Listeners and rules receive; unchanged by calls and Fact loads. */
function wiringSignature(model: ModelInspection | undefined): string {
  return JSON.stringify([model?.id, model?.hooks.map((hook) =>
    hook.kind === "rules" ? hook.signals
      : hook.kind === "connect" ? [hook.connectionId, hook.sourceModelId, hook.signal, hook.destinationModelId, hook.slot, hook.status]
        : hook.kind === "signal" ? hook.name : null)]);
}

export function fetchValueHistory(
  adapter: DevToolsClientAdapter,
  session: UiSessionInfo,
  options: ValueHistoryOptions,
): Promise<ValueHistoryResult> {
  if (!sessionSupports(session, "value-history-v1")) {
    return Promise.reject(new Error("This session does not support value history."));
  }
  return adapter.query<ValueHistoryResult>(session.sessionId, "getValueHistory", { ...options });
}

export interface DevToolsClientOptions {
  readonly apiBaseUrl?: string;
  readonly token?: string;
  readonly onUnauthorized?: () => void;
  readonly fetchImpl?: typeof fetch;
}

interface BrowserOfflineEntry {
  readonly info: UiSessionInfo;
  readonly collector: InspectionCollector;
  readonly raw: ExportedInspectionSession;
}

export interface DevToolsClientAdapter {
  setToken?(token: string | undefined): void;
  importBrowserOfflineSession(session: ExportedInspectionSession, label?: string): UiSessionInfo;
  closeSession(sessionId: string): Promise<void>;
  query<Result = unknown>(
    sessionId: string,
    method: InspectionBridgeQueryMethod,
    params?: Readonly<Record<string, unknown>>,
  ): Promise<Result>;
  fetchWorkspaceSnapshot(options: {
    readonly preferredSessionId?: string | null;
    readonly includeDisposed: boolean;
    /** Matched by the session, so Models past the list limit can be found. */
    readonly modelSearch?: string;
    readonly selectedModelId?: ModelId | null;
    readonly causalityTarget?: {
      readonly operationId: OperationId;
      readonly direction: "backward" | "forward";
    } | null;
    readonly fromSequence?: number | null;
    readonly toSequence?: number | null;
    readonly watchedSignal?: { readonly modelId?: ModelId; readonly signal: string } | null;
    /** Also read pending operations, the latest failure and the performance profile (Diagnostics tab). */
    readonly diagnosticsDetail?: boolean;
    readonly tab?: InspectorWorkspaceTab;
    readonly signalsSubTab?: "signals" | "transactions";
    readonly showActivityOverlay?: boolean;
    readonly evaluationHistory?: boolean;
    /** Sidebar filter edits leave the already loaded panel intact in the same runtime. */
    readonly sidebarOnly?: { readonly sessionId: string; readonly runtimeId: string };
    readonly existingList?: Pick<InspectorSnapshotBundle, "models" | "modelTotalCount" | "modelStatusCounts" | "activeSessionId" | "sessions">;
    /** The last Signal structure load. Its relations are kept while the Model's own wiring is the same. */
    readonly existingStructure?: Pick<InspectorSnapshotBundle, "activeSessionId" | "sessions" | "relationshipGraph" | "modelDetail">;
    readonly signal?: AbortSignal;
  }): Promise<InspectorSnapshotBundle>;
  exportCurrentSession(sessionId: string): Promise<ExportedInspectionSession>;
}

export function createDevToolsClientAdapter(options?: DevToolsClientOptions): DevToolsClientAdapter {
  const baseUrl = (options?.apiBaseUrl ?? "").replace(/\/+$/, "");
  let currentToken = options?.token;
  const fetchFn: typeof fetch = options?.fetchImpl ?? ((...args) => globalThis.fetch(...args));
  const localOfflineSessions = new Map<string, BrowserOfflineEntry>();
  const defaultsCache = new Map<string, {
    runtimeId: string;
    bridgeId: string | undefined;
    result: Promise<InspectionViewDefaults | null>;
  }>();
  const hookNamesCache = new Map<
    string,
    Map<ModelId, { readonly names: readonly (string | null)[]; readonly emptyAtEvalCount?: number }>
  >();
  let nextLocalOfflineId = 1;

  const authHeaders = (extra?: Readonly<Record<string, string>>): Record<string, string> => ({
    ...(extra ?? {}),
    ...(currentToken !== undefined && currentToken.length > 0
      ? { Authorization: `Bearer ${currentToken}` }
      : {}),
  });

  const summarizeLocal = (
    collector: InspectionCollector,
    runtimeId: string,
    label?: string,
  ): InspectionBridgeSessionStatus =>
    executeInspectionQuery(collector, "ping", {}, {
      runtimeId,
      ...(label !== undefined ? { sessionLabel: label } : {}),
      allowControl: false,
    }) as InspectionBridgeSessionStatus;

  const importBrowserOfflineSession = (
    session: ExportedInspectionSession,
    label?: string,
  ): UiSessionInfo => {
    const collector = createOfflineInspectionCollector(session);
    const sessionId = `browser-offline-${nextLocalOfflineId++}`;
    const info: UiSessionInfo = Object.freeze({
      sessionId,
      kind: "offline",
      runtimeId: session.runtimeId,
      ...(label !== undefined ? { label } : {}),
      connected: true,
      createdAt: Date.now(),
      status: summarizeLocal(collector, session.runtimeId, label),
    });
    localOfflineSessions.set(sessionId, { info, collector, raw: session });
    return info;
  };

  const fetchServerSessions = async (targetSessionId?: string | null): Promise<{
    readonly reachable: boolean;
    readonly bridgeUrls: readonly string[];
    readonly serverActiveId: string | null;
    readonly sessions: readonly UiSessionInfo[];
  }> => {
    try {
      const qs =
        targetSessionId !== undefined && targetSessionId !== null && targetSessionId.length > 0 && !localOfflineSessions.has(targetSessionId)
          ? `?sessionId=${encodeURIComponent(targetSessionId)}`
          : "";
      const response = await fetchFn(`${baseUrl}/api/sessions${qs}`, {
        method: "GET",
        headers: authHeaders({ Accept: "application/json" }),
      });
      if (response.status === 401) {
        options?.onUnauthorized?.();
        return { reachable: false, bridgeUrls: [], serverActiveId: null, sessions: [] };
      }
      if (!response.ok) {
        return { reachable: false, bridgeUrls: [], serverActiveId: null, sessions: [] };
      }
      const data = (await response.json()) as Partial<UiSessionsListResponse>;
      if (data.ok !== true || !Array.isArray(data.sessions)) {
        return { reachable: false, bridgeUrls: [], serverActiveId: null, sessions: [] };
      }
      return {
        reachable: true,
        bridgeUrls: Array.isArray(data.bridgeUrls) ? data.bridgeUrls : [],
        serverActiveId: typeof data.activeSessionId === "string" ? data.activeSessionId : null,
        sessions: data.sessions,
      };
    } catch {
      return { reachable: false, bridgeUrls: [], serverActiveId: null, sessions: [] };
    }
  };

  const query = async <Result = unknown>(
    sessionId: string,
    method: InspectionBridgeQueryMethod,
    params?: Readonly<Record<string, unknown>>,
  ): Promise<Result> => {
    const local = localOfflineSessions.get(sessionId);
    if (local !== undefined) {
      return executeInspectionQuery(local.collector, method, params, {
        runtimeId: local.info.runtimeId,
        ...(local.info.label !== undefined ? { sessionLabel: local.info.label } : {}),
        allowControl: false,
      }) as Result;
    }

    const response = await fetchFn(`${baseUrl}/api/query`, {
      method: "POST",
      headers: authHeaders({ "Content-Type": "application/json", Accept: "application/json" }),
      body: JSON.stringify({ sessionId, method, params: params ?? {} }),
    });
    if (response.status === 401) {
      options?.onUnauthorized?.();
    }
    let payload: UiApiResponse<{
      readonly session: UiSessionInfo;
      readonly data: Result;
    }> | undefined;
    try {
      payload = (await response.json()) as typeof payload;
    } catch {
      payload = undefined;
    }
    if (typeof payload !== "object" || payload === null || typeof payload.ok !== "boolean") {
      throw new Error(`Query failed (${response.status}): the response was not JSON`);
    }
    if (!payload.ok) {
      throw new Error(payload.error);
    }
    return payload.result.data;
  };

  const fetchDefaults = (session: UiSessionInfo): Promise<InspectionViewDefaults | null> | null => {
    if (!sessionSupports(session, "view-defaults-v1")) return null;
    const { sessionId, runtimeId } = session;
    const bridgeId = session.status?.bridgeId;
    const cached = defaultsCache.get(sessionId);
    if (cached?.runtimeId === runtimeId && cached.bridgeId === bridgeId) return cached.result;
    const result = query<GetViewDefaultsQueryResult>(sessionId, "getViewDefaults")
      .then(readViewDefaults)
      .catch(() => null);
    defaultsCache.set(sessionId, { runtimeId, bridgeId, result });
    return result;
  };

  const closeSession = async (sessionId: string): Promise<void> => {
    defaultsCache.delete(sessionId);
    for (const key of [...hookNamesCache.keys()]) {
      if (key.startsWith(`${sessionId}:`)) hookNamesCache.delete(key);
    }
    if (localOfflineSessions.delete(sessionId)) return;
    const response = await fetchFn(`${baseUrl}/api/sessions/close`, {
      method: "POST",
      headers: authHeaders({ "Content-Type": "application/json", Accept: "application/json" }),
      body: JSON.stringify({ sessionId }),
    });
    if (response.status === 401) {
      options?.onUnauthorized?.();
    }
    let payload: UiApiResponse<unknown> | undefined;
    try {
      payload = (await response.json()) as UiApiResponse<unknown>;
    } catch {
      payload = undefined;
    }
    if (!response.ok || (payload !== undefined && !payload.ok)) {
      const errorMessage =
        payload !== undefined && !payload.ok
          ? payload.error
          : `Failed to close session (${response.status})`;
      throw new Error(errorMessage);
    }
  };

  const exportCurrentSession = async (sessionId: string): Promise<ExportedInspectionSession> => {
    const local = localOfflineSessions.get(sessionId);
    if (local !== undefined) return local.raw;
    return query<ExportedInspectionSession>(sessionId, "exportSession");
  };

  const fetchWorkspaceSnapshot: DevToolsClientAdapter["fetchWorkspaceSnapshot"] = async ({
    preferredSessionId,
    includeDisposed,
    modelSearch,
    selectedModelId,
    causalityTarget,
    fromSequence,
    toSequence,
    watchedSignal,
    diagnosticsDetail,
    tab = diagnosticsDetail ? "diagnostics" : "inspector",
    signalsSubTab = "signals",
    showActivityOverlay,
    evaluationHistory,
    sidebarOnly,
    existingList,
    existingStructure,
    signal,
  }) => {
    const throwIfSuperseded = (): void => {
      if (signal?.aborted) {
        throw new Error("superseded");
      }
    };
    let serverList = await fetchServerSessions(preferredSessionId);
    throwIfSuperseded();
    // A socket has a local ID before hello supplies its capabilities and bridge ID.
    // Do not wait for unrelated sockets, or mistake an unfinished handshake for an old app.
    for (const delay of [50, 150, 300]) {
      const sharedId = preferredSessionId?.startsWith("bridge:") ? preferredSessionId.slice(7) : undefined;
      // The server names no active session while its only socket is still in the handshake; that
      // socket is then the one shown below, so it is the one to wait for.
      const wanted = preferredSessionId ?? serverList.serverActiveId ??
        (localOfflineSessions.size === 0 ? serverList.sessions[serverList.sessions.length - 1]?.sessionId : undefined);
      if (sharedId && serverList.sessions.some((s) => s.status?.bridgeId === sharedId)) break;
      if (!serverList.sessions.some((s) => s.runtimeId === "pending-handshake" && !s.status &&
        !s.protocolMismatch && (sharedId || s.sessionId === wanted))) break;
      await new Promise((resolve) => setTimeout(resolve, delay));
      throwIfSuperseded();
      serverList = await fetchServerSessions(preferredSessionId);
      throwIfSuperseded();
    }
    const localInfos = [...localOfflineSessions.values()].map((entry) => entry.info);
    const allSessions: UiSessionInfo[] = [...serverList.sessions, ...localInfos];

    const shared = preferredSessionId?.startsWith("bridge:") === true;
    if (shared) {
      const bridgeId = preferredSessionId!.slice(7);
      const matches = allSessions.filter((s) => s.kind === "live" && s.status?.bridgeId === bridgeId);
      if (!bridgeId || matches.length !== 1) throw new Error("Shared bridge missing or ambiguous. Refresh or open the original session.");
      preferredSessionId = matches[0]!.sessionId;
    }
    const resolvedSessionId =
      preferredSessionId !== undefined &&
      preferredSessionId !== null &&
      allSessions.some((s) => s.sessionId === preferredSessionId)
        ? preferredSessionId
        : serverList.serverActiveId !== null &&
            allSessions.some((s) => s.sessionId === serverList.serverActiveId)
          ? serverList.serverActiveId
          : allSessions[allSessions.length - 1]?.sessionId ?? null;

    // A session of another protocol version cannot answer queries; show it, with nothing read from it.
    const unreadable =
      resolvedSessionId !== null &&
      allSessions.find((s) => s.sessionId === resolvedSessionId)?.protocolMismatch !== undefined;
    if (resolvedSessionId === null || unreadable) {
      return {
        sessions: allSessions,
        activeSessionId: resolvedSessionId,
        bridgeUrls: serverList.bridgeUrls,
        serverReachable: serverList.reachable,
        models: [],
        modelTotalCount: 0,
        modelStatusCounts: { active: 0, disposed: 0 },
        relationshipGraph: { models: [], relations: [] },
        events: [],
        drops: [],
        evaluations: [],
        signals: [],
        transactions: [],
      };
    }

    const sessionInfo = allSessions.find((s) => s.sessionId === resolvedSessionId);
    const supports = (capability: string): boolean => sessionInfo !== undefined && sessionSupports(sessionInfo, capability);
    const optional = <Value>(capability: string, wanted: boolean, run: () => Promise<Value>): Promise<Value | undefined> =>
      wanted && supports(capability) ? run().catch(() => undefined) : Promise.resolve(undefined);

    const listParams = {
      includeDisposed,
      limit: MODEL_LIST_LIMIT,
      ...(modelSearch?.trim() ? { search: modelSearch } : {}),
    };
    // A cut list cannot count its own statuses, so the session counts each status over every match.
    const listWithCounts = async (): Promise<ListModelsQueryResult & { readonly statusCounts: ModelStatusCounts }> => {
      const list = await query<ListModelsQueryResult>(resolvedSessionId, "listModels", listParams);
      if (list.totalCount <= list.models.length) {
        return {
          ...list,
          statusCounts: {
            active: list.models.filter((m) => m.status === "active").length,
            disposed: list.models.filter((m) => m.status === "disposed").length,
          },
        };
      }
      const countOf = (status: "active" | "disposed"): Promise<number> =>
        query<ListModelsQueryResult>(resolvedSessionId, "listModels", { ...listParams, status, limit: 1 }).then((r) => r.totalCount);
      const [active, disposed] = await Promise.all([countOf("active"), includeDisposed ? countOf("disposed") : 0]);
      return { ...list, statusCounts: { active, disposed } };
    };
    if (sidebarOnly?.sessionId === resolvedSessionId && sidebarOnly.runtimeId === sessionInfo?.runtimeId) {
      const list = await listWithCounts();
      return {
        sessions: allSessions, activeSessionId: resolvedSessionId, bridgeUrls: serverList.bridgeUrls,
        serverReachable: serverList.reachable, models: list.models, modelTotalCount: list.totalCount,
        modelStatusCounts: list.statusCounts,
        relationshipGraph: { models: [], relations: [] }, events: [], drops: [], evaluations: [],
        signals: [], transactions: [], sidebarOnly: true,
      };
    }
    const analyze = tab === "diagnostics";
    const timeline = tab === "timeline";
    const trace = tab === "causality";
    const history = trace || (tab === "inspector" && evaluationHistory);
    const signals = timeline || trace || (tab === "signals-transactions" && signalsSubTab === "signals");
    const transactions = tab === "signals-transactions" && signalsSubTab === "transactions";
    const reuse = existingList?.activeSessionId === resolvedSessionId &&
      existingList.sessions.find((s) => s.sessionId === resolvedSessionId)?.runtimeId === sessionInfo?.runtimeId;

    const seqRangeParams: Record<string, unknown> = {
      ...(typeof fromSequence === "number" && Number.isFinite(fromSequence) ? { fromSequence } : {}),
      ...(typeof toSequence === "number" && Number.isFinite(toSequence) ? { toSequence } : {}),
    };

    const [
      modelsRes,
      relGraph,
      eventsRes,
      evalsRes,
      signalsRes,
      txRes,
      diagnosticsSummary,
      watchedSignalsRes,
      anomalies,
      pendingOperations,
      failureContext,
      performanceProfile,
      longTermStats,
      viewDefaults,
    ] = await Promise.all([
      reuse
        ? { models: existingList.models, totalCount: existingList.modelTotalCount, statusCounts: existingList.modelStatusCounts }
        : listWithCounts(),
      tab === "relationships" ? query<RelationshipGraph>(resolvedSessionId, "getRelationshipGraph", {}) : { models: [], relations: [] },
      timeline || trace || (tab === "relationships" && showActivityOverlay) ? query<GetEventsQueryResult>(resolvedSessionId, "getEvents", {
        limit: 400,
        includeIntervals: timeline,
        tail: true,
        ...seqRangeParams,
      }) : { events: [], drops: [] },
      history ? query<GetEvaluationsQueryResult>(resolvedSessionId, "getEvaluationHistory", {
        limit: 200,
        ...seqRangeParams,
      }) : { evaluations: [] },
      signals ? query<GetSignalsQueryResult>(resolvedSessionId, "getSignalHistory", {
        limit: 150,
        ...seqRangeParams,
      }) : { signals: [] },
      transactions ? query<GetTransactionsQueryResult>(resolvedSessionId, "getTransactionHistory", {
        limit: 150,
        ...seqRangeParams,
      }) : { transactions: [] },
      analyze ? query<DiagnosticsSummary>(resolvedSessionId, "getDiagnosticsSummary", {
        limit: 20,
        ...seqRangeParams,
      }).catch(() => undefined) : undefined,
      timeline && watchedSignal !== undefined && watchedSignal !== null
        ? query<GetSignalsQueryResult>(resolvedSessionId, "getSignalHistory", {
            ...(watchedSignal.modelId !== undefined ? { modelId: watchedSignal.modelId } : {}),
            signal: watchedSignal.signal,
            limit: 300,
            ...seqRangeParams,
          }).catch(() => undefined)
        : Promise.resolve(undefined),
      optional("anomalies-v1", analyze, () =>
        query<AnomaliesReport>(resolvedSessionId, "getAnomalies", { limit: 50, ...seqRangeParams }),
      ),
      optional("pending-ops-v1", diagnosticsDetail === true, () =>
        query<PendingOperationsReport>(resolvedSessionId, "getPendingOperations", {}),
      ),
      optional("failure-context-v1", diagnosticsDetail === true, () =>
        query<FailureContextReport>(resolvedSessionId, "getFailureContext", { limit: 1 }),
      ),
      optional("perf-profile-v1", diagnosticsDetail === true, () =>
        query<PerformanceProfile>(resolvedSessionId, "getPerformanceProfile", { limit: 10, ...seqRangeParams }),
      ),
      optional("long-term-stats-v1", diagnosticsDetail === true, () =>
        query<LongTermStatsReport>(resolvedSessionId, "getLongTermStats", { limit: 25 }),
      ),
      sessionInfo === undefined ? null : fetchDefaults(sessionInfo),
    ]);

    // A selected Model is inspected even when the current list does not include it; a selection the
    // session no longer knows falls back to the list's first active Model.
    const fallbackModelId = modelsRes.models.find((m) => m.status === "active")?.id ?? modelsRes.models[0]?.id;
    const inspectModel = (modelId: ModelId): Promise<InspectModelQueryResult | undefined> =>
      query<InspectModelQueryResult>(resolvedSessionId, "inspectModel", { modelId }).catch(() => undefined);
    const inspectSelection = async (): Promise<InspectModelQueryResult | undefined> => {
      if (selectedModelId !== undefined && selectedModelId !== null) {
        const selected = await inspectModel(selectedModelId);
        if (shared && selected?.found !== true) throw new Error("Shared Model is no longer available.");
        if (selected?.found === true || fallbackModelId === undefined || fallbackModelId === selectedModelId) {
          return selected;
        }
      }
      return fallbackModelId !== undefined ? inspectModel(fallbackModelId) : undefined;
    };

    const effectiveCausalityTarget =
      causalityTarget !== undefined && causalityTarget !== null
        ? causalityTarget
        : evalsRes.evaluations.length > 0
          ? {
              operationId: evalsRes.evaluations[evalsRes.evaluations.length - 1]!.operationId,
              direction: "backward" as const,
            }
          : null;

    // The branch of Fact loads under each Signal call; the calls themselves are read above.
    const ruleFactLoads = tab === "signals-transactions" && signals && signalsRes.signals.length > 0
      ? await optional("rules-v1", true, () =>
          query<GetEventsQueryResult>(resolvedSessionId, "getEvents", {
            types: ["rule-facts-loaded"], limit: 1000, tail: true, includeIntervals: false, ...seqRangeParams,
          }).then((result) => result.events.filter((event) => event.type === "rule-facts-loaded")))
      : undefined;

    const [modelDetail, causalityGraph] = await Promise.all([
      tab === "inspector" || tab === "signal-structure" ? inspectSelection() : undefined,
      trace && effectiveCausalityTarget !== null
        ? query<CausalityGraph>(
            resolvedSessionId,
            effectiveCausalityTarget.direction === "backward" ? "traceBackward" : "traceForward",
            { operationId: effectiveCausalityTarget.operationId, maxNodes: 160 },
          ).catch(() => undefined)
        : Promise.resolve(undefined),
    ]);

    let relationshipGraph = relGraph;
    if (tab === "signal-structure" && modelDetail?.model !== undefined) {
      const reusable = existingStructure !== undefined && existingStructure.relationshipGraph.models.length > 0 &&
        existingStructure.activeSessionId === resolvedSessionId &&
        existingStructure.sessions.find((s) => s.sessionId === resolvedSessionId)?.runtimeId === sessionInfo?.runtimeId &&
        wiringSignature(existingStructure.modelDetail?.model) === wiringSignature(modelDetail.model);
      relationshipGraph = reusable
        ? existingStructure.relationshipGraph
        : await query<RelationshipGraph>(resolvedSessionId, "getRelationshipGraph", { modelId: modelDetail.model.id });
    }

    let hookNamesByModel: HookNamesByModel | undefined;
    if (supports("hook-sites-v1") && sessionInfo !== undefined) {
      const cacheKey = `${resolvedSessionId}:${sessionInfo.runtimeId}`;
      let sessionHookCache = hookNamesCache.get(cacheKey);
      if (sessionHookCache === undefined) {
        sessionHookCache = new Map();
        hookNamesCache.set(cacheKey, sessionHookCache);
      }

      const evalCountById = new Map<ModelId, number>();
      for (const m of modelsRes.models) evalCountById.set(m.id, m.evaluationCount);

      const candidateIds = new Set<ModelId>();
      if (causalityGraph !== undefined) {
        for (const node of causalityGraph.nodes) {
          if (node.modelId !== undefined) candidateIds.add(node.modelId);
          for (const event of node.events) {
            if (event.modelId !== undefined) candidateIds.add(event.modelId);
          }
          for (const cause of node.causes) {
            if ("modelId" in cause && cause.modelId !== undefined) candidateIds.add(cause.modelId);
          }
        }
      }
      if (modelDetail?.found === true && modelDetail.model !== undefined) {
        candidateIds.add(modelDetail.model.id);
      }
      if (modelDetail?.found === true && modelDetail.recorded !== undefined) {
        candidateIds.add(modelDetail.recorded.id);
      }
      if (performanceProfile !== undefined) {
        for (const effect of performanceProfile.effects.slice(0, 5)) candidateIds.add(effect.modelId);
        for (const entry of performanceProfile.async.slice(0, 5)) candidateIds.add(entry.modelId);
        for (const memo of performanceProfile.memo.slice(0, 8)) candidateIds.add(memo.modelId);
      }
      for (const ev of eventsRes.events) {
        if (ev.modelId !== undefined) candidateIds.add(ev.modelId);
      }
      for (const tx of txRes.transactions) {
        for (const lock of tx.lockedStates) candidateIds.add(lock.modelId);
        for (const ch of tx.committedChanges) candidateIds.add(ch.modelId);
        for (const ch of tx.stagedChanges) candidateIds.add(ch.modelId);
      }
      for (const rel of relationshipGraph.relations) {
        if ("observerModelId" in rel) candidateIds.add(rel.observerModelId);
        if ("consumerModelId" in rel) candidateIds.add(rel.consumerModelId);
        if ("listenerModelId" in rel) candidateIds.add(rel.listenerModelId);
        if ("ownerModelId" in rel) candidateIds.add(rel.ownerModelId);
      }
      if (pendingOperations !== undefined) {
        for (const op of pendingOperations.operations) {
          if (op.modelId !== undefined) candidateIds.add(op.modelId);
        }
        for (const rej of pendingOperations.lateRejections) {
          candidateIds.add(rej.modelId);
        }
      }
      if (longTermStats !== undefined) {
        for (const eff of longTermStats.effects) {
          if (eff.lastModelId !== undefined) candidateIds.add(eff.lastModelId);
        }
      }

      const toFetch: ModelId[] = [];
      for (const id of candidateIds) {
        const cached = sessionHookCache.get(id);
        if (cached === undefined) {
          toFetch.push(id);
        } else if (
          cached.names.length === 0
          && cached.emptyAtEvalCount !== undefined
          && (evalCountById.get(id) ?? cached.emptyAtEvalCount) > cached.emptyAtEvalCount
        ) {
          toFetch.push(id);
        }
        if (toFetch.length >= 32) break;
      }

      if (toFetch.length > 0) {
        const fetched = await Promise.all(
          toFetch.map(async (id) => {
            const res = await query<GetHookSitesQueryResult>(resolvedSessionId, "getHookSites", { modelId: id })
              .catch(() => undefined);
            return { id, res };
          }),
        );
        for (const { id, res } of fetched) {
          if (res === undefined) continue;
          const names = Array.isArray(res.names) ? res.names : [];
          if (names.length > 0) {
            sessionHookCache.set(id, { names });
          } else {
            sessionHookCache.set(id, {
              names: [],
              emptyAtEvalCount: evalCountById.get(id) ?? 0,
            });
          }
        }
      }

      if (sessionHookCache.size > 0) {
        const record: Record<number, readonly (string | null)[]> = {};
        for (const [id, entry] of sessionHookCache.entries()) {
          if (entry.names.length > 0) record[id] = entry.names;
        }
        hookNamesByModel = record;
      }
    }

    return {
      sessions: allSessions,
      activeSessionId: resolvedSessionId,
      viewDefaults,
      bridgeUrls: serverList.bridgeUrls,
      serverReachable: serverList.reachable,
      models: modelsRes.models,
      modelTotalCount: modelsRes.totalCount,
      modelStatusCounts: modelsRes.statusCounts,
      relationshipGraph,
      events: eventsRes.events,
      drops: eventsRes.drops,
      recordingIntervals: "recordingIntervals" in eventsRes ? eventsRes.recordingIntervals : undefined,
      evaluations: evalsRes.evaluations,
      signals: signalsRes.signals,
      ...(ruleFactLoads !== undefined ? { ruleFactLoads } : {}),
      transactions: txRes.transactions,
      ...(diagnosticsSummary !== undefined ? { diagnosticsSummary } : {}),
      ...(anomalies !== undefined ? { anomalies } : {}),
      ...(pendingOperations !== undefined ? { pendingOperations } : {}),
      ...(failureContext !== undefined ? { failureContext } : {}),
      ...(performanceProfile !== undefined ? { performanceProfile } : {}),
      ...(longTermStats !== undefined ? { longTermStats } : {}),
      ...(watchedSignalsRes !== undefined ? { watchedSignals: watchedSignalsRes.signals } : {}),
      ...(modelDetail !== undefined ? { modelDetail } : {}),
      ...(causalityGraph !== undefined ? { causalityGraph } : {}),
      ...(hookNamesByModel !== undefined ? { hookNamesByModel } : {}),
    };
  };

  return {
    setToken(next: string | undefined): void {
      currentToken = next;
    },
    importBrowserOfflineSession,
    closeSession,
    query,
    fetchWorkspaceSnapshot,
    exportCurrentSession,
  };
}
