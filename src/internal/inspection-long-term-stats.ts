import type {
  InspectionEvent,
  LongTermAsyncSeries,
  LongTermDurationStats,
  LongTermEffectSeries,
  LongTermModelSeries,
  LongTermPhaseSeries,
  LongTermQueryOptions,
  LongTermResourceTrendPoint,
  LongTermResourceTrendSummary,
  LongTermSignalSeries,
  LongTermSlotSeries,
  LongTermSpikeSample,
  LongTermStatsReport,
  LongTermStatsStartOptions,
  LongTermStatsStatus,
  ModelId,
  ModelInspection,
  ModelRelation,
  ModelSummary,
  OperationId,
  TransactionKey,
} from "../inspector.js";
import { inspectionNow } from "./runtime-inspection.js";
import { numericOption } from "./inspection-diff.js";

/**
 * 31 finite upper bounds (ms) + 1 overflow bin (> 60,000 ms) = 32 bins total.
 * Bin 0 is dedicated to exact 0 ms (`<= 0`), Bin 1 covers `(0, 0.1] ms` (browser timer resolution floor),
 * and Bins 2..30 progress logarithmically (~5 bins per decade up to 60s).
 */
export const LONG_TERM_HISTOGRAM_BOUNDS_MS: readonly number[] = Object.freeze([
  0,
  0.1,
  0.16,
  0.25,
  0.4,
  0.63,
  1.0,
  1.6,
  2.5,
  4.0,
  6.3,
  10,
  16,
  25,
  40,
  63,
  100,
  160,
  250,
  400,
  630,
  1000,
  1600,
  2500,
  4000,
  6300,
  10000,
  16000,
  25000,
  40000,
  60000,
]);

export const LONG_TERM_BIN_COUNT = LONG_TERM_HISTOGRAM_BOUNDS_MS.length + 1; // 32
const SUB_MS_LAST_BIN_INDEX = 6; // bound 1.0 ms
const MAX_SPIKES_PER_SERIES = 5;
const MAX_SERIES_PER_GROUP = 512;
/** Every series a category can hold: `MAX_SERIES_PER_GROUP` keys and the overflow buckets. `io` keeps one overflow bucket per kind (`future`, `resource`, `external`), so it can hold three; every other category holds one. */
export const LONG_TERM_MAX_SERIES_LIMIT = MAX_SERIES_PER_GROUP + 3;
const MAX_IN_FLIGHT_ENTRIES = 4096;
const MAX_TREND_POINTS = 360;
const DEFAULT_TREND_INTERVAL_MS = 1000;
const OVERFLOW_KEY_SUFFIX = "(overflow)";

function findHistogramBin(durationMs: number): number {
  if (durationMs <= 0) return 0;
  let low = 1;
  let high = LONG_TERM_HISTOGRAM_BOUNDS_MS.length - 1;
  if (durationMs > LONG_TERM_HISTOGRAM_BOUNDS_MS[high]!) {
    return LONG_TERM_HISTOGRAM_BOUNDS_MS.length;
  }
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (durationMs <= LONG_TERM_HISTOGRAM_BOUNDS_MS[mid]!) {
      high = mid;
    } else {
      low = mid + 1;
    }
  }
  return low;
}

interface MutableDurationAccumulator {
  count: number;
  sumMs: number;
  sumSqMs: number;
  minMs: number;
  maxMs: number;
  readonly bins: number[];
  readonly spikes: LongTermSpikeSample[];
}

function createDurationAccumulator(): MutableDurationAccumulator {
  return {
    count: 0,
    sumMs: 0,
    sumSqMs: 0,
    minMs: Number.POSITIVE_INFINITY,
    maxMs: Number.NEGATIVE_INFINITY,
    bins: new Array<number>(LONG_TERM_BIN_COUNT).fill(0),
    spikes: [],
  };
}

function insertSpike(spikes: LongTermSpikeSample[], candidate: LongTermSpikeSample): void {
  if (
    spikes.length >= MAX_SPIKES_PER_SERIES
    && candidate.durationMs <= spikes[spikes.length - 1]!.durationMs
  ) {
    return;
  }
  const existingIdx = spikes.findIndex(
    (s) => s.runtimeId === candidate.runtimeId && s.sequence === candidate.sequence,
  );
  if (existingIdx >= 0) {
    if (candidate.durationMs <= spikes[existingIdx]!.durationMs) return;
    spikes.splice(existingIdx, 1);
  }
  spikes.push(Object.freeze(candidate));
  spikes.sort((a, b) => b.durationMs - a.durationMs || b.wallTimeMs - a.wallTimeMs);
  if (spikes.length > MAX_SPIKES_PER_SERIES) {
    spikes.length = MAX_SPIKES_PER_SERIES;
  }
}

function addDurationSample(
  acc: MutableDurationAccumulator,
  rawDurationMs: number,
  spikeMeta?: Omit<LongTermSpikeSample, "durationMs">,
): void {
  if (!Number.isFinite(rawDurationMs)) return;
  const value = Math.max(0, rawDurationMs);
  acc.count += 1;
  acc.sumMs += value;
  acc.sumSqMs += value * value;
  if (value < acc.minMs) acc.minMs = value;
  if (value > acc.maxMs) acc.maxMs = value;
  const bin = findHistogramBin(value);
  acc.bins[bin] = (acc.bins[bin] ?? 0) + 1;
  if (spikeMeta !== undefined) {
    insertSpike(acc.spikes, { durationMs: value, ...spikeMeta });
  }
}

function estimateHistogramQuantile(
  bins: readonly number[],
  totalCount: number,
  fraction: number,
  minMs: number,
  maxMs: number,
): number {
  if (totalCount <= 1 || minMs === maxMs) return minMs;
  const targetRank = Math.max(1, fraction * totalCount);
  let cumulative = 0;
  for (let i = 0; i < bins.length; i += 1) {
    const bucketCount = bins[i] ?? 0;
    if (bucketCount <= 0) continue;
    if (cumulative + bucketCount >= targetRank) {
      if (i === 0) return 0;
      const lower = LONG_TERM_HISTOGRAM_BOUNDS_MS[i - 1]!;
      const upper = i < LONG_TERM_HISTOGRAM_BOUNDS_MS.length
        ? LONG_TERM_HISTOGRAM_BOUNDS_MS[i]!
        : Math.max(maxMs, lower);
      const posInBin = (targetRank - cumulative) / bucketCount;
      const interpolated = lower + (upper - lower) * Math.min(1, Math.max(0, posInBin));
      return Math.min(maxMs, Math.max(minMs, interpolated));
    }
    cumulative += bucketCount;
  }
  return maxMs;
}

function freezeDurationStats(acc: MutableDurationAccumulator): LongTermDurationStats {
  const bins = Object.freeze(acc.bins.slice());
  if (acc.count === 0) {
    return Object.freeze({
      count: 0,
      totalMs: 0,
      sumSqMs: 0,
      subResolutionCount: 0,
      subMillisecondCount: 0,
      bins,
      spikes: Object.freeze([]),
    });
  }
  const subResolutionCount = (acc.bins[0] ?? 0) + (acc.bins[1] ?? 0);
  let subMillisecondCount = 0;
  for (let i = 0; i <= SUB_MS_LAST_BIN_INDEX; i += 1) {
    subMillisecondCount += acc.bins[i] ?? 0;
  }
  const meanMs = acc.sumMs / acc.count;
  const variance = acc.count > 1 ? Math.max(0, acc.sumSqMs / acc.count - meanMs * meanMs) : 0;
  const stdDevMs = Math.sqrt(variance);
  const minMs = acc.minMs;
  const maxMs = acc.maxMs;
  const p50Ms = acc.count === 1 ? minMs : estimateHistogramQuantile(acc.bins, acc.count, 0.5, minMs, maxMs);
  const p90Ms = acc.count === 1 ? minMs : estimateHistogramQuantile(acc.bins, acc.count, 0.9, minMs, maxMs);
  const p95Ms = acc.count === 1 ? minMs : estimateHistogramQuantile(acc.bins, acc.count, 0.95, minMs, maxMs);

  return Object.freeze({
    count: acc.count,
    totalMs: acc.sumMs,
    sumSqMs: acc.sumSqMs,
    minMs,
    maxMs,
    meanMs,
    stdDevMs,
    p50Ms,
    p90Ms,
    p95Ms,
    subResolutionCount,
    subMillisecondCount,
    bins,
    spikes: Object.freeze(acc.spikes.slice()),
  });
}

function thawDurationStats(stats: LongTermDurationStats): MutableDurationAccumulator {
  const bins = new Array<number>(LONG_TERM_BIN_COUNT).fill(0);
  for (let i = 0; i < Math.min(LONG_TERM_BIN_COUNT, stats.bins.length); i += 1) {
    bins[i] = stats.bins[i] ?? 0;
  }
  return {
    count: stats.count,
    sumMs: stats.totalMs,
    sumSqMs: stats.sumSqMs,
    minMs: stats.count > 0 ? (stats.minMs ?? 0) : Number.POSITIVE_INFINITY,
    maxMs: stats.count > 0 ? (stats.maxMs ?? 0) : Number.NEGATIVE_INFINITY,
    bins,
    spikes: [...stats.spikes],
  };
}

export function mergeDurationStats(
  left: LongTermDurationStats,
  right: LongTermDurationStats,
): LongTermDurationStats {
  if (left.count === 0) return right;
  if (right.count === 0) return left;
  const merged = thawDurationStats(left);
  merged.count += right.count;
  merged.sumMs += right.totalMs;
  merged.sumSqMs += right.sumSqMs;
  if (right.minMs !== undefined && right.minMs < merged.minMs) merged.minMs = right.minMs;
  if (right.maxMs !== undefined && right.maxMs > merged.maxMs) merged.maxMs = right.maxMs;
  for (let i = 0; i < Math.min(LONG_TERM_BIN_COUNT, right.bins.length); i += 1) {
    merged.bins[i] = (merged.bins[i] ?? 0) + (right.bins[i] ?? 0);
  }
  for (const spike of right.spikes) {
    insertSpike(merged.spikes, spike);
  }
  return freezeDurationStats(merged);
}

function setBoundedMap<K, V>(map: Map<K, V>, key: K, value: V): void {
  if (!map.has(key) && map.size >= MAX_IN_FLIGHT_ENTRIES) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  map.set(key, value);
}

function compactTrendPoints(points: LongTermResourceTrendPoint[]): LongTermResourceTrendPoint[] {
  if (points.length <= MAX_TREND_POINTS) return points;
  const compacted: LongTermResourceTrendPoint[] = [];
  for (let i = 0; i < points.length; i += 2) {
    const a = points[i]!;
    const b = points[i + 1];
    if (b === undefined) {
      compacted.push(a);
    } else {
      // Keep the later timestamp and peak counts of the merged pair so leak spikes/growth never disappear.
      compacted.push(Object.freeze({
        wallTimeMs: b.wallTimeMs,
        liveModels: Math.max(a.liveModels, b.liveModels),
        activeConnections: Math.max(a.activeConnections, b.activeConnections),
        snapshotSubscribers: Math.max(a.snapshotSubscribers, b.snapshotSubscribers),
        pendingFutures: Math.max(a.pendingFutures, b.pendingFutures),
        openResources: Math.max(a.openResources, b.openResources),
        openTransactions: Math.max(a.openTransactions, b.openTransactions),
      }));
    }
  }
  return compacted;
}

export function summarizeResourceTrend(
  points: readonly LongTermResourceTrendPoint[],
): LongTermResourceTrendSummary | undefined {
  if (points.length === 0) return undefined;
  const first = points[0]!;
  const last = points[points.length - 1]!;
  let peakModels = 0;
  let peakConnections = 0;
  let peakSubscribers = 0;
  let peakFutures = 0;
  let peakResources = 0;
  let peakTransactions = 0;
  for (const pt of points) {
    if (pt.liveModels > peakModels) peakModels = pt.liveModels;
    if (pt.activeConnections > peakConnections) peakConnections = pt.activeConnections;
    if (pt.snapshotSubscribers > peakSubscribers) peakSubscribers = pt.snapshotSubscribers;
    if (pt.pendingFutures > peakFutures) peakFutures = pt.pendingFutures;
    if (pt.openResources > peakResources) peakResources = pt.openResources;
    if (pt.openTransactions > peakTransactions) peakTransactions = pt.openTransactions;
  }
  return Object.freeze({
    sampleCount: points.length,
    firstWallTimeMs: first.wallTimeMs,
    lastWallTimeMs: last.wallTimeMs,
    baseline: first,
    current: last,
    peak: Object.freeze({
      wallTimeMs: last.wallTimeMs,
      liveModels: peakModels,
      activeConnections: peakConnections,
      snapshotSubscribers: peakSubscribers,
      pendingFutures: peakFutures,
      openResources: peakResources,
      openTransactions: peakTransactions,
    }),
    netDelta: Object.freeze({
      liveModels: last.liveModels - first.liveModels,
      activeConnections: last.activeConnections - first.activeConnections,
      snapshotSubscribers: last.snapshotSubscribers - first.snapshotSubscribers,
      pendingFutures: last.pendingFutures - first.pendingFutures,
      openResources: last.openResources - first.openResources,
      openTransactions: last.openTransactions - first.openTransactions,
    }),
  });
}

export interface LongTermRuntimeProbe {
  readonly runtimeId: string;
  readonly getModels: () => readonly ModelSummary[];
  readonly getModel?: (id: ModelId) => ModelInspection | undefined;
  readonly getRelations: () => readonly ModelRelation[];
  readonly getFullCaptureActive: () => boolean;
  readonly nowWallMs?: () => number;
}

interface MutableModelSeries {
  readonly key: string;
  modelName: string;
  lastModelId?: ModelId;
  evaluations: number;
  commits: number;
  wastedCommits: number;
  retries: number;
  errors: number;
  readonly evaluationMs: MutableDurationAccumulator;
}

interface MutableSignalSeries {
  readonly key: string;
  readonly modelPath: string;
  readonly signal: string;
  lastModelId?: ModelId;
  invocations: number;
  thrown: number;
  deliveries: number;
  readonly signalMs: MutableDurationAccumulator;
}

interface MutableSlotSeries {
  readonly key: string;
  readonly modelPath: string;
  readonly slot: string;
  lastModelId?: ModelId;
  deliveries: number;
  thrown: number;
  readonly slotMs: MutableDurationAccumulator;
}

interface MutableEffectSeries {
  readonly key: string;
  readonly modelPath: string;
  readonly hookIndex: number;
  readonly phase: "setup" | "cleanup";
  lastModelId?: ModelId;
  errors: number;
  readonly effectMs: MutableDurationAccumulator;
}

interface MutableAsyncSeries {
  readonly key: string;
  readonly kind: "future" | "resource" | "external";
  readonly targetLabel: string;
  readonly modelPath?: string;
  readonly hookIndex?: number;
  lastModelId?: ModelId;
  started: number;
  succeeded: number;
  failed: number;
  cancelled: number;
  readonly waitMs: MutableDurationAccumulator;
}

export interface LongTermStatsTracker {
  readonly active: boolean;
  readonly lightweightCapture: boolean;
  readonly hasData: boolean;
  start(options?: LongTermStatsStartOptions): LongTermStatsStatus;
  stop(): LongTermStatsStatus;
  reset(): LongTermStatsStatus;
  getStatus(): LongTermStatsStatus;
  recordEvent(event: InspectionEvent): void;
  recordExcluded(reason: "paused" | "filtered", event?: InspectionEvent): void;
  sampleTrendNow(): void;
  buildReport(options?: LongTermQueryOptions): LongTermStatsReport;
}

let globalLongTermRunSeq = 0;

function allocateLongTermRunId(runtimeId: string, wallMs: number): string {
  globalLongTermRunSeq += 1;
  const nonce =
    typeof globalThis.crypto?.randomUUID === "function"
      ? globalThis.crypto.randomUUID().slice(0, 8)
      : Math.floor(Math.random() * 0xffffffff)
          .toString(16)
          .padStart(8, "0");
  return `${runtimeId}:lt-${Math.trunc(wallMs).toString(36)}-${globalLongTermRunSeq}-${nonce}`;
}

export function createLongTermStatsTracker(probe: LongTermRuntimeProbe): LongTermStatsTracker {
  const wallNow = probe.nowWallMs ?? (() => Date.now());
  let active = false;
  let lightweightCapture = true;
  let runId = allocateLongTermRunId(probe.runtimeId, wallNow());
  let startedAtWallMs: number | undefined;
  let updatedAtWallMs: number | undefined;
  let stoppedAtWallMs: number | undefined;
  let totalEventCount = 0;
  let excludedPausedCount = 0;
  let excludedFilteredCount = 0;
  let seriesOverflow = false;
  let captureValuesObservedDuringRun = false;

  // Bounded runtime tracking maps (cleaned up immediately on completion / disposal)
  const lineageByModelId = new Map<ModelId, string>();
  const nameByModelId = new Map<ModelId, string>();
  const firstCommitPending = new Set<ModelId>();
  let topologyDirty = false;
  // Mirror of the live observation topology so a creation or first commit re-derives only the lineages it can
  // change (REVIEW-120). It is kept from every event, recorded or excluded, and applied when topologyDirty is
  // consumed, which is when the full re-seed used to read the runtime.
  const liveNameByModelId = new Map<ModelId, string>();
  const observedTargetsByObserver = new Map<ModelId, readonly ModelId[]>();
  const observersByTarget = new Map<ModelId, Set<ModelId>>();
  const parentByChild = new Map<ModelId, ModelId>();
  const childrenByParent = new Map<ModelId, Set<ModelId>>();
  const staleObservers = new Set<ModelId>();
  const lineageStale = new Set<ModelId>();
  const evaluatingModelByOp = new Map<OperationId, ModelId>();
  const inFlightSignals = new Map<OperationId, MutableSignalSeries>();
  const inFlightTransactions = new Map<TransactionKey, number>();
  const inFlightFutures = new Map<string, { seriesKey: string; startedAt: number; modelId: ModelId }>();
  const inFlightResources = new Map<string, { seriesKey: string; startedAt: number; modelId: ModelId }>();
  const inFlightExternalOps = new Map<string, { seriesKey: string; label: string; startedAt: number }>();
  const openResourceIds = new Set<string>();
  let waitingSchedules: number[] = [];

  // Aggregated series maps (bounded to MAX_SERIES_PER_GROUP)
  let flushMs = createDurationAccumulator();
  let scheduleLatencyMs = createDurationAccumulator();
  let transactionLockMs = createDurationAccumulator();
  let flushCount = 0;
  let scheduledModelTotal = 0;
  let committedTransactions = 0;
  let rolledBackTransactions = 0;

  const modelSeries = new Map<string, MutableModelSeries>();
  const signalSeries = new Map<string, MutableSignalSeries>();
  const slotSeries = new Map<string, MutableSlotSeries>();
  const effectSeries = new Map<string, MutableEffectSeries>();
  const asyncSeries = new Map<string, MutableAsyncSeries>();
  let trendPoints: LongTermResourceTrendPoint[] = [];
  let lastTrendSampleWallMs = 0;

  const clearAllAccumulators = (): void => {
    startedAtWallMs = undefined;
    updatedAtWallMs = undefined;
    stoppedAtWallMs = undefined;
    totalEventCount = 0;
    excludedPausedCount = 0;
    excludedFilteredCount = 0;
    seriesOverflow = false;
    captureValuesObservedDuringRun = false;

    lineageByModelId.clear();
    nameByModelId.clear();
    firstCommitPending.clear();
    topologyDirty = false;
    clearTopologyMirror();
    evaluatingModelByOp.clear();
    inFlightSignals.clear();
    inFlightTransactions.clear();
    inFlightFutures.clear();
    inFlightResources.clear();
    inFlightExternalOps.clear();
    openResourceIds.clear();
    waitingSchedules = [];

    flushMs = createDurationAccumulator();
    scheduleLatencyMs = createDurationAccumulator();
    transactionLockMs = createDurationAccumulator();
    flushCount = 0;
    scheduledModelTotal = 0;
    committedTransactions = 0;
    rolledBackTransactions = 0;

    modelSeries.clear();
    signalSeries.clear();
    slotSeries.clear();
    effectSeries.clear();
    asyncSeries.clear();
    trendPoints = [];
    lastTrendSampleWallMs = 0;
  };

  function clearTopologyMirror(): void {
    liveNameByModelId.clear();
    observedTargetsByObserver.clear();
    observersByTarget.clear();
    parentByChild.clear();
    childrenByParent.clear();
    staleObservers.clear();
    lineageStale.clear();
  }

  const lineageFromParents = (id: ModelId): string => {
    const parts: string[] = [];
    const seen = new Set<ModelId>();
    let cursor: ModelId | undefined = id;
    while (cursor !== undefined && !seen.has(cursor)) {
      seen.add(cursor);
      parts.push(nameByModelId.get(cursor) ?? `Model#${cursor}`);
      cursor = parentByChild.get(cursor);
    }
    parts.reverse();
    return parts.join(" > ");
  };

  // The relation list is ordered by observer id, so the last observer of a target wins: the largest id.
  const recomputeParent = (target: ModelId): void => {
    let parent: ModelId | undefined;
    for (const observer of observersByTarget.get(target) ?? []) {
      if (parent === undefined || observer > parent) parent = observer;
    }
    const previous = parentByChild.get(target);
    if (previous === parent) return;
    if (previous !== undefined) {
      const siblings = childrenByParent.get(previous);
      siblings?.delete(target);
      if (siblings?.size === 0) childrenByParent.delete(previous);
    }
    if (parent === undefined) {
      parentByChild.delete(target);
    } else {
      parentByChild.set(target, parent);
      let children = childrenByParent.get(parent);
      if (children === undefined) {
        children = new Set();
        childrenByParent.set(parent, children);
      }
      children.add(target);
    }
    lineageStale.add(target);
  };

  const setObservedTargets = (observer: ModelId, targets: readonly ModelId[], changed: Set<ModelId>): void => {
    for (const target of observedTargetsByObserver.get(observer) ?? []) {
      const observers = observersByTarget.get(target);
      observers?.delete(observer);
      if (observers?.size === 0) observersByTarget.delete(target);
      changed.add(target);
    }
    if (targets.length === 0) {
      observedTargetsByObserver.delete(observer);
      return;
    }
    observedTargetsByObserver.set(observer, targets);
    for (const target of targets) {
      let observers = observersByTarget.get(target);
      if (observers === undefined) {
        observers = new Set();
        observersByTarget.set(target, observers);
      }
      observers.add(observer);
      changed.add(target);
    }
  };

  // Reads every live Model and relation once: at start and reset, or when the probe cannot read one Model.
  const seedLiveTopology = (): void => {
    topologyDirty = false;
    const models = probe.getModels();
    const relations = probe.getRelations();
    clearTopologyMirror();
    for (const model of models) {
      nameByModelId.set(model.id, model.name);
      liveNameByModelId.set(model.id, model.name);
    }
    const targetsByObserver = new Map<ModelId, ModelId[]>();
    for (const rel of relations) {
      if (rel.kind === "observation" && rel.relationStatus !== "ended") {
        let targets = targetsByObserver.get(rel.observerModelId);
        if (targets === undefined) {
          targets = [];
          targetsByObserver.set(rel.observerModelId, targets);
        }
        targets.push(rel.targetModelId);
      }
    }
    const changed = new Set<ModelId>();
    for (const [observer, targets] of targetsByObserver) setObservedTargets(observer, targets, changed);
    for (const target of changed) recomputeParent(target);
    lineageStale.clear();
    for (const model of models) {
      lineageByModelId.set(model.id, lineageFromParents(model.id));
    }
  };

  // Gives the same lineages as seedLiveTopology would at this moment, re-reading only the observers that
  // committed or were disposed since the last derivation and re-deriving only the lineages that can differ.
  const refreshLiveTopology = (): void => {
    const getModel = probe.getModel;
    if (getModel === undefined) {
      seedLiveTopology();
      return;
    }
    topologyDirty = false;
    const changed = new Set<ModelId>();
    for (const observer of staleObservers) {
      const detail = getModel(observer);
      const targets: ModelId[] = [];
      if (detail !== undefined) {
        for (const hook of detail.hooks) {
          if (hook.kind === "model" && hook.relationStatus !== "ended") targets.push(hook.targetModelId);
        }
      }
      setObservedTargets(observer, targets, changed);
    }
    staleObservers.clear();
    for (const target of changed) recomputeParent(target);
    if (lineageStale.size === 0) return;
    const affected: ModelId[] = [];
    const visited = new Set<ModelId>();
    const stack = [...lineageStale];
    lineageStale.clear();
    while (stack.length > 0) {
      const id = stack.pop()!;
      if (visited.has(id)) continue;
      visited.add(id);
      affected.push(id);
      for (const child of childrenByParent.get(id) ?? []) stack.push(child);
    }
    for (const id of affected) {
      const name = liveNameByModelId.get(id);
      if (name !== undefined) nameByModelId.set(id, name);
    }
    for (const id of affected) {
      if (liveNameByModelId.has(id)) lineageByModelId.set(id, lineageFromParents(id));
    }
  };

  // Keeps the mirror in step for every event, including those excluded from the statistics.
  const trackTopology = (event: InspectionEvent): void => {
    switch (event.type) {
      case "model-created":
        liveNameByModelId.set(event.modelId, event.modelName);
        lineageStale.add(event.modelId);
        break;
      case "model-committed":
        staleObservers.add(event.modelId);
        break;
      case "model-disposed": {
        liveNameByModelId.delete(event.modelId);
        staleObservers.add(event.modelId);
        lineageStale.delete(event.modelId);
        observersByTarget.delete(event.modelId);
        const parent = parentByChild.get(event.modelId);
        if (parent !== undefined) {
          parentByChild.delete(event.modelId);
          const siblings = childrenByParent.get(parent);
          siblings?.delete(event.modelId);
          if (siblings?.size === 0) childrenByParent.delete(parent);
        }
        break;
      }
      default:
        break;
    }
  };

  const seedInitialOpenResources = (): void => {
    if (probe.getModel === undefined) return;
    for (const model of probe.getModels()) {
      if (model.status === "disposed") continue;
      const detail = probe.getModel(model.id);
      if (detail === undefined) continue;
      for (const hook of detail.hooks) {
        if (
          hook.kind === "resource" &&
          (hook.snapshot.phase === "open" || hook.snapshot.phase === "closing")
        ) {
          openResourceIds.add(`${model.id}:${hook.index}`);
        }
      }
    }
  };

  const releaseModelAsyncEntries = (modelId: ModelId): void => {
    for (const [key, entry] of inFlightFutures) {
      if (entry.modelId === modelId) inFlightFutures.delete(key);
    }
    for (const [key, entry] of inFlightResources) {
      if (entry.modelId === modelId) inFlightResources.delete(key);
    }
    for (const key of openResourceIds) {
      if (key.startsWith(`${modelId}:`)) openResourceIds.delete(key);
    }
  };

  const resolveModelPath = (modelId: ModelId, fallbackName?: string): string => {
    if (topologyDirty) {
      refreshLiveTopology();
    }
    const known = lineageByModelId.get(modelId);
    if (known !== undefined) return known;
    const name = fallbackName ?? nameByModelId.get(modelId) ?? `Model#${modelId}`;
    nameByModelId.set(modelId, name);
    lineageByModelId.set(modelId, name);
    // The next derivation replaces this fallback when the Model is live, as the full re-seed did.
    lineageStale.add(modelId);
    return name;
  };

  const resolveBoundedKey = <V>(map: Map<string, V>, key: string, fallbackKey: string): string => {
    if (map.has(key) || map.size < MAX_SERIES_PER_GROUP) return key;
    seriesOverflow = true;
    return fallbackKey;
  };

  const getOrCreateModelSeries = (modelId: ModelId, modelName?: string): MutableModelSeries => {
    const rawPath = resolveModelPath(modelId, modelName);
    const key = resolveBoundedKey(modelSeries, rawPath, `models :: ${OVERFLOW_KEY_SUFFIX}`);
    let entry = modelSeries.get(key);
    if (entry === undefined) {
      entry = {
        key,
        modelName: key.endsWith(OVERFLOW_KEY_SUFFIX) ? OVERFLOW_KEY_SUFFIX : (modelName ?? nameByModelId.get(modelId) ?? rawPath),
        lastModelId: modelId,
        evaluations: 0,
        commits: 0,
        wastedCommits: 0,
        retries: 0,
        errors: 0,
        evaluationMs: createDurationAccumulator(),
      };
      modelSeries.set(key, entry);
    }
    entry.lastModelId = modelId;
    return entry;
  };

  const getOrCreateAsyncSeries = (
    kind: "future" | "resource" | "external",
    rawKey: string,
    targetLabel: string,
    modelPath?: string,
    hookIndex?: number,
    modelId?: ModelId,
  ): MutableAsyncSeries => {
    const key = resolveBoundedKey(asyncSeries, rawKey, `${kind} :: ${OVERFLOW_KEY_SUFFIX}`);
    let entry = asyncSeries.get(key);
    if (entry === undefined) {
      entry = {
        key,
        kind,
        targetLabel: key.endsWith(OVERFLOW_KEY_SUFFIX) ? `${kind} ${OVERFLOW_KEY_SUFFIX}` : targetLabel,
        ...(modelPath !== undefined ? { modelPath } : {}),
        ...(hookIndex !== undefined ? { hookIndex } : {}),
        ...(modelId !== undefined ? { lastModelId: modelId } : {}),
        started: 0,
        succeeded: 0,
        failed: 0,
        cancelled: 0,
        waitMs: createDurationAccumulator(),
      };
      asyncSeries.set(key, entry);
    }
    if (modelId !== undefined) entry.lastModelId = modelId;
    return entry;
  };

  const captureTrendSample = (nowMs: number, force = false): void => {
    if (!force && nowMs - lastTrendSampleWallMs < DEFAULT_TREND_INTERVAL_MS) return;
    lastTrendSampleWallMs = nowMs;
    const liveModels = probe.getModels().filter((m) => m.status !== "disposed").length;
    const relations = probe.getRelations();
    let activeConnections = 0;
    let snapshotSubscribers = 0;
    for (const rel of relations) {
      if (rel.kind === "connection" && (rel.status === "active" || rel.status === "manual")) {
        activeConnections += 1;
      } else if (rel.kind === "snapshot-channel") {
        snapshotSubscribers += rel.subscriberCount;
      }
    }
    trendPoints.push(Object.freeze({
      wallTimeMs: nowMs,
      liveModels,
      activeConnections,
      snapshotSubscribers,
      pendingFutures: inFlightFutures.size,
      openResources: openResourceIds.size,
      openTransactions: inFlightTransactions.size,
    }));
    if (trendPoints.length > MAX_TREND_POINTS) {
      trendPoints = compactTrendPoints(trendPoints);
    }
  };

  const getStatus = (): LongTermStatsStatus =>
    Object.freeze({
      active,
      runId,
      lightweightCapture,
      valueCaptureIncludedInOverhead: captureValuesObservedDuringRun,
      ...(startedAtWallMs !== undefined ? { startedAtWallMs } : {}),
      ...(updatedAtWallMs !== undefined ? { updatedAtWallMs } : {}),
      ...(stoppedAtWallMs !== undefined ? { stoppedAtWallMs } : {}),
      totalEventCount,
      excludedPausedCount,
      excludedFilteredCount,
      seriesOverflow,
    });

  return {
    get active(): boolean {
      return active;
    },
    get lightweightCapture(): boolean {
      return lightweightCapture;
    },
    get hasData(): boolean {
      return active || totalEventCount > 0 || startedAtWallMs !== undefined;
    },
    getStatus,
    start(options?: LongTermStatsStartOptions): LongTermStatsStatus {
      if (options?.reset === true) {
        clearAllAccumulators();
      }
      if (options?.lightweightCapture !== undefined) {
        lightweightCapture = options.lightweightCapture === true;
      }
      const nowMs = wallNow();
      if (!active) {
        if (startedAtWallMs === undefined) {
          runId = allocateLongTermRunId(probe.runtimeId, nowMs);
          startedAtWallMs = nowMs;
        }
        stoppedAtWallMs = undefined;
        active = true;
        seedLiveTopology();
        seedInitialOpenResources();
      }
      if (!lightweightCapture && probe.getFullCaptureActive()) {
        captureValuesObservedDuringRun = true;
      }
      updatedAtWallMs = nowMs;
      captureTrendSample(nowMs, true);
      return getStatus();
    },
    stop(): LongTermStatsStatus {
      if (active) {
        const nowMs = wallNow();
        captureTrendSample(nowMs, true);
        active = false;
        stoppedAtWallMs = nowMs;
        updatedAtWallMs = nowMs;
      }
      return getStatus();
    },
    reset(): LongTermStatsStatus {
      const wasActive = active;
      active = false;
      clearAllAccumulators();
      const resetNowMs = wallNow();
      runId = allocateLongTermRunId(probe.runtimeId, resetNowMs);
      if (wasActive) {
        startedAtWallMs = resetNowMs;
        updatedAtWallMs = resetNowMs;
        active = true;
        if (!lightweightCapture && probe.getFullCaptureActive()) {
          captureValuesObservedDuringRun = true;
        }
        seedLiveTopology();
        seedInitialOpenResources();
        captureTrendSample(resetNowMs, true);
      }
      return getStatus();
    },
    recordExcluded(reason: "paused" | "filtered", event?: InspectionEvent): void {
      if (!active) return;
      if (event !== undefined) {
        trackTopology(event);
        // Exclusion suppresses execution samples, not the lifetime of tracked entities.
        switch (event.type) {
          case "model-disposed":
            releaseModelAsyncEntries(event.modelId);
            firstCommitPending.delete(event.modelId);
            lineageByModelId.delete(event.modelId);
            nameByModelId.delete(event.modelId);
            break;
          case "transaction-started":
            if (!event.nested) setBoundedMap(inFlightTransactions, event.transactionKey, event.timestamp);
            break;
          case "transaction-committed":
          case "transaction-rolledback":
            inFlightTransactions.delete(event.transactionKey);
            break;
          case "future-transition": {
            const key = `${event.modelId}:${event.hookIndex}:${String(event.runKey)}`;
            if (event.transition === "started") {
              setBoundedMap(inFlightFutures, key, { seriesKey: "", startedAt: event.timestamp, modelId: event.modelId });
            } else if (event.transition !== "pending" && event.transition !== "late-rejection") {
              inFlightFutures.delete(key);
            }
            break;
          }
          case "resource-transition": {
            const key = `${event.modelId}:${event.hookIndex}`;
            if (event.transition === "open-requested" || event.transition === "close-requested") {
              setBoundedMap(inFlightResources, key, { seriesKey: "", startedAt: event.timestamp, modelId: event.modelId });
            } else if (
              event.transition === "opened" || event.transition === "closed"
              || event.transition === "open-failed" || event.transition === "close-failed"
              || event.transition === "aborted" || event.transition === "lost"
            ) {
              inFlightResources.delete(key);
              if (event.transition === "opened") openResourceIds.add(key);
              else openResourceIds.delete(key);
            }
            break;
          }
          default:
            break;
        }
      }
      if (reason === "paused") excludedPausedCount += 1;
      else excludedFilteredCount += 1;
    },
    sampleTrendNow(): void {
      if (!active) return;
      const nowMs = wallNow();
      updatedAtWallMs = nowMs;
      captureTrendSample(nowMs, true);
    },
    recordEvent(event: InspectionEvent): void {
      if (!active) return;
      const nowMs = wallNow();
      updatedAtWallMs = nowMs;
      totalEventCount += 1;
      if (!lightweightCapture && probe.getFullCaptureActive()) {
        captureValuesObservedDuringRun = true;
      }

      trackTopology(event);
      switch (event.type) {
        case "model-created": {
          nameByModelId.set(event.modelId, event.modelName);
          firstCommitPending.add(event.modelId);
          const parentModelId = event.parentOperationId !== undefined
            ? evaluatingModelByOp.get(event.parentOperationId)
            : undefined;
          const lineage = parentModelId !== undefined
            ? `${resolveModelPath(parentModelId)} > ${event.modelName}`
            : event.modelName;
          lineageByModelId.set(event.modelId, lineage);
          lineageStale.add(event.modelId);
          topologyDirty = true;
          break;
        }
        case "model-disposed": {
          firstCommitPending.delete(event.modelId);
          // Ensure model exists in series if evaluated, then sweep per-model in-flight maps to keep O(live) memory
          releaseModelAsyncEntries(event.modelId);
          lineageByModelId.delete(event.modelId);
          nameByModelId.delete(event.modelId);
          break;
        }
        case "model-scheduled": {
          if (waitingSchedules.length < MAX_IN_FLIGHT_ENTRIES) {
            waitingSchedules.push(event.timestamp);
          }
          break;
        }
        case "flush-started": {
          flushCount += 1;
          scheduledModelTotal += event.scheduledCount;
          for (const scheduledAt of waitingSchedules) {
            addDurationSample(scheduleLatencyMs, Math.max(0, event.timestamp - scheduledAt), {
              wallTimeMs: nowMs,
              runtimeTimestamp: event.timestamp,
              runtimeId: event.runtimeId,
              sequence: event.sequence,
              operationId: event.operationId,
              label: "schedule -> flush",
            });
          }
          waitingSchedules = [];
          break;
        }
        case "flush-completed": {
          addDurationSample(flushMs, event.durationMs, {
            wallTimeMs: nowMs,
            runtimeTimestamp: event.timestamp,
            runtimeId: event.runtimeId,
            sequence: event.sequence,
            operationId: event.operationId,
            label: "Scheduler flush",
          });
          break;
        }
        case "evaluation-started": {
          nameByModelId.set(event.modelId, event.modelName);
          setBoundedMap(evaluatingModelByOp, event.operationId, event.modelId);
          const series = getOrCreateModelSeries(event.modelId, event.modelName);
          series.evaluations += 1;
          break;
        }
        case "evaluation-completed": {
          evaluatingModelByOp.delete(event.operationId);
          const series = getOrCreateModelSeries(event.modelId, event.modelName);
          if (event.outcome === "retry") series.retries += 1;
          if (event.outcome === "error") series.errors += 1;
          addDurationSample(series.evaluationMs, event.durationMs, {
            wallTimeMs: nowMs,
            runtimeTimestamp: event.timestamp,
            runtimeId: event.runtimeId,
            sequence: event.sequence,
            operationId: event.operationId,
            modelId: event.modelId,
            label: `${series.key} evaluation`,
          });
          break;
        }
        case "model-committed": {
          if (firstCommitPending.delete(event.modelId)) {
            topologyDirty = true;
          }
          const series = getOrCreateModelSeries(event.modelId, event.modelName);
          series.commits += 1;
          if (!event.outputChanged) series.wastedCommits += 1;
          break;
        }
        case "signal-invoked": {
          const modelPath = resolveModelPath(event.modelId);
          const rawKey = `${modelPath} :: Signal:${event.signal}`;
          const key = resolveBoundedKey(signalSeries, rawKey, `signals :: ${OVERFLOW_KEY_SUFFIX}`);
          let series = signalSeries.get(key);
          if (series === undefined) {
            series = {
              key,
              modelPath: key.endsWith(OVERFLOW_KEY_SUFFIX) ? OVERFLOW_KEY_SUFFIX : modelPath,
              signal: key.endsWith(OVERFLOW_KEY_SUFFIX) ? OVERFLOW_KEY_SUFFIX : event.signal,
              lastModelId: event.modelId,
              invocations: 0,
              thrown: 0,
              deliveries: 0,
              signalMs: createDurationAccumulator(),
            };
            signalSeries.set(key, series);
          }
          series.lastModelId = event.modelId;
          series.invocations += 1;
          setBoundedMap(inFlightSignals, event.operationId, series);
          break;
        }
        case "signal-returned":
        case "signal-thrown": {
          const series = inFlightSignals.get(event.operationId);
          inFlightSignals.delete(event.operationId);
          if (series !== undefined) {
            if (event.type === "signal-thrown") series.thrown += 1;
            addDurationSample(series.signalMs, event.durationMs, {
              wallTimeMs: nowMs,
              runtimeTimestamp: event.timestamp,
              runtimeId: event.runtimeId,
              sequence: event.sequence,
              operationId: event.operationId,
              modelId: event.modelId,
              label: series.key,
            });
          }
          break;
        }
        case "slot-delivered":
        case "listener-delivered": {
          if (event.parentOperationId !== undefined) {
            const parentSig = inFlightSignals.get(event.parentOperationId);
            if (parentSig !== undefined) parentSig.deliveries += 1;
          }
          break;
        }
        case "slot-returned":
        case "slot-thrown": {
          const modelPath = resolveModelPath(event.modelId);
          const rawKey = `${modelPath} :: Slot:${event.slot}`;
          const key = resolveBoundedKey(slotSeries, rawKey, `slots :: ${OVERFLOW_KEY_SUFFIX}`);
          let series = slotSeries.get(key);
          if (series === undefined) {
            series = {
              key,
              modelPath: key.endsWith(OVERFLOW_KEY_SUFFIX) ? OVERFLOW_KEY_SUFFIX : modelPath,
              slot: key.endsWith(OVERFLOW_KEY_SUFFIX) ? OVERFLOW_KEY_SUFFIX : event.slot,
              lastModelId: event.modelId,
              deliveries: 0,
              thrown: 0,
              slotMs: createDurationAccumulator(),
            };
            slotSeries.set(key, series);
          }
          series.lastModelId = event.modelId;
          series.deliveries += 1;
          if (event.type === "slot-thrown") series.thrown += 1;
          addDurationSample(series.slotMs, event.durationMs, {
            wallTimeMs: nowMs,
            runtimeTimestamp: event.timestamp,
            runtimeId: event.runtimeId,
            sequence: event.sequence,
            operationId: event.operationId,
            modelId: event.modelId,
            label: series.key,
          });
          break;
        }
        case "effect-executed": {
          const modelPath = resolveModelPath(event.modelId);
          const rawKey = `${modelPath} :: useEffect[${event.hookIndex}]:${event.phase}`;
          const key = resolveBoundedKey(effectSeries, rawKey, `effects :: ${OVERFLOW_KEY_SUFFIX}`);
          let series = effectSeries.get(key);
          if (series === undefined) {
            series = {
              key,
              modelPath: key.endsWith(OVERFLOW_KEY_SUFFIX) ? OVERFLOW_KEY_SUFFIX : modelPath,
              hookIndex: event.hookIndex,
              phase: event.phase,
              lastModelId: event.modelId,
              errors: 0,
              effectMs: createDurationAccumulator(),
            };
            effectSeries.set(key, series);
          }
          series.lastModelId = event.modelId;
          if (event.error !== undefined) series.errors += 1;
          addDurationSample(series.effectMs, event.durationMs, {
            wallTimeMs: nowMs,
            runtimeTimestamp: event.timestamp,
            runtimeId: event.runtimeId,
            sequence: event.sequence,
            operationId: event.operationId,
            modelId: event.modelId,
            label: series.key,
          });
          break;
        }
        case "transaction-started": {
          // Joined scopes share their root's lock lifetime and have no separate commit event.
          if (!event.nested) setBoundedMap(inFlightTransactions, event.transactionKey, event.timestamp);
          break;
        }
        case "transaction-committed": {
          committedTransactions += 1;
          inFlightTransactions.delete(event.transactionKey);
          addDurationSample(transactionLockMs, event.durationMs, {
            wallTimeMs: nowMs,
            runtimeTimestamp: event.timestamp,
            runtimeId: event.runtimeId,
            sequence: event.sequence,
            operationId: event.operationId,
            modelId: event.modelId,
            label: `Transaction#${event.transactionKey} lock`,
          });
          break;
        }
        case "transaction-rolledback": {
          rolledBackTransactions += 1;
          const startedAt = inFlightTransactions.get(event.transactionKey);
          inFlightTransactions.delete(event.transactionKey);
          if (startedAt !== undefined) {
            addDurationSample(transactionLockMs, Math.max(0, event.timestamp - startedAt), {
              wallTimeMs: nowMs,
              runtimeTimestamp: event.timestamp,
              runtimeId: event.runtimeId,
              sequence: event.sequence,
              operationId: event.operationId,
              modelId: event.modelId,
              label: `Transaction#${event.transactionKey} rollback lock`,
            });
          }
          break;
        }
        case "future-transition": {
          if (event.transition === "late-rejection") break;
          if (event.transition === "rejected" && event.cancellationKind !== undefined) {
            // A cancelled run's rejection delivers the cancellation; it is not a second result.
            const cancelledRunKey = `${event.modelId}:${event.hookIndex}:${String(event.runKey)}`;
            const inFlight = inFlightFutures.get(cancelledRunKey);
            if (inFlight === undefined) break;
            inFlightFutures.delete(cancelledRunKey);
            const modelPath = resolveModelPath(event.modelId);
            const series = getOrCreateAsyncSeries(
              "future",
              `${modelPath} :: useFuture[${event.hookIndex}]`,
              `${modelPath} useFuture[${event.hookIndex}]`,
              modelPath,
              event.hookIndex,
              event.modelId,
            );
            series.cancelled += 1;
            addDurationSample(series.waitMs, Math.max(0, event.timestamp - inFlight.startedAt), {
              wallTimeMs: nowMs,
              runtimeTimestamp: event.timestamp,
              runtimeId: event.runtimeId,
              sequence: event.sequence,
              operationId: event.operationId,
              modelId: event.modelId,
              label: series.targetLabel,
            });
            break;
          }
          const modelPath = resolveModelPath(event.modelId);
          const rawKey = `${modelPath} :: useFuture[${event.hookIndex}]`;
          const series = getOrCreateAsyncSeries(
            "future",
            rawKey,
            `${modelPath} useFuture[${event.hookIndex}]`,
            modelPath,
            event.hookIndex,
            event.modelId,
          );
          const runIdKey = `${event.modelId}:${event.hookIndex}:${String(event.runKey)}`;
          if (event.transition === "started") {
            series.started += 1;
            setBoundedMap(inFlightFutures, runIdKey, {
              seriesKey: series.key,
              startedAt: event.timestamp,
              modelId: event.modelId,
            });
          } else if (
            event.transition === "fulfilled"
            || event.transition === "rejected"
            || event.transition === "cancelled"
          ) {
            if (event.transition === "fulfilled") series.succeeded += 1;
            else if (event.transition === "rejected") series.failed += 1;
            else series.cancelled += 1;
            const inFlight = inFlightFutures.get(runIdKey);
            inFlightFutures.delete(runIdKey);
            if (inFlight !== undefined) {
              addDurationSample(series.waitMs, Math.max(0, event.timestamp - inFlight.startedAt), {
                wallTimeMs: nowMs,
                runtimeTimestamp: event.timestamp,
                runtimeId: event.runtimeId,
                sequence: event.sequence,
                operationId: event.operationId,
                modelId: event.modelId,
                label: series.targetLabel,
              });
            }
          }
          break;
        }
        case "resource-transition": {
          const modelPath = resolveModelPath(event.modelId);
          const rawKey = `${modelPath} :: useResource[${event.hookIndex}]`;
          const series = getOrCreateAsyncSeries(
            "resource",
            rawKey,
            `${modelPath} useResource[${event.hookIndex}]`,
            modelPath,
            event.hookIndex,
            event.modelId,
          );
          const resKey = `${event.modelId}:${event.hookIndex}`;
          if (event.transition === "open-requested" || event.transition === "close-requested") {
            series.started += 1;
            setBoundedMap(inFlightResources, resKey, {
              seriesKey: series.key,
              startedAt: event.timestamp,
              modelId: event.modelId,
            });
          } else if (
            event.transition === "opened"
            || event.transition === "closed"
            || event.transition === "open-failed"
            || event.transition === "close-failed"
            || event.transition === "aborted"
          ) {
            if (event.transition === "opened") {
              openResourceIds.add(resKey);
              series.succeeded += 1;
            } else if (event.transition === "closed") {
              openResourceIds.delete(resKey);
              series.succeeded += 1;
            } else if (event.transition === "aborted") {
              openResourceIds.delete(resKey);
              series.cancelled += 1;
            } else {
              openResourceIds.delete(resKey);
              series.failed += 1;
            }
            const inFlight = inFlightResources.get(resKey);
            inFlightResources.delete(resKey);
            if (inFlight !== undefined) {
              addDurationSample(series.waitMs, Math.max(0, event.timestamp - inFlight.startedAt), {
                wallTimeMs: nowMs,
                runtimeTimestamp: event.timestamp,
                runtimeId: event.runtimeId,
                sequence: event.sequence,
                operationId: event.operationId,
                modelId: event.modelId,
                label: series.targetLabel,
              });
            }
          } else if (event.transition === "lost") {
            openResourceIds.delete(resKey);
          }
          break;
        }
        case "external-operation": {
          const cleanLabel = event.label.startsWith(`[${event.source}]`)
            ? event.label
            : `[${event.source}] ${event.label}`;
          const rawKey = `external :: ${cleanLabel}`;
          const series = getOrCreateAsyncSeries("external", rawKey, cleanLabel);
          const extKey = `${event.source}\u0000${event.externalId}`;
          if (event.status === "started") {
            series.started += 1;
            setBoundedMap(inFlightExternalOps, extKey, {
              seriesKey: series.key,
              label: cleanLabel,
              startedAt: event.timestamp,
            });
          } else if (
            event.status === "completed"
            || event.status === "failed"
            || event.status === "cancelled"
          ) {
            const inFlight = inFlightExternalOps.get(extKey);
            inFlightExternalOps.delete(extKey);
            if (inFlight === undefined) series.started += 1;
            if (event.status === "completed") series.succeeded += 1;
            else if (event.status === "failed") series.failed += 1;
            else series.cancelled += 1;
            const waitDuration = typeof event.durationMs === "number" && Number.isFinite(event.durationMs)
              ? event.durationMs
              : inFlight !== undefined
                ? Math.max(0, event.timestamp - inFlight.startedAt)
                : undefined;
            if (waitDuration !== undefined) {
              addDurationSample(series.waitMs, waitDuration, {
                wallTimeMs: nowMs,
                runtimeTimestamp: event.timestamp,
                runtimeId: event.runtimeId,
                sequence: event.sequence,
                operationId: event.operationId,
                ...(event.modelId !== undefined ? { modelId: event.modelId } : {}),
                label: cleanLabel,
              });
            }
          }
          // Events without `started` or a final status (progress, or no status) stay on the timeline only.
          break;
        }
        default:
          break;
      }

      captureTrendSample(nowMs, false);
    },
    buildReport(options?: LongTermQueryOptions): LongTermStatsReport {
      if (active) {
        captureTrendSample(wallNow(), true);
      }
      const limit = Math.max(1, Math.min(LONG_TERM_MAX_SERIES_LIMIT, Math.trunc(numericOption(options?.limit, 50))));

      const phases: LongTermPhaseSeries[] = [
        Object.freeze({
          key: "runtime :: flush",
          phase: "flush" as const,
          durationMs: freezeDurationStats(flushMs),
          extraCount: flushCount,
          averageScheduledModels: flushCount > 0 ? scheduledModelTotal / flushCount : 0,
        }),
        Object.freeze({
          key: "runtime :: schedule-latency",
          phase: "schedule-latency" as const,
          durationMs: freezeDurationStats(scheduleLatencyMs),
        }),
        Object.freeze({
          key: "runtime :: transaction-lock",
          phase: "transaction-lock" as const,
          durationMs: freezeDurationStats(transactionLockMs),
          committed: committedTransactions,
          rolledBack: rolledBackTransactions,
        }),
      ];

      const models: LongTermModelSeries[] = [...modelSeries.values()]
        .map((m): LongTermModelSeries => {
          const dist = freezeDurationStats(m.evaluationMs);
          return Object.freeze({
            key: m.key,
            modelName: m.modelName,
            ...(m.lastModelId !== undefined ? { lastModelId: m.lastModelId } : {}),
            evaluations: m.evaluations,
            commits: m.commits,
            wastedCommits: m.wastedCommits,
            retries: m.retries,
            errors: m.errors,
            evaluationMs: dist,
          });
        })
        .sort((a, b) => b.evaluationMs.totalMs - a.evaluationMs.totalMs || b.evaluations - a.evaluations)
        .slice(0, limit);

      const signals: LongTermSignalSeries[] = [...signalSeries.values()]
        .map((s): LongTermSignalSeries =>
          Object.freeze({
            key: s.key,
            modelPath: s.modelPath,
            signal: s.signal,
            ...(s.lastModelId !== undefined ? { lastModelId: s.lastModelId } : {}),
            invocations: s.invocations,
            thrown: s.thrown,
            deliveries: s.deliveries,
            averageFanOut: s.invocations > 0 ? s.deliveries / s.invocations : 0,
            signalMs: freezeDurationStats(s.signalMs),
          }))
        .sort((a, b) => b.signalMs.totalMs - a.signalMs.totalMs || b.invocations - a.invocations)
        .slice(0, limit);

      const slots: LongTermSlotSeries[] = [...slotSeries.values()]
        .map((s): LongTermSlotSeries =>
          Object.freeze({
            key: s.key,
            modelPath: s.modelPath,
            slot: s.slot,
            ...(s.lastModelId !== undefined ? { lastModelId: s.lastModelId } : {}),
            deliveries: s.deliveries,
            thrown: s.thrown,
            slotMs: freezeDurationStats(s.slotMs),
          }))
        .sort((a, b) => b.slotMs.totalMs - a.slotMs.totalMs || b.deliveries - a.deliveries)
        .slice(0, limit);

      const effects: LongTermEffectSeries[] = [...effectSeries.values()]
        .map((e): LongTermEffectSeries =>
          Object.freeze({
            key: e.key,
            modelPath: e.modelPath,
            hookIndex: e.hookIndex,
            phase: e.phase,
            ...(e.lastModelId !== undefined ? { lastModelId: e.lastModelId } : {}),
            errors: e.errors,
            effectMs: freezeDurationStats(e.effectMs),
          }))
        .sort((a, b) => b.effectMs.totalMs - a.effectMs.totalMs)
        .slice(0, limit);

      const io: LongTermAsyncSeries[] = [...asyncSeries.values()]
        .map((a): LongTermAsyncSeries =>
          Object.freeze({
            key: a.key,
            kind: a.kind,
            targetLabel: a.targetLabel,
            ...(a.modelPath !== undefined ? { modelPath: a.modelPath } : {}),
            ...(a.hookIndex !== undefined ? { hookIndex: a.hookIndex } : {}),
            ...(a.lastModelId !== undefined ? { lastModelId: a.lastModelId } : {}),
            started: a.started,
            succeeded: a.succeeded,
            failed: a.failed,
            cancelled: a.cancelled,
            waitMs: freezeDurationStats(a.waitMs),
          }))
        .sort((a, b) => b.waitMs.totalMs - a.waitMs.totalMs || b.started - a.started)
        .slice(0, limit);

      const frozenTrend = Object.freeze(trendPoints.slice());
      const trendSummary = summarizeResourceTrend(frozenTrend);

      return Object.freeze({
        generatedAt: inspectionNow(),
        generatedAtWallMs: wallNow(),
        live: true,
        runtimeId: probe.runtimeId,
        mergedRunCount: 1,
        status: getStatus(),
        histogramBoundsMs: LONG_TERM_HISTOGRAM_BOUNDS_MS,
        phases: Object.freeze(phases),
        models: Object.freeze(models),
        signals: Object.freeze(signals),
        slots: Object.freeze(slots),
        effects: Object.freeze(effects),
        io: Object.freeze(io),
        resourceTrend: frozenTrend,
        ...(trendSummary !== undefined ? { resourceTrendSummary: trendSummary } : {}),
      });
    },
  };
}

const compareModelSeries = (a: LongTermModelSeries, b: LongTermModelSeries): number =>
  b.evaluationMs.totalMs - a.evaluationMs.totalMs || b.evaluations - a.evaluations;
const compareSignalSeries = (a: LongTermSignalSeries, b: LongTermSignalSeries): number =>
  b.signalMs.totalMs - a.signalMs.totalMs || b.invocations - a.invocations;
const compareSlotSeries = (a: LongTermSlotSeries, b: LongTermSlotSeries): number =>
  b.slotMs.totalMs - a.slotMs.totalMs || b.deliveries - a.deliveries;
const compareEffectSeries = (a: LongTermEffectSeries, b: LongTermEffectSeries): number =>
  b.effectMs.totalMs - a.effectMs.totalMs;
const compareAsyncSeries = (a: LongTermAsyncSeries, b: LongTermAsyncSeries): number =>
  b.waitMs.totalMs - a.waitMs.totalMs || b.started - a.started;

function mergeModelSeries(prev: LongTermModelSeries, m: LongTermModelSeries): LongTermModelSeries {
  const lastModelId = m.lastModelId ?? prev.lastModelId;
  return Object.freeze({
    key: m.key,
    modelName: m.modelName,
    ...(lastModelId !== undefined ? { lastModelId } : {}),
    evaluations: prev.evaluations + m.evaluations,
    commits: prev.commits + m.commits,
    wastedCommits: prev.wastedCommits + m.wastedCommits,
    retries: prev.retries + m.retries,
    errors: prev.errors + m.errors,
    evaluationMs: mergeDurationStats(prev.evaluationMs, m.evaluationMs),
  });
}

function mergeSignalSeries(prev: LongTermSignalSeries, s: LongTermSignalSeries): LongTermSignalSeries {
  const invocations = prev.invocations + s.invocations;
  const deliveries = prev.deliveries + s.deliveries;
  const lastModelId = s.lastModelId ?? prev.lastModelId;
  return Object.freeze({
    key: s.key,
    modelPath: s.modelPath,
    signal: s.signal,
    ...(lastModelId !== undefined ? { lastModelId } : {}),
    invocations,
    thrown: prev.thrown + s.thrown,
    deliveries,
    averageFanOut: invocations > 0 ? deliveries / invocations : 0,
    signalMs: mergeDurationStats(prev.signalMs, s.signalMs),
  });
}

function mergeSlotSeries(prev: LongTermSlotSeries, s: LongTermSlotSeries): LongTermSlotSeries {
  const lastModelId = s.lastModelId ?? prev.lastModelId;
  return Object.freeze({
    key: s.key,
    modelPath: s.modelPath,
    slot: s.slot,
    ...(lastModelId !== undefined ? { lastModelId } : {}),
    deliveries: prev.deliveries + s.deliveries,
    thrown: prev.thrown + s.thrown,
    slotMs: mergeDurationStats(prev.slotMs, s.slotMs),
  });
}

function mergeEffectSeries(prev: LongTermEffectSeries, e: LongTermEffectSeries): LongTermEffectSeries {
  const lastModelId = e.lastModelId ?? prev.lastModelId;
  return Object.freeze({
    key: e.key,
    modelPath: e.modelPath,
    hookIndex: e.hookIndex,
    phase: e.phase,
    ...(lastModelId !== undefined ? { lastModelId } : {}),
    errors: prev.errors + e.errors,
    effectMs: mergeDurationStats(prev.effectMs, e.effectMs),
  });
}

function mergeAsyncSeries(prev: LongTermAsyncSeries, a: LongTermAsyncSeries): LongTermAsyncSeries {
  const lastModelId = a.lastModelId ?? prev.lastModelId;
  const modelPath = a.modelPath ?? prev.modelPath;
  const hookIndex = a.hookIndex ?? prev.hookIndex;
  return Object.freeze({
    key: a.key,
    kind: a.kind,
    targetLabel: a.targetLabel,
    ...(modelPath !== undefined ? { modelPath } : {}),
    ...(hookIndex !== undefined ? { hookIndex } : {}),
    ...(lastModelId !== undefined ? { lastModelId } : {}),
    started: prev.started + a.started,
    succeeded: prev.succeeded + a.succeeded,
    failed: prev.failed + a.failed,
    cancelled: prev.cancelled + a.cancelled,
    waitMs: mergeDurationStats(prev.waitMs, a.waitMs),
  });
}

// Overflow labels match what the tracker writes when it folds a key (see getOrCreate*Series).
const relabelModelOverflow = (m: LongTermModelSeries, key: string): LongTermModelSeries =>
  Object.freeze({ ...m, key, modelName: OVERFLOW_KEY_SUFFIX });
const relabelSignalOverflow = (s: LongTermSignalSeries, key: string): LongTermSignalSeries =>
  Object.freeze({ ...s, key, modelPath: OVERFLOW_KEY_SUFFIX, signal: OVERFLOW_KEY_SUFFIX });
const relabelSlotOverflow = (s: LongTermSlotSeries, key: string): LongTermSlotSeries =>
  Object.freeze({ ...s, key, modelPath: OVERFLOW_KEY_SUFFIX, slot: OVERFLOW_KEY_SUFFIX });
const relabelEffectOverflow = (e: LongTermEffectSeries, key: string): LongTermEffectSeries =>
  Object.freeze({ ...e, key, modelPath: OVERFLOW_KEY_SUFFIX });
const relabelAsyncOverflow = (a: LongTermAsyncSeries, key: string): LongTermAsyncSeries => {
  const { modelPath: _modelPath, hookIndex: _hookIndex, ...rest } = a;
  return Object.freeze({ ...rest, key, targetLabel: `${a.kind} ${OVERFLOW_KEY_SUFFIX}` });
};

/**
 * Merges two series lists by key and enforces the category capacity: at most `MAX_SERIES_PER_GROUP`
 * named series stay (ranked by `compare`), every further named series and every overflow series of
 * either input is folded into the overflow series with `merge`, so totals are conserved.
 * The caller's display `limit` is applied afterwards and is not part of this step.
 */
function foldMergedSeries<T extends { readonly key: string }>(
  olderSeries: readonly T[],
  newerSeries: readonly T[],
  compare: (a: T, b: T) => number,
  overflowKeyOf: (series: T) => string,
  relabel: (series: T, key: string) => T,
  merge: (prev: T, next: T) => T,
): { readonly series: T[]; readonly folded: boolean } {
  const byKey = new Map<string, T>();
  for (const item of olderSeries) byKey.set(item.key, item);
  for (const item of newerSeries) {
    const prev = byKey.get(item.key);
    byKey.set(item.key, prev === undefined ? item : merge(prev, item));
  }
  const named: T[] = [];
  const overflow = new Map<string, T>();
  const addOverflow = (item: T): void => {
    const key = overflowKeyOf(item);
    const relabeled = item.key === key ? item : relabel(item, key);
    const prev = overflow.get(key);
    overflow.set(key, prev === undefined ? relabeled : merge(prev, relabeled));
  };
  for (const item of byKey.values()) {
    if (item.key.endsWith(OVERFLOW_KEY_SUFFIX)) addOverflow(item);
    else named.push(item);
  }
  named.sort(compare);
  let folded = false;
  for (let index = MAX_SERIES_PER_GROUP; index < named.length; index += 1) {
    addOverflow(named[index]!);
    folded = true;
  }
  if (named.length > MAX_SERIES_PER_GROUP) named.length = MAX_SERIES_PER_GROUP;
  return { series: [...named, ...overflow.values()].sort(compare), folded };
}

/**
 * Associatively merges an archived/historical `LongTermStatsReport` with a newer `LongTermStatsReport`
 * across page reloads, process restarts, or multi-day persistence windows.
 */
export function mergeLongTermStatsReports(
  older: LongTermStatsReport,
  newer: LongTermStatsReport,
  options?: LongTermQueryOptions,
): LongTermStatsReport {
  const limit = Math.max(1, Math.min(LONG_TERM_MAX_SERIES_LIMIT, Math.trunc(numericOption(options?.limit, 50))));

  // Merge phases
  const phaseByKey = new Map<string, LongTermPhaseSeries>();
  for (const p of older.phases) phaseByKey.set(p.key, p);
  for (const p of newer.phases) {
    const prev = phaseByKey.get(p.key);
    if (prev === undefined) {
      phaseByKey.set(p.key, p);
    } else {
      const prevCount = prev.extraCount ?? 0;
      const nextCount = p.extraCount ?? 0;
      const combinedCount = prevCount + nextCount;
      const avgModels =
        p.phase === "flush"
          ? combinedCount > 0
            ? ((prev.averageScheduledModels ?? 0) * prevCount + (p.averageScheduledModels ?? 0) * nextCount) / combinedCount
            : 0
          : undefined;
      phaseByKey.set(
        p.key,
        Object.freeze({
          key: p.key,
          phase: p.phase,
          durationMs: mergeDurationStats(prev.durationMs, p.durationMs),
          ...(p.phase === "flush" ? { extraCount: combinedCount, averageScheduledModels: avgModels } : {}),
          ...(p.phase === "transaction-lock"
            ? {
                committed: (prev.committed ?? 0) + (p.committed ?? 0),
                rolledBack: (prev.rolledBack ?? 0) + (p.rolledBack ?? 0),
              }
            : {}),
        }),
      );
    }
  }

  const models = foldMergedSeries(older.models, newer.models, compareModelSeries, () => `models :: ${OVERFLOW_KEY_SUFFIX}`, relabelModelOverflow, mergeModelSeries);
  const signals = foldMergedSeries(older.signals, newer.signals, compareSignalSeries, () => `signals :: ${OVERFLOW_KEY_SUFFIX}`, relabelSignalOverflow, mergeSignalSeries);
  const slots = foldMergedSeries(older.slots, newer.slots, compareSlotSeries, () => `slots :: ${OVERFLOW_KEY_SUFFIX}`, relabelSlotOverflow, mergeSlotSeries);
  const effects = foldMergedSeries(older.effects, newer.effects, compareEffectSeries, () => `effects :: ${OVERFLOW_KEY_SUFFIX}`, relabelEffectOverflow, mergeEffectSeries);
  const io = foldMergedSeries(older.io, newer.io, compareAsyncSeries, (a) => `${a.kind} :: ${OVERFLOW_KEY_SUFFIX}`, relabelAsyncOverflow, mergeAsyncSeries);
  const foldedOverflow = models.folded || signals.folded || slots.folded || effects.folded || io.folded;

  let combinedTrend = [...older.resourceTrend, ...newer.resourceTrend].sort(
    (a, b) => a.wallTimeMs - b.wallTimeMs,
  );
  while (combinedTrend.length > MAX_TREND_POINTS) {
    combinedTrend = compactTrendPoints(combinedTrend);
  }
  const frozenTrend = Object.freeze(combinedTrend);
  const trendSummary = summarizeResourceTrend(frozenTrend);

  const startedAtWallMs =
    older.status.startedAtWallMs !== undefined && newer.status.startedAtWallMs !== undefined
      ? Math.min(older.status.startedAtWallMs, newer.status.startedAtWallMs)
      : (older.status.startedAtWallMs ?? newer.status.startedAtWallMs);
  const updatedAtWallMs =
    older.status.updatedAtWallMs !== undefined && newer.status.updatedAtWallMs !== undefined
      ? Math.max(older.status.updatedAtWallMs, newer.status.updatedAtWallMs)
      : (newer.status.updatedAtWallMs ?? older.status.updatedAtWallMs);

  const mergedStatus: LongTermStatsStatus = Object.freeze({
    active: newer.status.active,
    runId: newer.status.runId,
    lightweightCapture: newer.status.lightweightCapture,
    valueCaptureIncludedInOverhead:
      older.status.valueCaptureIncludedInOverhead || newer.status.valueCaptureIncludedInOverhead,
    ...(startedAtWallMs !== undefined ? { startedAtWallMs } : {}),
    ...(updatedAtWallMs !== undefined ? { updatedAtWallMs } : {}),
    ...(newer.status.stoppedAtWallMs !== undefined && !newer.status.active
      ? { stoppedAtWallMs: newer.status.stoppedAtWallMs }
      : {}),
    totalEventCount: older.status.totalEventCount + newer.status.totalEventCount,
    excludedPausedCount: older.status.excludedPausedCount + newer.status.excludedPausedCount,
    excludedFilteredCount: older.status.excludedFilteredCount + newer.status.excludedFilteredCount,
    seriesOverflow: older.status.seriesOverflow || newer.status.seriesOverflow || foldedOverflow,
  });

  return Object.freeze({
    generatedAt: newer.generatedAt,
    generatedAtWallMs: Math.max(older.generatedAtWallMs, newer.generatedAtWallMs),
    live: newer.live,
    runtimeId: newer.runtimeId,
    mergedRunCount: older.mergedRunCount + newer.mergedRunCount,
    status: mergedStatus,
    histogramBoundsMs: LONG_TERM_HISTOGRAM_BOUNDS_MS,
    phases: Object.freeze([...phaseByKey.values()]),
    // Display cut by the caller's limit; capacity was already enforced by foldMergedSeries.
    models: Object.freeze(models.series.slice(0, limit)),
    signals: Object.freeze(signals.series.slice(0, limit)),
    slots: Object.freeze(slots.series.slice(0, limit)),
    effects: Object.freeze(effects.series.slice(0, limit)),
    io: Object.freeze(io.series.slice(0, limit)),
    resourceTrend: frozenTrend,
    ...(trendSummary !== undefined ? { resourceTrendSummary: trendSummary } : {}),
    ...(older.persisted !== undefined || newer.persisted !== undefined
      ? { persisted: newer.persisted ?? older.persisted }
      : {}),
  });
}
