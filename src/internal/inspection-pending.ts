import type {
  DroppedEventRange,
  ExternalOperationEvent,
  FutureHookInspection,
  FutureTransitionEvent,
  InspectionCompleteness,
  InspectionEvent,
  LateFutureRejection,
  ModelId,
  ModelInspection,
  PendingExternalOperation,
  PendingFutureOperation,
  PendingOperation,
  PendingOperationsQueryOptions,
  PendingResourceOperation,
  PendingTransactionOperation,
  RecordedModelSummary,
  ResourceHookInspection,
  ResourceTransitionEvent,
  StateHookInspection,
  TransactionStartedEvent,
} from "../inspector.js";

export const DEFAULT_STALLED_FUTURE_MS = 5000;
export const DEFAULT_STALLED_RESOURCE_MS = 5000;
export const DEFAULT_STALLED_TRANSACTION_MS = 1000;
export const DEFAULT_STALLED_EXTERNAL_MS = 5000;

/** What the analyzers read; built from an `InspectionCollector`'s public methods. */
export interface InspectionAnalysisSource {
  readonly events: readonly InspectionEvent[];
  readonly drops: readonly DroppedEventRange[];
  readonly models: readonly RecordedModelSummary[];
  /** Live or exported Hook state of a Model; `undefined` when it cannot be read. */
  readonly getModel: (id: ModelId) => ModelInspection | undefined;
  /** `true` for a collector attached to the running runtime, `false` for an offline session. */
  readonly live: boolean;
  readonly referenceTimestamp: number;
}

export interface PendingAnalysis {
  readonly operations: readonly PendingOperation[];
  readonly lateRejections: readonly LateFutureRejection[];
}

/** `true` when events before `sequence` may be missing (evicted, filtered or dropped while paused). */
export function hasDropsBefore(drops: readonly DroppedEventRange[], sequence: number): boolean {
  for (const drop of drops) {
    if (drop.fromSequence <= sequence) return true;
  }
  return false;
}

const FUTURE_TERMINAL = new Set<FutureTransitionEvent["transition"]>(["fulfilled", "rejected", "cancelled"]);
const RESOURCE_OPEN_START = new Set<ResourceTransitionEvent["transition"]>(["open-requested", "opening"]);
const RESOURCE_CLOSE_START = new Set<ResourceTransitionEvent["transition"]>(["close-requested", "closing"]);
const RESOURCE_OPEN_END = new Set<ResourceTransitionEvent["transition"]>(["opened", "open-failed", "aborted", "lost", "closed"]);
const RESOURCE_CLOSE_END = new Set<ResourceTransitionEvent["transition"]>(["closed", "close-failed", "lost"]);

function freezePending<T extends PendingOperation>(operation: T): T {
  return Object.freeze(operation);
}

export function analyzePendingOperationsInternal(
  source: InspectionAnalysisSource,
  options?: PendingOperationsQueryOptions,
): PendingAnalysis {
  const override = typeof options?.stalledThresholdMs === "number" && Number.isFinite(options.stalledThresholdMs)
    ? Math.max(0, options.stalledThresholdMs)
    : undefined;
  const futureThreshold = override ?? options?.thresholds?.stalledFutureMs ?? DEFAULT_STALLED_FUTURE_MS;
  const resourceThreshold = override ?? options?.thresholds?.stalledResourceMs ?? DEFAULT_STALLED_RESOURCE_MS;
  const transactionThreshold = override ?? options?.thresholds?.stalledTransactionMs ?? DEFAULT_STALLED_TRANSACTION_MS;
  const externalThreshold = override ?? options?.thresholds?.stalledExternalMs ?? DEFAULT_STALLED_EXTERNAL_MS;
  const reference = source.referenceTimestamp;
  const modelFilter = options?.modelId;

  const statusById = new Map<ModelId, RecordedModelSummary>();
  for (const model of source.models) statusById.set(model.id, model);
  const isGone = (modelId: ModelId | undefined): boolean => {
    if (modelId === undefined) return false;
    const status = statusById.get(modelId)?.status;
    return status === "disposed" || status === "disposing";
  };
  const nameOf = (modelId: ModelId | undefined): string | undefined =>
    modelId === undefined ? undefined : statusById.get(modelId)?.name;

  const inspections = new Map<ModelId, ModelInspection | undefined>();
  const inspect = (modelId: ModelId): ModelInspection | undefined => {
    if (!inspections.has(modelId)) {
      let detail: ModelInspection | undefined;
      try {
        detail = source.getModel(modelId);
      } catch {
        detail = undefined;
      }
      inspections.set(modelId, detail);
    }
    return inspections.get(modelId);
  };
  const hookOf = <K extends string>(modelId: ModelId, hookIndex: number, kind: K) => {
    const hook = inspect(modelId)?.hooks.find((candidate) => candidate.index === hookIndex);
    return hook !== undefined && hook.kind === kind ? hook : undefined;
  };

  // Single pass over the buffer: keep the latest open start per key.
  const futureRunsByHook = new Map<string, Map<string, FutureTransitionEvent>>();
  const resourceStarts = new Map<string, { event: ResourceTransitionEvent; kind: "open" | "close" }>();
  const openTransactions = new Map<string, TransactionStartedEvent>();
  const deferredByTransaction = new Map<string, number>();
  const externals = new Map<string, ExternalOperationEvent>();
  const lateRejections: LateFutureRejection[] = [];

  for (const event of source.events) {
    switch (event.type) {
      case "future-transition": {
        const hookKey = `${event.modelId}:${event.hookIndex}`;
        let runs = futureRunsByHook.get(hookKey);
        if (runs === undefined) {
          runs = new Map();
          futureRunsByHook.set(hookKey, runs);
        }
        const runKey = String(event.runKey);
        if (event.transition === "started") {
          runs.set(runKey, event);
        } else if (FUTURE_TERMINAL.has(event.transition)) {
          runs.delete(runKey);
        } else if (event.transition === "late-rejection") {
          runs.delete(runKey);
          lateRejections.push(Object.freeze({
            modelId: event.modelId,
            hookIndex: event.hookIndex,
            runKey: event.runKey,
            timestamp: event.timestamp,
            sequence: event.sequence,
            operationId: event.operationId,
            ...(event.error !== undefined ? { error: event.error } : {}),
          }));
        }
        break;
      }
      case "resource-transition": {
        const key = `${event.modelId}:${event.hookIndex}`;
        const current = resourceStarts.get(key);
        if (RESOURCE_OPEN_START.has(event.transition)) {
          if (current === undefined || current.kind !== "open") resourceStarts.set(key, { event, kind: "open" });
        } else if (RESOURCE_CLOSE_START.has(event.transition)) {
          if (current === undefined || current.kind !== "close") resourceStarts.set(key, { event, kind: "close" });
        } else if (current !== undefined) {
          const ends = current.kind === "open" ? RESOURCE_OPEN_END : RESOURCE_CLOSE_END;
          if (ends.has(event.transition)) resourceStarts.delete(key);
        }
        break;
      }
      case "transaction-started":
        openTransactions.set(String(event.transactionKey), event);
        break;
      case "transaction-committed":
      case "transaction-rolledback":
        openTransactions.delete(String(event.transactionKey));
        // Scopes that joined this root get no end event of their own; they end with the root.
        if (!event.nested) {
          for (const [key, started] of openTransactions) {
            if (started.nested && started.rootTransactionKey === event.rootTransactionKey) openTransactions.delete(key);
          }
        }
        break;
      case "state-enqueued":
        if (event.disposition === "deferred-transaction" && event.deferredByTransactionKey !== undefined) {
          const key = String(event.deferredByTransactionKey);
          deferredByTransaction.set(key, (deferredByTransaction.get(key) ?? 0) + 1);
        }
        break;
      case "external-operation": {
        // An event without a status is informational and does not open or close an operation.
        if (event.status === undefined) break;
        const key = `${event.source}\u0000${event.externalId}`;
        if (event.status === "started" || event.status === "progress") {
          const previous = externals.get(key);
          // Keep the first start of a running operation so the elapsed time covers the whole run.
          if (previous === undefined || event.status === "started") externals.set(key, event);
        } else {
          externals.delete(key);
        }
        break;
      }
      default:
        break;
    }
  }

  const operations: PendingOperation[] = [];
  const elapsedFrom = (timestamp: number | undefined): number | undefined =>
    timestamp === undefined ? undefined : Math.max(0, reference - timestamp);
  const completenessFor = (sequence: number | undefined, liveConfirmed: boolean): InspectionCompleteness =>
    sequence !== undefined && liveConfirmed && !hasDropsBefore(source.drops, sequence) ? "exact" : "lower-bound";

  // Futures: the live Hook decides whether a run is active; events give the start time.
  const futureCandidates = new Set<string>();
  for (const [hookKey, runs] of futureRunsByHook) {
    if (runs.size > 0) futureCandidates.add(hookKey);
  }
  for (const model of source.models) {
    if (model.status === "disposed" || model.status === "disposing") continue;
    const detail = inspect(model.id);
    for (const hook of detail?.hooks ?? []) {
      if (hook.kind === "future" && (hook.hasActiveRun || hook.queuedRunCount > 0)) {
        futureCandidates.add(`${model.id}:${hook.index}`);
      }
    }
  }
  for (const hookKey of futureCandidates) {
    const [modelIdText, hookIndexText] = hookKey.split(":");
    const modelId = Number(modelIdText);
    const hookIndex = Number(hookIndexText);
    if (isGone(modelId)) continue;
    if (modelFilter !== undefined && modelId !== modelFilter) continue;
    const hook = hookOf(modelId, hookIndex, "future") as FutureHookInspection | undefined;
    if (hook !== undefined && !hook.hasActiveRun && hook.queuedRunCount === 0) continue;
    const runs = [...(futureRunsByHook.get(hookKey)?.values() ?? [])];
    if (hook === undefined && runs.length === 0) continue;
    const confirmed = hook !== undefined;
    if (runs.length === 0) {
      operations.push(freezePending<PendingFutureOperation>({
        kind: "future",
        modelId,
        ...(nameOf(modelId) !== undefined ? { modelName: nameOf(modelId) } : {}),
        hookIndex,
        thresholdMs: futureThreshold,
        stalled: false,
        completeness: "lower-bound",
        ...(hook !== undefined
          ? {
              concurrency: hook.concurrency,
              ...(hook.activeRunPhase !== undefined ? { phase: hook.activeRunPhase } : {}),
              queuedRunCount: hook.queuedRunCount,
            }
          : {}),
      }));
      continue;
    }
    for (const run of runs) {
      const elapsedMs = elapsedFrom(run.timestamp);
      operations.push(freezePending<PendingFutureOperation>({
        kind: "future",
        modelId,
        ...(nameOf(modelId) !== undefined ? { modelName: nameOf(modelId) } : {}),
        hookIndex,
        runKey: run.runKey,
        concurrency: run.concurrency,
        startedAt: run.timestamp,
        startedSequence: run.sequence,
        ...(elapsedMs !== undefined ? { elapsedMs } : {}),
        thresholdMs: futureThreshold,
        stalled: elapsedMs !== undefined && elapsedMs >= futureThreshold,
        ...(run.startedByOperationId !== undefined ? { startedByOperationId: run.startedByOperationId } : {}),
        completeness: completenessFor(run.sequence, confirmed),
        ...(hook !== undefined
          ? {
              ...(hook.activeRunPhase !== undefined ? { phase: hook.activeRunPhase } : {}),
              queuedRunCount: hook.queuedRunCount,
            }
          : {}),
      }));
    }
  }

  // Resources: the live Hook's active operation decides; the start event gives the time.
  const resourceCandidates = new Set<string>(resourceStarts.keys());
  for (const model of source.models) {
    if (model.status === "disposed" || model.status === "disposing") continue;
    for (const hook of inspect(model.id)?.hooks ?? []) {
      if (hook.kind === "resource" && hook.activeOperationKind !== undefined) {
        resourceCandidates.add(`${model.id}:${hook.index}`);
      }
    }
  }
  for (const key of resourceCandidates) {
    const [modelIdText, hookIndexText] = key.split(":");
    const modelId = Number(modelIdText);
    const hookIndex = Number(hookIndexText);
    if (isGone(modelId)) continue;
    if (modelFilter !== undefined && modelId !== modelFilter) continue;
    const hook = hookOf(modelId, hookIndex, "resource") as ResourceHookInspection | undefined;
    const start = resourceStarts.get(key);
    if (hook !== undefined && hook.activeOperationKind === undefined) continue;
    const operationKind = hook?.activeOperationKind ?? start?.kind;
    if (operationKind === undefined) continue;
    const matchingStart = start !== undefined && start.kind === operationKind ? start.event : undefined;
    const elapsedMs = elapsedFrom(matchingStart?.timestamp);
    operations.push(freezePending<PendingResourceOperation>({
      kind: "resource",
      modelId,
      ...(nameOf(modelId) !== undefined ? { modelName: nameOf(modelId) } : {}),
      hookIndex,
      operationKind,
      ...(matchingStart !== undefined ? { startedAt: matchingStart.timestamp, startedSequence: matchingStart.sequence } : {}),
      ...(elapsedMs !== undefined ? { elapsedMs } : {}),
      thresholdMs: resourceThreshold,
      stalled: elapsedMs !== undefined && elapsedMs >= resourceThreshold,
      ...(matchingStart?.initiatedByOperationId !== undefined
        ? { startedByOperationId: matchingStart.initiatedByOperationId }
        : {}),
      completeness: completenessFor(matchingStart?.sequence, hook !== undefined),
      ...(hook !== undefined
        ? {
            ...(hook.queuedOperationKind !== undefined ? { queuedOperationKind: hook.queuedOperationKind } : {}),
            activeActionCount: hook.activeActionCount,
            closeWaitingForActions: hook.closeWaitingForActions,
          }
        : {}),
    }));
  }

  // Transactions: no live view exists; a started transaction whose locked label states are all
  // unlocked in the live Hooks was finished by events we did not see, so it is skipped.
  for (const [key, started] of openTransactions) {
    if (isGone(started.modelId)) continue;
    if (modelFilter !== undefined && started.modelId !== modelFilter) continue;
    let confirmed = false;
    if (started.lockedStates.length > 0) {
      let anyLocked = false;
      let anyReadable = false;
      for (const locked of started.lockedStates) {
        const hook = inspect(locked.modelId)?.hooks.find((candidate) => candidate.index === locked.hookIndex);
        if (hook !== undefined && (hook.kind === "labelState" || hook.kind === "state")) {
          anyReadable = true;
          if ((hook as StateHookInspection).locked) anyLocked = true;
        }
      }
      if (anyReadable && !anyLocked) continue;
      confirmed = anyLocked;
    }
    const elapsedMs = elapsedFrom(started.timestamp);
    operations.push(freezePending<PendingTransactionOperation>({
      kind: "transaction",
      modelId: started.modelId,
      ...(nameOf(started.modelId) !== undefined ? { modelName: nameOf(started.modelId) } : {}),
      transactionKey: started.transactionKey,
      rootTransactionKey: started.rootTransactionKey,
      nested: started.nested,
      lockedStates: started.lockedStates,
      deferredUpdateCount: deferredByTransaction.get(key) ?? 0,
      startedAt: started.timestamp,
      startedSequence: started.sequence,
      ...(elapsedMs !== undefined ? { elapsedMs } : {}),
      thresholdMs: transactionThreshold,
      stalled: elapsedMs !== undefined && elapsedMs >= transactionThreshold,
      startedByOperationId: started.operationId,
      completeness: completenessFor(started.sequence, confirmed),
    }));
  }

  for (const event of externals.values()) {
    if (event.modelId !== undefined && isGone(event.modelId)) continue;
    if (modelFilter !== undefined && event.modelId !== modelFilter) continue;
    const elapsedMs = elapsedFrom(event.timestamp);
    operations.push(freezePending<PendingExternalOperation>({
      kind: "external",
      ...(event.modelId !== undefined ? { modelId: event.modelId } : {}),
      ...(nameOf(event.modelId) !== undefined ? { modelName: nameOf(event.modelId) } : {}),
      source: event.source,
      externalId: event.externalId,
      label: event.label,
      status: event.status as "started" | "progress",
      startedAt: event.timestamp,
      startedSequence: event.sequence,
      ...(elapsedMs !== undefined ? { elapsedMs } : {}),
      thresholdMs: externalThreshold,
      stalled: elapsedMs !== undefined && elapsedMs >= externalThreshold,
      startedByOperationId: event.operationId,
      // External operations have no live view, so whether one is still running is never confirmed.
      completeness: "lower-bound",
    }));
  }

  const filtered = options?.onlyStalled === true ? operations.filter((operation) => operation.stalled) : operations;
  filtered.sort((a, b) => (b.elapsedMs ?? -1) - (a.elapsedMs ?? -1));
  return Object.freeze({
    operations: Object.freeze(filtered),
    lateRejections: Object.freeze(
      modelFilter === undefined ? lateRejections : lateRejections.filter((entry) => entry.modelId === modelFilter),
    ),
  });
}
