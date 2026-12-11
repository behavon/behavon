import type {
  ConnectionId,
  ExecutionCause,
  ExternalCauseDescriptor,
  InspectionEvent,
  ModelId,
  OperationId,
  RecordedModelSummary,
  TransactionKey,
} from "behavon/inspector";
import { describeExecutionCause } from "../components/ValueTreeView.js";
import type { HookNamesByModel } from "./hook-names.js";

export type ModelActivityRole =
  | "entry-commit"
  | "entry"
  | "committed"
  | "rolled-back"
  | "discarded"
  | "invoked";

export interface ModelWaveActivity {
  readonly modelId: ModelId;
  readonly role: ModelActivityRole;
  readonly badgeLabel: string;
  readonly headline: string;
  readonly inboundSummary?: string;
  readonly inboundOperationId?: OperationId;
  readonly evaluationOutcome?: "commit" | "discard" | "retry" | "error";
  readonly evaluationOperationId?: OperationId;
  readonly outputChanged?: boolean;
  readonly causes: readonly ExecutionCause[];
  readonly causeSummary?: string;
  readonly traceOperationId: OperationId;
  readonly traceDirection: "backward" | "forward";
}

export interface ModelLastKnownActivity {
  readonly modelId: ModelId;
  readonly lastInboundSummary?: string;
  readonly lastInboundOperationId?: OperationId;
  readonly lastEvaluationOutcome?: "commit" | "discard" | "retry" | "error";
  readonly lastEvaluationOperationId?: OperationId;
  readonly lastCauses: readonly ExecutionCause[];
  readonly lastCauseSummary?: string;
  readonly lastRollbackSummary?: string;
  readonly lastRollbackOperationId?: OperationId;
}

export interface RecentActivityOverlay {
  readonly hasPostMountActivity: boolean;
  readonly waveTriggerLabel: string | null;
  readonly waveOperationId: OperationId | null;
  readonly waveTimestamp: number | null;
  readonly entryModelId: ModelId | null;
  readonly byModelId: Readonly<Record<number, ModelWaveActivity>>;
  readonly lastKnownByModelId: Readonly<Record<number, ModelLastKnownActivity>>;
  /** `useConnect` and `useListen` connections that delivered in the wave. */
  readonly activeConnectionIds: readonly ConnectionId[];
  /** `useRules` inputs that filled a Fact in the wave, by `ruleInputActivityKey`. */
  readonly activeRuleInputKeys: readonly string[];
  readonly activePortPairs: readonly string[];
  readonly activeObservationPairs: readonly string[];
  readonly activeSnapshotOwnerIds: readonly ModelId[];
}

export function ruleInputActivityKey(
  sourceModelId: ModelId,
  signal: string,
  ownerModelId: ModelId,
  hookIndex: number,
  input: string,
): string {
  return `${sourceModelId}.${signal}->${ownerModelId}:${hookIndex}:${input}`;
}

function isInitialOnlyCauses(causes: readonly ExecutionCause[]): boolean {
  return causes.length > 0 && causes.every((c) => c.kind === "initial");
}

function summarizeCausesCompact(
  causes: readonly ExecutionCause[],
  hookNamesByModel?: HookNamesByModel,
): string | undefined {
  if (causes.length === 0) return undefined;
  const parts = causes.map((c) => describeExecutionCause(c, hookNamesByModel));
  if (parts.length <= 2) return parts.join(" · ");
  return `${parts[0]} · ${parts[1]} (+${parts.length - 2} more)`;
}

function mergeWaveCauses(
  previous: readonly ExecutionCause[],
  incoming: readonly ExecutionCause[],
): readonly ExecutionCause[] {
  const merged: ExecutionCause[] = [...previous];
  for (const next of incoming) {
    if (next.kind === "future") {
      const idx = merged.findIndex(
        (c) => c.kind === "future" && c.hookIndex === next.hookIndex && c.runKey === next.runKey,
      );
      if (idx >= 0) {
        merged[idx] = next;
        continue;
      }
    } else if (next.kind === "resource") {
      const idx = merged.findIndex(
        (c) => c.kind === "resource" && c.hookIndex === next.hookIndex,
      );
      if (idx >= 0) {
        merged[idx] = next;
        continue;
      }
    }
    const label = describeExecutionCause(next);
    if (!merged.some((c) => describeExecutionCause(c) === label)) {
      merged.push(next);
    }
  }
  return merged;
}

function descriptorMatchesOps(
  descriptor: ExternalCauseDescriptor | undefined,
  waveOps: ReadonlySet<OperationId>,
): boolean {
  if (descriptor === undefined) return false;
  if (descriptor.upstreamOperationId !== undefined && waveOps.has(descriptor.upstreamOperationId)) {
    return true;
  }
  if (descriptor.upstreamOperationIds !== undefined) {
    for (const opId of descriptor.upstreamOperationIds) {
      if (waveOps.has(opId)) return true;
    }
  }
  return false;
}

function causesMatchOps(
  causes: readonly ExecutionCause[],
  waveOps: ReadonlySet<OperationId>,
): boolean {
  for (const cause of causes) {
    if (cause.operationId !== undefined && waveOps.has(cause.operationId)) return true;
    if (
      cause.kind === "future" &&
      cause.startedByOperationId !== undefined &&
      waveOps.has(cause.startedByOperationId)
    ) {
      return true;
    }
    if (
      cause.kind === "resource" &&
      cause.initiatedByOperationId !== undefined &&
      waveOps.has(cause.initiatedByOperationId)
    ) {
      return true;
    }
    if (cause.kind === "external-store" && descriptorMatchesOps(cause.externalSource, waveOps)) {
      return true;
    }
    if (cause.kind === "external" && descriptorMatchesOps(cause.descriptor, waveOps)) {
      return true;
    }
  }
  return false;
}

function isRootRequestAnchor(
  event: InspectionEvent,
): event is Extract<
  InspectionEvent,
  { readonly type: "signal-invoked" | "slot-delivered" | "input-enqueued" }
> {
  if (event.parentOperationId !== undefined) return false;
  if (event.type === "signal-invoked") return true;
  if (event.type === "slot-delivered" && event.delivery === "direct") return true;
  if (event.type === "input-enqueued") return true;
  return false;
}

function describeAnchorTrigger(
  event: Extract<
    InspectionEvent,
    { readonly type: "signal-invoked" | "slot-delivered" | "input-enqueued" }
  >,
  modelNameById: ReadonlyMap<ModelId, string>,
): string {
  const prefix = `${modelNameById.get(event.modelId) ?? "Model"} #${event.modelId}`;
  if (event.type === "signal-invoked") {
    return `${prefix}.${event.signal}(${event.args.length} arg${event.args.length === 1 ? "" : "s"})`;
  }
  if (event.type === "slot-delivered") {
    return `${prefix}.${event.slot}(${event.args.length} arg${event.args.length === 1 ? "" : "s"}) [Slot]`;
  }
  return `${prefix} setInput`;
}

export function deriveRecentActivity(
  events: readonly InspectionEvent[],
  models: readonly RecordedModelSummary[],
  hookNamesByModel?: HookNamesByModel,
): RecentActivityOverlay {
  const modelNameById = new Map<ModelId, string>();
  const liveIds = new Set<ModelId>();
  const allKnownIds = new Set<ModelId>();
  for (const m of models) {
    modelNameById.set(m.id, m.name);
    allKnownIds.add(m.id);
    if (m.status !== "disposed") liveIds.add(m.id);
  }
  const relevantIds = liveIds.size > 0 ? liveIds : allKnownIds;

  // 1. Single pass for operation->model map, evaluation-started causes, tx participants, and per-model last known activity.
  const opModelMap = new Map<OperationId, ModelId>();
  const evalCausesByOp = new Map<OperationId, readonly ExecutionCause[]>();
  const stagedModelsByRootTx = new Map<TransactionKey, Set<ModelId>>();
  const mutableLastKnown = new Map<
    ModelId,
    {
      lastInboundSummary?: string;
      lastInboundOperationId?: OperationId;
      lastEvaluationOutcome?: "commit" | "discard" | "retry" | "error";
      lastEvaluationOperationId?: OperationId;
      lastCauses: readonly ExecutionCause[];
      lastCauseSummary?: string;
      lastRollbackSummary?: string;
      lastRollbackOperationId?: OperationId;
    }
  >();

  const ensureLastKnown = (modelId: ModelId) => {
    let entry = mutableLastKnown.get(modelId);
    if (entry === undefined) {
      entry = { lastCauses: [] };
      mutableLastKnown.set(modelId, entry);
    }
    return entry;
  };

  for (const event of events) {
    if (event.modelId !== undefined && !opModelMap.has(event.operationId)) {
      opModelMap.set(event.operationId, event.modelId);
    }

    if (event.type === "evaluation-started") {
      evalCausesByOp.set(event.operationId, event.causes);
    } else if (event.type === "transaction-started" || event.type === "transaction-staged") {
      let set = stagedModelsByRootTx.get(event.rootTransactionKey);
      if (set === undefined) {
        set = new Set<ModelId>();
        stagedModelsByRootTx.set(event.rootTransactionKey, set);
      }
      set.add(event.modelId);
    }

    if (event.type === "signal-invoked") {
      const rec = ensureLastKnown(event.modelId);
      const extCause = event.causes.find((c) => c.kind === "external");
      const extPrefix =
        extCause !== undefined && extCause.kind === "external"
          ? `[${extCause.descriptor.source}] `
          : "";
      rec.lastInboundSummary = `${extPrefix}Signal .${event.signal} (${event.args.length} arg${event.args.length === 1 ? "" : "s"})`;
      rec.lastInboundOperationId = event.operationId;
    } else if (event.type === "slot-delivered") {
      const rec = ensureLastKnown(event.modelId);
      const fromPart =
        event.sourceModelId !== undefined && event.signal !== undefined
          ? ` ← #${event.sourceModelId}.${event.signal}`
          : event.delivery === "direct"
            ? " (direct)"
            : "";
      rec.lastInboundSummary = `Slot .${event.slot}${fromPart}`;
      rec.lastInboundOperationId = event.operationId;
    } else if (event.type === "listener-delivered") {
      const rec = ensureLastKnown(event.modelId);
      rec.lastInboundSummary = `Listener ${event.callbackName} ← #${event.sourceModelId}.${event.signal}`;
      rec.lastInboundOperationId = event.operationId;
    } else if (event.type === "input-enqueued") {
      const rec = ensureLastKnown(event.modelId);
      rec.lastInboundSummary =
        event.sourceModelId !== undefined
          ? `Input update from Model #${event.sourceModelId}`
          : "Direct setInput";
      rec.lastInboundOperationId = event.operationId;
    } else if (event.type === "evaluation-completed") {
      const rec = ensureLastKnown(event.modelId);
      const resolvedCauses =
        event.causes.length > 0 ? event.causes : (evalCausesByOp.get(event.operationId) ?? []);
      rec.lastEvaluationOutcome = event.outcome;
      rec.lastEvaluationOperationId = event.operationId;
      rec.lastCauses = resolvedCauses;
      rec.lastCauseSummary = summarizeCausesCompact(resolvedCauses, hookNamesByModel);
    } else if (event.type === "transaction-rolledback") {
      const participants = stagedModelsByRootTx.get(event.rootTransactionKey) ?? new Set([event.modelId]);
      for (const mId of participants) {
        const rec = ensureLastKnown(mId);
        rec.lastRollbackSummary = `Tx #${event.transactionKey} rolled back (${event.reason})`;
        rec.lastRollbackOperationId = event.operationId;
      }
    }
  }

  const lastKnownByModelId: Record<number, ModelLastKnownActivity> = {};
  for (const [mId, rec] of mutableLastKnown.entries()) {
    lastKnownByModelId[mId] = Object.freeze({
      modelId: mId,
      ...(rec.lastInboundSummary !== undefined ? { lastInboundSummary: rec.lastInboundSummary } : {}),
      ...(rec.lastInboundOperationId !== undefined ? { lastInboundOperationId: rec.lastInboundOperationId } : {}),
      ...(rec.lastEvaluationOutcome !== undefined ? { lastEvaluationOutcome: rec.lastEvaluationOutcome } : {}),
      ...(rec.lastEvaluationOperationId !== undefined
        ? { lastEvaluationOperationId: rec.lastEvaluationOperationId }
        : {}),
      lastCauses: rec.lastCauses,
      ...(rec.lastCauseSummary !== undefined ? { lastCauseSummary: rec.lastCauseSummary } : {}),
      ...(rec.lastRollbackSummary !== undefined ? { lastRollbackSummary: rec.lastRollbackSummary } : {}),
      ...(rec.lastRollbackOperationId !== undefined
        ? { lastRollbackOperationId: rec.lastRollbackOperationId }
        : {}),
    });
  }

  if (events.length === 0 || relevantIds.size === 0) {
    return Object.freeze({
      hasPostMountActivity: false,
      waveTriggerLabel: null,
      waveOperationId: null,
      waveTimestamp: null,
      entryModelId: null,
      byModelId: Object.freeze({}),
      lastKnownByModelId: Object.freeze(lastKnownByModelId),
      activeConnectionIds: Object.freeze([]),
      activeRuleInputKeys: Object.freeze([]),
      activePortPairs: Object.freeze([]),
      activeObservationPairs: Object.freeze([]),
      activeSnapshotOwnerIds: Object.freeze([]),
    });
  }

  // 2. Locate the start of the latest interaction wave affecting currently relevant Models.
  let waveStart = -1;
  let anchorEvent: Extract<
    InspectionEvent,
    { readonly type: "signal-invoked" | "slot-delivered" | "input-enqueued" }
  > | null = null;

  // One backward pass: an anchor of an unrelated Model counts when an event of a relevant Model
  // follows it before its own Signal/Slot return. Track the nearest later relevant event and the
  // nearest later return per operation so each anchor is checked in constant time.
  let nextRelevantIndex = Number.POSITIVE_INFINITY;
  const nextReturnIndexByOperation = new Map<OperationId, number>();
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const candidate = events[i]!;
    if (isRootRequestAnchor(candidate)) {
      const returnIndex = nextReturnIndexByOperation.get(candidate.operationId) ?? Number.POSITIVE_INFINITY;
      if (relevantIds.has(candidate.modelId) || nextRelevantIndex < returnIndex) {
        waveStart = i;
        anchorEvent = candidate;
        break;
      }
    }
    if (
      candidate.type === "signal-returned" ||
      candidate.type === "signal-thrown" ||
      candidate.type === "slot-returned" ||
      candidate.type === "slot-thrown"
    ) {
      nextReturnIndexByOperation.set(candidate.operationId, i);
    }
    if (candidate.modelId !== undefined && relevantIds.has(candidate.modelId)) nextRelevantIndex = i;
  }

  // Fallback: post-mount async/background activity without a root Signal/Slot/setInput anchor
  let fallbackTriggerLabel: string | null = null;
  let fallbackOperationId: OperationId | null = null;
  let fallbackTimestamp: number | null = null;

  if (waveStart === -1) {
    for (let i = events.length - 1; i >= 0; i -= 1) {
      const ev = events[i]!;
      const evCauses =
        ev.type === "evaluation-completed"
          ? (ev.causes.length > 0 ? ev.causes : (evalCausesByOp.get(ev.operationId) ?? []))
          : ev.causes;
      const isPostInitialEval =
        ev.type === "evaluation-completed" &&
        relevantIds.has(ev.modelId) &&
        !isInitialOnlyCauses(evCauses);
      const isRollback =
        ev.type === "transaction-rolledback" && relevantIds.has(ev.modelId);

      if (isPostInitialEval || isRollback) {
        let start = i;
        while (start > 0) {
          const prev = events[start - 1]!;
          if (prev.type === "flush-started") {
            start -= 1;
            if (
              start > 0 &&
              (events[start - 1]!.type === "future-transition" ||
                events[start - 1]!.type === "resource-transition" ||
                events[start - 1]!.type === "external-operation")
            ) {
              start -= 1;
            }
            break;
          }
          if (
            prev.type === "model-created" ||
            prev.type === "model-disposed" ||
            prev.type === "flush-completed"
          ) {
            break;
          }
          start -= 1;
        }
        waveStart = start;
        const firstEv = events[start]!;
        fallbackOperationId = ev.operationId;
        fallbackTimestamp = firstEv.timestamp;
        const mName = ev.modelId !== undefined ? (modelNameById.get(ev.modelId) ?? "Model") : "Runtime";
        fallbackTriggerLabel =
          ev.type === "evaluation-completed"
            ? `${mName} #${ev.modelId} async update (${summarizeCausesCompact(evCauses, hookNamesByModel) ?? ev.outcome})`
            : `${mName} #${ev.modelId} transaction rollback`;
        break;
      }
    }
  }

  if (waveStart === -1) {
    return Object.freeze({
      hasPostMountActivity: false,
      waveTriggerLabel: null,
      waveOperationId: null,
      waveTimestamp: null,
      entryModelId: null,
      byModelId: Object.freeze({}),
      lastKnownByModelId: Object.freeze(lastKnownByModelId),
      activeConnectionIds: Object.freeze([]),
      activeRuleInputKeys: Object.freeze([]),
      activePortPairs: Object.freeze([]),
      activeObservationPairs: Object.freeze([]),
      activeSnapshotOwnerIds: Object.freeze([]),
    });
  }

  // 3. Causal propagation of waveOpIds from anchorEvent (or flush window for async fallback)
  const waveOpIds = new Set<OperationId>();
  const waveRootTxKeys = new Set<TransactionKey>();
  if (anchorEvent !== null) {
    waveOpIds.add(anchorEvent.operationId);
  }

  const eventBelongsToCausalWave = (ev: InspectionEvent): boolean => {
    if (anchorEvent === null) return true;
    if (waveOpIds.has(ev.operationId)) return true;
    if (ev.parentOperationId !== undefined && waveOpIds.has(ev.parentOperationId)) return true;
    if (causesMatchOps(ev.causes, waveOpIds)) return true;
    if (ev.type === "evaluation-completed") {
      const startCauses = evalCausesByOp.get(ev.operationId);
      if (startCauses !== undefined && causesMatchOps(startCauses, waveOpIds)) return true;
    }
    if (ev.type === "model-committed" && waveOpIds.has(ev.evaluationOperationId)) return true;
    if (
      ev.type === "future-transition" &&
      ev.startedByOperationId !== undefined &&
      waveOpIds.has(ev.startedByOperationId)
    ) {
      return true;
    }
    if (
      ev.type === "resource-transition" &&
      ev.initiatedByOperationId !== undefined &&
      waveOpIds.has(ev.initiatedByOperationId)
    ) {
      return true;
    }
    if (
      (ev.type === "transaction-started" ||
        ev.type === "transaction-staged" ||
        ev.type === "transaction-committed" ||
        ev.type === "transaction-rolledback") &&
      waveRootTxKeys.has(ev.rootTransactionKey)
    ) {
      return true;
    }
    return false;
  };

  interface MutableWaveItem {
    isEntry: boolean;
    inboundSummary?: string;
    inboundOperationId?: OperationId;
    inboundThrew?: boolean;
    evaluationOutcome?: "commit" | "discard" | "retry" | "error";
    evaluationOperationId?: OperationId;
    outputChanged?: boolean;
    causes: readonly ExecutionCause[];
    rolledBackSummary?: string;
    rolledBackOperationId?: OperationId;
    firstOperationId: OperationId;
  }

  const waveItems = new Map<ModelId, MutableWaveItem>();
  const activeConnections = new Set<ConnectionId>();
  const activeRuleInputs = new Set<string>();
  const activePorts = new Set<string>();
  const activeObservations = new Set<string>();
  const activeSnapshotOwners = new Set<ModelId>();

  const getOrCreateWaveItem = (modelId: ModelId, opId: OperationId): MutableWaveItem => {
    let item = waveItems.get(modelId);
    if (item === undefined) {
      item = {
        isEntry: anchorEvent !== null && anchorEvent.modelId === modelId,
        causes: [],
        firstOperationId: opId,
      };
      waveItems.set(modelId, item);
    }
    return item;
  };

  if (anchorEvent !== null && relevantIds.has(anchorEvent.modelId)) {
    const entry = getOrCreateWaveItem(anchorEvent.modelId, anchorEvent.operationId);
    entry.isEntry = true;
  }

  for (let i = waveStart; i < events.length; i += 1) {
    const ev = events[i]!;
    if (!eventBelongsToCausalWave(ev)) continue;

    waveOpIds.add(ev.operationId);
    if (ev.type === "transaction-started") {
      waveRootTxKeys.add(ev.rootTransactionKey);
    }

    if (ev.type === "signal-invoked") {
      if (relevantIds.has(ev.modelId)) {
        const item = getOrCreateWaveItem(ev.modelId, ev.operationId);
        if (item.inboundSummary === undefined || ev === anchorEvent) {
          const extCause = ev.causes.find((c) => c.kind === "external");
          const extTag =
            extCause !== undefined && extCause.kind === "external"
              ? `[${extCause.descriptor.source}] `
              : "";
          item.inboundSummary = `${extTag}.${ev.signal}(${ev.args.length})`;
          item.inboundOperationId = ev.operationId;
        }
      }
      if (ev.parentOperationId !== undefined) {
        const callerId = opModelMap.get(ev.parentOperationId);
        if (callerId !== undefined && callerId !== ev.modelId) {
          activePorts.add(`${callerId}->${ev.modelId}`);
        }
      }
    } else if (ev.type === "signal-thrown") {
      if (relevantIds.has(ev.modelId)) {
        const item = getOrCreateWaveItem(ev.modelId, ev.operationId);
        item.inboundThrew = true;
      }
    } else if (ev.type === "slot-delivered") {
      if (relevantIds.has(ev.modelId)) {
        const item = getOrCreateWaveItem(ev.modelId, ev.operationId);
        if (item.inboundSummary === undefined || ev === anchorEvent) {
          const srcTag =
            ev.sourceModelId !== undefined && ev.signal !== undefined
              ? ` ← #${ev.sourceModelId}.${ev.signal}`
              : "";
          item.inboundSummary = `Slot .${ev.slot}${srcTag}`;
          item.inboundOperationId = ev.operationId;
        }
      }
      if (ev.delivery === "connected" && ev.connectionId !== undefined) {
        activeConnections.add(ev.connectionId);
      } else if (ev.delivery === "direct" && ev.parentOperationId !== undefined) {
        const callerId = opModelMap.get(ev.parentOperationId);
        if (callerId !== undefined && callerId !== ev.modelId) {
          activePorts.add(`${callerId}->${ev.modelId}`);
        }
      }
    } else if (ev.type === "listener-delivered") {
      if (relevantIds.has(ev.modelId)) {
        const item = getOrCreateWaveItem(ev.modelId, ev.operationId);
        if (item.inboundSummary === undefined) {
          item.inboundSummary = `Listener ${ev.callbackName} ← #${ev.sourceModelId}.${ev.signal}`;
          item.inboundOperationId = ev.operationId;
        }
      }
      activeConnections.add(ev.connectionId);
    } else if (ev.type === "rule-facts-loaded") {
      for (const { hookIndex } of ev.facts) {
        for (const input of ev.inputs) {
          activeRuleInputs.add(ruleInputActivityKey(ev.sourceModelId, ev.signal, ev.modelId, hookIndex, input));
        }
      }
    } else if (ev.type === "slot-thrown" || ev.type === "listener-thrown") {
      if (relevantIds.has(ev.modelId)) {
        const item = getOrCreateWaveItem(ev.modelId, ev.operationId);
        item.inboundThrew = true;
      }
    } else if (ev.type === "input-enqueued") {
      if (relevantIds.has(ev.modelId)) {
        const item = getOrCreateWaveItem(ev.modelId, ev.operationId);
        item.inboundSummary ??=
          ev.sourceModelId !== undefined ? `input ← #${ev.sourceModelId}` : "setInput";
        item.inboundOperationId ??= ev.operationId;
      }
    } else if (ev.type === "evaluation-completed") {
      const resolvedCauses =
        ev.causes.length > 0 ? ev.causes : (evalCausesByOp.get(ev.operationId) ?? []);
      if (relevantIds.has(ev.modelId) && !isInitialOnlyCauses(resolvedCauses)) {
        const item = getOrCreateWaveItem(ev.modelId, ev.operationId);
        item.evaluationOutcome = ev.outcome;
        item.evaluationOperationId = ev.operationId;
        item.causes = mergeWaveCauses(item.causes, resolvedCauses);
        for (const c of resolvedCauses) {
          if (c.kind === "model-output") {
            activeObservations.add(`${ev.modelId}->${c.sourceModelId}`);
          }
        }
      }
    } else if (ev.type === "model-committed") {
      if (relevantIds.has(ev.modelId) && waveItems.has(ev.modelId)) {
        const item = waveItems.get(ev.modelId)!;
        item.outputChanged = ev.outputChanged;
      }
    } else if (ev.type === "transaction-rolledback") {
      const participants = stagedModelsByRootTx.get(ev.rootTransactionKey) ?? new Set([ev.modelId]);
      for (const mId of participants) {
        if (!relevantIds.has(mId)) continue;
        const item = getOrCreateWaveItem(mId, ev.operationId);
        item.rolledBackSummary = `Tx #${ev.transactionKey} rollback (${ev.reason})`;
        item.rolledBackOperationId = ev.operationId;
      }
    } else if (ev.type === "snapshot-published") {
      if (relevantIds.has(ev.modelId) && waveItems.has(ev.modelId)) {
        activeSnapshotOwners.add(ev.modelId);
      }
    }
  }

  const byModelId: Record<number, ModelWaveActivity> = {};
  for (const [modelId, item] of waveItems.entries()) {
    const causeSummary = summarizeCausesCompact(item.causes, hookNamesByModel);
    let role: ModelActivityRole;
    let badgeLabel: string;

    if (item.isEntry && item.evaluationOutcome === "commit") {
      role = "entry-commit";
      badgeLabel = "ENTRY + COMMIT";
    } else if (item.isEntry) {
      role = "entry";
      badgeLabel = item.rolledBackSummary !== undefined ? "ENTRY (ROLLBACK)" : "ENTRY";
    } else if (item.evaluationOutcome === "commit") {
      role = "committed";
      badgeLabel = "UPDATED";
    } else if (item.rolledBackSummary !== undefined) {
      role = "rolled-back";
      badgeLabel = "ROLLED BACK";
    } else if (item.evaluationOutcome !== undefined) {
      role = "discarded";
      badgeLabel = item.evaluationOutcome === "error" ? "EVAL ERROR" : item.evaluationOutcome.toUpperCase();
    } else {
      role = "invoked";
      badgeLabel = item.inboundThrew ? "THROWN" : "CALLED";
    }

    let headline: string;
    if (item.isEntry && item.inboundSummary !== undefined && causeSummary !== undefined) {
      headline = `▶ ${item.inboundSummary} → ${causeSummary}`;
    } else if (item.isEntry && item.inboundSummary !== undefined) {
      headline = `▶ ${item.inboundSummary}`;
    } else if (item.rolledBackSummary !== undefined && item.evaluationOutcome !== "commit") {
      headline =
        item.inboundSummary !== undefined
          ? `${item.inboundSummary} → ${item.rolledBackSummary}`
          : item.rolledBackSummary;
    } else if (item.inboundSummary !== undefined && causeSummary !== undefined) {
      headline = `${item.inboundSummary} → ${causeSummary}`;
    } else if (causeSummary !== undefined) {
      headline = `Why: ${causeSummary}`;
    } else if (item.inboundSummary !== undefined) {
      headline = item.inboundThrew ? `${item.inboundSummary} (threw)` : item.inboundSummary;
    } else {
      headline = badgeLabel;
    }

    const traceOperationId =
      item.evaluationOperationId ??
      item.rolledBackOperationId ??
      item.inboundOperationId ??
      item.firstOperationId;
    const traceDirection: "backward" | "forward" =
      item.evaluationOperationId !== undefined || item.rolledBackOperationId !== undefined
        ? "backward"
        : "forward";

    byModelId[modelId] = Object.freeze({
      modelId,
      role,
      badgeLabel,
      headline,
      ...(item.inboundSummary !== undefined ? { inboundSummary: item.inboundSummary } : {}),
      ...(item.inboundOperationId !== undefined ? { inboundOperationId: item.inboundOperationId } : {}),
      ...(item.evaluationOutcome !== undefined ? { evaluationOutcome: item.evaluationOutcome } : {}),
      ...(item.evaluationOperationId !== undefined
        ? { evaluationOperationId: item.evaluationOperationId }
        : {}),
      ...(item.outputChanged !== undefined ? { outputChanged: item.outputChanged } : {}),
      causes: item.causes,
      ...(causeSummary !== undefined ? { causeSummary } : {}),
      traceOperationId,
      traceDirection,
    });
  }

  const waveTriggerLabel =
    anchorEvent !== null
      ? describeAnchorTrigger(anchorEvent, modelNameById)
      : fallbackTriggerLabel;
  const waveOperationId = anchorEvent !== null ? anchorEvent.operationId : fallbackOperationId;
  const waveTimestamp = anchorEvent !== null ? anchorEvent.timestamp : fallbackTimestamp;
  const entryModelId =
    anchorEvent !== null && relevantIds.has(anchorEvent.modelId) ? anchorEvent.modelId : null;

  return Object.freeze({
    hasPostMountActivity: Object.keys(byModelId).length > 0,
    waveTriggerLabel,
    waveOperationId,
    waveTimestamp,
    entryModelId,
    byModelId: Object.freeze(byModelId),
    lastKnownByModelId: Object.freeze(lastKnownByModelId),
    activeConnectionIds: Object.freeze([...activeConnections]),
    activeRuleInputKeys: Object.freeze([...activeRuleInputs]),
    activePortPairs: Object.freeze([...activePorts]),
    activeObservationPairs: Object.freeze([...activeObservations]),
    activeSnapshotOwnerIds: Object.freeze([...activeSnapshotOwners]),
  });
}
