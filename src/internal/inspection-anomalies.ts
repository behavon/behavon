import type {
  AnomalyIncident,
  AnomalyQueryOptions,
  AnomalyRuleId,
  AnomalySeverity,
  AnomalyThresholdConfig,
  CausalityGraph,
  InspectionCompleteness,
  InspectionEvent,
  ModelId,
  ModelRelation,
  OperationId,
  PendingOperation,
} from "../inspector.js";
import { diffInspectionValuesInternal } from "./inspection-diff.js";
import { joinInspectionPath } from "./inspection-serializer.js";
import {
  analyzePendingOperationsInternal,
  DEFAULT_STALLED_EXTERNAL_MS,
  DEFAULT_STALLED_FUTURE_MS,
  DEFAULT_STALLED_RESOURCE_MS,
  DEFAULT_STALLED_TRANSACTION_MS,
  type InspectionAnalysisSource,
} from "./inspection-pending.js";

export interface AnomalyAnalysisSource extends InspectionAnalysisSource {
  readonly valuesTransformed?: boolean;
  readonly relations: readonly ModelRelation[];
  readonly traceForward: (operationId: OperationId) => CausalityGraph;
}

/** Keeps incident ids stable after the first events of a running incident are evicted. */
export type IncidentIdMemo = Map<string, { readonly incidentId: string; lastSequence: number }[]>;

type ResolvedThresholds = Required<AnomalyThresholdConfig>;

export const DEFAULT_ANOMALY_THRESHOLDS: ResolvedThresholds = Object.freeze({
  stormWindowMs: 1000,
  cooldownMergeMs: 2000,
  evaluationStormCount: 25,
  evaluationStormCriticalCount: 60,
  flushStormCount: 45,
  signalStormCount: 25,
  propagationDepth: 12,
  propagationModelCount: 20,
  snapshotChurnCount: 25,
  wastedStreakCount: 8,
  unstableReferenceCount: 3,
  slowEvaluationMs: 16,
  slowEvaluationCriticalMs: 50,
  slowFlushMs: 16,
  instanceGrowthNetCount: 60,
  connectionGrowthCount: 60,
  stalledFutureMs: DEFAULT_STALLED_FUTURE_MS,
  stalledResourceMs: DEFAULT_STALLED_RESOURCE_MS,
  stalledTransactionMs: DEFAULT_STALLED_TRANSACTION_MS,
  stalledExternalMs: DEFAULT_STALLED_EXTERNAL_MS,
});

const MAX_PROPAGATION_ROOTS = 50;
const SEVERITY_RANK: Readonly<Record<AnomalySeverity, number>> = { info: 0, warning: 1, critical: 2 };

function resolveThresholds(overrides: AnomalyThresholdConfig | undefined): ResolvedThresholds {
  if (overrides === undefined) return DEFAULT_ANOMALY_THRESHOLDS;
  const resolved: Record<string, number> = { ...DEFAULT_ANOMALY_THRESHOLDS };
  for (const [key, value] of Object.entries(overrides)) {
    if (key in resolved && typeof value === "number" && Number.isFinite(value) && value >= 0) {
      resolved[key] = value;
    }
  }
  return resolved as unknown as ResolvedThresholds;
}

interface Occurrence {
  readonly timestamp: number;
  readonly sequence: number;
  readonly operationId?: OperationId;
  /** Start of the occurrence (window start for storms). */
  readonly startTimestamp: number;
  readonly startSequence: number;
  readonly value: number;
}

interface Draft {
  ruleId: AnomalyRuleId;
  targetKey: string;
  modelId?: ModelId;
  modelName?: string;
  hookIndex?: number;
  occurrenceCount: number;
  peakValue: number;
  firstTimestamp: number;
  lastTimestamp: number;
  firstSequence: number;
  lastSequence: number;
  samples: OperationId[];
  /** Extra numbers a rule's text needs. */
  detail: Record<string, number>;
}

interface RuleDescriptor {
  readonly ruleId: AnomalyRuleId;
  readonly unit: AnomalyIncident["unit"];
  readonly threshold: number;
  readonly severity: (draft: Draft) => AnomalySeverity;
  readonly title: (draft: Draft) => string;
  readonly summary: (draft: Draft) => string;
  readonly suggestion: string;
  /** How far before the first occurrence a missing event could still have counted. */
  readonly lookbackMs: number;
}

function addSample(samples: OperationId[], operationId: OperationId | undefined): void {
  if (operationId === undefined || samples.length >= 5 || samples.includes(operationId)) return;
  samples.push(operationId);
}

/** Groups occurrences of one target into incidents, merging those closer than the cooldown. */
function mergeOccurrences(
  occurrences: readonly Occurrence[],
  cooldownMs: number,
  base: Pick<Draft, "ruleId" | "targetKey" | "modelId" | "modelName" | "hookIndex">,
): Draft[] {
  const drafts: Draft[] = [];
  let current: Draft | undefined;
  for (const occurrence of occurrences) {
    if (current !== undefined && occurrence.timestamp - current.lastTimestamp <= cooldownMs) {
      current.occurrenceCount += 1;
      current.peakValue = Math.max(current.peakValue, occurrence.value);
      current.lastTimestamp = occurrence.timestamp;
      current.lastSequence = occurrence.sequence;
      addSample(current.samples, occurrence.operationId);
      continue;
    }
    current = {
      ...base,
      occurrenceCount: 1,
      peakValue: occurrence.value,
      firstTimestamp: occurrence.startTimestamp,
      lastTimestamp: occurrence.timestamp,
      firstSequence: occurrence.startSequence,
      lastSequence: occurrence.sequence,
      samples: [],
      detail: {},
    };
    addSample(current.samples, occurrence.operationId);
    drafts.push(current);
  }
  return drafts;
}

interface Stamp {
  readonly timestamp: number;
  readonly sequence: number;
  readonly operationId: OperationId;
}

/** Sliding-window peaks: one occurrence for every event at which the window holds `threshold` or more. */
function windowOccurrences(stamps: readonly Stamp[], windowMs: number, threshold: number): Occurrence[] {
  const occurrences: Occurrence[] = [];
  let low = 0;
  for (let index = 0; index < stamps.length; index += 1) {
    const stamp = stamps[index]!;
    while (stamp.timestamp - stamps[low]!.timestamp > windowMs) low += 1;
    const count = index - low + 1;
    if (count >= threshold) {
      occurrences.push({
        timestamp: stamp.timestamp,
        sequence: stamp.sequence,
        operationId: stamp.operationId,
        startTimestamp: stamps[low]!.timestamp,
        startSequence: stamps[low]!.sequence,
        value: count,
      });
    }
  }
  return occurrences;
}

function pushStamp(map: Map<string, Stamp[]>, key: string, event: InspectionEvent): void {
  let list = map.get(key);
  if (list === undefined) {
    list = [];
    map.set(key, list);
  }
  list.push({ timestamp: event.timestamp, sequence: event.sequence, operationId: event.operationId });
}

export function analyzeAnomaliesInternal(
  source: AnomalyAnalysisSource,
  options?: AnomalyQueryOptions,
  memo?: IncidentIdMemo,
): readonly AnomalyIncident[] {
  const thresholds = resolveThresholds(options?.thresholds);
  const fromSequence = options?.fromSequence;
  const toSequence = options?.toSequence;
  const events = source.events.filter(
    (event) =>
      (fromSequence === undefined || event.sequence >= fromSequence) &&
      (toSequence === undefined || event.sequence <= toSequence),
  );
  const wanted = options?.ruleIds !== undefined && options.ruleIds.length > 0 ? new Set(options.ruleIds) : undefined;
  const enabled = (ruleId: AnomalyRuleId): boolean => wanted === undefined || wanted.has(ruleId);

  const modelNames = new Map<ModelId, string>();
  for (const model of source.models) modelNames.set(model.id, model.name);
  for (const event of events) {
    if ((event.type === "model-created" || event.type === "evaluation-started") && event.modelId !== undefined) {
      modelNames.set(event.modelId, event.modelName);
    }
  }
  const nameOf = (modelId: ModelId): string => modelNames.get(modelId) ?? `Model#${modelId}`;

  const drafts: { readonly rule: RuleDescriptor; readonly draft: Draft }[] = [];
  const W = thresholds.stormWindowMs;
  const cooldown = thresholds.cooldownMergeMs;

  // --- Single pass that buckets everything the rules need ---
  const evaluationStarts = new Map<string, Stamp[]>();
  const flushStarts: Stamp[] = [];
  const signalCalls = new Map<string, Stamp[]>();
  const snapshotPublishes = new Map<string, Stamp[]>();
  const snapshotUnsubscribed = new Map<string, number>();
  const commits = new Map<ModelId, Extract<InspectionEvent, { type: "model-committed" }>[]>();
  const slowEvaluations = new Map<ModelId, Occurrence[]>();
  const slowFlushes: Occurrence[] = [];
  const slowEffects = new Map<string, { modelId: ModelId; hookIndex: number; occurrences: Occurrence[] }>();
  const createdByName = new Map<string, Stamp[]>();
  const disposedByName = new Map<string, number>();
  const rootCandidates: OperationId[] = [];
  const disposedAccesses = new Map<string, { modelId: ModelId; modelName: string; api: string; hookIndex: number; occurrences: Occurrence[] }>();
  const firstSequenceByModel = new Map<ModelId, number>();

  for (const event of events) {
    if (event.modelId !== undefined && !firstSequenceByModel.has(event.modelId)) {
      firstSequenceByModel.set(event.modelId, event.sequence);
    }
    switch (event.type) {
      case "evaluation-started":
        pushStamp(evaluationStarts, String(event.modelId), event);
        break;
      case "flush-started":
        flushStarts.push({ timestamp: event.timestamp, sequence: event.sequence, operationId: event.operationId });
        break;
      case "flush-completed":
        if (event.durationMs >= thresholds.slowFlushMs) {
          slowFlushes.push(pointOccurrence(event, event.durationMs));
        }
        break;
      case "signal-invoked":
        pushStamp(signalCalls, `${event.modelId}\u0000${event.signal}`, event);
        if (event.parentOperationId === undefined) rootCandidates.push(event.operationId);
        break;
      case "state-enqueued":
      case "input-enqueued":
        if (event.parentOperationId === undefined) rootCandidates.push(event.operationId);
        break;
      case "snapshot-published": {
        const key = `${event.modelId}\u0000${event.familyLabel}\u0000${event.path}`;
        pushStamp(snapshotPublishes, key, event);
        if (event.subscriberCount === 0) snapshotUnsubscribed.set(key, (snapshotUnsubscribed.get(key) ?? 0) + 1);
        break;
      }
      case "model-committed": {
        const list = commits.get(event.modelId) ?? [];
        list.push(event);
        commits.set(event.modelId, list);
        break;
      }
      case "evaluation-completed":
        if (event.durationMs >= thresholds.slowEvaluationMs) {
          const list = slowEvaluations.get(event.modelId) ?? [];
          list.push(pointOccurrence(event, event.durationMs));
          slowEvaluations.set(event.modelId, list);
        }
        break;
      case "effect-executed":
        if (event.durationMs >= thresholds.slowFlushMs) {
          const key = `${event.modelId}:${event.hookIndex}:${event.phase}`;
          const entry = slowEffects.get(key) ?? { modelId: event.modelId, hookIndex: event.hookIndex, occurrences: [] };
          entry.occurrences.push(pointOccurrence(event, event.durationMs));
          slowEffects.set(key, entry);
        }
        break;
      case "model-created":
        pushStamp(createdByName, event.modelName, event);
        break;
      case "model-disposed":
        disposedByName.set(event.modelName, (disposedByName.get(event.modelName) ?? 0) + 1);
        break;
      case "disposed-access": {
        const key = `${event.modelId}:${event.hookIndex}:${event.api}`;
        const entry = disposedAccesses.get(key)
          ?? { modelId: event.modelId, modelName: event.modelName, api: event.api, hookIndex: event.hookIndex, occurrences: [] };
        entry.occurrences.push(pointOccurrence(event, event.accessCount));
        disposedAccesses.set(key, entry);
        break;
      }
      default:
        break;
    }
  }

  // --- Storm rules ---
  if (enabled("evaluation-storm")) {
    const rule: RuleDescriptor = {
      ruleId: "evaluation-storm",
      unit: "count/window",
      threshold: thresholds.evaluationStormCount,
      severity: (draft) => (draft.peakValue >= thresholds.evaluationStormCriticalCount ? "critical" : "warning"),
      title: (draft) => `${draft.modelName} evaluated ${draft.peakValue} times in ${W} ms`,
      summary: (draft) =>
        `${draft.modelName} was evaluated up to ${draft.peakValue} times within ${W} ms across ${draft.occurrenceCount} over-threshold evaluations.`,
      suggestion:
        "Trace a sample operation backward to find what keeps scheduling this Model: a Signal or Effect that writes state on every evaluation, an Input that is a new object each time, or two Models updating each other.",
      lookbackMs: W,
    };
    for (const [modelIdText, stamps] of evaluationStarts) {
      const modelId = Number(modelIdText);
      const occurrences = windowOccurrences(stamps, W, rule.threshold);
      for (const draft of mergeOccurrences(occurrences, cooldown, {
        ruleId: rule.ruleId,
        targetKey: `Model#${modelId}`,
        modelId,
        modelName: nameOf(modelId),
      })) drafts.push({ rule, draft });
    }
  }

  if (enabled("flush-storm")) {
    const rule: RuleDescriptor = {
      ruleId: "flush-storm",
      unit: "count/window",
      threshold: thresholds.flushStormCount,
      severity: (draft) => (draft.peakValue >= thresholds.flushStormCount * 2 ? "critical" : "warning"),
      title: (draft) => `${draft.peakValue} flushes in ${W} ms`,
      summary: (draft) =>
        `The scheduler flushed up to ${draft.peakValue} times within ${W} ms; it keeps waking up without settling.`,
      suggestion:
        "Look for work that schedules another flush after every flush: an Effect or Slot that writes state unconditionally, a timer or microtask loop, or a Future that restarts on every commit.",
      lookbackMs: W,
    };
    const occurrences = windowOccurrences(flushStarts, W, rule.threshold);
    for (const draft of mergeOccurrences(occurrences, cooldown, { ruleId: rule.ruleId, targetKey: "scheduler" })) {
      drafts.push({ rule, draft });
    }
  }

  if (enabled("signal-storm")) {
    const rule: RuleDescriptor = {
      ruleId: "signal-storm",
      unit: "count/window",
      threshold: thresholds.signalStormCount,
      severity: () => "warning",
      title: (draft) => `A Signal of ${draft.modelName} invoked ${draft.peakValue} times in ${W} ms`,
      summary: (draft) => `A Signal of ${draft.modelName} was invoked up to ${draft.peakValue} times within ${W} ms.`,
      suggestion:
        "Check who invokes this Signal (trace a sample backward). Repeated invocations from Slots or Effects often mean a feedback loop between connected Models.",
      lookbackMs: W,
    };
    for (const [key, stamps] of signalCalls) {
      const [modelIdText, signal] = key.split("\u0000") as [string, string];
      const modelId = Number(modelIdText);
      const occurrences = windowOccurrences(stamps, W, rule.threshold);
      for (const draft of mergeOccurrences(occurrences, cooldown, {
        ruleId: rule.ruleId,
        targetKey: `Model#${modelId}:${signal}`,
        modelId,
        modelName: nameOf(modelId),
      })) {
        drafts.push({ rule: { ...rule, title: (d) => `${d.modelName}.${signal} invoked ${d.peakValue} times in ${W} ms`, summary: (d) => `${d.modelName}.${signal} was invoked up to ${d.peakValue} times within ${W} ms.` }, draft });
      }
    }
  }

  if (enabled("snapshot-churn")) {
    for (const [key, stamps] of snapshotPublishes) {
      const [modelIdText, familyLabel, path] = key.split("\u0000") as [string, string, string];
      const modelId = Number(modelIdText);
      const unsubscribed = snapshotUnsubscribed.get(key) ?? 0;
      const label = path.length > 0 ? `${familyLabel}.${path}` : familyLabel;
      const rule: RuleDescriptor = {
        ruleId: "snapshot-churn",
        unit: "count/window",
        threshold: thresholds.snapshotChurnCount,
        severity: () => "warning",
        title: (draft) => `${draft.modelName} snapshot ${label} published ${draft.peakValue} times in ${W} ms`,
        summary: (draft) =>
          `Snapshot ${label} of ${draft.modelName} was published up to ${draft.peakValue} times within ${W} ms; ${unsubscribed} of ${stamps.length} publications in the buffer had no subscriber.`,
        suggestion:
          "Publish the snapshot only when its value changes, or publish a smaller derived value. Publications without subscribers are pure cost.",
        lookbackMs: W,
      };
      const occurrences = windowOccurrences(stamps, W, rule.threshold);
      for (const draft of mergeOccurrences(occurrences, cooldown, {
        ruleId: rule.ruleId,
        targetKey: `Model#${modelId}:${label}`,
        modelId,
        modelName: nameOf(modelId),
      })) drafts.push({ rule, draft });
    }
  }

  // --- Streak rules over model-committed ---
  if (enabled("wasted-evaluation-streak") || enabled("unstable-reference-churn")) {
    for (const [modelId, list] of commits) {
      if (enabled("wasted-evaluation-streak")) {
        const rule: RuleDescriptor = {
          ruleId: "wasted-evaluation-streak",
          unit: "count",
          threshold: thresholds.wastedStreakCount,
          severity: (draft) => (draft.peakValue >= thresholds.wastedStreakCount * 4 ? "warning" : "info"),
          title: (draft) => `${draft.modelName} committed ${draft.peakValue} times in a row without an output change`,
          summary: (draft) =>
            `${draft.modelName} was evaluated and committed ${draft.peakValue} consecutive times with an unchanged output.`,
          suggestion:
            "Find why it is re-evaluated (get_evaluation_reasons): an observed Model or Input that changes without affecting this output can be narrowed with a smaller Input or a derived snapshot.",
          lookbackMs: Number.POSITIVE_INFINITY,
        };
        for (const draft of streakDrafts(list, (event) => event.outputChanged === false, rule, cooldown, modelId, nameOf(modelId))) {
          drafts.push({ rule, draft });
        }
      }
      if (enabled("unstable-reference-churn") && source.valuesTransformed === false) {
        const rule: RuleDescriptor = {
          ruleId: "unstable-reference-churn",
          unit: "count",
          threshold: thresholds.unstableReferenceCount,
          severity: () => "warning",
          title: (draft) => `${draft.modelName} returns a new output reference with equal content`,
          summary: (draft) =>
            `${draft.modelName} committed ${draft.peakValue} consecutive outputs that differ only by reference, which wakes every observer each time.`,
          suggestion:
            "Return the previous object when nothing changed, build the output with useMemo keyed on its inputs, or split the output so observers read only what they need.",
          lookbackMs: Number.POSITIVE_INFINITY,
        };
        const isUnstable = (event: Extract<InspectionEvent, { type: "model-committed" }>): boolean => {
          if (event.outputChanged !== true) return false;
          const diff = diffInspectionValuesInternal(event.previousOutput, event.output);
          // Omitted, partial, truncated, empty-object, Getter or unmatched Function values cannot prove equality; never report them.
          return !diff.changed && !diff.omitted && !diff.partial && !diff.truncated && !containsCutValue(event.output) && !containsUnprovableValue(event.output, "output", event.objectIds);
        };
        for (const draft of streakDrafts(list, isUnstable, rule, cooldown, modelId, nameOf(modelId))) {
          drafts.push({ rule, draft });
        }
      }
    }
  }

  // --- Calls into disposed Models (only recorded while disposed-access tracking is on) ---
  if (enabled("disposed-operation-access")) {
    for (const entry of disposedAccesses.values()) {
      const handle = `${entry.api}[${entry.hookIndex}]`;
      const rule: RuleDescriptor = {
        ruleId: "disposed-operation-access",
        unit: "count",
        threshold: 1,
        severity: () => "warning",
        title: (draft) => `${draft.modelName} ${handle} called after dispose (${draft.peakValue}×)`,
        summary: (draft) =>
          `A setter or dispatch of ${draft.modelName} (${handle}) was called ${draft.peakValue} times after the Model began disposing; the runtime dropped every call.`,
        suggestion:
          "Something outside the Model still holds this setter: a timer, listener or Promise callback that was not cleaned up. The callerStack of the first disposed-access events shows where it is called from; clear it in a useEffect cleanup or useResource close.",
        lookbackMs: 0,
      };
      for (const draft of mergeOccurrences(entry.occurrences, cooldown, {
        ruleId: rule.ruleId,
        targetKey: `Model#${entry.modelId}:${handle}`,
        modelId: entry.modelId,
        modelName: entry.modelName,
        ...(entry.hookIndex >= 0 ? { hookIndex: entry.hookIndex } : {}),
      })) drafts.push({ rule, draft });
    }
  }

  // --- Slow work ---
  if (enabled("slow-evaluation")) {
    const rule: RuleDescriptor = {
      ruleId: "slow-evaluation",
      unit: "ms",
      threshold: thresholds.slowEvaluationMs,
      severity: (draft) => (draft.peakValue >= thresholds.slowEvaluationCriticalMs ? "critical" : "warning"),
      title: (draft) => `${draft.modelName} evaluation took ${round(draft.peakValue)} ms`,
      summary: (draft) =>
        `${draft.occurrenceCount} evaluations of ${draft.modelName} took at least ${thresholds.slowEvaluationMs} ms (longest ${round(draft.peakValue)} ms).`,
      suggestion:
        "Move heavy computation out of the evaluation body (useMemo with precise dependencies, a Future, or a precomputed Input).",
      lookbackMs: 0,
    };
    for (const [modelId, occurrences] of slowEvaluations) {
      for (const draft of mergeOccurrences(occurrences, cooldown, {
        ruleId: rule.ruleId,
        targetKey: `Model#${modelId}`,
        modelId,
        modelName: nameOf(modelId),
      })) drafts.push({ rule, draft });
    }
  }

  if (enabled("slow-flush-or-effect")) {
    const flushRule: RuleDescriptor = {
      ruleId: "slow-flush-or-effect",
      unit: "ms",
      threshold: thresholds.slowFlushMs,
      severity: () => "warning",
      title: (draft) => `Flush took ${round(draft.peakValue)} ms`,
      summary: (draft) =>
        `${draft.occurrenceCount} flushes took at least ${thresholds.slowFlushMs} ms (longest ${round(draft.peakValue)} ms). Individual evaluations may be fast while many Models are propagated in one flush.`,
      suggestion:
        "Use get_performance_profile or the evaluation history to split the flush into Model evaluations, Signals and Effects, then reduce the fan-out.",
      lookbackMs: 0,
    };
    for (const draft of mergeOccurrences(slowFlushes, cooldown, { ruleId: flushRule.ruleId, targetKey: "flush" })) {
      drafts.push({ rule: flushRule, draft });
    }
    for (const [key, entry] of slowEffects) {
      const phase = key.slice(key.lastIndexOf(":") + 1);
      const rule: RuleDescriptor = {
        ...flushRule,
        title: (draft) => `${draft.modelName} useEffect #${entry.hookIndex} ${phase} took ${round(draft.peakValue)} ms`,
        summary: (draft) =>
          `${draft.occurrenceCount} ${phase} runs of useEffect #${entry.hookIndex} in ${draft.modelName} took at least ${thresholds.slowFlushMs} ms (longest ${round(draft.peakValue)} ms).`,
        suggestion: "Keep Effect setup and cleanup short; start long work asynchronously (useFuture/useResource).",
      };
      for (const draft of mergeOccurrences(entry.occurrences, cooldown, {
        ruleId: rule.ruleId,
        targetKey: `Model#${entry.modelId}:effect#${entry.hookIndex}:${phase}`,
        modelId: entry.modelId,
        modelName: nameOf(entry.modelId),
        hookIndex: entry.hookIndex,
      })) drafts.push({ rule, draft });
    }
  }

  // --- Propagation ---
  if (enabled("propagation-cascade")) {
    const seen = new Set<OperationId>();
    const roots = rootCandidates.slice(Math.max(0, rootCandidates.length - MAX_PROPAGATION_ROOTS));
    const byTarget = new Map<string, { base: Pick<Draft, "ruleId" | "targetKey" | "modelId" | "modelName">; occurrences: Occurrence[]; unit: "depth" | "models" }>();
    for (const root of roots) {
      if (seen.has(root)) continue;
      let graph: CausalityGraph;
      try {
        graph = source.traceForward(root);
      } catch {
        continue;
      }
      for (const node of graph.nodes) seen.add(node.operationId);
      const depth = forwardDepth(graph);
      const models = new Set<ModelId>();
      for (const node of graph.nodes) if (node.modelId !== undefined) models.add(node.modelId);
      const depthRatio = depth / Math.max(1, thresholds.propagationDepth);
      const modelRatio = models.size / Math.max(1, thresholds.propagationModelCount);
      if (depthRatio < 1 && modelRatio < 1) continue;
      const rootNode = graph.nodes.find((node) => node.operationId === root);
      if (rootNode === undefined) continue;
      const unit = depthRatio >= modelRatio ? "depth" : "models";
      const targetKey = `${rootNode.primaryType}:${rootNode.modelId ?? "-"}:${rootNode.label}`;
      const entry = byTarget.get(targetKey) ?? {
        base: {
          ruleId: "propagation-cascade" as const,
          targetKey,
          ...(rootNode.modelId !== undefined ? { modelId: rootNode.modelId, modelName: nameOf(rootNode.modelId) } : {}),
        },
        occurrences: [],
        unit,
      };
      let lastTimestamp = rootNode.timestamp;
      let lastSequence = rootNode.events[0]?.sequence ?? 0;
      for (const node of graph.nodes) {
        for (const nodeEvent of node.events) {
          if (nodeEvent.sequence > lastSequence) {
            lastSequence = nodeEvent.sequence;
            lastTimestamp = nodeEvent.timestamp;
          }
        }
      }
      entry.occurrences.push({
        timestamp: lastTimestamp,
        sequence: lastSequence,
        operationId: root,
        startTimestamp: rootNode.timestamp,
        startSequence: rootNode.events[0]?.sequence ?? lastSequence,
        value: unit === "depth" ? depth : models.size,
      });
      byTarget.set(targetKey, entry);
    }
    for (const entry of byTarget.values()) {
      const rule: RuleDescriptor = {
        ruleId: "propagation-cascade",
        unit: entry.unit,
        threshold: entry.unit === "depth" ? thresholds.propagationDepth : thresholds.propagationModelCount,
        severity: (draft) => (draft.peakValue >= 2 * (entry.unit === "depth" ? thresholds.propagationDepth : thresholds.propagationModelCount) ? "warning" : "info"),
        title: (draft) =>
          entry.unit === "depth"
            ? `One operation caused a chain ${draft.peakValue} steps deep`
            : `One operation reached ${draft.peakValue} Models`,
        summary: (draft) =>
          `${draft.targetKey} started ${draft.occurrenceCount} propagation(s) whose forward causal graph reached ${entry.unit === "depth" ? `depth ${draft.peakValue}` : `${draft.peakValue} Models`}.`,
        suggestion:
          "Trace a sample forward to see the fan-out. Narrow what each Model observes, or batch the change so one update does not cascade through every dependent.",
        lookbackMs: 0,
      };
      entry.occurrences.sort((a, b) => a.sequence - b.sequence);
      for (const draft of mergeOccurrences(entry.occurrences, cooldown, entry.base)) drafts.push({ rule, draft });
    }
  }

  // --- Lifetime growth ---
  if (enabled("instance-growth")) {
    const liveByName = new Map<string, number>();
    for (const model of source.models) {
      if (model.status === "disposed" || model.status === "disposing") continue;
      liveByName.set(model.name, (liveByName.get(model.name) ?? 0) + 1);
    }
    for (const [name, created] of createdByName) {
      const disposed = disposedByName.get(name) ?? 0;
      const net = created.length - disposed;
      const live = liveByName.get(name) ?? 0;
      if (net < thresholds.instanceGrowthNetCount || disposed / created.length >= 0.1) continue;
      // An offline session has no live count beyond its export; the buffer alone decides there.
      if (source.live && live < thresholds.instanceGrowthNetCount) continue;
      const first = created[0]!;
      const last = created[created.length - 1]!;
      const rule: RuleDescriptor = {
        ruleId: "instance-growth",
        unit: "count",
        threshold: thresholds.instanceGrowthNetCount,
        severity: () => "warning",
        title: () => `${name}: ${net} more instances created than disposed`,
        summary: () =>
          `${created.length} ${name} instances were created and ${disposed} disposed in the buffer; ${live} are alive now.`,
        suggestion:
          "Check who creates these Models and whether their owner disposes them (useModel ownership, createModel without dispose, keys that change every evaluation).",
        lookbackMs: Number.POSITIVE_INFINITY,
      };
      drafts.push({
        rule,
        draft: {
          ruleId: rule.ruleId,
          targetKey: `ModelName:${name}`,
          modelName: name,
          occurrenceCount: created.length,
          peakValue: net,
          firstTimestamp: first.timestamp,
          lastTimestamp: last.timestamp,
          firstSequence: first.sequence,
          lastSequence: last.sequence,
          samples: created.slice(-5).map((stamp) => stamp.operationId),
          detail: {},
        },
      });
    }
  }

  if (enabled("connection-growth")) {
    const byIds = new Map<string, ModelRelation[]>();
    const byNames = new Map<string, ModelRelation[]>();
    for (const relation of source.relations) {
      if (relation.kind !== "connection") continue;
      if (relation.status !== "active" && relation.status !== "manual") continue;
      const idKey = `${relation.sourceModelId}:${relation.signal}->${relation.destinationModelId}:${relation.slot}`;
      const nameKey = `${nameOf(relation.sourceModelId)}.${relation.signal}->${nameOf(relation.destinationModelId)}.${relation.slot}`;
      byIds.set(idKey, [...(byIds.get(idKey) ?? []), relation]);
      byNames.set(nameKey, [...(byNames.get(nameKey) ?? []), relation]);
    }
    const connectionEvents = new Map<number, Extract<InspectionEvent, { type: "connection-changed" }>>();
    for (const event of events) {
      if (event.type === "connection-changed" && event.change === "connected") connectionEvents.set(event.connectionId, event);
    }
    const emit = (targetKey: string, relations: ModelRelation[], duplicate: boolean): void => {
      const stamps = relations
        .map((relation) => (relation.kind === "connection" ? connectionEvents.get(relation.connectionId) : undefined))
        .filter((event): event is NonNullable<typeof event> => event !== undefined)
        .sort((a, b) => a.sequence - b.sequence);
      const firstRelation = relations[0];
      const sourceModelId = firstRelation?.kind === "connection" ? firstRelation.sourceModelId : undefined;
      const rule: RuleDescriptor = {
        ruleId: "connection-growth",
        unit: "count",
        threshold: duplicate ? 2 : thresholds.connectionGrowthCount,
        severity: () => "warning",
        title: () =>
          duplicate ? `Duplicate connection ${targetKey}` : `${relations.length} active connections ${targetKey}`,
        summary: () =>
          duplicate
            ? `${relations.length} active connections join the same Signal and Slot of the same Models, so each invocation is delivered ${relations.length} times.`
            : `${relations.length} active connections share the pattern ${targetKey}; connections of disposed or replaced Models may not be released.`,
        suggestion: duplicate
          ? "Make one Model own the connection (one useConnect), or disconnect before connecting again."
          : "Check that the Model owning each useConnect is disposed with the Models it connects.",
        lookbackMs: Number.POSITIVE_INFINITY,
      };
      const first = stamps[0];
      const last = stamps[stamps.length - 1];
      drafts.push({
        rule,
        draft: {
          ruleId: rule.ruleId,
          targetKey: `${duplicate ? "duplicate" : "pattern"}:${targetKey}`,
          ...(sourceModelId !== undefined ? { modelId: sourceModelId, modelName: nameOf(sourceModelId) } : {}),
          occurrenceCount: relations.length,
          peakValue: relations.length,
          firstTimestamp: first?.timestamp ?? source.referenceTimestamp,
          lastTimestamp: last?.timestamp ?? source.referenceTimestamp,
          firstSequence: first?.sequence ?? 0,
          lastSequence: last?.sequence ?? 0,
          samples: stamps.slice(-5).map((event) => event.operationId),
          // Without the connect events the start is unknown.
          detail: { missingStart: stamps.length < relations.length ? 1 : 0 },
        },
      });
    };
    for (const [key, relations] of byIds) if (relations.length > 1) emit(key, relations, true);
    for (const [key, relations] of byNames) {
      if (relations.length >= thresholds.connectionGrowthCount) emit(key, relations, false);
    }
  }

  // --- Pending operations as incidents ---
  const stalledRules: readonly AnomalyRuleId[] = ["stalled-future", "stalled-resource", "stalled-transaction", "stalled-external", "late-future-rejection"];
  if (stalledRules.some((ruleId) => enabled(ruleId))) {
    const pending = analyzePendingOperationsInternal(source, {
      thresholds: {
        stalledFutureMs: thresholds.stalledFutureMs,
        stalledResourceMs: thresholds.stalledResourceMs,
        stalledTransactionMs: thresholds.stalledTransactionMs,
        stalledExternalMs: thresholds.stalledExternalMs,
      },
    });
    for (const operation of pending.operations) {
      if (!operation.stalled) continue;
      const ruleId = `stalled-${operation.kind}` as AnomalyRuleId;
      if (!enabled(ruleId)) continue;
      const { rule, draft } = stalledDraft(operation, ruleId, nameOf, source.referenceTimestamp);
      if (fromSequence !== undefined && draft.lastSequence < fromSequence) continue;
      if (toSequence !== undefined && draft.firstSequence > toSequence) continue;
      drafts.push({ rule, draft });
    }
    if (enabled("late-future-rejection")) {
      const byHook = new Map<string, Occurrence[]>();
      for (const rejection of pending.lateRejections) {
        if (fromSequence !== undefined && rejection.sequence < fromSequence) continue;
        if (toSequence !== undefined && rejection.sequence > toSequence) continue;
        const key = `${rejection.modelId}:${rejection.hookIndex}`;
        byHook.set(key, [...(byHook.get(key) ?? []), pointOccurrence(rejection, 1)]);
      }
      for (const [key, occurrences] of byHook) {
        const [modelIdText, hookIndexText] = key.split(":") as [string, string];
        const modelId = Number(modelIdText);
        const hookIndex = Number(hookIndexText);
        const rule: RuleDescriptor = {
          ruleId: "late-future-rejection",
          unit: "count",
          threshold: 1,
          severity: () => "warning",
          title: (draft) => `${draft.modelName} useFuture #${hookIndex} rejected after it was cancelled`,
          summary: (draft) =>
            `${draft.occurrenceCount} cancelled run(s) of useFuture #${hookIndex} in ${draft.modelName} kept running and failed later.`,
          suggestion: "Pass the AbortSignal to the asynchronous work and stop it when the signal aborts.",
          lookbackMs: 0,
        };
        for (const draft of mergeOccurrences(occurrences, cooldown, {
          ruleId: rule.ruleId,
          targetKey: `Model#${modelId}:future#${hookIndex}`,
          modelId,
          modelName: nameOf(modelId),
          hookIndex,
        })) {
          draft.peakValue = draft.occurrenceCount;
          drafts.push({ rule, draft });
        }
      }
    }
  }

  // --- Finish: severity, completeness, ids, filters ---
  const dropBoundaries = computeDropBoundaries(source, events);
  const firstTargetSequence = (draft: Draft): number | undefined =>
    draft.modelId !== undefined ? firstSequenceByModel.get(draft.modelId) : events[0]?.sequence;
  const minRank = SEVERITY_RANK[options?.minSeverity ?? "info"];
  const incidents: AnomalyIncident[] = [];
  const updateMemo = memo !== undefined && fromSequence === undefined && toSequence === undefined && options?.thresholds === undefined;
  for (const { rule, draft } of drafts) {
    if (options?.modelId !== undefined && draft.modelId !== options.modelId) continue;
    const severity = rule.severity(draft);
    if (SEVERITY_RANK[severity] < minRank) continue;
    const completeness = completenessOf(draft, rule, dropBoundaries, firstTargetSequence(draft));
    const memoKey = `${draft.ruleId}\u0000${draft.targetKey}`;
    let incidentId = `${draft.ruleId}:${draft.targetKey}:${draft.firstSequence}`;
    const known = memo?.get(memoKey);
    if (known !== undefined) {
      const continued = known.find(
        (entry) => entry.lastSequence >= draft.firstSequence && entry.incidentId !== incidentId,
      );
      if (continued !== undefined) incidentId = continued.incidentId;
    }
    if (updateMemo && memo !== undefined) {
      const list = memo.get(memoKey) ?? [];
      const existing = list.find((entry) => entry.incidentId === incidentId);
      if (existing !== undefined) existing.lastSequence = Math.max(existing.lastSequence, draft.lastSequence);
      else list.push({ incidentId, lastSequence: draft.lastSequence });
      memo.set(memoKey, list);
    }
    const activeWindow = Math.max(W, cooldown);
    incidents.push(Object.freeze({
      incidentId,
      ruleId: draft.ruleId,
      severity,
      targetKey: draft.targetKey,
      ...(draft.modelId !== undefined ? { modelId: draft.modelId } : {}),
      ...(draft.modelName !== undefined ? { modelName: draft.modelName } : {}),
      ...(draft.hookIndex !== undefined ? { hookIndex: draft.hookIndex } : {}),
      title: rule.title(draft),
      summary: rule.summary(draft),
      suggestion: rule.suggestion,
      occurrenceCount: draft.occurrenceCount,
      peakValue: draft.peakValue,
      thresholdValue: rule.threshold,
      unit: rule.unit,
      firstTimestamp: draft.firstTimestamp,
      lastTimestamp: draft.lastTimestamp,
      firstSequence: draft.firstSequence,
      lastSequence: draft.lastSequence,
      sampleOperationIds: Object.freeze(draft.samples.slice()),
      activeNow: isStalledRule(draft.ruleId) || source.referenceTimestamp - draft.lastTimestamp <= activeWindow,
      completeness: draft.detail.missingStart === 1 ? "lower-bound" : completeness,
    }));
  }
  if (updateMemo && memo !== undefined) pruneMemo(memo, events[0]?.sequence);
  incidents.sort((a, b) => b.lastSequence - a.lastSequence || SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity]);
  return Object.freeze(incidents);
}

/** `true` when a serialized value was cut or omitted (depth, entry or string limits, `captureValues: false`), so equal-looking values may differ. */
function containsCutValue(value: unknown, depth = 0): boolean {
  if (depth > 64 || typeof value !== "object" || value === null) {
    return typeof value === "string" && /…\(\+\d+ chars\)$/.test(value);
  }
  if (Array.isArray(value)) return value.some((item) => containsCutValue(item, depth + 1));
  const record = value as Record<string, unknown>;
  if (typeof record.__behavonInspect__ === "string") {
    const tag = record.__behavonInspect__;
    if (record.truncated === true || tag === "Truncated" || tag === "MaxDepth" || tag === "Circular" || tag === "Omitted") return true;
  }
  if (Object.prototype.hasOwnProperty.call(record, "__behavonTruncatedKeys__")) return true;
  for (const entry of Object.values(record)) {
    if (containsCutValue(entry, depth + 1)) return true;
  }
  return false;
}

/**
 * `true` when an output that diffs equal to its predecessor may still differ (BUG-141): an empty plain object
 * (private fields and Symbol keys serialize as `{}`) or a Getter anywhere, or a Function whose identity at the same
 * path in `previousOutput` is unknown or different. Called only after the diff found both sides structurally equal.
 * Arrays, Maps and Sets stay countable: the serializer reads every index or entry up to the limit and marks the rest
 * truncated, so an empty one is fully revealed.
 */
function containsUnprovableValue(
  value: unknown,
  path: string,
  objectIds: Readonly<Record<string, number>> | undefined,
  depth = 0,
): boolean {
  if (depth > 64 || typeof value !== "object" || value === null) return false;
  if (Array.isArray(value)) {
    return value.some((item, index) => containsUnprovableValue(item, joinInspectionPath(path, index), objectIds, depth + 1));
  }
  const record = value as Record<string, unknown>;
  const tag = record.__behavonInspect__;
  if (tag === "Getter" || tag === "Unreadable" || tag === "Symbol") return true;
  if (tag === "Function") {
    const id = objectIds?.[path];
    const previousId = objectIds?.[`previousOutput${path.slice("output".length)}`];
    return id === undefined || id !== previousId;
  }
  const keys = Object.keys(record);
  if (keys.length === 0) return true;
  return keys.some((key) => containsUnprovableValue(record[key], joinInspectionPath(path, key), objectIds, depth + 1));
}

function isStalledRule(ruleId: AnomalyRuleId): boolean {
  return ruleId.startsWith("stalled-");
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}

function pointOccurrence(
  event: { readonly timestamp: number; readonly sequence: number; readonly operationId: OperationId },
  value: number,
): Occurrence {
  return {
    timestamp: event.timestamp,
    sequence: event.sequence,
    operationId: event.operationId,
    startTimestamp: event.timestamp,
    startSequence: event.sequence,
    value,
  };
}

function streakDrafts(
  commits: readonly Extract<InspectionEvent, { type: "model-committed" }>[],
  matches: (event: Extract<InspectionEvent, { type: "model-committed" }>) => boolean,
  rule: RuleDescriptor,
  cooldownMs: number,
  modelId: ModelId,
  modelName: string,
): Draft[] {
  const occurrences: Occurrence[] = [];
  let runStart = -1;
  const flush = (endExclusive: number): void => {
    if (runStart < 0) return;
    const length = endExclusive - runStart;
    if (length >= rule.threshold) {
      const first = commits[runStart]!;
      const last = commits[endExclusive - 1]!;
      occurrences.push({
        timestamp: last.timestamp,
        sequence: last.sequence,
        operationId: last.operationId,
        startTimestamp: first.timestamp,
        startSequence: first.sequence,
        value: length,
      });
    }
    runStart = -1;
  };
  for (let index = 0; index < commits.length; index += 1) {
    if (matches(commits[index]!)) {
      if (runStart < 0) runStart = index;
    } else {
      flush(index);
    }
  }
  flush(commits.length);
  const drafts = mergeOccurrences(occurrences, cooldownMs, {
    ruleId: rule.ruleId,
    targetKey: `Model#${modelId}`,
    modelId,
    modelName,
  });
  for (const draft of drafts) {
    // Samples of a streak: the commit operations at the end of each run.
    draft.samples = draft.samples.slice(0, 5);
  }
  return drafts;
}

function forwardDepth(graph: CausalityGraph): number {
  const children = new Map<OperationId, OperationId[]>();
  for (const edge of graph.edges) {
    const list = children.get(edge.fromOperationId) ?? [];
    list.push(edge.toOperationId);
    children.set(edge.fromOperationId, list);
  }
  const depthOf = new Map<OperationId, number>([[graph.rootOperationId, 0]]);
  const queue: OperationId[] = [graph.rootOperationId];
  let maxDepth = 0;
  while (queue.length > 0) {
    const current = queue.shift()!;
    const depth = depthOf.get(current)!;
    for (const child of children.get(current) ?? []) {
      if (depthOf.has(child)) continue;
      depthOf.set(child, depth + 1);
      maxDepth = Math.max(maxDepth, depth + 1);
      queue.push(child);
    }
  }
  return maxDepth;
}

interface DropBoundary {
  readonly fromSequence: number;
  readonly toSequence: number;
  /** Timestamp of the first retained event after the drop, if any. */
  readonly resumeTimestamp?: number;
}

function findFirstEventAfterSequence(
  sortedEvents: readonly InspectionEvent[],
  sequence: number,
): InspectionEvent | undefined {
  let low = 0;
  let high = sortedEvents.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (sortedEvents[mid]!.sequence > sequence) {
      high = mid;
    } else {
      low = mid + 1;
    }
  }
  return low < sortedEvents.length ? sortedEvents[low] : undefined;
}

function computeDropBoundaries(source: AnomalyAnalysisSource, events: readonly InspectionEvent[]): DropBoundary[] {
  return source.drops.map((drop) => {
    const resume =
      findFirstEventAfterSequence(source.events, drop.toSequence) ??
      findFirstEventAfterSequence(events, drop.toSequence);
    return {
      fromSequence: drop.fromSequence,
      toSequence: drop.toSequence,
      ...(resume !== undefined ? { resumeTimestamp: resume.timestamp } : {}),
    };
  });
}

function completenessOf(
  draft: Draft,
  rule: RuleDescriptor,
  drops: readonly DropBoundary[],
  firstTargetSequence: number | undefined,
): InspectionCompleteness {
  for (const drop of drops) {
    // Events inside the incident's range were lost.
    if (drop.fromSequence <= draft.lastSequence && drop.toSequence >= draft.firstSequence) return "lower-bound";
    if (drop.toSequence >= draft.firstSequence) continue;
    // Events just before the incident were lost and could have belonged to it.
    if (rule.lookbackMs === Number.POSITIVE_INFINITY) {
      if (firstTargetSequence === undefined || firstTargetSequence >= draft.firstSequence) return "lower-bound";
      continue;
    }
    if (rule.lookbackMs > 0 && drop.resumeTimestamp !== undefined && drop.resumeTimestamp >= draft.firstTimestamp - rule.lookbackMs) {
      return "lower-bound";
    }
  }
  return "exact";
}

function stalledDraft(
  operation: PendingOperation,
  ruleId: AnomalyRuleId,
  nameOf: (modelId: ModelId) => string,
  referenceTimestamp: number,
): { rule: RuleDescriptor; draft: Draft } {
  const subject = (() => {
    switch (operation.kind) {
      case "future":
        return `useFuture #${operation.hookIndex ?? "?"}`;
      case "resource":
        return `useResource #${operation.hookIndex ?? "?"} ${operation.operationKind}`;
      case "transaction":
        return `transaction ${String(operation.transactionKey)}`;
      case "external":
        return `${operation.source} ${operation.label}`;
    }
  })();
  const targetKey = operation.kind === "external"
    ? `external:${operation.source}:${operation.externalId}`
    : operation.kind === "transaction"
      ? `Model#${operation.modelId ?? "?"}:transaction:${String(operation.transactionKey)}`
      : `Model#${operation.modelId ?? "?"}:${operation.kind}#${operation.hookIndex ?? "?"}`;
  const suggestion = (() => {
    switch (operation.kind) {
      case "future":
        return "Check that the asynchronous function settles and honours its AbortSignal; with serial concurrency every queued run waits for it.";
      case "resource":
        return operation.closeWaitingForActions === true
          ? "The close is waiting for running actions; make actions finish or abort with the Resource."
          : "Check that the open/close function settles; a Resource that never opens or closes blocks queued operations.";
      case "transaction":
        return "A transaction holds its label-state locks until it commits or rolls back; updates to those states are deferred meanwhile.";
      case "external":
        return "The external library reported a start without a completion; check its completion or cancellation reporting.";
    }
  })();
  const startTimestamp = operation.startedAt ?? referenceTimestamp;
  const startSequence = operation.startedSequence ?? 0;
  const rule: RuleDescriptor = {
    ruleId,
    unit: "ms",
    threshold: operation.thresholdMs,
    severity: () => "warning",
    title: (draft) => `${draft.modelName ?? ""} ${subject} pending for ${round(draft.peakValue)} ms`.trim(),
    summary: (draft) =>
      `${subject}${draft.modelName !== undefined ? ` in ${draft.modelName}` : ""} has not finished after ${round(draft.peakValue)} ms (threshold ${operation.thresholdMs} ms).`,
    suggestion,
    lookbackMs: 0,
  };
  return {
    rule,
    draft: {
      ruleId,
      targetKey,
      ...(operation.modelId !== undefined ? { modelId: operation.modelId, modelName: operation.modelName ?? nameOf(operation.modelId) } : {}),
      ...(operation.hookIndex !== undefined ? { hookIndex: operation.hookIndex } : {}),
      occurrenceCount: 1,
      peakValue: operation.elapsedMs ?? 0,
      firstTimestamp: startTimestamp,
      lastTimestamp: startTimestamp,
      firstSequence: startSequence,
      lastSequence: startSequence,
      samples: operation.startedByOperationId !== undefined ? [operation.startedByOperationId] : [],
      detail: { missingStart: operation.completeness === "lower-bound" ? 1 : 0 },
    },
  };
}

function pruneMemo(memo: IncidentIdMemo, firstRetainedSequence: number | undefined): void {
  if (firstRetainedSequence === undefined) {
    memo.clear();
    return;
  }
  for (const [key, list] of memo) {
    const kept = list.filter((entry) => entry.lastSequence >= firstRetainedSequence);
    if (kept.length === 0) memo.delete(key);
    else memo.set(key, kept);
  }
}
