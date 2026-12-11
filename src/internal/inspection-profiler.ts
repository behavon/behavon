import type {
  DurationDistribution,
  InspectionEvent,
  ModelId,
  ModelInspection,
  OperationId,
  PerformanceAsyncEntry,
  PerformanceEffectEntry,
  PerformanceMachineEntry,
  PerformanceMemoEntry,
  PerformanceModelEntry,
  PerformanceProfile,
  PerformanceProfileOptions,
  PerformanceSignalEntry,
  PerformanceSlotEntry,
  RecordedModelSummary,
} from "../inspector.js";
import { numericOption } from "./inspection-diff.js";

export interface ProfilerSource {
  readonly events: readonly InspectionEvent[];
  readonly models: readonly RecordedModelSummary[];
  readonly getModel: (id: ModelId) => ModelInspection | undefined;
}

/** Nearest-rank percentile of sorted samples. */
function percentile(sorted: readonly number[], fraction: number): number {
  const rank = Math.max(1, Math.ceil(fraction * sorted.length));
  return sorted[rank - 1]!;
}

export function distributionOf(samples: readonly number[]): DurationDistribution {
  if (samples.length === 0) return Object.freeze({ count: 0, totalMs: 0 });
  const sorted = [...samples].sort((a, b) => a - b);
  let total = 0;
  for (const sample of sorted) total += sample;
  return Object.freeze({
    count: sorted.length,
    totalMs: total,
    p50Ms: percentile(sorted, 0.5),
    p95Ms: percentile(sorted, 0.95),
    maxMs: sorted[sorted.length - 1]!,
  });
}

function ratio(numerator: number, denominator: number): number | undefined {
  return denominator > 0 ? numerator / denominator : undefined;
}

function push<K>(map: Map<K, number[]>, key: K, value: number): void {
  const list = map.get(key);
  if (list === undefined) map.set(key, [value]);
  else list.push(value);
}

export function buildPerformanceProfileInternal(
  source: ProfilerSource,
  options: PerformanceProfileOptions | undefined,
): Omit<PerformanceProfile, "generatedAt" | "live" | "windowed" | "truncated" | "droppedEventCount"> {
  const limit = Math.max(1, Math.min(200, Math.trunc(numericOption(options?.limit, 20))));
  const from = options?.fromSequence;
  const to = options?.toSequence;
  const events = source.events.filter(
    (event) => (from === undefined || event.sequence >= from) && (to === undefined || event.sequence <= to),
  );
  const names = new Map<ModelId, string>();
  for (const model of source.models) names.set(model.id, model.name);
  const nameOf = (id: ModelId): string => names.get(id) ?? `Model#${id}`;

  // Flushes
  const flushDurations: number[] = [];
  const scheduleLatencies: number[] = [];
  let scheduledModels = 0;
  let flushStarts = 0;
  let waitingSchedules: number[] = [];
  let evaluationInFlush = 0;
  let flushDepth = 0;

  // Models
  interface ModelAcc { evaluations: number; commits: number; wasted: number; retries: number; errors: number; durations: number[] }
  const modelAcc = new Map<ModelId, ModelAcc>();
  const modelOf = (id: ModelId): ModelAcc => {
    let acc = modelAcc.get(id);
    if (acc === undefined) {
      acc = { evaluations: 0, commits: 0, wasted: 0, retries: 0, errors: 0, durations: [] };
      modelAcc.set(id, acc);
    }
    return acc;
  };

  // Signals and Slots
  interface SignalAcc { modelId: ModelId; signal: string; invocations: number; thrown: number; durations: number[]; deliveries: number }
  const signalAcc = new Map<string, SignalAcc>();
  const signalByOperation = new Map<OperationId, SignalAcc>();
  interface SlotAcc { modelId: ModelId; slot: string; deliveries: number; thrown: number; durations: number[] }
  const slotAcc = new Map<string, SlotAcc>();

  // Effects
  interface EffectAcc { modelId: ModelId; hookIndex: number; phase: "setup" | "cleanup"; errors: number; durations: number[] }
  const effectAcc = new Map<string, EffectAcc>();

  // Transactions
  let committed = 0;
  let rolledBack = 0;
  const lockDurations: number[] = [];
  let participants = 0;
  let deferredUpdates = 0;
  const transactionStarts = new Map<string, number>();

  // Async
  interface AsyncAcc { kind: "future" | "resource"; modelId: ModelId; hookIndex: number; started: number; succeeded: number; failed: number; cancelled: number; waits: number[] }
  const asyncAcc = new Map<string, AsyncAcc>();
  const asyncOf = (kind: "future" | "resource", modelId: ModelId, hookIndex: number): AsyncAcc => {
    const key = `${kind}:${modelId}:${hookIndex}`;
    let acc = asyncAcc.get(key);
    if (acc === undefined) {
      acc = { kind, modelId, hookIndex, started: 0, succeeded: 0, failed: 0, cancelled: 0, waits: [] };
      asyncAcc.set(key, acc);
    }
    return acc;
  };
  const futureStarts = new Map<string, number>();
  const resourceStarts = new Map<string, number>();

  // Machines
  const machineAcc = new Map<string, { modelId: ModelId; hookIndex: number; machineName?: string; commands: number; published: number }>();

  for (const event of events) {
    switch (event.type) {
      case "model-created":
      case "evaluation-started":
        names.set(event.modelId, event.modelName);
        if (event.type === "evaluation-started") modelOf(event.modelId).evaluations += 1;
        break;
      case "model-scheduled":
        waitingSchedules.push(event.timestamp);
        break;
      case "flush-started":
        flushStarts += 1;
        flushDepth += 1;
        scheduledModels += event.scheduledCount;
        for (const scheduledAt of waitingSchedules) scheduleLatencies.push(Math.max(0, event.timestamp - scheduledAt));
        waitingSchedules = [];
        break;
      case "flush-completed":
        flushDurations.push(event.durationMs);
        flushDepth = Math.max(0, flushDepth - 1);
        break;
      case "evaluation-completed": {
        const acc = modelOf(event.modelId);
        acc.durations.push(event.durationMs);
        if (event.outcome === "retry") acc.retries += 1;
        if (event.outcome === "error") acc.errors += 1;
        if (flushDepth > 0) evaluationInFlush += event.durationMs;
        break;
      }
      case "model-committed": {
        const acc = modelOf(event.modelId);
        acc.commits += 1;
        if (!event.outputChanged) acc.wasted += 1;
        break;
      }
      case "signal-invoked": {
        const key = `${event.modelId}\u0000${event.signal}`;
        let acc = signalAcc.get(key);
        if (acc === undefined) {
          acc = { modelId: event.modelId, signal: event.signal, invocations: 0, thrown: 0, durations: [], deliveries: 0 };
          signalAcc.set(key, acc);
        }
        acc.invocations += 1;
        signalByOperation.set(event.operationId, acc);
        break;
      }
      case "signal-returned":
      case "signal-thrown": {
        const acc = signalByOperation.get(event.operationId);
        if (acc !== undefined) {
          acc.durations.push(event.durationMs);
          if (event.type === "signal-thrown") acc.thrown += 1;
        }
        break;
      }
      case "slot-delivered":
      case "listener-delivered": {
        if (event.parentOperationId !== undefined) {
          const parent = signalByOperation.get(event.parentOperationId);
          if (parent !== undefined) parent.deliveries += 1;
        }
        break;
      }
      case "slot-returned":
      case "slot-thrown": {
        const key = `${event.modelId}\u0000${event.slot}`;
        let acc = slotAcc.get(key);
        if (acc === undefined) {
          acc = { modelId: event.modelId, slot: event.slot, deliveries: 0, thrown: 0, durations: [] };
          slotAcc.set(key, acc);
        }
        acc.deliveries += 1;
        acc.durations.push(event.durationMs);
        if (event.type === "slot-thrown") acc.thrown += 1;
        break;
      }
      case "effect-executed": {
        const key = `${event.modelId}:${event.hookIndex}:${event.phase}`;
        let acc = effectAcc.get(key);
        if (acc === undefined) {
          acc = { modelId: event.modelId, hookIndex: event.hookIndex, phase: event.phase, errors: 0, durations: [] };
          effectAcc.set(key, acc);
        }
        acc.durations.push(event.durationMs);
        if (event.error !== undefined) acc.errors += 1;
        break;
      }
      case "transaction-started":
        transactionStarts.set(String(event.transactionKey), event.timestamp);
        break;
      case "transaction-committed":
        committed += 1;
        lockDurations.push(event.durationMs);
        participants += event.participantModelIds.length;
        transactionStarts.delete(String(event.transactionKey));
        break;
      case "transaction-rolledback": {
        rolledBack += 1;
        const startedAt = transactionStarts.get(String(event.transactionKey));
        if (startedAt !== undefined) lockDurations.push(Math.max(0, event.timestamp - startedAt));
        transactionStarts.delete(String(event.transactionKey));
        break;
      }
      case "state-enqueued":
        if (event.disposition === "deferred-transaction") deferredUpdates += 1;
        break;
      case "future-transition": {
        if (event.transition === "late-rejection") break;
        const runKey = `${event.modelId}:${event.hookIndex}:${String(event.runKey)}`;
        if (event.transition === "rejected" && event.cancellationKind !== undefined) {
          // A cancelled run's rejection delivers the cancellation; it is not a second result.
          const startedAt = futureStarts.get(runKey);
          if (startedAt !== undefined) {
            const acc = asyncOf("future", event.modelId, event.hookIndex);
            acc.cancelled += 1;
            acc.waits.push(Math.max(0, event.timestamp - startedAt));
            futureStarts.delete(runKey);
          }
          break;
        }
        const acc = asyncOf("future", event.modelId, event.hookIndex);
        if (event.transition === "started") {
          acc.started += 1;
          futureStarts.set(runKey, event.timestamp);
        } else if (event.transition === "fulfilled" || event.transition === "rejected" || event.transition === "cancelled") {
          if (event.transition === "fulfilled") acc.succeeded += 1;
          else if (event.transition === "rejected") acc.failed += 1;
          else acc.cancelled += 1;
          const startedAt = futureStarts.get(runKey);
          if (startedAt !== undefined) acc.waits.push(Math.max(0, event.timestamp - startedAt));
          futureStarts.delete(runKey);
        }
        break;
      }
      case "resource-transition": {
        const acc = asyncOf("resource", event.modelId, event.hookIndex);
        const key = `${event.modelId}:${event.hookIndex}`;
        if (event.transition === "open-requested" || event.transition === "close-requested") {
          acc.started += 1;
          resourceStarts.set(key, event.timestamp);
        } else if (
          event.transition === "opened" ||
          event.transition === "closed" ||
          event.transition === "open-failed" ||
          event.transition === "close-failed" ||
          event.transition === "aborted"
        ) {
          if (event.transition === "opened" || event.transition === "closed") acc.succeeded += 1;
          else if (event.transition === "aborted") acc.cancelled += 1;
          else acc.failed += 1;
          const startedAt = resourceStarts.get(key);
          if (startedAt !== undefined) acc.waits.push(Math.max(0, event.timestamp - startedAt));
          resourceStarts.delete(key);
        }
        break;
      }
      case "machine-event": {
        const key = `${event.modelId}:${event.hookIndex}`;
        let acc = machineAcc.get(key);
        if (acc === undefined) {
          acc = {
            modelId: event.modelId,
            hookIndex: event.hookIndex,
            ...(event.machineName !== undefined ? { machineName: event.machineName } : {}),
            commands: 0,
            published: 0,
          };
          machineAcc.set(key, acc);
        }
        if (event.eventKind === "command") acc.commands += 1;
        else acc.published += 1;
        break;
      }
      default:
        break;
    }
  }

  const byTotal = <T extends { readonly total: number }>(entries: T[]): T[] =>
    entries.sort((a, b) => b.total - a.total).slice(0, limit);

  const models: PerformanceModelEntry[] = byTotal(
    [...modelAcc].map(([modelId, acc]) => {
      const evaluationMs = distributionOf(acc.durations);
      const wastedRatio = ratio(acc.wasted, acc.commits);
      const retryRatio = ratio(acc.retries, acc.evaluations);
      return {
        total: evaluationMs.totalMs,
        entry: Object.freeze({
          modelId,
          modelName: nameOf(modelId),
          evaluations: acc.evaluations,
          commits: acc.commits,
          wastedCommits: acc.wasted,
          retries: acc.retries,
          errors: acc.errors,
          evaluationMs,
          ...(wastedRatio !== undefined ? { wastedRatio } : {}),
          ...(retryRatio !== undefined ? { retryRatio } : {}),
        }),
      };
    }),
  ).map((item) => item.entry);

  const signals: PerformanceSignalEntry[] = byTotal(
    [...signalAcc.values()].map((acc) => {
      const signalMs = distributionOf(acc.durations);
      return {
        total: signalMs.totalMs,
        entry: Object.freeze({
          modelId: acc.modelId,
          signal: acc.signal,
          invocations: acc.invocations,
          thrown: acc.thrown,
          signalMs,
          averageFanOut: acc.invocations > 0 ? acc.deliveries / acc.invocations : 0,
        }),
      };
    }),
  ).map((item) => item.entry);

  const slots: PerformanceSlotEntry[] = byTotal(
    [...slotAcc.values()].map((acc) => {
      const slotMs = distributionOf(acc.durations);
      return {
        total: slotMs.totalMs,
        entry: Object.freeze({ modelId: acc.modelId, slot: acc.slot, deliveries: acc.deliveries, thrown: acc.thrown, slotMs }),
      };
    }),
  ).map((item) => item.entry);

  const effects: PerformanceEffectEntry[] = byTotal(
    [...effectAcc.values()].map((acc) => {
      const effectMs = distributionOf(acc.durations);
      return {
        total: effectMs.totalMs,
        entry: Object.freeze({ modelId: acc.modelId, hookIndex: acc.hookIndex, phase: acc.phase, errors: acc.errors, effectMs }),
      };
    }),
  ).map((item) => item.entry);

  const asyncEntries: PerformanceAsyncEntry[] = byTotal(
    [...asyncAcc.values()].map((acc) => {
      const waitMs = distributionOf(acc.waits);
      const cancelRate = ratio(acc.cancelled, acc.started);
      return {
        total: waitMs.totalMs,
        entry: Object.freeze({
          kind: acc.kind,
          modelId: acc.modelId,
          hookIndex: acc.hookIndex,
          started: acc.started,
          succeeded: acc.succeeded,
          failed: acc.failed,
          cancelled: acc.cancelled,
          ...(cancelRate !== undefined ? { cancelRate } : {}),
          waitMs,
        }),
      };
    }),
  ).map((item) => item.entry);

  // Memo hit rate from the live (or exported) Hooks; the denominator is the Model's commit count.
  const memo: PerformanceMemoEntry[] = [];
  for (const model of source.models) {
    if (model.status === "disposed") continue;
    let detail: ModelInspection | undefined;
    try {
      detail = source.getModel(model.id);
    } catch {
      detail = undefined;
    }
    for (const hook of detail?.hooks ?? []) {
      if (hook.kind !== "memo") continue;
      const hitRate = model.commitCount > 0
        ? Math.min(1, Math.max(0, 1 - hook.recomputeCount / model.commitCount))
        : undefined;
      memo.push(Object.freeze({
        modelId: model.id,
        modelName: model.name,
        hookIndex: hook.index,
        recomputeCount: hook.recomputeCount,
        commitCount: model.commitCount,
        ...(hitRate !== undefined ? { hitRate } : {}),
      }));
    }
  }
  memo.sort((a, b) => (a.hitRate ?? 2) - (b.hitRate ?? 2) || b.recomputeCount - a.recomputeCount);

  const flushMs = distributionOf(flushDurations);
  const evaluationShare = flushMs.totalMs > 0 ? Math.min(1, evaluationInFlush / flushMs.totalMs) : undefined;
  const rollbackRate = ratio(rolledBack, committed + rolledBack);
  const averageParticipants = ratio(participants, committed);

  return Object.freeze({
    flush: Object.freeze({
      flushMs,
      scheduleLatencyMs: distributionOf(scheduleLatencies),
      averageScheduledModels: flushStarts > 0 ? scheduledModels / flushStarts : 0,
      ...(evaluationShare !== undefined ? { evaluationShare } : {}),
    }),
    models: Object.freeze(models),
    signals: Object.freeze(signals),
    slots: Object.freeze(slots),
    effects: Object.freeze(effects),
    transactions: Object.freeze({
      committed,
      rolledBack,
      ...(rollbackRate !== undefined ? { rollbackRate } : {}),
      lockMs: distributionOf(lockDurations),
      ...(averageParticipants !== undefined ? { averageParticipants } : {}),
      deferredUpdates,
    }),
    async: Object.freeze(asyncEntries),
    memo: Object.freeze(memo.slice(0, limit)),
    machines: Object.freeze([...machineAcc.values()].sort((a, b) => b.commands - a.commands).slice(0, limit).map((acc) => Object.freeze({ ...acc }))) as readonly PerformanceMachineEntry[],
  });
}
