import type {
  AnomaliesReport,
  AnomalyQueryOptions,
  AnomalySeverity,
  CausalityEdge,
  CausalityGraph,
  CausalityNode,
  ConnectionId,
  DiagnosticsDuplicateConnection,
  DiagnosticsModelMetric,
  DiagnosticsSignalMetric,
  DiagnosticsSummary,
  DiagnosticsSummaryOptions,
  DroppedEventRange,
  EvaluationRecord,
  ExecutionCause,
  ExportedInspectionSession,
  ExternalCauseDescriptor,
  FailureContextQueryOptions,
  FailureContextReport,
  InspectionCollector,
  InspectionCollectorConfig,
  InspectionCollectorConfigUpdate,
  InspectionCollectorOptions,
  InspectionRecordingStatus,
  InspectionRecordingInterval,
  InspectionEvent,
  InspectionSequenceRangeFilter,
  InspectionSerializeOptions,
  InspectionValueCaptureContext,
  ListenerDeliveryRecord,
  LockedStateDescriptor,
  LongTermQueryOptions,
  LongTermStatsReport,
  LongTermStatsStartOptions,
  LongTermStatsStatus,
  ModelHookSites,
  ModelId,
  ModelInspection,
  ModelSummary,
  OperationId,
  PendingOperationsQueryOptions,
  PendingOperationsReport,
  PerformanceProfile,
  PerformanceProfileOptions,
  RecordedModelSummary,
  RelationshipGraph,
  RuleAskedEvent,
  RuntimeInspector,
  SignalInvocationRecord,
  SlotDeliveryRecord,
  TransactionKey,
  TransactionRecord,
  TransactionStateChange,
  UnobservedCausalBoundary,
} from "../inspector.js";
import {
  acquireDisposedAccessTrackingInternal,
  acquireHookSiteTrackingInternal,
  collectExternalUpstreamOperationIds,
  inspectionNow,
  liveModelCountInternal,
  runtimeInspectorInternal,
} from "./runtime-inspection.js";
import { serializeInspectionValueWithIdsInternal } from "./inspection-serializer.js";
import { serializeModelInspectionSnapshot } from "./inspection-bridge.js";
import { analyzeAnomaliesInternal, type AnomalyAnalysisSource, type IncidentIdMemo } from "./inspection-anomalies.js";
import { analyzePendingOperationsInternal } from "./inspection-pending.js";
import {
  buildFailureContextInternal,
  collectFailuresInternal,
  selectFailuresInternal,
} from "./inspection-failure-context.js";
import { buildPerformanceProfileInternal } from "./inspection-profiler.js";
import { numericOption } from "./inspection-diff.js";
import {
  LONG_TERM_HISTOGRAM_BOUNDS_MS,
  LONG_TERM_MAX_SERIES_LIMIT,
  createLongTermStatsTracker,
} from "./inspection-long-term-stats.js";

const ANOMALY_REFERENCE_BUCKET_MS = 100;

interface AnalysisContext {
  readonly live: boolean;
  readonly paused: boolean;
  readonly defaultReference: () => number;
  /** Changes whenever the buffer changes; `undefined` disables caching. */
  readonly bufferKey: () => string | undefined;
  readonly memo: IncidentIdMemo;
  readonly cache: AnalysisCache;
}

/**
 * Results of one buffer state. Bucketed results keep only the reference bucket asked for
 * last; results without a bucket (failure context) live until the buffer state changes.
 */
interface AnalysisCache {
  valueHistory?: { key: string; result: import("../inspector.js").ValueHistoryResult };
  bufferKey: string | undefined;
  bucket: string | undefined;
  readonly bucketed: Map<string, unknown>;
  readonly unbucketed: Map<string, unknown>;
}

function createAnalysisCache(): AnalysisCache {
  return { bufferKey: undefined, bucket: undefined, bucketed: new Map(), unbucketed: new Map() };
}

function clearAnalysisCache(cache: AnalysisCache): void {
  delete cache.valueHistory;
  cache.bufferKey = undefined;
  cache.bucket = undefined;
  cache.bucketed.clear();
  cache.unbucketed.clear();
}

const analysisCacheByCollector = new WeakMap<InspectionCollector, AnalysisCache>();

/** Number of cached analysis results the collector currently holds. */
export function inspectAnalysisCacheSizeForTests(collector: InspectionCollector): number {
  const cache = analysisCacheByCollector.get(collector);
  if (cache === undefined) throw new Error("Not a collector created by createInspectionCollector");
  return cache.bucketed.size + cache.unbucketed.size;
}

function analysisSource(collector: InspectionCollector, live: boolean, referenceTimestamp: number): AnomalyAnalysisSource {
  return {
    events: collector.getEvents(),
    drops: collector.getDrops(),
    models: collector.getModels({ includeDisposed: true }),
    getModel: (id) => collector.getModel(id),
    live,
    valuesTransformed: areValuesTransformedInternal(collector),
    referenceTimestamp,
    relations: collector.getRelationshipGraph().relations,
    traceForward: (operationId) => collector.traceForward(operationId),
  };
}

// Drops results of another buffer state, and bucketed results of another bucket, in O(1).
function entriesFor(cache: AnalysisCache, bufferKey: string, bucket: string | undefined): Map<string, unknown> {
  if (cache.bufferKey !== bufferKey) {
    delete cache.valueHistory;
    cache.bucketed.clear();
    cache.unbucketed.clear();
    cache.bufferKey = bufferKey;
    cache.bucket = undefined;
  }
  if (bucket === undefined) return cache.unbucketed;
  if (cache.bucket !== bucket) {
    cache.bucketed.clear();
    cache.bucket = bucket;
  }
  return cache.bucketed;
}

function cached<T>(context: AnalysisContext, bucket: string | undefined, key: string, compute: () => T): T {
  const bufferKey = context.bufferKey();
  if (bufferKey === undefined) return compute();
  const entries = entriesFor(context.cache, bufferKey, bucket);
  if (entries.has(key)) return entries.get(key) as T;
  const value = compute();
  // A nested query may have moved the cache to another bucket meanwhile; store under the
  // state this result belongs to, which keeps the nested entries of the same state.
  entriesFor(context.cache, bufferKey, bucket).set(key, value);
  return value;
}

// JSON.stringify writes NaN and Infinity as null; keep them apart in cache keys.
function optionsKey(options: object | undefined): string {
  return JSON.stringify(options ?? {}, (_key, value: unknown) =>
    typeof value === "number" && !Number.isFinite(value) ? `\u0001${String(value)}` : value);
}

function referenceOf(requested: number | undefined, context: AnalysisContext): number {
  return typeof requested === "number" && Number.isFinite(requested) ? requested : context.defaultReference();
}

function referenceKey(reference: number): string {
  return String(Math.floor(reference / ANOMALY_REFERENCE_BUCKET_MS));
}

function buildAnomaliesReport(
  collector: InspectionCollector,
  options: AnomalyQueryOptions | undefined,
  context: AnalysisContext,
): AnomaliesReport {
  const referenceTimestamp = referenceOf(options?.referenceTimestamp, context);
  const bucket = referenceKey(referenceTimestamp);
  const key = `anomalies\u0000${optionsKey(options)}`;
  return cached(context, bucket, key, () => {
    const source = analysisSource(collector, context.live, referenceTimestamp);
    const all = analyzeAnomaliesInternal(source, options, context.memo);
    const limit = Math.max(1, Math.min(1000, Math.trunc(numericOption(options?.limit, 100))));
    const countsBySeverity: Record<AnomalySeverity, number> = { info: 0, warning: 0, critical: 0 };
    for (const incident of all) countsBySeverity[incident.severity] += 1;
    let droppedEventCount = 0;
    for (const drop of source.drops) droppedEventCount += drop.count;
    return Object.freeze({
      generatedAt: inspectionNow(),
      referenceTimestamp,
      live: context.live,
      paused: context.paused,
      windowed: true as const,
      truncated: source.drops.length > 0,
      droppedEventCount,
      totalIncidents: all.length,
      countsBySeverity: Object.freeze(countsBySeverity),
      incidents: Object.freeze(all.slice(0, limit)),
    });
  });
}

function buildFailureContextReport(
  collector: InspectionCollector,
  options: FailureContextQueryOptions | undefined,
  context: AnalysisContext,
): FailureContextReport {
  const key = `failure\u0000${optionsKey(options)}`;
  // A live report carries live Hook state, which can change without a new event (for example while paused),
  // so it is reused only within one reference bucket. An offline report reads exported state and is kept.
  const bucket = context.live ? referenceKey(context.defaultReference()) : undefined;
  return cached(context, bucket, key, () => {
    const events = collector.getEvents();
    const models = collector.getModels({ includeDisposed: true });
    const { matching, selected } = selectFailuresInternal(collectFailuresInternal(events, models), options);
    const source = {
      events,
      drops: collector.getDrops(),
      models,
      inspectModel: (id: ModelId) => {
        const detail = collector.getModel(id);
        return detail === undefined ? undefined : captureModelInspectionInternal(collector, detail);
      },
      evaluationHistory: (modelId: ModelId, toSequence: number) => collector.getEvaluationHistory({ modelId, toSequence }),
      traceBackward: (operationId: OperationId) => collector.traceBackward(operationId),
      describe: describeEventLabel,
      anomalies: () => buildAnomaliesReport(collector, { limit: 1000 }, context).incidents,
    };
    return Object.freeze({
      generatedAt: inspectionNow(),
      live: context.live,
      totalFailures: matching.length,
      contexts: Object.freeze(selected.map((failure) => buildFailureContextInternal(source, failure))),
    });
  });
}

function buildPerformanceReport(
  collector: InspectionCollector,
  options: PerformanceProfileOptions | undefined,
  context: AnalysisContext,
): PerformanceProfile {
  const referenceTimestamp = context.defaultReference();
  const bucket = referenceKey(referenceTimestamp);
  const key = `profile\u0000${optionsKey(options)}`;
  return cached(context, bucket, key, () => {
    const drops = collector.getDrops();
    let droppedEventCount = 0;
    for (const drop of drops) droppedEventCount += drop.count;
    const profile = buildPerformanceProfileInternal(
      {
        events: collector.getEvents(),
        models: collector.getModels({ includeDisposed: true }),
        getModel: (id) => collector.getModel(id),
      },
      options,
    );
    return Object.freeze({
      generatedAt: inspectionNow(),
      live: context.live,
      windowed: true as const,
      truncated: drops.length > 0,
      droppedEventCount,
      ...profile,
    });
  });
}

function buildPendingReport(
  collector: InspectionCollector,
  options: PendingOperationsQueryOptions | undefined,
  context: AnalysisContext,
): PendingOperationsReport {
  const referenceTimestamp = referenceOf(options?.referenceTimestamp, context);
  const bucket = referenceKey(referenceTimestamp);
  const key = `pending\u0000${optionsKey(options)}`;
  return cached(context, bucket, key, () => {
    const source = analysisSource(collector, context.live, referenceTimestamp);
    const result = analyzePendingOperationsInternal(source, options);
    return Object.freeze({
      generatedAt: inspectionNow(),
      referenceTimestamp,
      live: context.live,
      truncated: source.drops.length > 0,
      operations: result.operations,
      lateRejections: result.lateRejections,
    });
  });
}

const INSPECTION_SESSION_SCHEMA_VERSION_INTERNAL = 2;

const DEFAULT_MAX_EVENTS = 2000;
const DEFAULT_MAX_DISPOSED_MODELS = 200;
const DEFAULT_CAPTURE_MAX_DEPTH = 6;
const MAX_ALLOWED_EVENTS = 100_000;
const MAX_ALLOWED_DEPTH = 32;
const MAX_DROP_RANGES = 2048;

interface MutableCausalityNode {
  readonly operationId: OperationId;
  parentOperationId?: OperationId;
  primaryType: InspectionEvent["type"];
  modelId?: ModelId;
  label: string;
  timestamp: number;
  readonly events: InspectionEvent[];
  readonly causes: ExecutionCause[];
  readonly incomingEdges: Map<string, CausalityEdge>;
  readonly outgoingOperationIds: Set<OperationId>;
}

interface MutableDelivery {
  /** The fields that differ between a Slot and a Listener. */
  readonly target:
    | Pick<SlotDeliveryRecord, "kind" | "slot" | "delivery" | "connectionId">
    | Pick<ListenerDeliveryRecord, "kind" | "callbackName" | "connectionId">;
  readonly operationId: OperationId;
  readonly modelId: ModelId;
  readonly args: readonly unknown[];
  status: "completed" | "thrown" | "in-progress";
  durationMs?: number;
  error?: unknown;
  readonly nestedSignals: MutableSignalInvocation[];
}

interface MutableSignalInvocation {
  readonly operationId: OperationId;
  readonly parentOperationId?: OperationId;
  readonly modelId: ModelId;
  readonly signal: string;
  readonly timestamp: number;
  readonly args: readonly unknown[];
  status: "completed" | "thrown" | "in-progress";
  durationMs?: number;
  error?: unknown;
  readonly deliveries: MutableDelivery[];
  readonly nestedSignals: MutableSignalInvocation[];
}

interface MutableEvaluationRecord {
  readonly operationId: OperationId;
  commitOperationId?: OperationId;
  readonly modelId: ModelId;
  readonly modelName: string;
  readonly attempt: number;
  readonly timestamp: number;
  readonly causes: readonly ExecutionCause[];
  outcome: "commit" | "discard" | "retry" | "error" | "in-progress";
  outputChanged?: boolean;
  durationMs?: number;
  readonly input: unknown;
  previousOutput?: unknown;
  output?: unknown;
  error?: unknown;
}

interface MutableTransactionRecord {
  readonly operationId: OperationId;
  readonly transactionKey: TransactionKey;
  readonly rootTransactionKey: TransactionKey;
  readonly ownerModelId: ModelId;
  readonly nested: boolean;
  readonly timestamp: number;
  status: "started" | "committed" | "rolledback";
  readonly lockedStates: readonly LockedStateDescriptor[];
  readonly stagedChanges: TransactionStateChange[];
  committedChanges: readonly TransactionStateChange[];
  participantModelIds: readonly ModelId[];
  rollbackReason?: "explicit" | "exception" | "owner-disposed";
  durationMs?: number;
  error?: unknown;
}

// A joined scope gets no end event of its own unless it rolls back by itself; it ends with its root
// (committed with it, or rolled back with it). A scope already rolled back keeps that record.
function settleJoinedTransactionRecords(
  byKey: ReadonlyMap<TransactionKey, MutableTransactionRecord>,
  rootTransactionKey: TransactionKey,
  status: "committed" | "rolledback",
  reason?: "explicit" | "exception" | "owner-disposed",
): void {
  for (const record of byKey.values()) {
    if (!record.nested || record.status !== "started" || record.rootTransactionKey !== rootTransactionKey) continue;
    record.status = status;
    if (reason !== undefined) record.rollbackReason = reason;
  }
}

const OMITTED_INSPECTION_VALUE = Object.freeze({ __behavonInspect__: "Omitted" });

type ValueCaptureFn = (value: unknown, path: string, idSink?: Record<string, number>) => unknown;

// A user `mask` or `captureValues` function that throws leaves its value unreadable; the event is kept
// and the value it was meant to hide is not recorded.
const UNREADABLE_INSPECTION_VALUE = Object.freeze({ __behavonInspect__: "Unreadable" });

type CaptureFunction = Extract<InspectionCollectorOptions["captureValues"], (...args: never[]) => unknown>;

function guardCaptureFunction(option: CaptureFunction): CaptureFunction {
  return (value, context) => {
    try {
      return option(value, context);
    } catch {
      return UNREADABLE_INSPECTION_VALUE;
    }
  };
}

function guardMask(options: InspectionSerializeOptions): InspectionSerializeOptions;
function guardMask(options: InspectionSerializeOptions | undefined): InspectionSerializeOptions | undefined;
function guardMask(options: InspectionSerializeOptions | undefined): InspectionSerializeOptions | undefined {
  const mask = options?.mask;
  if (mask === undefined) return options;
  return {
    ...options,
    mask: (key, value) => {
      try {
        return mask(key, value);
      } catch {
        return UNREADABLE_INSPECTION_VALUE;
      }
    },
  };
}

function createValueCapturer(
  rawOption: InspectionCollectorOptions["captureValues"],
  getMaxDepth: () => number,
): ValueCaptureFn {
  const option = typeof rawOption === "function" ? guardCaptureFunction(rawOption) : rawOption;
  if (option === false) return () => OMITTED_INSPECTION_VALUE;
  if (typeof option === "function") {
    return (value, path, idSink) => {
      const currentMaxDepth = getMaxDepth();
      const context: InspectionValueCaptureContext = Object.freeze({
        maxDepth: currentMaxDepth,
        serialize: (v: unknown, overrides?: InspectionSerializeOptions) =>
          serializeInspectionValueWithIdsInternal(
            v,
            overrides === undefined ? { maxDepth: currentMaxDepth } : { maxDepth: currentMaxDepth, ...overrides },
            idSink,
            path,
          ),
      });
      return option(value, context);
    };
  }
  const serializeOptions: InspectionSerializeOptions | undefined =
    typeof option === "object" && option !== null ? guardMask(option) : undefined;
  return (value, path, idSink) => serializeInspectionValueWithIdsInternal(value, serializeOptions, idSink, path);
}

interface CollectorRetention {
  readonly events: number;
  readonly evictedOperations: number;
  readonly edgeSources: number;
  readonly createdTimestamps: number;
  readonly discoveredBeforeAttach: number;
  readonly disposedModels: number;
  readonly recordedHookSites: number;
}

const retentionByCollector = new WeakMap<InspectionCollector, () => CollectorRetention>();

/** Sizes of the collector's bookkeeping beyond its event buffer. */
export function inspectCollectorRetentionForTests(collector: InspectionCollector): CollectorRetention {
  const read = retentionByCollector.get(collector);
  if (read === undefined) throw new Error("Not a collector created by createInspectionCollector");
  return read();
}

const captureOptionByCollector = new WeakMap<InspectionCollector, InspectionCollectorOptions["captureValues"]>();
interface CollectorCounts {
  readonly activeModelCount: number;
  readonly disposedModelCount: number;
  readonly bufferedEventCount: number;
  readonly droppedEventCount: number;
}

// Only the built-in runtime guarantees unique, non-reused live Model IDs.
const currentCounts = new WeakMap<InspectionCollector, () => CollectorCounts>();

export function readCollectorCountsInternal(collector: InspectionCollector): CollectorCounts {
  const current = currentCounts.get(collector);
  if (current) return current();
  let activeModelCount = 0, disposedModelCount = 0, droppedEventCount = 0;
  for (const model of collector.getModels({ includeDisposed: true })) {
    if (model.status === "disposed") disposedModelCount++;
    else activeModelCount++;
  }
  for (const drop of collector.getDrops()) droppedEventCount += drop.count;
  return { activeModelCount, disposedModelCount, bufferedEventCount: collector.getEvents().length, droppedEventCount };
}

/** Offline collectors with the `valuesTransformed` of their session. */
const offlineCollectors = new WeakMap<InspectionCollector, boolean | undefined>();
type EventVisitor = (event: InspectionEvent) => void;
const retainedEvents = new WeakMap<InspectionCollector, {
  scan: (visit: EventVisitor) => void;
  context: () => AnalysisContext;
}>();

export function cachedValueHistory(
  collector: InspectionCollector,
  key: string,
  compute: () => import("../inspector.js").ValueHistoryResult,
): import("../inspector.js").ValueHistoryResult {
  const context = retainedEvents.get(collector)?.context();
  const bufferKey = context?.bufferKey();
  if (!context || bufferKey === undefined) return compute();
  const { cache } = context;
  entriesFor(cache, bufferKey, undefined);
  const queryKey = `${collector.recording?.revision}:${key}`;
  if (cache.valueHistory?.key === queryKey) return cache.valueHistory.result;
  const result = compute();
  cache.valueHistory = { key: queryKey, result };
  return result;
}

/** Read the retained range without materializing a second event array. */
export function visitRetainedEvents(collector: InspectionCollector, visit: EventVisitor): void {
  const scan = retainedEvents.get(collector);
  if (scan) scan.scan(visit);
  else collector.getEvents().forEach(visit);
}

export function isOfflineCollectorInternal(collector: InspectionCollector): boolean {
  return offlineCollectors.has(collector);
}

export function getCollectorCaptureOptionInternal(
  collector: InspectionCollector,
): InspectionCollectorOptions["captureValues"] {
  return captureOptionByCollector.get(collector);
}

export function getGuardedCaptureOptionInternal(
  collector: InspectionCollector,
): InspectionCollectorOptions["captureValues"] {
  const option = captureOptionByCollector.get(collector);
  if (typeof option === "function") return guardCaptureFunction(option);
  if (typeof option === "object" && option !== null) return guardMask(option);
  return option;
}

/** Whether recorded values differ from the originals; `undefined` when an older session does not say. */
export function areValuesTransformedInternal(collector: InspectionCollector): boolean | undefined {
  if (offlineCollectors.has(collector)) return offlineCollectors.get(collector);
  const option = captureOptionByCollector.get(collector);
  return typeof option === "function" || Boolean(typeof option === "object" && option?.mask);
}

function mergeSerializeOptions(
  base: InspectionSerializeOptions,
  override: InspectionSerializeOptions | undefined,
): InspectionSerializeOptions {
  if (override === undefined) return base;
  return {
    ...base,
    ...(override.maxDepth !== undefined ? { maxDepth: override.maxDepth } : {}),
    ...(override.maxEntries !== undefined ? { maxEntries: override.maxEntries } : {}),
    ...(override.maxStringLength !== undefined ? { maxStringLength: override.maxStringLength } : {}),
    ...(override.mask !== undefined ? { mask: override.mask } : {}),
  };
}

/** Model detail as it leaves the app: the collector's `captureValues` first, then serialization. */
export function captureModelInspectionInternal(
  collector: InspectionCollector,
  inspection: ModelInspection,
  options?: InspectionSerializeOptions,
): ModelInspection {
  if (offlineCollectors.has(collector)) return inspection;
  const option = captureOptionByCollector.get(collector);
  if (option === false) return serializeModelInspectionSnapshot(inspection, undefined, () => OMITTED_INSPECTION_VALUE);
  if (typeof option === "function") {
    const configuredMaxDepth = collector.getConfig().maxDepth;
    const mergedOptions: InspectionSerializeOptions = {
      maxDepth: configuredMaxDepth,
      ...(options?.maxDepth !== undefined ? { maxDepth: options.maxDepth } : {}),
      ...(options?.maxEntries !== undefined ? { maxEntries: options.maxEntries } : {}),
      ...(options?.maxStringLength !== undefined ? { maxStringLength: options.maxStringLength } : {}),
      ...(options?.mask !== undefined ? { mask: options.mask } : {}),
    };
    return serializeModelInspectionSnapshot(inspection, guardMask(mergedOptions), guardCaptureFunction(option));
  }
  if (typeof option === "object" && option !== null) {
    return serializeModelInspectionSnapshot(inspection, guardMask(mergeSerializeOptions(option, options)));
  }
  return serializeModelInspectionSnapshot(inspection, options);
}

function sanitizeCause(
  cause: ExecutionCause,
  causeIndex: number,
  capture: (value: unknown, path: string) => unknown,
): ExecutionCause {
  const basePath = `causes[${causeIndex}]`;
  switch (cause.kind) {
    case "reducer-dispatch":
      return Object.freeze({
        ...cause,
        ...(cause.hasAction ? { action: capture(cause.action, `${basePath}.action`) } : {}),
      });
    case "model-output":
      return Object.freeze({
        ...cause,
        previousOutput: capture(cause.previousOutput, `${basePath}.previousOutput`),
        nextOutput: capture(cause.nextOutput, `${basePath}.nextOutput`),
      });
    default:
      return cause;
  }
}

function withObjectIds<E extends InspectionEvent>(
  event: E,
  objectIds: Record<string, number>,
): E {
  return Object.keys(objectIds).length > 0
    ? Object.freeze({ ...event, objectIds: Object.freeze(objectIds) })
    : Object.freeze(event);
}

function sanitizeEvent(event: InspectionEvent, captureFn: ValueCaptureFn): InspectionEvent {
  const objectIds: Record<string, number> = {};
  const capture = (value: unknown, path: string): unknown => captureFn(value, path, objectIds);
  const causes = Object.freeze(event.causes.map((cause, index) => sanitizeCause(cause, index, capture)));
  switch (event.type) {
    case "model-created":
      return withObjectIds({ ...event, causes, initialInput: capture(event.initialInput, "initialInput") }, objectIds);
    case "model-disposed":
      return withObjectIds({
        ...event,
        causes,
        ...("error" in event ? { error: capture(event.error, "error") } : {}),
      }, objectIds);
    case "signal-invoked":
      return withObjectIds({
        ...event,
        causes,
        args: Object.freeze(event.args.map((arg, index) => capture(arg, `args[${index}]`))),
      }, objectIds);
    case "signal-thrown":
      return withObjectIds({ ...event, causes, error: capture(event.error, "error") }, objectIds);
    case "slot-delivered":
      return withObjectIds({
        ...event,
        causes,
        args: Object.freeze(event.args.map((arg, index) => capture(arg, `args[${index}]`))),
      }, objectIds);
    case "listener-delivered":
      return withObjectIds({
        ...event,
        causes,
        args: Object.freeze(event.args.map((arg, index) => capture(arg, `args[${index}]`))),
      }, objectIds);
    case "listener-thrown":
      return withObjectIds({ ...event, causes, error: capture(event.error, "error") }, objectIds);
    case "rule-asked":
      return withObjectIds({
        ...event,
        causes,
        arg: capture(event.arg, "arg"),
        ...(event.matched ? { value: capture(event.value, "value") } : {}),
      } as RuleAskedEvent, objectIds);
    case "rule-decided":
      return withObjectIds({
        ...event,
        causes,
        arg: capture(event.arg, "arg"),
        result: capture(event.result, "result"),
      }, objectIds);
    case "slot-thrown":
      return withObjectIds({ ...event, causes, error: capture(event.error, "error") }, objectIds);
    case "state-enqueued":
      return withObjectIds({ ...event, causes, payload: capture(event.payload, "payload") }, objectIds);
    case "input-enqueued":
      return withObjectIds({ ...event, causes, payload: capture(event.payload, "payload") }, objectIds);
    case "evaluation-started":
      return withObjectIds({ ...event, causes, input: capture(event.input, "input") }, objectIds);
    case "evaluation-completed":
      return withObjectIds({
        ...event,
        causes,
        ...("output" in event ? { output: capture(event.output, "output") } : {}),
        ...("error" in event ? { error: capture(event.error, "error") } : {}),
      }, objectIds);
    case "model-committed":
      return withObjectIds({
        ...event,
        causes,
        input: capture(event.input, "input"),
        previousOutput: capture(event.previousOutput, "previousOutput"),
        output: capture(event.output, "output"),
      }, objectIds);
    case "effect-executed":
      return withObjectIds({
        ...event,
        causes,
        ...("error" in event ? { error: capture(event.error, "error") } : {}),
      }, objectIds);
    case "snapshot-published":
      return withObjectIds({
        ...event,
        causes,
        previousValue: capture(event.previousValue, "previousValue"),
        value: capture(event.value, "value"),
      }, objectIds);
    case "transaction-staged":
      return withObjectIds({
        ...event,
        causes,
        previousValue: capture(event.previousValue, "previousValue"),
        nextValue: capture(event.nextValue, "nextValue"),
      }, objectIds);
    case "transaction-committed":
      return withObjectIds({
        ...event,
        causes,
        changes: Object.freeze(
          event.changes.map((change, index) =>
            Object.freeze({
              ...change,
              previousValue: capture(change.previousValue, `changes[${index}].previousValue`),
              nextValue: capture(change.nextValue, `changes[${index}].nextValue`),
            })),
        ),
      }, objectIds);
    case "transaction-rolledback":
      return withObjectIds({
        ...event,
        causes,
        ...("error" in event ? { error: capture(event.error, "error") } : {}),
      }, objectIds);
    case "future-transition":
      return withObjectIds({
        ...event,
        causes,
        input: capture(event.input, "input"),
        ...("value" in event ? { value: capture(event.value, "value") } : {}),
        ...("error" in event ? { error: capture(event.error, "error") } : {}),
      }, objectIds);
    case "resource-transition":
      return withObjectIds({
        ...event,
        causes,
        ...("reason" in event ? { reason: capture(event.reason, "reason") } : {}),
        ...("error" in event ? { error: capture(event.error, "error") } : {}),
      }, objectIds);
    case "external-operation":
      return withObjectIds({
        ...event,
        causes,
        ...("data" in event ? { data: capture(event.data, "data") } : {}),
        ...("error" in event ? { error: capture(event.error, "error") } : {}),
      }, objectIds);
    // These carry no user values.
    case "signal-returned":
    case "slot-returned":
    case "listener-returned":
    case "rule-facts-loaded":
    case "rule-bindings-changed":
    case "model-scheduled":
    case "flush-started":
    case "flush-completed":
    case "connection-changed":
    case "transaction-started":
    case "machine-event":
    case "disposed-access":
      return withObjectIds({ ...event, causes }, objectIds);
    default: {
      // A type this build does not know can hold a value in any field.
      const { type, sequence, timestamp, runtimeId, modelId, operationId, parentOperationId } =
        event satisfies never as InspectionEvent;
      return withObjectIds({
        type, sequence, timestamp, runtimeId,
        ...(modelId !== undefined ? { modelId } : {}),
        operationId,
        ...(parentOperationId !== undefined ? { parentOperationId } : {}),
        causes,
      } as InspectionEvent, objectIds);
    }
  }
}

function describeEventLabel(event: InspectionEvent): string {
  switch (event.type) {
    case "model-created":
      return `${event.modelName}#${event.modelId} created`;
    case "model-disposed":
      return `${event.modelName}#${event.modelId} disposed (${event.reason})`;
    case "signal-invoked":
    case "signal-returned":
    case "signal-thrown":
      return `Model#${event.modelId}.${event.signal} (Signal)`;
    case "slot-delivered":
    case "slot-returned":
    case "slot-thrown":
      return `Model#${event.modelId}.${event.slot} (Slot)`;
    case "listener-delivered":
    case "listener-returned":
    case "listener-thrown":
      return `Model#${event.modelId} ${event.callbackName} (Listener)`;
    case "rule-facts-loaded":
      return `Model#${event.modelId} rule Facts from Model#${event.sourceModelId}.${event.signal}`;
    case "rule-asked":
      return `Model#${event.modelId} useRules[${event.hookIndex}] ask ${event.rule}`;
    case "rule-decided":
      return `Model#${event.modelId} useRules[${event.hookIndex}] decide ${event.decision}`;
    case "rule-bindings-changed":
      return `Model#${event.modelId} useRules[${event.hookIndex}] bindings changed`;
    case "state-enqueued":
      return `Model#${event.modelId} ${event.hookKind}[${event.hookIndex}] enqueue`;
    case "input-enqueued":
      return `Model#${event.modelId} input enqueue`;
    case "model-scheduled":
      return `Model#${event.modelId} scheduled`;
    case "flush-started":
    case "flush-completed":
      return "Scheduler flush";
    case "evaluation-started":
    case "evaluation-completed":
      return `${event.modelName}#${event.modelId} evaluation (attempt ${event.attempt})`;
    case "model-committed":
      return `${event.modelName}#${event.modelId} commit`;
    case "effect-executed":
      return `Model#${event.modelId} useEffect[${event.hookIndex}] ${event.phase}`;
    case "connection-changed":
      return `Connection#${event.connectionId} ${event.change}`;
    case "snapshot-published":
      return `Snapshot ${event.path} publish`;
    case "transaction-started":
    case "transaction-staged":
    case "transaction-committed":
    case "transaction-rolledback":
      return `Transaction#${event.transactionKey} (Model#${event.modelId})`;
    case "future-transition":
      return `Model#${event.modelId} useFuture[${event.hookIndex}] ${event.transition}`;
    case "resource-transition":
      return `Model#${event.modelId} useResource[${event.hookIndex}] ${event.transition}`;
    case "machine-event":
      return `Model#${event.modelId} useMachine[${event.hookIndex}] ${event.eventKind}`;
    case "disposed-access":
      return `${event.modelName}#${event.modelId} ${event.api}[${event.hookIndex}] called after dispose (×${event.accessCount})`;
    case "external-operation":
      return event.label.startsWith(`[${event.source}]`)
        ? event.label
        : `[${event.source}] ${event.label}`;
    default:
      return (event satisfies never as InspectionEvent).type;
  }
}

function freezeSignalTree(record: MutableSignalInvocation): SignalInvocationRecord {
  return Object.freeze({
    operationId: record.operationId,
    ...(record.parentOperationId !== undefined ? { parentOperationId: record.parentOperationId } : {}),
    modelId: record.modelId,
    signal: record.signal,
    timestamp: record.timestamp,
    args: record.args,
    status: record.status,
    ...(record.durationMs !== undefined ? { durationMs: record.durationMs } : {}),
    ...("error" in record && record.error !== undefined ? { error: record.error } : {}),
    deliveries: Object.freeze(record.deliveries.map((delivery): SlotDeliveryRecord | ListenerDeliveryRecord => Object.freeze({
      ...delivery.target,
      operationId: delivery.operationId,
      modelId: delivery.modelId,
      args: delivery.args,
      status: delivery.status,
      ...(delivery.durationMs !== undefined ? { durationMs: delivery.durationMs } : {}),
      ...("error" in delivery && delivery.error !== undefined ? { error: delivery.error } : {}),
      nestedSignals: Object.freeze(delivery.nestedSignals.map(freezeSignalTree)),
    }))),
    nestedSignals: Object.freeze(record.nestedSignals.map(freezeSignalTree)),
  });
}

/** Bridge-only event policy. Does not change live inspection or the application's masking policy. */
export interface BridgeRecordingPolicy {
  includeValues: boolean;
  source: InspectionRecordingStatus["source"];
}

export function createInspectionCollectorInternal(
  options?: InspectionCollectorOptions,
  policy?: BridgeRecordingPolicy,
): InspectionCollector {
  const inspector: RuntimeInspector = options?.inspector ?? runtimeInspectorInternal;
  const build = Object.freeze({
    ...__BEHAVON_BUILD_INFO__,
    ...(options?.appVersion !== undefined ? { appVersion: options.appVersion } : {}),
    ...(options?.appCommit !== undefined ? { appCommit: options.appCommit } : {}),
  });
  let maxEvents = options?.maxEvents ?? DEFAULT_MAX_EVENTS;
  const maxDisposedModels = options?.maxDisposedModels ?? DEFAULT_MAX_DISPOSED_MODELS;
  if (!Number.isInteger(maxEvents) || maxEvents < 1 || maxEvents > MAX_ALLOWED_EVENTS) {
    throw new RangeError(`Behavon createInspectionCollector maxEvents must be an integer between 1 and ${MAX_ALLOWED_EVENTS}`);
  }
  if (!Number.isInteger(maxDisposedModels) || maxDisposedModels < 0) {
    throw new RangeError("Behavon createInspectionCollector maxDisposedModels must be a non-negative integer");
  }
  const eventFilter = options?.filter;
  let captureOption: InspectionCollectorOptions["captureValues"] = options?.captureValues;
  if (
    typeof captureOption === "object" &&
    captureOption !== null &&
    captureOption.maxDepth !== undefined &&
    (!Number.isInteger(captureOption.maxDepth) || captureOption.maxDepth < 1 || captureOption.maxDepth > MAX_ALLOWED_DEPTH)
  ) {
    throw new RangeError(`Behavon createInspectionCollector maxDepth must be an integer between 1 and ${MAX_ALLOWED_DEPTH}`);
  }
  let configuredMaxDepth =
    typeof captureOption === "object" && captureOption !== null && typeof captureOption.maxDepth === "number"
      ? captureOption.maxDepth
      : DEFAULT_CAPTURE_MAX_DEPTH;
  let capture = createValueCapturer(captureOption, () => configuredMaxDepth);

  let connected = false;
  let paused = false;
  let revision = 0;
  let interval = 0;
  // Kept in buffer order, one row per nonempty subscription. No entry is created for an empty restart.
  type Interval = [number, number, number, number, number | null];
  const intervals: Array<Interval | undefined> = [];
  let intervalHead = 0;
  const snapshotIntervals = (): readonly InspectionRecordingInterval[] => {
    const out: InspectionRecordingInterval[] = [];
    for (let i = intervalHead; i < intervals.length; i += 1) {
      const row = intervals[i];
      if (row !== undefined) out.push(Object.freeze([...row] as Interval));
    }
    return Object.freeze(out);
  };
  let startedAt: number | undefined;
  let stoppedAt: number | undefined;
  let clearedAt: number | undefined;
  let changedAt = inspectionNow();
  let source: InspectionRecordingStatus["source"] = "app";
  const changed = (): number => {
    revision++;
    source = policy?.source ?? "app";
    changedAt = inspectionNow();
    return changedAt;
  };
  const recordingStatus = (): InspectionRecordingStatus => Object.freeze({
    revision, interval, changedAt, source,
    state: connected ? (paused ? "paused" : "recording") : (interval ? "stopped" : "off"),
    includeValues: captureOption !== false && policy?.includeValues !== false &&
      !(longTermTracker.active && longTermTracker.lightweightCapture),
    ...(startedAt !== undefined ? { startedAt } : {}),
    ...(stoppedAt !== undefined ? { stoppedAt } : {}),
    ...(clearedAt !== undefined ? { clearedAt } : {}),
  });
  let unsubscribe: (() => void) | undefined;
  if (options?.trackDisposedAccess !== undefined && typeof options.trackDisposedAccess !== "boolean") {
    throw new TypeError("Behavon createInspectionCollector trackDisposedAccess must be a boolean");
  }
  let trackDisposedAccess = options?.trackDisposedAccess ?? false;
  let releaseDisposedAccess: (() => void) | undefined;
  let releaseHookSiteTracking: (() => void) | undefined;
  // The runtime flag is shared by every collector: hold one request while connected and asked to track.
  const syncDisposedAccessTracking = (): void => {
    const wanted = connected && trackDisposedAccess;
    if (wanted && releaseDisposedAccess === undefined) {
      releaseDisposedAccess = acquireDisposedAccessTrackingInternal();
    } else if (!wanted && releaseDisposedAccess !== undefined) {
      const release = releaseDisposedAccess;
      releaseDisposedAccess = undefined;
      release();
    }
  };
  const syncHookSiteTracking = (): void => {
    if (connected && releaseHookSiteTracking === undefined) {
      releaseHookSiteTracking = acquireHookSiteTrackingInternal();
    } else if (!connected && releaseHookSiteTracking !== undefined) {
      const release = releaseHookSiteTracking;
      releaseHookSiteTracking = undefined;
      release();
    }
  };

  const recordedHookSites = new Map<ModelId, ModelHookSites>();
  const cacheLiveHookSites = (modelId: ModelId): ModelHookSites | undefined => {
    const live = inspector.getHookSites?.(modelId);
    if (live !== undefined && (live.stacks.length > 0 || (live.names !== undefined && live.names.length > 0))) {
      recordedHookSites.set(modelId, live);
    }
    return live;
  };

  const events: InspectionEvent[] = [];
  let bufferGeneration = 0;
  const analysisMemo: IncidentIdMemo = new Map();
  const analysisCache = createAnalysisCache();
  let eventHead = 0;
  const eventCount = (): number => events.length - eventHead;
  const drops: DroppedEventRange[] = [];
  const discoveredBeforeAttachIds = new Set<ModelId>();
  const knownCreatedTimestamps = new Map<ModelId, number>();
  const disposedModels = new Map<ModelId, RecordedModelSummary>();
  const longTermTracker = createLongTermStatsTracker({
    runtimeId: inspector.runtimeId,
    getModels: () => inspector.getModels(),
    getModel: (id) => inspector.getModel(id),
    getRelations: () => inspector.getRelations(),
    getFullCaptureActive: () => captureOption !== false && policy?.includeValues !== false,
  });
  const nodesByOperation = new Map<OperationId, MutableCausalityNode>();
  const pendingOutgoingByFromOperation = new Map<OperationId, Set<OperationId>>();
  // An evicted operation is remembered only while a retained node still has an edge from it: that edge is
  // the only place a trace reports it, as an "evicted" boundary.
  const evictedOperations = new Set<OperationId>();
  const incomingEdgeCounts = new Map<OperationId, number>();

  const retainEdgeSource = (fromOperationId: OperationId): void => {
    incomingEdgeCounts.set(fromOperationId, (incomingEdgeCounts.get(fromOperationId) ?? 0) + 1);
  };

  const releaseEdgeSource = (fromOperationId: OperationId): void => {
    const remaining = (incomingEdgeCounts.get(fromOperationId) ?? 0) - 1;
    if (remaining > 0) {
      incomingEdgeCounts.set(fromOperationId, remaining);
      return;
    }
    incomingEdgeCounts.delete(fromOperationId);
    evictedOperations.delete(fromOperationId);
  };

  let droppedEventCount = 0;
  const compactHistoricalDropsIfNeeded = (): void => {
    if (drops.length <= MAX_DROP_RANGES) return;
    const firstRetainedSeq = events[eventHead]?.sequence ?? Number.POSITIVE_INFINITY;
    // Compact only ranges strictly older than the retained buffer while keeping the last pre-buffer range
    // intact so anomaly completeness / resumeTimestamp around the buffer boundary never changes.
    let preBufferEnd = 0;
    while (preBufferEnd < drops.length && drops[preBufferEnd]!.toSequence < firstRetainedSeq) {
      preBufferEnd += 1;
    }
    // Keep the last pre-buffer range untouched (`preBufferEnd - 1`), and fold the oldest prefix if >= 256 ranges exist.
    const foldableCount = Math.min(preBufferEnd - 1, Math.max(0, drops.length - MAX_DROP_RANGES + 256));
    if (foldableCount >= 2) {
      let summedCount = 0;
      for (let i = 0; i < foldableCount; i += 1) {
        summedCount += drops[i]!.count;
      }
      const mergedOldest: DroppedEventRange = Object.freeze({
        kind: drops[foldableCount - 1]!.kind,
        fromSequence: drops[0]!.fromSequence,
        toSequence: drops[foldableCount - 1]!.toSequence,
        count: summedCount,
      });
      drops.splice(0, foldableCount, mergedOldest);
    }
  };
  const appendDrop = (kind: DroppedEventRange["kind"], sequence: number): void => {
    droppedEventCount++;
    const last = drops[drops.length - 1];
    if (last !== undefined && last.kind === kind && last.toSequence === sequence - 1) {
      drops[drops.length - 1] = Object.freeze({
        kind,
        fromSequence: last.fromSequence,
        toSequence: sequence,
        count: last.count + 1,
      });
      return;
    }
    drops.push(Object.freeze({
      kind,
      fromSequence: sequence,
      toSequence: sequence,
      count: 1,
    }));
    if (drops.length > MAX_DROP_RANGES) compactHistoricalDropsIfNeeded();
  };

  const addCausalEdge = (
    targetNode: MutableCausalityNode,
    fromOperationId: OperationId,
    relation: CausalityEdge["relation"],
    causeKind?: ExecutionCause["kind"],
  ): void => {
    if (fromOperationId === targetNode.operationId) return;
    const key = `${fromOperationId}:${relation}:${causeKind ?? ""}`;
    if (targetNode.incomingEdges.has(key)) return;
    // Prefer an explicit cause/async/external edge over a generic parent edge for the same upstream operation.
    if (relation === "parent") {
      for (const existing of targetNode.incomingEdges.values()) {
        if (existing.fromOperationId === fromOperationId) return;
      }
    } else {
      const parentKey = `${fromOperationId}:parent:`;
      if (targetNode.incomingEdges.delete(parentKey)) releaseEdgeSource(fromOperationId);
    }
    const edge: CausalityEdge = Object.freeze({
      fromOperationId,
      toOperationId: targetNode.operationId,
      relation,
      ...(causeKind !== undefined ? { causeKind } : {}),
    });
    targetNode.incomingEdges.set(key, edge);
    retainEdgeSource(fromOperationId);
    const upstream = nodesByOperation.get(fromOperationId);
    if (upstream !== undefined) {
      upstream.outgoingOperationIds.add(targetNode.operationId);
    } else {
      let pending = pendingOutgoingByFromOperation.get(fromOperationId);
      if (pending === undefined) {
        pending = new Set();
        pendingOutgoingByFromOperation.set(fromOperationId, pending);
      }
      pending.add(targetNode.operationId);
    }
  };

  const indexEventIntoCausality = (event: InspectionEvent): void => {
    let node = nodesByOperation.get(event.operationId);
    if (node === undefined) {
      node = {
        operationId: event.operationId,
        parentOperationId: event.parentOperationId,
        primaryType: event.type,
        modelId: event.modelId,
        label: describeEventLabel(event),
        timestamp: event.timestamp,
        events: [],
        causes: [],
        incomingEdges: new Map(),
        outgoingOperationIds: new Set(),
      };
      nodesByOperation.set(event.operationId, node);
      evictedOperations.delete(event.operationId);
      // Link any downstream nodes that had already referenced this operationId in O(1).
      const pending = pendingOutgoingByFromOperation.get(event.operationId);
      if (pending !== undefined) {
        for (const downstreamOpId of pending) {
          node.outgoingOperationIds.add(downstreamOpId);
        }
        pendingOutgoingByFromOperation.delete(event.operationId);
      }
    }
    node.events.push(event);
    if (
      event.type === "external-operation" &&
      (event.status === "completed" || event.status === "failed" || event.status === "cancelled")
    ) {
      node.label = describeEventLabel(event);
    }
    if (node.parentOperationId === undefined && event.parentOperationId !== undefined) {
      node.parentOperationId = event.parentOperationId;
    }

    for (const cause of event.causes) {
      node.causes.push(cause);
      if (
        cause.operationId !== undefined &&
        cause.kind !== "external" &&
        !(
          cause.kind === "external-store" &&
          cause.externalSource !== undefined &&
          collectExternalUpstreamOperationIds(cause.externalSource).length > 0
        )
      ) {
        addCausalEdge(node, cause.operationId, "cause", cause.kind);
      }
      if (cause.kind === "future" && cause.startedByOperationId !== undefined) {
        const originTarget = nodesByOperation.get(cause.operationId) ?? node;
        addCausalEdge(originTarget, cause.startedByOperationId, "async-origin", "future");
      } else if (cause.kind === "resource" && cause.initiatedByOperationId !== undefined) {
        const originTarget = nodesByOperation.get(cause.operationId) ?? node;
        addCausalEdge(originTarget, cause.initiatedByOperationId, "async-origin", "resource");
      } else if (cause.kind === "external-store" && cause.externalSource !== undefined) {
        for (const upstreamOpId of collectExternalUpstreamOperationIds(cause.externalSource)) {
          addCausalEdge(node, upstreamOpId, "external-origin", "external-store");
        }
      } else if (cause.kind === "external") {
        const upstreams = collectExternalUpstreamOperationIds(cause.descriptor);
        if (upstreams.length > 0) {
          for (const upstreamOpId of upstreams) {
            addCausalEdge(node, upstreamOpId, "external-origin", "external");
          }
        } else if (cause.operationId !== undefined) {
          addCausalEdge(node, cause.operationId, "external-origin", "external");
        }
      }
    }

    if (event.type === "future-transition" && event.startedByOperationId !== undefined) {
      addCausalEdge(node, event.startedByOperationId, "async-origin", "future");
    } else if (event.type === "resource-transition" && event.initiatedByOperationId !== undefined) {
      addCausalEdge(node, event.initiatedByOperationId, "async-origin", "resource");
    }

    if (event.parentOperationId !== undefined) {
      addCausalEdge(node, event.parentOperationId, "parent");
    }
  };

  const evictOldestEvent = (): void => {
    if (eventHead >= events.length) return;
    const evicted = events[eventHead]!;
    events[eventHead] = undefined as unknown as InspectionEvent;
    eventHead += 1;
    while (intervalHead < intervals.length) {
      const oldest = intervals[intervalHead];
      if (oldest === undefined || oldest[2] <= evicted.sequence) {
        intervals[intervalHead] = undefined;
        intervalHead += 1;
        continue;
      }
      if (events[eventHead]) {
        oldest[1] = Math.min(oldest[2], events[eventHead]!.sequence);
      }
      break;
    }
    if (intervalHead > 0 && intervalHead * 2 >= intervals.length) {
      intervals.splice(0, intervalHead);
      intervalHead = 0;
    }
    if (eventHead >= 1024 && eventHead * 2 >= events.length) {
      events.splice(0, eventHead);
      eventHead = 0;
    }
    appendDrop("evicted", evicted.sequence);
    const node = nodesByOperation.get(evicted.operationId);
    if (node === undefined) return;
    const idx = node.events.indexOf(evicted);
    if (idx >= 0) node.events.splice(idx, 1);
    if (node.events.length === 0) {
      nodesByOperation.delete(evicted.operationId);
      if (incomingEdgeCounts.has(evicted.operationId)) evictedOperations.add(evicted.operationId);
      if (node.outgoingOperationIds.size > 0) {
        let pending = pendingOutgoingByFromOperation.get(evicted.operationId);
        if (pending === undefined) {
          pending = new Set();
          pendingOutgoingByFromOperation.set(evicted.operationId, pending);
        }
        for (const downstreamOpId of node.outgoingOperationIds) {
          if (nodesByOperation.has(downstreamOpId)) {
            pending.add(downstreamOpId);
          }
        }
        if (pending.size === 0) pendingOutgoingByFromOperation.delete(evicted.operationId);
      }
      for (const edge of node.incomingEdges.values()) {
        nodesByOperation.get(edge.fromOperationId)?.outgoingOperationIds.delete(node.operationId);
        const pending = pendingOutgoingByFromOperation.get(edge.fromOperationId);
        if (pending !== undefined) {
          pending.delete(node.operationId);
          if (pending.size === 0) pendingOutgoingByFromOperation.delete(edge.fromOperationId);
        }
        releaseEdgeSource(edge.fromOperationId);
      }
    }
  };

  const recordDisposedModel = (event: Extract<InspectionEvent, { type: "model-disposed" }>): void => {
    const createdAt = knownCreatedTimestamps.get(event.modelId) ?? Math.max(0, event.timestamp - event.lifetimeMs);
    knownCreatedTimestamps.delete(event.modelId);
    if (maxDisposedModels === 0) return;
    // Live sites belong to the runtime. Retain them only when retaining this disposal.
    cacheLiveHookSites(event.modelId);
    const summary: RecordedModelSummary = Object.freeze({
      id: event.modelId,
      name: event.modelName,
      status: "disposed",
      createdAt,
      disposedAt: event.timestamp,
      lifetimeMs: event.lifetimeMs,
      disposeReason: event.reason,
      ...("error" in event ? { terminalError: event.error } : {}),
      evaluationCount: event.evaluationCount,
      commitCount: event.commitCount,
      scheduled: false,
      evaluating: false,
      hasTerminalError: event.reason === "error",
      discoveredBeforeAttach: discoveredBeforeAttachIds.has(event.modelId),
    });
    disposedModels.delete(event.modelId);
    disposedModels.set(event.modelId, summary);
    while (disposedModels.size > maxDisposedModels) {
      const oldestKey = disposedModels.keys().next().value;
      if (oldestKey === undefined) break;
      disposedModels.delete(oldestKey);
      recordedHookSites.delete(oldestKey);
    }
  };

  // A filter that throws has not kept the event, so it is dropped as filtered like a `false` answer.
  const keptByFilter = (rawEvent: InspectionEvent): boolean => {
    if (eventFilter === undefined) return true;
    try {
      return eventFilter(rawEvent);
    } catch {
      return false;
    }
  };

  const handleEvent = (rawEvent: InspectionEvent): void => {
    if (paused || !keptByFilter(rawEvent)) {
      appendDrop(paused ? "paused" : "filtered", rawEvent.sequence);
      longTermTracker.recordExcluded(paused ? "paused" : "filtered", rawEvent);
      // A Model disposed while its event is not recorded no longer needs its creation time.
      if (rawEvent.type === "model-disposed") knownCreatedTimestamps.delete(rawEvent.modelId);
      return;
    }

    if (longTermTracker.active) {
      longTermTracker.recordEvent(rawEvent);
    }

    const activeCapture: ValueCaptureFn = policy?.includeValues === false || (longTermTracker.active && longTermTracker.lightweightCapture)
      ? () => OMITTED_INSPECTION_VALUE
      : capture;
    const event = sanitizeEvent(rawEvent, activeCapture);
    if (event.type === "model-created") {
      knownCreatedTimestamps.set(event.modelId, event.timestamp);
      disposedModels.delete(event.modelId);
    } else if (event.type === "model-disposed") {
      recordDisposedModel(event);
    }

    while (eventCount() >= maxEvents) {
      evictOldestEvent();
    }
    const lastInterval = intervals[intervals.length - 1];
    if (lastInterval && lastInterval[0] === interval) lastInterval[2] = event.sequence;
    else intervals.push([interval, event.sequence, event.sequence, startedAt ?? event.timestamp, stoppedAt ?? null]);
    events.push(event);
    indexEventIntoCausality(event);
  };

  const freezeCausalityNode = (node: MutableCausalityNode): CausalityNode => {
    const directCauses: OperationId[] = [];
    const seenCauses = new Set<OperationId>();
    for (const edge of node.incomingEdges.values()) {
      if (!seenCauses.has(edge.fromOperationId)) {
        seenCauses.add(edge.fromOperationId);
        directCauses.push(edge.fromOperationId);
      }
    }
    return Object.freeze({
      operationId: node.operationId,
      ...(node.parentOperationId !== undefined ? { parentOperationId: node.parentOperationId } : {}),
      primaryType: node.primaryType,
      ...(node.modelId !== undefined ? { modelId: node.modelId } : {}),
      label: node.label,
      timestamp: node.timestamp,
      events: Object.freeze(node.events.slice()),
      causes: Object.freeze(node.causes.slice()),
      directCauseOperationIds: Object.freeze(directCauses),
      directEffectOperationIds: Object.freeze([...node.outgoingOperationIds]),
    });
  };

  const toRecordedSummary = (summary: ModelSummary): RecordedModelSummary =>
    Object.freeze({
      ...summary,
      discoveredBeforeAttach: discoveredBeforeAttachIds.has(summary.id),
    });

  const liveAnalysisContext = (): AnalysisContext => ({
    live: true,
    paused,
    defaultReference: inspectionNow,
    // Live Hook state can change without a new event, so a cached result is reused only
    // within one reference bucket and one buffer state.
    bufferKey: () =>
      `${bufferGeneration}:${eventHead}:${events.length}:${drops.length}:${droppedEventCount}:${events[events.length - 1]?.sequence ?? 0}`,
    memo: analysisMemo,
    cache: analysisCache,
  });

  const collector: InspectionCollector = Object.freeze({
    getViewDefaults: () => ({ viewDefaults: null }),
    build,
    get recording(): InspectionRecordingStatus { return recordingStatus(); },
    get connected(): boolean {
      return connected;
    },
    get paused(): boolean {
      return paused;
    },
    connect(): void {
      if (connected || (inspector === runtimeInspectorInternal && !inspector.enabled)) return;
      // Pull existing live models first, then subscribe immediately in the same synchronous turn
      // so pre-existing instances and subsequent push events have zero gap.
      // Both collections are rebuilt: a Model disposed while disconnected sent no event that would remove its entry.
      knownCreatedTimestamps.clear();
      discoveredBeforeAttachIds.clear();
      for (const existing of inspector.getModels()) {
        discoveredBeforeAttachIds.add(existing.id);
        knownCreatedTimestamps.set(existing.id, existing.createdAt);
      }
      unsubscribe = inspector.subscribe(handleEvent);
      connected = true;
      interval++;
      startedAt = changed();
      stoppedAt = undefined;
      syncDisposedAccessTracking();
      syncHookSiteTracking();
    },
    disconnect(): void {
      if (!connected) return;
      connected = false;
      stoppedAt = changed();
      const last = intervals[intervals.length - 1];
      if (last && last[0] === interval) last[4] = stoppedAt;
      syncDisposedAccessTracking();
      syncHookSiteTracking();
      const stop = unsubscribe;
      unsubscribe = undefined;
      stop?.();
    },
    pause(): void {
      if (!paused) changed();
      paused = true;
    },
    resume(): void {
      if (paused) changed();
      paused = false;
    },
    clear(): void {
      clearedAt = changed();
      intervals.length = 0;
      intervalHead = 0;
      bufferGeneration += 1;
      analysisMemo.clear();
      clearAnalysisCache(analysisCache);
      events.length = 0;
      eventHead = 0;
      drops.length = 0;
      droppedEventCount = 0;
      disposedModels.clear();
      recordedHookSites.clear();
      nodesByOperation.clear();
      pendingOutgoingByFromOperation.clear();
      evictedOperations.clear();
      incomingEdgeCounts.clear();
    },
    getModels(queryOptions?: { readonly includeDisposed?: boolean }): readonly RecordedModelSummary[] {
      const includeDisposed = queryOptions?.includeDisposed ?? true;
      const live = inspector.getModels().map(toRecordedSummary);
      if (!includeDisposed || disposedModels.size === 0) {
        return Object.freeze(live);
      }
      const liveIds = new Set(live.map((item) => item.id));
      const combined = [...live];
      for (const [id, disposed] of disposedModels) {
        if (!liveIds.has(id)) combined.push(disposed);
      }
      combined.sort((left, right) => left.id - right.id);
      return Object.freeze(combined);
    },
    getModel(id: ModelId): ModelInspection | undefined {
      return inspector.getModel(id);
    },
    getHookSites(id: ModelId): ModelHookSites | undefined {
      const live = inspector.getHookSites?.(id);
      if (live !== undefined && (live.stacks.length > 0 || (live.names !== undefined && live.names.length > 0))) {
        return live;
      }
      return recordedHookSites.get(id) ?? live;
    },
    getRecordedModel(id: ModelId): RecordedModelSummary | undefined {
      const live = inspector.getModel(id);
      if (live !== undefined) {
        return toRecordedSummary({
          id: live.id,
          name: live.name,
          status: live.status,
          createdAt: live.createdAt,
          evaluationCount: live.evaluationCount,
          commitCount: live.commitCount,
          scheduled: live.scheduled,
          evaluating: live.evaluating,
          hasTerminalError: live.hasTerminalError,
        });
      }
      return disposedModels.get(id);
    },
    getRelationshipGraph(modelId?: ModelId): RelationshipGraph {
      const relations = inspector.getRelations(modelId);
      const allLive = inspector.getModels();
      if (modelId === undefined) {
        return Object.freeze({
          models: allLive,
          relations,
        });
      }
      const participantIds = new Set<ModelId>([modelId]);
      for (const relation of relations) {
        switch (relation.kind) {
          case "observation":
            participantIds.add(relation.observerModelId);
            participantIds.add(relation.targetModelId);
            break;
          case "port-reference":
            participantIds.add(relation.consumerModelId);
            participantIds.add(relation.targetModelId);
            break;
          case "connection":
            participantIds.add(relation.ownerModelId);
            participantIds.add(relation.sourceModelId);
            participantIds.add(relation.destinationModelId);
            break;
          case "snapshot-channel":
            participantIds.add(relation.ownerModelId);
            for (const consumerId of relation.consumerModelIds) participantIds.add(consumerId);
            break;
          case "external-store":
            participantIds.add(relation.consumerModelId);
            break;
          case "listener":
            participantIds.add(relation.sourceModelId);
            participantIds.add(relation.listenerModelId);
            break;
          case "rule-input":
            participantIds.add(relation.sourceModelId);
            participantIds.add(relation.ownerModelId);
            break;
        }
      }
      return Object.freeze({
        models: Object.freeze(allLive.filter((model) => participantIds.has(model.id))),
        relations,
      });
    },
    getEvents: ((filter?: (event: InspectionEvent) => boolean): readonly InspectionEvent[] => {
      const slice = events.slice(eventHead);
      if (filter === undefined) return Object.freeze(slice);
      return Object.freeze(slice.filter(filter));
    }) as InspectionCollector["getEvents"],
    getRecordingIntervals: snapshotIntervals,
    getDrops(): readonly DroppedEventRange[] {
      return Object.freeze(drops.slice());
    },
    getCausalityNode(operationId: OperationId): CausalityNode | undefined {
      const node = nodesByOperation.get(operationId);
      return node === undefined ? undefined : freezeCausalityNode(node);
    },
    traceBackward(rootOperationId: OperationId): CausalityGraph {
      const start = nodesByOperation.get(rootOperationId);
      if (start === undefined) {
        return Object.freeze({
          rootOperationId,
          direction: "backward",
          nodes: Object.freeze([]),
          edges: Object.freeze([]),
          unobservedBoundaries: Object.freeze([]),
        });
      }
      const visited = new Set<OperationId>();
      const collectedNodes: MutableCausalityNode[] = [];
      const collectedEdges: CausalityEdge[] = [];
      const edgeKeys = new Set<string>();
      const boundaries: UnobservedCausalBoundary[] = [];
      const boundaryKeys = new Set<string>();
      const queue: MutableCausalityNode[] = [start];
      visited.add(start.operationId);

      const recordExternalBoundary = (
        targetOpId: OperationId,
        descriptor: ExternalCauseDescriptor,
        referencedOpId?: OperationId,
      ): void => {
        const key = `${targetOpId}:ext:${descriptor.source}:${descriptor.externalId}`;
        if (boundaryKeys.has(key)) return;
        boundaryKeys.add(key);
        boundaries.push(Object.freeze({
          targetOperationId: targetOpId,
          ...(referencedOpId !== undefined ? { referencedOperationId: referencedOpId } : {}),
          reason: "external",
          externalSource: descriptor,
        }));
      };

      for (let qIdx = 0; qIdx < queue.length; qIdx += 1) {
        const current = queue[qIdx]!;
        collectedNodes.push(current);

        for (const cause of current.causes) {
          if (
            cause.kind === "external" &&
            collectExternalUpstreamOperationIds(cause.descriptor).length === 0
          ) {
            recordExternalBoundary(current.operationId, cause.descriptor);
          } else if (cause.kind === "external-store") {
            if (
              cause.externalSource !== undefined &&
              collectExternalUpstreamOperationIds(cause.externalSource).length === 0
            ) {
              recordExternalBoundary(current.operationId, cause.externalSource);
            } else if (cause.externalSource === undefined && cause.operationId === undefined) {
              recordExternalBoundary(current.operationId, {
                source: "external-store",
                externalId: `Model#${cause.modelId}:useSyncExternalStore[${cause.hookIndex}]`,
              });
            }
          }
        }

        for (const edge of current.incomingEdges.values()) {
          const upstream = nodesByOperation.get(edge.fromOperationId);
          if (upstream === undefined) {
            const reason = evictedOperations.has(edge.fromOperationId) ? "evicted" : "before-attach";
            const bKey = `${current.operationId}:${edge.fromOperationId}:${reason}`;
            if (!boundaryKeys.has(bKey)) {
              boundaryKeys.add(bKey);
              boundaries.push(Object.freeze({
                targetOperationId: current.operationId,
                referencedOperationId: edge.fromOperationId,
                reason,
              }));
            }
            continue;
          }
          const eKey = `${edge.fromOperationId}->${edge.toOperationId}:${edge.relation}:${edge.causeKind ?? ""}`;
          if (!edgeKeys.has(eKey)) {
            edgeKeys.add(eKey);
            collectedEdges.push(edge);
          }
          if (!visited.has(upstream.operationId)) {
            visited.add(upstream.operationId);
            queue.push(upstream);
          }
        }
      }

      collectedNodes.sort((left, right) => left.operationId - right.operationId);
      return Object.freeze({
        rootOperationId,
        direction: "backward",
        nodes: Object.freeze(collectedNodes.map(freezeCausalityNode)),
        edges: Object.freeze(collectedEdges),
        unobservedBoundaries: Object.freeze(boundaries),
      });
    },
    traceForward(rootOperationId: OperationId): CausalityGraph {
      const start = nodesByOperation.get(rootOperationId);
      if (start === undefined) {
        return Object.freeze({
          rootOperationId,
          direction: "forward",
          nodes: Object.freeze([]),
          edges: Object.freeze([]),
          unobservedBoundaries: Object.freeze([]),
        });
      }
      const visited = new Set<OperationId>([start.operationId]);
      const collectedNodes: MutableCausalityNode[] = [];
      const collectedEdges: CausalityEdge[] = [];
      const edgeKeys = new Set<string>();
      const queue: MutableCausalityNode[] = [start];

      for (let qIdx = 0; qIdx < queue.length; qIdx += 1) {
        const current = queue[qIdx]!;
        collectedNodes.push(current);
        for (const downstreamOpId of current.outgoingOperationIds) {
          const downstream = nodesByOperation.get(downstreamOpId);
          if (downstream === undefined) continue;
          for (const edge of downstream.incomingEdges.values()) {
            if (edge.fromOperationId !== current.operationId) continue;
            const eKey = `${edge.fromOperationId}->${edge.toOperationId}:${edge.relation}:${edge.causeKind ?? ""}`;
            if (!edgeKeys.has(eKey)) {
              edgeKeys.add(eKey);
              collectedEdges.push(edge);
            }
          }
          if (!visited.has(downstream.operationId)) {
            visited.add(downstream.operationId);
            queue.push(downstream);
          }
        }
      }

      collectedNodes.sort((left, right) => left.operationId - right.operationId);
      return Object.freeze({
        rootOperationId,
        direction: "forward",
        nodes: Object.freeze(collectedNodes.map(freezeCausalityNode)),
        edges: Object.freeze(collectedEdges),
        unobservedBoundaries: Object.freeze([]),
      });
    },
    getEvaluationHistory(
      modelIdOrFilter?: ModelId | ({ readonly modelId?: ModelId } & InspectionSequenceRangeFilter),
    ): readonly EvaluationRecord[] {
      const modelId = typeof modelIdOrFilter === "number" ? modelIdOrFilter : modelIdOrFilter?.modelId;
      const fromSequence = typeof modelIdOrFilter === "object" && modelIdOrFilter !== null
        ? modelIdOrFilter.fromSequence
        : undefined;
      const toSequence = typeof modelIdOrFilter === "object" && modelIdOrFilter !== null
        ? modelIdOrFilter.toSequence
        : undefined;
      const byOp = new Map<OperationId, MutableEvaluationRecord>();
      for (let i = eventHead; i < events.length; i += 1) {
        const event = events[i]!;
        if (fromSequence !== undefined && event.sequence < fromSequence) continue;
        if (toSequence !== undefined && event.sequence > toSequence) continue;
        if (modelId !== undefined && event.modelId !== modelId) continue;
        if (event.type === "evaluation-started") {
          byOp.set(event.operationId, {
            operationId: event.operationId,
            modelId: event.modelId,
            modelName: event.modelName,
            attempt: event.attempt,
            timestamp: event.timestamp,
            causes: event.causes,
            outcome: "in-progress",
            input: event.input,
          });
        } else if (event.type === "evaluation-completed") {
          const existing = byOp.get(event.operationId);
          if (existing !== undefined) {
            existing.outcome = event.outcome;
            existing.durationMs = event.durationMs;
            if ("output" in event) existing.output = event.output;
            if ("error" in event) existing.error = event.error;
          } else {
            byOp.set(event.operationId, {
              operationId: event.operationId,
              modelId: event.modelId,
              modelName: event.modelName,
              attempt: event.attempt,
              timestamp: event.timestamp,
              causes: event.causes,
              outcome: event.outcome,
              durationMs: event.durationMs,
              input: undefined,
              ...("output" in event ? { output: event.output } : {}),
              ...("error" in event ? { error: event.error } : {}),
            });
          }
        } else if (event.type === "model-committed") {
          const existing = byOp.get(event.evaluationOperationId);
          if (existing !== undefined) {
            existing.commitOperationId = event.operationId;
            existing.outputChanged = event.outputChanged;
            existing.previousOutput = event.previousOutput;
            existing.output = event.output;
          }
        }
      }
      return Object.freeze([...byOp.values()].map((record) => Object.freeze({ ...record })));
    },
    getSignalHistory(filter?: {
      readonly modelId?: ModelId;
      readonly signal?: string;
    } & InspectionSequenceRangeFilter): readonly SignalInvocationRecord[] {
      const fromSequence = filter?.fromSequence;
      const toSequence = filter?.toSequence;
      const signalsByOp = new Map<OperationId, MutableSignalInvocation>();
      const deliveriesByOp = new Map<OperationId, MutableDelivery>();
      const roots: MutableSignalInvocation[] = [];

      for (let i = eventHead; i < events.length; i += 1) {
        const event = events[i]!;
        if (fromSequence !== undefined && event.sequence < fromSequence) continue;
        if (toSequence !== undefined && event.sequence > toSequence) continue;
        if (event.type === "signal-invoked") {
          const record: MutableSignalInvocation = {
            operationId: event.operationId,
            parentOperationId: event.parentOperationId,
            modelId: event.modelId,
            signal: event.signal,
            timestamp: event.timestamp,
            args: event.args,
            status: "in-progress",
            deliveries: [],
            nestedSignals: [],
          };
          signalsByOp.set(event.operationId, record);
          const parentDelivery = event.parentOperationId !== undefined
            ? deliveriesByOp.get(event.parentOperationId)
            : undefined;
          const parentSignal = event.parentOperationId !== undefined
            ? signalsByOp.get(event.parentOperationId)
            : undefined;
          if (parentDelivery !== undefined) parentDelivery.nestedSignals.push(record);
          else if (parentSignal !== undefined) parentSignal.nestedSignals.push(record);
          else roots.push(record);
        } else if (event.type === "signal-returned") {
          const record = signalsByOp.get(event.operationId);
          if (record !== undefined) {
            record.status = "completed";
            record.durationMs = event.durationMs;
          }
        } else if (event.type === "signal-thrown") {
          const record = signalsByOp.get(event.operationId);
          if (record !== undefined) {
            record.status = "thrown";
            record.durationMs = event.durationMs;
            record.error = event.error;
          }
        } else if (event.type === "slot-delivered" || event.type === "listener-delivered") {
          const delivery: MutableDelivery = {
            target: event.type === "slot-delivered"
              ? {
                  kind: "slot",
                  slot: event.slot,
                  delivery: event.delivery,
                  ...(event.connectionId !== undefined ? { connectionId: event.connectionId } : {}),
                }
              : { kind: "listener", callbackName: event.callbackName, connectionId: event.connectionId },
            operationId: event.operationId,
            modelId: event.modelId,
            args: event.args,
            status: "in-progress",
            nestedSignals: [],
          };
          deliveriesByOp.set(event.operationId, delivery);
          if (event.parentOperationId !== undefined) {
            signalsByOp.get(event.parentOperationId)?.deliveries.push(delivery);
          }
        } else if (event.type === "slot-returned" || event.type === "listener-returned") {
          const delivery = deliveriesByOp.get(event.operationId);
          if (delivery !== undefined) {
            delivery.status = "completed";
            delivery.durationMs = event.durationMs;
          }
        } else if (event.type === "slot-thrown" || event.type === "listener-thrown") {
          const delivery = deliveriesByOp.get(event.operationId);
          if (delivery !== undefined) {
            delivery.status = "thrown";
            delivery.durationMs = event.durationMs;
            delivery.error = event.error;
          }
        }
      }

      const hasEntityFilter = filter !== undefined && (filter.modelId !== undefined || filter.signal !== undefined);
      const candidates = !hasEntityFilter
        ? roots
        : [...signalsByOp.values()].filter((item) =>
            (filter.modelId === undefined || item.modelId === filter.modelId) &&
            (filter.signal === undefined || item.signal === filter.signal));

      return Object.freeze(candidates.map(freezeSignalTree));
    },
    getTransactionHistory(filter?: InspectionSequenceRangeFilter): readonly TransactionRecord[] {
      const fromSequence = filter?.fromSequence;
      const toSequence = filter?.toSequence;
      const byKey = new Map<TransactionKey, MutableTransactionRecord>();
      for (let i = eventHead; i < events.length; i += 1) {
        const event = events[i]!;
        if (fromSequence !== undefined && event.sequence < fromSequence) continue;
        if (toSequence !== undefined && event.sequence > toSequence) continue;
        if (event.type === "transaction-started") {
          byKey.set(event.transactionKey, {
            operationId: event.operationId,
            transactionKey: event.transactionKey,
            rootTransactionKey: event.rootTransactionKey,
            ownerModelId: event.modelId,
            nested: event.nested,
            timestamp: event.timestamp,
            status: "started",
            lockedStates: event.lockedStates,
            stagedChanges: [],
            committedChanges: Object.freeze([]),
            participantModelIds: Object.freeze([event.modelId]),
          });
        } else if (event.type === "transaction-staged") {
          const record = byKey.get(event.transactionKey);
          record?.stagedChanges.push(Object.freeze({
            modelId: event.modelId,
            hookIndex: event.hookIndex,
            ...(event.stateIdPath !== undefined ? { stateIdPath: event.stateIdPath } : {}),
            previousValue: event.previousValue,
            nextValue: event.nextValue,
          }));
        } else if (event.type === "transaction-committed") {
          const record = byKey.get(event.transactionKey);
          if (record !== undefined) {
            record.status = "committed";
            record.committedChanges = event.changes;
            record.participantModelIds = event.participantModelIds;
            record.durationMs = event.durationMs;
          }
          // The runtime reports only the root's end; scopes that joined it end with it.
          if (!event.nested) settleJoinedTransactionRecords(byKey, event.rootTransactionKey, "committed");
        } else if (event.type === "transaction-rolledback") {
          const record = byKey.get(event.transactionKey);
          if (record !== undefined) {
            record.status = "rolledback";
            record.rollbackReason = event.reason;
            if ("error" in event) record.error = event.error;
          }
          if (!event.nested) settleJoinedTransactionRecords(byKey, event.rootTransactionKey, "rolledback", event.reason);
        }
      }
      return Object.freeze(
        [...byKey.values()].map((record): TransactionRecord => Object.freeze({
          operationId: record.operationId,
          transactionKey: record.transactionKey,
          rootTransactionKey: record.rootTransactionKey,
          ownerModelId: record.ownerModelId,
          nested: record.nested,
          timestamp: record.timestamp,
          status: record.status,
          lockedStates: record.lockedStates,
          stagedChanges: Object.freeze(record.stagedChanges.slice()),
          committedChanges: record.committedChanges,
          participantModelIds: record.participantModelIds,
          ...(record.rollbackReason !== undefined ? { rollbackReason: record.rollbackReason } : {}),
          ...(record.durationMs !== undefined ? { durationMs: record.durationMs } : {}),
          ...("error" in record && record.error !== undefined ? { error: record.error } : {}),
        })),
      );
    },
    getDiagnosticsSummary(diagOptions?: DiagnosticsSummaryOptions): DiagnosticsSummary {
      const limit = Math.max(1, Math.min(200, Math.trunc(numericOption(diagOptions?.limit, 20))));
      const rangeFilter: InspectionSequenceRangeFilter | undefined =
        diagOptions?.fromSequence !== undefined || diagOptions?.toSequence !== undefined
          ? {
              ...(diagOptions.fromSequence !== undefined ? { fromSequence: diagOptions.fromSequence } : {}),
              ...(diagOptions.toSequence !== undefined ? { toSequence: diagOptions.toSequence } : {}),
            }
          : undefined;
      const allModels = collector.getModels({ includeDisposed: true });
      const modelById = new Map<ModelId, RecordedModelSummary>();
      for (const m of allModels) modelById.set(m.id, m);

      const evaluations = collector.getEvaluationHistory(rangeFilter);
      const modelAcc = new Map<
        ModelId,
        {
          modelId: ModelId;
          modelName: string;
          status: RecordedModelSummary["status"];
          evaluationCount: number;
          commitCount: number;
          wastedCommitCount: number;
          discardCount: number;
          retryCount: number;
          errorCount: number;
          totalDurationMs: number;
          maxDurationMs: number;
          lastOperationId?: OperationId;
        }
      >();

      let totalWastedCommits = 0;
      let totalRetries = 0;
      let totalErrors = 0;

      for (const evalRec of evaluations) {
        let entry = modelAcc.get(evalRec.modelId);
        if (entry === undefined) {
          const summary = modelById.get(evalRec.modelId);
          entry = {
            modelId: evalRec.modelId,
            modelName: evalRec.modelName,
            status: summary?.status ?? "disposed",
            evaluationCount: 0,
            commitCount: 0,
            wastedCommitCount: 0,
            discardCount: 0,
            retryCount: 0,
            errorCount: 0,
            totalDurationMs: 0,
            maxDurationMs: 0,
          };
          modelAcc.set(evalRec.modelId, entry);
        }
        entry.evaluationCount += 1;
        entry.lastOperationId = evalRec.operationId;
        const dur = evalRec.durationMs ?? 0;
        entry.totalDurationMs += dur;
        if (dur > entry.maxDurationMs) entry.maxDurationMs = dur;

        if (evalRec.outcome === "commit") {
          entry.commitCount += 1;
          if (evalRec.outputChanged === false) {
            entry.wastedCommitCount += 1;
            totalWastedCommits += 1;
          }
        } else if (evalRec.outcome === "discard") {
          entry.discardCount += 1;
        } else if (evalRec.outcome === "retry") {
          entry.retryCount += 1;
          totalRetries += 1;
        } else if (evalRec.outcome === "error") {
          entry.errorCount += 1;
          totalErrors += 1;
        }
      }

      const modelMetrics: DiagnosticsModelMetric[] = [...modelAcc.values()].map((m) =>
        Object.freeze({
          modelId: m.modelId,
          modelName: m.modelName,
          status: m.status,
          evaluationCount: m.evaluationCount,
          commitCount: m.commitCount,
          wastedCommitCount: m.wastedCommitCount,
          discardCount: m.discardCount,
          retryCount: m.retryCount,
          errorCount: m.errorCount,
          totalDurationMs: m.totalDurationMs,
          averageDurationMs: m.evaluationCount > 0 ? m.totalDurationMs / m.evaluationCount : 0,
          maxDurationMs: m.maxDurationMs,
          ...(m.lastOperationId !== undefined ? { lastOperationId: m.lastOperationId } : {}),
        }),
      );

      const slowModels = Object.freeze(
        modelMetrics
          .slice()
          .sort((a, b) => b.totalDurationMs - a.totalDurationMs || b.evaluationCount - a.evaluationCount || a.modelId - b.modelId)
          .slice(0, limit),
      );
      const wastedModels = Object.freeze(
        modelMetrics
          .filter((m) => m.wastedCommitCount > 0)
          .sort((a, b) => b.wastedCommitCount - a.wastedCommitCount || b.totalDurationMs - a.totalDurationMs || a.modelId - b.modelId)
          .slice(0, limit),
      );
      const errorModels = Object.freeze(
        modelMetrics
          .filter((m) => m.errorCount > 0)
          .sort((a, b) => b.errorCount - a.errorCount || a.modelId - b.modelId)
          .slice(0, limit),
      );
      const retryModels = Object.freeze(
        modelMetrics
          .filter((m) => m.retryCount > 0)
          .sort((a, b) => b.retryCount - a.retryCount || a.modelId - b.modelId)
          .slice(0, limit),
      );

      // Recursively traverse signal invocations so nested signals are never undercounted.
      const signalRoots = collector.getSignalHistory(rangeFilter);
      const signalAcc = new Map<
        string,
        {
          modelId: ModelId;
          modelName: string;
          signal: string;
          count: number;
          thrownCount: number;
          totalDurationMs: number;
          lastOperationId?: OperationId;
        }
      >();
      let totalSignalInvocations = 0;

      const visitSignal = (rec: SignalInvocationRecord): void => {
        totalSignalInvocations += 1;
        const key = `${rec.modelId}:${rec.signal}`;
        let entry = signalAcc.get(key);
        if (entry === undefined) {
          const summary = modelById.get(rec.modelId);
          entry = {
            modelId: rec.modelId,
            modelName: summary?.name ?? `Model#${rec.modelId}`,
            signal: rec.signal,
            count: 0,
            thrownCount: 0,
            totalDurationMs: 0,
          };
          signalAcc.set(key, entry);
        }
        entry.count += 1;
        if (rec.status === "thrown") entry.thrownCount += 1;
        entry.totalDurationMs += rec.durationMs ?? 0;
        entry.lastOperationId = rec.operationId;
        for (const delivery of rec.deliveries) {
          for (const nested of delivery.nestedSignals) visitSignal(nested);
        }
        for (const nested of rec.nestedSignals) visitSignal(nested);
      };
      for (const root of signalRoots) visitSignal(root);

      const topSignals = Object.freeze(
        [...signalAcc.values()]
          .map((s): DiagnosticsSignalMetric =>
            Object.freeze({
              modelId: s.modelId,
              modelName: s.modelName,
              signal: s.signal,
              count: s.count,
              thrownCount: s.thrownCount,
              totalDurationMs: s.totalDurationMs,
              averageDurationMs: s.count > 0 ? s.totalDurationMs / s.count : 0,
              ...(s.lastOperationId !== undefined ? { lastOperationId: s.lastOperationId } : {}),
            }),
          )
          .sort((a, b) => b.count - a.count || b.totalDurationMs - a.totalDurationMs || a.modelId - b.modelId)
          .slice(0, limit),
      );

      // Duplicate active/manual connections only (exclude invalid/ownerDisposed/provisional).
      const relGraph = collector.getRelationshipGraph();
      const connAcc = new Map<
        string,
        {
          sourceModelId: ModelId;
          signal: string;
          destinationModelId: ModelId;
          slot: string;
          connectionIds: ConnectionId[];
        }
      >();
      for (const rel of relGraph.relations) {
        if (rel.kind !== "connection") continue;
        if (rel.status !== "active" && rel.status !== "manual") continue;
        const key = `${rel.sourceModelId}:${rel.signal}->${rel.destinationModelId}:${rel.slot}`;
        let group = connAcc.get(key);
        if (group === undefined) {
          group = {
            sourceModelId: rel.sourceModelId,
            signal: rel.signal,
            destinationModelId: rel.destinationModelId,
            slot: rel.slot,
            connectionIds: [],
          };
          connAcc.set(key, group);
        }
        group.connectionIds.push(rel.connectionId);
      }

      const duplicateConnections: DiagnosticsDuplicateConnection[] = [...connAcc.values()]
        .filter((g) => g.connectionIds.length > 1)
        .map((g) =>
          Object.freeze({
            sourceModelId: g.sourceModelId,
            sourceModelName: modelById.get(g.sourceModelId)?.name ?? `Model#${g.sourceModelId}`,
            signal: g.signal,
            destinationModelId: g.destinationModelId,
            destinationModelName: modelById.get(g.destinationModelId)?.name ?? `Model#${g.destinationModelId}`,
            slot: g.slot,
            count: g.connectionIds.length,
            connectionIds: Object.freeze(g.connectionIds),
          }),
        )
        .sort((a, b) => b.count - a.count || a.sourceModelId - b.sourceModelId);

      const currentDrops = collector.getDrops();
      let droppedEventCount = 0;
      for (const d of currentDrops) droppedEventCount += d.count;

      return Object.freeze({
        generatedAt: inspectionNow(),
        windowed: true as const,
        truncated: currentDrops.length > 0,
        droppedEventCount,
        totalEvaluations: evaluations.length,
        totalWastedCommits,
        totalRetries,
        totalErrors,
        totalSignalInvocations,
        slowModels,
        wastedModels,
        errorModels,
        retryModels,
        duplicateConnections: Object.freeze(duplicateConnections),
        topSignals,
      });
    },
    getAnomalies(anomalyOptions?: AnomalyQueryOptions): AnomaliesReport {
      return buildAnomaliesReport(collector, anomalyOptions, liveAnalysisContext());
    },
    getPendingOperations(pendingOptions?: PendingOperationsQueryOptions): PendingOperationsReport {
      return buildPendingReport(collector, pendingOptions, liveAnalysisContext());
    },
    getFailureContext(failureOptions?: FailureContextQueryOptions): FailureContextReport {
      return buildFailureContextReport(collector, failureOptions, liveAnalysisContext());
    },
    getPerformanceProfile(profileOptions?: PerformanceProfileOptions): PerformanceProfile {
      return buildPerformanceReport(collector, profileOptions, liveAnalysisContext());
    },
    startLongTermStats(startOptions?: LongTermStatsStartOptions): LongTermStatsStatus {
      const result = longTermTracker.start(startOptions);
      changed();
      return result;
    },
    stopLongTermStats(): LongTermStatsStatus {
      const result = longTermTracker.stop();
      changed();
      return result;
    },
    resetLongTermStats(): LongTermStatsStatus {
      const result = longTermTracker.reset();
      changed();
      return result;
    },
    getLongTermStatsStatus(): LongTermStatsStatus {
      return longTermTracker.getStatus();
    },
    getLongTermStats(longTermOptions?: LongTermQueryOptions): LongTermStatsReport {
      return longTermTracker.buildReport(longTermOptions);
    },
    getConfig(): InspectionCollectorConfig {
      return Object.freeze({
        maxEvents,
        maxDepth: configuredMaxDepth,
        captureValues: captureOption !== false,
        trackDisposedAccess,
      });
    },
    setConfig(update: InspectionCollectorConfigUpdate): InspectionCollectorConfig {
      if (update.trackDisposedAccess !== undefined && typeof update.trackDisposedAccess !== "boolean") {
        throw new TypeError("Behavon collector trackDisposedAccess must be a boolean");
      }
      if (update.maxEvents !== undefined) {
        if (!Number.isInteger(update.maxEvents) || update.maxEvents < 1 || update.maxEvents > MAX_ALLOWED_EVENTS) {
          throw new RangeError(`Behavon collector maxEvents must be an integer between 1 and ${MAX_ALLOWED_EVENTS}`);
        }
      }
      if (update.maxDepth !== undefined) {
        if (!Number.isInteger(update.maxDepth) || update.maxDepth < 1 || update.maxDepth > MAX_ALLOWED_DEPTH) {
          throw new RangeError(`Behavon collector maxDepth must be an integer between 1 and ${MAX_ALLOWED_DEPTH}`);
        }
        if (captureOption === false) {
          throw new Error("Cannot change maxDepth when captureValues is disabled (false)");
        }
      }
      if (update.maxEvents !== undefined) {
        maxEvents = update.maxEvents;
        while (eventCount() > maxEvents) {
          evictOldestEvent();
        }
      }
      if (update.maxDepth !== undefined) {
        configuredMaxDepth = update.maxDepth;
        if (typeof captureOption === "object" && captureOption !== null) {
          captureOption = { ...captureOption, maxDepth: update.maxDepth };
          capture = createValueCapturer(captureOption, () => configuredMaxDepth);
          captureOptionByCollector.set(collector, captureOption);
        } else if (typeof captureOption !== "function") {
          captureOption = { maxDepth: update.maxDepth };
          capture = createValueCapturer(captureOption, () => configuredMaxDepth);
          captureOptionByCollector.set(collector, captureOption);
        }
      }
      if (update.trackDisposedAccess !== undefined) {
        trackDisposedAccess = update.trackDisposedAccess;
        syncDisposedAccessTracking();
      }
      changed();
      return collector.getConfig();
    },
    exportSession(): ExportedInspectionSession {
      const models = collector.getModels({ includeDisposed: true });
      const modelInspections: Record<string, ModelInspection> = {};
      for (const model of models) {
        if (model.status === "disposed") continue;
        const detail = inspector.getModel(model.id);
        if (detail !== undefined) {
          modelInspections[String(model.id)] = captureModelInspectionInternal(collector, detail);
        }
      }
      return Object.freeze({
        schemaVersion: INSPECTION_SESSION_SCHEMA_VERSION_INTERNAL,
        recording: recordingStatus(),
        recordingIntervals: snapshotIntervals(),
        valuesTransformed: areValuesTransformedInternal(collector) === true,
        build,
        runtimeId: inspector.runtimeId,
        exportedAt: inspectionNow(),
        models,
        relations: inspector.getRelations(),
        events: collector.getEvents(),
        drops: collector.getDrops(),
        modelInspections: Object.freeze(modelInspections),
        ...(longTermTracker.hasData ? { longTermStats: longTermTracker.buildReport({ limit: LONG_TERM_MAX_SERIES_LIMIT }) } : {}),
      });
    },
  });

  captureOptionByCollector.set(collector, options?.captureValues);
  if (inspector === runtimeInspectorInternal) {
    currentCounts.set(collector, () => ({
      activeModelCount: liveModelCountInternal(),
      disposedModelCount: disposedModels.size,
      bufferedEventCount: eventCount(),
      droppedEventCount,
    }));
  }
  analysisCacheByCollector.set(collector, analysisCache);
  retainedEvents.set(collector, {
    context: liveAnalysisContext,
    scan(visit) {
      for (let index = eventHead; index < events.length; index++) visit(events[index]!);
    },
  });
  retentionByCollector.set(collector, () => ({
    events: eventCount(),
    evictedOperations: evictedOperations.size,
    edgeSources: incomingEdgeCounts.size,
    createdTimestamps: knownCreatedTimestamps.size,
    discoveredBeforeAttach: discoveredBeforeAttachIds.size,
    disposedModels: disposedModels.size,
    recordedHookSites: recordedHookSites.size,
  }));

  if (options?.autoConnect !== false) {
    collector.connect();
  }

  return collector;
}

export function createOfflineInspectionCollectorInternal(
  session: ExportedInspectionSession,
): InspectionCollector {
  if (typeof session !== "object" || session === null || !Array.isArray(session.events)) {
    throw new TypeError("Behavon createOfflineInspectionCollector requires a valid ExportedInspectionSession");
  }
  const rows = session.recordingIntervals;
  if (rows !== undefined && (!Array.isArray(rows) || rows.length > session.events.length ||
    rows.some((row) => !Array.isArray(row) || row.length !== 5 ||
      !Number.isSafeInteger(row[0]) || row[0] < 1 || !Number.isSafeInteger(row[1]) ||
      !Number.isSafeInteger(row[2]) || row[1] > row[2] || !Number.isFinite(row[3]) ||
      (row[4] !== null && !Number.isFinite(row[4]))))) {
    throw new TypeError("Invalid recording intervals");
  }
  if (session.build !== undefined && (!session.build || typeof session.build.mode !== "string" ||
    typeof session.build.version !== "string")) throw new TypeError("Invalid inspection build");
  const version: unknown = session.schemaVersion;
  if (version !== undefined && (!Number.isSafeInteger(version) || (version as number) < 1 ||
    (version as number) > INSPECTION_SESSION_SCHEMA_VERSION_INTERNAL)) {
    throw new TypeError(`Unsupported inspection session schemaVersion: ${JSON.stringify(version) ?? String(version)}`);
  }
  if (session.valuesTransformed !== undefined && typeof session.valuesTransformed !== "boolean") {
    throw new TypeError("Invalid inspection session: valuesTransformed must be a boolean");
  }
  for (const field of ["models", "relations", "drops"] as const) {
    if (session[field] !== undefined && !Array.isArray(session[field])) {
      throw new TypeError(`Invalid inspection session: ${field} must be an array`);
    }
  }
  session.events.forEach((event: unknown, index) => {
    const entry = event as { sequence?: unknown; timestamp?: unknown; type?: unknown; modelId?: unknown } | null;
    if (typeof entry !== "object" || entry === null) {
      throw new TypeError(`Invalid inspection session: events[${index}] must be an object`);
    }
    if (typeof entry.sequence !== "number" || !Number.isFinite(entry.sequence)) {
      throw new TypeError(`Invalid inspection session: events[${index}].sequence must be a number`);
    }
    if (typeof entry.timestamp !== "number" || !Number.isFinite(entry.timestamp)) {
      throw new TypeError(`Invalid inspection session: events[${index}].timestamp must be a number`);
    }
    if (typeof entry.type !== "string") {
      throw new TypeError(`Invalid inspection session: events[${index}].type must be a string`);
    }
    if (entry.modelId !== undefined && typeof entry.modelId !== "number") {
      throw new TypeError(`Invalid inspection session: events[${index}].modelId must be a number`);
    }
  });
  (session.models ?? []).forEach((model: unknown, index) => {
    const entry = model as { id?: unknown; status?: unknown } | null;
    if (typeof entry !== "object" || entry === null) {
      throw new TypeError(`Invalid inspection session: models[${index}] must be an object`);
    }
    if (typeof entry.id !== "number") {
      throw new TypeError(`Invalid inspection session: models[${index}].id must be a number`);
    }
    if (typeof entry.status !== "string") {
      throw new TypeError(`Invalid inspection session: models[${index}].status must be a string`);
    }
  });
  const liveSummaries: ModelSummary[] = [];
  const recordedDisposed: RecordedModelSummary[] = [];
  const recordedDiscoveredBeforeAttach = new Map<ModelId, boolean>();
  for (const model of session.models ?? []) {
    if (typeof model.discoveredBeforeAttach === "boolean") {
      recordedDiscoveredBeforeAttach.set(model.id, model.discoveredBeforeAttach);
    }
    if (model.status === "disposed") {
      recordedDisposed.push(Object.freeze({ ...model }));
    } else {
      liveSummaries.push(Object.freeze({
        id: model.id,
        name: model.name,
        status: model.status,
        createdAt: model.createdAt,
        evaluationCount: model.evaluationCount,
        commitCount: model.commitCount,
        scheduled: model.scheduled,
        evaluating: model.evaluating,
        hasTerminalError: model.hasTerminalError,
      }));
    }
  }
  const inspectionsById = new Map<ModelId, ModelInspection>();
  if (typeof session.modelInspections === "object" && session.modelInspections !== null) {
    for (const [key, detail] of Object.entries(session.modelInspections)) {
      const id = Number(key);
      if (Number.isInteger(id) && detail !== undefined) {
        inspectionsById.set(id, detail);
      }
    }
  }
  const hookNamesById = new Map<ModelId, readonly (string | null)[]>();
  if (typeof session.hookNames === "object" && session.hookNames !== null) {
    for (const [key, list] of Object.entries(session.hookNames)) {
      const id = Number(key);
      if (!Number.isInteger(id) || id < 1 || !Array.isArray(list)) continue;
      hookNamesById.set(
        id,
        Object.freeze(list.map((item) => (typeof item === "string" && item.length > 0 ? item : null))),
      );
    }
  }
  const modelNameById = new Map<ModelId, string>();
  for (const model of session.models ?? []) {
    modelNameById.set(model.id, model.name);
  }
  const allRelations = Object.freeze((session.relations ?? []).slice());
  let replayListener: ((event: InspectionEvent) => void) | undefined;

  const offlineInspector: RuntimeInspector = Object.freeze({
    runtimeId: session.runtimeId ?? "behavon-offline-runtime",
    enabled: true,
    getModels: () => Object.freeze(liveSummaries.slice()),
    getModel: (id: ModelId) => inspectionsById.get(id),
    getHookSites: (id: ModelId): ModelHookSites | undefined => {
      const names = hookNamesById.get(id);
      const modelName = modelNameById.get(id);
      if (names === undefined && modelName === undefined) return undefined;
      return Object.freeze({
        modelId: id,
        ...(modelName !== undefined ? { modelName } : {}),
        stacks: Object.freeze([]),
        ...(names !== undefined ? { names } : {}),
      });
    },
    getRelations: (filterModelId?: ModelId) => {
      if (filterModelId === undefined) return allRelations;
      return Object.freeze(
        allRelations.filter((relation) => {
          switch (relation.kind) {
            case "observation":
              return relation.observerModelId === filterModelId || relation.targetModelId === filterModelId;
            case "port-reference":
              return relation.consumerModelId === filterModelId || relation.targetModelId === filterModelId;
            case "connection":
              return (
                relation.ownerModelId === filterModelId ||
                relation.sourceModelId === filterModelId ||
                relation.destinationModelId === filterModelId
              );
            case "snapshot-channel":
              return (
                relation.ownerModelId === filterModelId ||
                relation.consumerModelIds.includes(filterModelId)
              );
            case "external-store":
              return relation.consumerModelId === filterModelId;
            case "listener":
              return relation.sourceModelId === filterModelId || relation.listenerModelId === filterModelId;
            case "rule-input":
              return relation.sourceModelId === filterModelId || relation.ownerModelId === filterModelId;
          }
        }),
      );
    },
    getModelId: () => undefined,
    subscribe: (listener: (event: InspectionEvent) => void) => {
      replayListener = listener;
      return () => {
        if (replayListener === listener) replayListener = undefined;
      };
    },
  });

  const collector = createInspectionCollectorInternal({
    inspector: offlineInspector,
    autoConnect: true,
    maxEvents: Math.max(1, session.events.length),
    maxDisposedModels: Math.max(DEFAULT_MAX_DISPOSED_MODELS, (session.models?.length ?? 0) + 1),
    captureValues: (value) => value,
  });

  for (const event of session.events) {
    replayListener?.(event);
  }
  collector.disconnect();

  // Merge any pre-recorded disposed models or drop ranges from the exported session snapshot.
  const preservedDrops = Object.freeze([...(session.drops ?? []), ...collector.getDrops()]);
  const existingModels = collector.getModels({ includeDisposed: true });
  const existingIds = new Set(existingModels.map((m) => m.id));
  const extraDisposed = recordedDisposed.filter((d) => !existingIds.has(d.id));

  const restoreDiscoveredFlag = (model: RecordedModelSummary): RecordedModelSummary => {
    const recorded = recordedDiscoveredBeforeAttach.get(model.id);
    if (recorded === undefined || model.discoveredBeforeAttach === recorded) return model;
    return Object.freeze({ ...model, discoveredBeforeAttach: recorded });
  };

  // An offline session is frozen at its export: elapsed times are measured up to `exportedAt`
  // (same clock as the event timestamps), never to the time it is opened.
  const lastEventTimestamp = session.events.length > 0 ? session.events[session.events.length - 1]!.timestamp : 0;
  const offlineReference = typeof session.exportedAt === "number" && Number.isFinite(session.exportedAt)
    ? session.exportedAt
    : lastEventTimestamp;
  const offlineAnalysisContext: AnalysisContext = {
    live: false,
    paused: false,
    defaultReference: () => offlineReference,
    bufferKey: () => "offline",
    memo: new Map(),
    cache: createAnalysisCache(),
  };

  const { recording: _replayRecording, build: _replayBuild, ...replayMethods } = collector;
  const offlineCollector: InspectionCollector = Object.freeze({
    ...replayMethods,
    getRecordingIntervals: () => rows,
    ...(session.build ? { build: session.build } : {}),
    ...(session.recording ? { recording: session.recording } : {}),
    connected: false,
    paused: false,
    connect(): void {
      // Offline replay collectors are immutable snapshots and do not attach to live runtimes.
    },
    pause(): void {
      // Offline replay collectors are immutable snapshots.
    },
    resume(): void {
      // Offline replay collectors are immutable snapshots.
    },
    clear(): void {
      // Offline replay collectors are immutable snapshots.
    },
    getModels(queryOptions?: { readonly includeDisposed?: boolean }): readonly RecordedModelSummary[] {
      const includeDisposed = queryOptions?.includeDisposed ?? true;
      const base = collector.getModels({ includeDisposed }).map(restoreDiscoveredFlag);
      if (!includeDisposed || extraDisposed.length === 0) return Object.freeze(base);
      const merged = [...base, ...extraDisposed.map(restoreDiscoveredFlag)].sort((a, b) => a.id - b.id);
      return Object.freeze(merged);
    },
    getRecordedModel(id: ModelId): RecordedModelSummary | undefined {
      const found = collector.getRecordedModel(id) ?? extraDisposed.find((d) => d.id === id);
      return found === undefined ? undefined : restoreDiscoveredFlag(found);
    },
    getDrops(): readonly DroppedEventRange[] {
      return preservedDrops;
    },
    getDiagnosticsSummary(diagOptions?: DiagnosticsSummaryOptions): DiagnosticsSummary {
      const base = collector.getDiagnosticsSummary(diagOptions);
      let droppedEventCount = 0;
      for (const d of preservedDrops) droppedEventCount += d.count;
      return Object.freeze({
        ...base,
        truncated: preservedDrops.length > 0,
        droppedEventCount,
      });
    },
    getAnomalies(anomalyOptions?: AnomalyQueryOptions): AnomaliesReport {
      return buildAnomaliesReport(offlineCollector, anomalyOptions, offlineAnalysisContext);
    },
    getPendingOperations(pendingOptions?: PendingOperationsQueryOptions): PendingOperationsReport {
      return buildPendingReport(offlineCollector, pendingOptions, offlineAnalysisContext);
    },
    getFailureContext(failureOptions?: FailureContextQueryOptions): FailureContextReport {
      return buildFailureContextReport(offlineCollector, failureOptions, offlineAnalysisContext);
    },
    getPerformanceProfile(profileOptions?: PerformanceProfileOptions): PerformanceProfile {
      return buildPerformanceReport(offlineCollector, profileOptions, offlineAnalysisContext);
    },
    startLongTermStats(): LongTermStatsStatus {
      throw new Error("Long-term stats recording is not supported on an offline session");
    },
    stopLongTermStats(): LongTermStatsStatus {
      throw new Error("Long-term stats recording is not supported on an offline session");
    },
    resetLongTermStats(): LongTermStatsStatus {
      throw new Error("Long-term stats recording is not supported on an offline session");
    },
    getLongTermStatsStatus(): LongTermStatsStatus {
      if (session.longTermStats !== undefined) {
        return Object.freeze({
          ...session.longTermStats.status,
          active: false,
        });
      }
      return Object.freeze({
        active: false,
        runId: `${offlineInspector.runtimeId}:offline`,
        lightweightCapture: true,
        valueCaptureIncludedInOverhead: false,
        totalEventCount: 0,
        excludedPausedCount: 0,
        excludedFilteredCount: 0,
        seriesOverflow: false,
      });
    },
    getLongTermStats(longTermOptions?: LongTermQueryOptions): LongTermStatsReport {
      const limit = Math.max(1, Math.min(LONG_TERM_MAX_SERIES_LIMIT, Math.trunc(numericOption(longTermOptions?.limit, 50))));
      if (session.longTermStats !== undefined) {
        const exported = session.longTermStats;
        return Object.freeze({
          ...exported,
          live: false,
          status: offlineCollector.getLongTermStatsStatus(),
          models: Object.freeze(exported.models.slice(0, limit)),
          signals: Object.freeze(exported.signals.slice(0, limit)),
          slots: Object.freeze(exported.slots.slice(0, limit)),
          effects: Object.freeze(exported.effects.slice(0, limit)),
          io: Object.freeze(exported.io.slice(0, limit)),
        });
      }
      return Object.freeze({
        generatedAt: offlineReference,
        generatedAtWallMs: offlineReference,
        live: false,
        runtimeId: offlineInspector.runtimeId,
        mergedRunCount: 0,
        status: offlineCollector.getLongTermStatsStatus(),
        histogramBoundsMs: LONG_TERM_HISTOGRAM_BOUNDS_MS,
        phases: Object.freeze([]),
        models: Object.freeze([]),
        signals: Object.freeze([]),
        slots: Object.freeze([]),
        effects: Object.freeze([]),
        io: Object.freeze([]),
        resourceTrend: Object.freeze([]),
      });
    },
    setConfig(): InspectionCollectorConfig {
      throw new Error("Cannot change collector configuration on an offline session");
    },
    exportSession(): ExportedInspectionSession {
      return session;
    },
  });
  offlineCollectors.set(offlineCollector, session.valuesTransformed);
  retainedEvents.set(offlineCollector, {
    context: () => offlineAnalysisContext,
    scan: retainedEvents.get(collector)!.scan,
  });
  analysisCacheByCollector.set(offlineCollector, offlineAnalysisContext.cache);
  return offlineCollector;
}
