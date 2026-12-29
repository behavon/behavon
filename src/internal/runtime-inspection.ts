import type {
  CauseToken,
  ExecutionCause,
  ExternalCauseDescriptor,
  ExternalEventInput,
  InspectionEvent,
  ModelHookSites,
  ModelId,
  ModelInspection,
  ModelRelation,
  ModelSummary,
  OperationId,
  RulesHookInspection,
  RuntimeInspector,
  TransactionStateChange,
} from "../inspector.js";
import { getInterfaceTarget } from "./model-inspection.js";

export interface InstanceInspectionMeta {
  readonly id: ModelId;
  readonly modelName: string;
  readonly createdAt: number;
  evaluationCount: number;
  commitCount: number;
  pendingCauses: ExecutionCause[];
  renderPhaseCauses: ExecutionCause[];
}

/** Reads one rules instance without calling its clock or changing its memory. */
export interface RulesReader {
  signals(): RulesHookInspection["signals"];
  detail(): Omit<RulesHookInspection, "index" | "kind">;
}

export interface RuntimeDispatchSignalOutcome {
  readonly ok: boolean;
  readonly modelId: ModelId;
  readonly signal: string;
  readonly operationId?: OperationId;
  readonly error?: unknown;
}

export interface RuntimePullAdapter {
  getSummary(instance: object, meta: InstanceInspectionMeta): ModelSummary;
  getInspection(instance: object, meta: InstanceInspectionMeta): ModelInspection;
  getHookSites?(instance: object, meta: InstanceInspectionMeta): ModelHookSites;
  getRelations(instances: Iterable<object>, filterModelId?: ModelId): readonly ModelRelation[];
  dispatchSignal?(instance: object, signal: string, args: unknown[]): RuntimeDispatchSignalOutcome;
}

interface OperationFrame {
  readonly operationId: OperationId;
  readonly modelId?: ModelId;
  readonly reason?: string;
}

export type DistributiveOmit<Type, Key extends PropertyKey> =
  Type extends unknown ? Omit<Type, Key> : never;

export type InspectionEventInput = DistributiveOmit<
  InspectionEvent,
  "sequence" | "timestamp" | "runtimeId"
>;

const RUNTIME_COUNTER_KEY = Symbol.for("behavon.nextRuntimeNumber");
// Only Hook sites remain readable while delivering a disposal; Model queries stay absent.
let finalizingHookSites: ((id: ModelId) => ModelHookSites | undefined) | undefined;

function allocateRuntimeId(): string {
  const g = globalThis as Record<symbol, unknown>;
  const current = typeof g[RUNTIME_COUNTER_KEY] === "number" ? (g[RUNTIME_COUNTER_KEY] as number) : 1;
  g[RUNTIME_COUNTER_KEY] = current + 1;
  const suffix = typeof globalThis.crypto?.randomUUID === "function"
    ? globalThis.crypto.randomUUID().slice(0, 8)
    : Math.random().toString(36).slice(2, 10);
  return `behavon-runtime-${current}-${suffix}`;
}

const runtimeId = allocateRuntimeId();

interface InspectionSubscriberRecord {
  readonly listener: (event: InspectionEvent) => void;
  active: boolean;
}

let pullAdapter: RuntimePullAdapter | undefined;
const liveInstances = new Map<ModelId, object>();
const instanceMeta = new WeakMap<object, InstanceInspectionMeta>();
const subscribers = new Set<InspectionSubscriberRecord>();

const operationStack: OperationFrame[] = [];
const reasonStack: string[] = [];
const externalCauseStack: ExternalCauseDescriptor[] = [];

let nextSequence = 1;
let nextOperationId = 1;
let nextTransactionKey = 1;
let nextFutureRunKey = 1;

const memoRecomputeCounts = new WeakMap<object, number>();
const effectExecutionCounts = new WeakMap<object, number>();
const endpointInvocationCounts = new WeakMap<object, number>();
const machineCellMeta = new WeakMap<object, { readonly name?: string; readonly traceEnabled: boolean }>();
const rulesReaders = new WeakMap<object, RulesReader>();
const modelRelationOwners = new WeakMap<object, ModelId>();

const transactionScopeKeys = new WeakMap<object, number>();
const transactionRootKeys = new WeakMap<object, number>();
const transactionRootOperationIds = new WeakMap<object, OperationId>();
const transactionRootStartTimes = new WeakMap<object, number>();
const transactionRootStagedValues = new WeakMap<object, Map<object, { previousValue: unknown; nextValue: unknown }>>();
const deferredSubjectCauses = new WeakMap<object, Map<object, ExecutionCause[]>>();

const futureRunKeys = new WeakMap<object, number>();
const futureRunOriginOps = new WeakMap<object, OperationId>();
const futureTransitionOps = new WeakMap<object, OperationId>();
const resourceOperationOriginOps = new WeakMap<object, OperationId>();
const signalOriginOps = new WeakMap<object, { readonly operationId: OperationId; readonly modelId?: ModelId }>();

const draftEvalOperationIds = new WeakMap<object, {
  readonly operationId: OperationId;
  readonly attempt: number;
  readonly startTime: number;
  completed: boolean;
}>();
const draftCommitOperationIds = new WeakMap<object, OperationId>();

export function inspectionNow(): number {
  const perf = (globalThis as { performance?: { now?: () => number } }).performance;
  if (typeof perf === "object" && perf !== null && typeof perf.now === "function") {
    return perf.now();
  }
  return Date.now();
}

export function registerRuntimePullAdapter(adapter: RuntimePullAdapter): void {
  if (!__BEHAVON_INSPECTOR__) return;
  pullAdapter = adapter;
}

let disposedAccessTrackingCount = 0;

/** Turns disposed-access tracking on until the returned release runs; requests are counted. */
export function acquireDisposedAccessTrackingInternal(): () => void {
  if (!__BEHAVON_INSPECTOR__) return () => undefined;
  disposedAccessTrackingCount += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    disposedAccessTrackingCount -= 1;
  };
}

export function isDisposedAccessTrackingEnabled(): boolean {
  return __BEHAVON_INSPECTOR__ && disposedAccessTrackingCount > 0 && subscribers.size > 0;
}

let hookSiteTrackingCount = 0;

/** Turns Hook call-site stack capture on until the returned release runs; requests are counted. */
export function acquireHookSiteTrackingInternal(): () => void {
  if (!__BEHAVON_INSPECTOR__) return () => undefined;
  hookSiteTrackingCount += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    hookSiteTrackingCount -= 1;
  };
}

export function isHookSiteTrackingEnabled(): boolean {
  return __BEHAVON_INSPECTOR__ && (hookSiteTrackingCount > 0 || subscribers.size > 0);
}

export function hasInspectionSubscribers(): boolean {
  return __BEHAVON_INSPECTOR__ && subscribers.size > 0;
}

export function allocateOperationId(): OperationId {
  return nextOperationId++;
}

export function currentOperationId(): OperationId | undefined {
  const top = operationStack[operationStack.length - 1];
  return top?.operationId;
}

export function currentOrAllocatedOperationId(): OperationId {
  return currentOperationId() ?? allocateOperationId();
}

export function currentInspectionReason(): string | undefined {
  if (reasonStack.length > 0) return reasonStack[reasonStack.length - 1];
  const top = operationStack[operationStack.length - 1];
  return top?.reason;
}

export function currentExternalCauseDescriptor(): ExternalCauseDescriptor | undefined {
  return externalCauseStack[externalCauseStack.length - 1];
}

export function withOperationFrame<Value>(
  operationId: OperationId,
  modelId: ModelId | undefined,
  callback: () => Value,
): Value {
  if (!__BEHAVON_INSPECTOR__) return callback();
  const reason = reasonStack[reasonStack.length - 1];
  operationStack.push({ operationId, modelId, reason });
  try {
    return callback();
  } finally {
    operationStack.pop();
  }
}

export function getCurrentCauseTokenInternal(): CauseToken | undefined {
  if (!__BEHAVON_INSPECTOR__) return undefined;
  const top = operationStack[operationStack.length - 1];
  if (top === undefined) return undefined;
  const reason = currentInspectionReason();
  return Object.freeze({
    runtimeId,
    operationId: top.operationId,
    ...(top.modelId !== undefined ? { modelId: top.modelId } : {}),
    timestamp: inspectionNow(),
    ...(reason !== undefined ? { reason } : {}),
  });
}

export function collectExternalUpstreamOperationIds(
  descriptor: ExternalCauseDescriptor | undefined,
): readonly OperationId[] {
  if (descriptor === undefined) return [];
  const seen = new Set<OperationId>();
  const result: OperationId[] = [];
  if (descriptor.upstreamOperationId !== undefined) {
    seen.add(descriptor.upstreamOperationId);
    result.push(descriptor.upstreamOperationId);
  }
  if (descriptor.upstreamOperationIds !== undefined) {
    for (const id of descriptor.upstreamOperationIds) {
      if (!seen.has(id)) {
        seen.add(id);
        result.push(id);
      }
    }
  }
  return result;
}

export function registerSignalOriginOperation(
  signal: object,
  operationId: OperationId,
  modelId?: ModelId,
): void {
  if (!__BEHAVON_INSPECTOR__ || subscribers.size === 0) return;
  signalOriginOps.set(signal, {
    operationId,
    ...(modelId !== undefined ? { modelId } : {}),
  });
}

export function getCauseTokenForSignalInternal(signal: object | undefined): CauseToken | undefined {
  if (!__BEHAVON_INSPECTOR__ || signal === undefined) return undefined;
  if ((typeof signal !== "object" && typeof signal !== "function") || signal === null) return undefined;
  const origin = signalOriginOps.get(signal);
  if (origin === undefined) return undefined;
  const reason = currentInspectionReason();
  return Object.freeze({
    runtimeId,
    operationId: origin.operationId,
    ...(origin.modelId !== undefined ? { modelId: origin.modelId } : {}),
    timestamp: inspectionNow(),
    ...(reason !== undefined ? { reason } : {}),
  });
}

export function withCauseTokenInternal<Value>(
  token: CauseToken | undefined,
  callback: () => Value,
): Value {
  if (!__BEHAVON_INSPECTOR__ || token === undefined || token.runtimeId !== runtimeId) {
    return callback();
  }
  const activeReason = reasonStack[reasonStack.length - 1] ?? token.reason;
  operationStack.push({
    operationId: token.operationId,
    ...(token.modelId !== undefined ? { modelId: token.modelId } : {}),
    ...(activeReason !== undefined ? { reason: activeReason } : {}),
  });
  try {
    return callback();
  } finally {
    operationStack.pop();
  }
}

export function withInspectionReasonInternal<Value>(reason: string, callback: () => Value): Value {
  if (!__BEHAVON_INSPECTOR__) return callback();
  reasonStack.push(reason);
  try {
    return callback();
  } finally {
    reasonStack.pop();
  }
}

export function withExternalCauseInternal<Value>(
  descriptor: ExternalCauseDescriptor,
  callback: () => Value,
): Value {
  if (!__BEHAVON_INSPECTOR__) return callback();
  externalCauseStack.push(descriptor);
  try {
    return callback();
  } finally {
    externalCauseStack.pop();
  }
}

export function emitInspectionEvent(input: InspectionEventInput): void {
  if (!__BEHAVON_INSPECTOR__ || subscribers.size === 0) return;
  const event = Object.freeze({
    sequence: nextSequence++,
    timestamp: inspectionNow(),
    runtimeId,
    ...input,
    causes: Object.freeze(input.causes.slice()),
  }) as InspectionEvent;
  for (const record of [...subscribers]) {
    if (!record.active) continue;
    try {
      record.listener(event);
    } catch {
      // DevTools subscriber failures are strictly isolated from Model execution.
    }
  }
}

export function attachContextCauses(): ExecutionCause[] {
  const external = currentExternalCauseDescriptor();
  if (external === undefined) return [];
  const reason = currentInspectionReason();
  const upstreams = collectExternalUpstreamOperationIds(external);
  return [
    Object.freeze({
      kind: "external" as const,
      ...(upstreams[0] !== undefined ? { operationId: upstreams[0] } : {}),
      descriptor: external,
      ...(reason !== undefined ? { reason } : {}),
    }),
  ];
}

export function recordExternalEventInternal(input: ExternalEventInput): CauseToken | undefined {
  if (!__BEHAVON_INSPECTOR__ || subscribers.size === 0) return undefined;
  const opId = input.operationId ?? allocateOperationId();
  const reason = input.reason ?? currentInspectionReason();
  const causes: ExecutionCause[] = [];

  if (input.upstreamCauses !== undefined && input.upstreamCauses.length > 0) {
    for (const descriptor of input.upstreamCauses) {
      const upstreams = collectExternalUpstreamOperationIds(descriptor);
      causes.push(Object.freeze({
        kind: "external" as const,
        ...(upstreams[0] !== undefined ? { operationId: upstreams[0] } : {}),
        descriptor,
        ...(reason !== undefined ? { reason } : {}),
      }));
    }
  }

  if (input.upstreamOperationIds !== undefined && input.upstreamOperationIds.length > 0) {
    const deduped = [...new Set(input.upstreamOperationIds)];
    if (deduped.length > 0) {
      const descriptor: ExternalCauseDescriptor = Object.freeze({
        source: input.source,
        externalId: input.externalId,
        label: input.label,
        upstreamOperationId: deduped[0]!,
        upstreamOperationIds: Object.freeze(deduped),
      });
      causes.push(Object.freeze({
        kind: "external" as const,
        operationId: deduped[0]!,
        descriptor,
        ...(reason !== undefined ? { reason } : {}),
      }));
    }
  }

  if (causes.length === 0 && input.upstreamCauses === undefined && input.upstreamOperationIds === undefined) {
    causes.push(...attachContextCauses());
  }

  const parentOperationId = input.parentOperationId !== undefined
    ? input.parentOperationId
    : causes.length === 0 && input.operationId === undefined
      ? currentOperationId()
      : undefined;

  emitInspectionEvent({
    type: "external-operation",
    source: input.source,
    externalId: input.externalId,
    eventKind: input.eventKind,
    label: input.label,
    ...(input.modelId !== undefined ? { modelId: input.modelId } : {}),
    ...(input.status !== undefined ? { status: input.status } : {}),
    ...(input.durationMs !== undefined ? { durationMs: input.durationMs } : {}),
    ...("data" in input && input.data !== undefined ? { data: input.data } : {}),
    ...("error" in input && input.error !== undefined ? { error: input.error } : {}),
    operationId: opId,
    ...(parentOperationId !== undefined && parentOperationId !== opId ? { parentOperationId } : {}),
    causes,
  });

  return Object.freeze({
    runtimeId,
    operationId: opId,
    ...(input.modelId !== undefined ? { modelId: input.modelId } : {}),
    timestamp: inspectionNow(),
    ...(reason !== undefined ? { reason } : {}),
  });
}

export function onInspectionModelCreated(
  instance: object,
  id: ModelId,
  modelFn: Function,
  initialInput: unknown,
): void {
  if (!__BEHAVON_INSPECTOR__) return;
  const modelName = typeof modelFn.name === "string" && modelFn.name.length > 0
    ? modelFn.name
    : "AnonymousModel";
  const meta: InstanceInspectionMeta = {
    id,
    modelName,
    createdAt: inspectionNow(),
    evaluationCount: 0,
    commitCount: 0,
    pendingCauses: [],
    renderPhaseCauses: [],
  };
  liveInstances.set(id, instance);
  instanceMeta.set(instance, meta);

  if (subscribers.size > 0) {
    const parentOperationId = currentOperationId();
    const createOpId = allocateOperationId();
    const reason = currentInspectionReason();
    const initialCause: ExecutionCause = Object.freeze({
      kind: "initial",
      operationId: createOpId,
      ...(reason !== undefined ? { reason } : {}),
    });
    const causes = [...attachContextCauses(), initialCause];
    meta.pendingCauses.push(...causes);
    emitInspectionEvent({
      type: "model-created",
      modelId: id,
      modelName,
      initialInput,
      operationId: createOpId,
      ...(parentOperationId !== undefined ? { parentOperationId } : {}),
      causes: attachContextCauses(),
    });
  }
}

export function onInspectionModelFinalizing(
  instance: object,
  id: ModelId,
  hasTerminalError: boolean,
  terminalError: unknown,
): void {
  if (!__BEHAVON_INSPECTOR__) return;
  const meta = instanceMeta.get(instance);
  liveInstances.delete(id);
  instanceMeta.delete(instance);
  if (meta === undefined) return;
  meta.pendingCauses.length = 0;
  meta.renderPhaseCauses.length = 0;

  if (subscribers.size > 0) {
    const parentOperationId = currentOperationId();
    const disposeOpId = allocateOperationId();
    const reasonKind = hasTerminalError
      ? "error"
      : meta.commitCount === 0
        ? "abort"
        : "explicit";
    const lifetimeMs = Math.max(0, inspectionNow() - meta.createdAt);
    const previousHookSites = finalizingHookSites;
    finalizingHookSites = (requestedId) => requestedId === id
      ? pullAdapter?.getHookSites?.(instance, meta)
      : previousHookSites?.(requestedId);
    try {
      emitInspectionEvent({
        type: "model-disposed",
        modelId: id,
        modelName: meta.modelName,
        reason: reasonKind,
        ...(hasTerminalError ? { error: terminalError } : {}),
        lifetimeMs,
        evaluationCount: meta.evaluationCount,
        commitCount: meta.commitCount,
        operationId: disposeOpId,
        ...(parentOperationId !== undefined ? { parentOperationId } : {}),
        causes: attachContextCauses(),
      });
    } finally {
      finalizingHookSites = previousHookSites;
    }
  }
}

export function getInstanceInspectionMeta(instance: object): InstanceInspectionMeta | undefined {
  return instanceMeta.get(instance);
}

export function pushPendingCause(instance: object, cause: ExecutionCause): void {
  if (!__BEHAVON_INSPECTOR__ || subscribers.size === 0) return;
  const meta = instanceMeta.get(instance);
  if (meta === undefined) return;
  meta.pendingCauses.push(Object.freeze(cause));
}

export function pushRenderPhaseCause(instance: object, cause: ExecutionCause): void {
  if (!__BEHAVON_INSPECTOR__ || subscribers.size === 0) return;
  const meta = instanceMeta.get(instance);
  if (meta === undefined) return;
  meta.renderPhaseCauses.push(Object.freeze(cause));
}

export function drainPendingCauses(instance: object, constructing: boolean): ExecutionCause[] {
  if (!__BEHAVON_INSPECTOR__ || subscribers.size === 0) return [];
  const meta = instanceMeta.get(instance);
  if (meta === undefined) return [];
  const drained = meta.pendingCauses.splice(0, meta.pendingCauses.length);
  if (drained.length === 0 && constructing) {
    const reason = currentInspectionReason();
    drained.push(Object.freeze({
      kind: "initial",
      operationId: currentOrAllocatedOperationId(),
      ...(reason !== undefined ? { reason } : {}),
    }));
  }
  return drained;
}

export function drainRenderPhaseCauses(instance: object): ExecutionCause[] {
  if (!__BEHAVON_INSPECTOR__ || subscribers.size === 0) return [];
  const meta = instanceMeta.get(instance);
  if (meta === undefined) return [];
  return meta.renderPhaseCauses.splice(0, meta.renderPhaseCauses.length);
}

export function recordEvaluationCount(instance: object): void {
  if (!__BEHAVON_INSPECTOR__) return;
  const meta = instanceMeta.get(instance);
  if (meta !== undefined) meta.evaluationCount += 1;
}

export function recordCommitCount(instance: object): void {
  if (!__BEHAVON_INSPECTOR__) return;
  const meta = instanceMeta.get(instance);
  if (meta !== undefined) meta.commitCount += 1;
}

export function recordMemoComputation(cell: object): void {
  if (!__BEHAVON_INSPECTOR__) return;
  memoRecomputeCounts.set(cell, (memoRecomputeCounts.get(cell) ?? 0) + 1);
}

export function getMemoRecomputeCount(cell: object): number {
  return memoRecomputeCounts.get(cell) ?? 0;
}

export function recordEffectExecution(cell: object): void {
  if (!__BEHAVON_INSPECTOR__) return;
  effectExecutionCounts.set(cell, (effectExecutionCounts.get(cell) ?? 0) + 1);
}

export function getEffectExecutionCount(cell: object): number {
  return effectExecutionCounts.get(cell) ?? 0;
}

export function recordEndpointInvocation(cell: object): void {
  if (!__BEHAVON_INSPECTOR__) return;
  endpointInvocationCounts.set(cell, (endpointInvocationCounts.get(cell) ?? 0) + 1);
}

export function getEndpointInvocationCount(cell: object): number {
  return endpointInvocationCounts.get(cell) ?? 0;
}

export function registerMachineCellMeta(
  cell: object,
  name: string | undefined,
  traceEnabled: boolean,
): void {
  if (!__BEHAVON_INSPECTOR__) return;
  machineCellMeta.set(cell, { name, traceEnabled });
}

export function getMachineCellMeta(
  cell: object,
): { readonly name?: string; readonly traceEnabled: boolean } | undefined {
  return machineCellMeta.get(cell);
}

export function mapRecord<T, R>(record: Readonly<Record<string, T>>, map: (value: T, key: string) => R): Readonly<Record<string, R>> {
  return Object.freeze(Object.fromEntries(Object.entries(record).map(([key, value]) => [key, map(value, key)])));
}

export function registerRulesReader(instance: object, reader: RulesReader): void {
  if (!__BEHAVON_INSPECTOR__) return;
  rulesReaders.set(instance, reader);
}

export function getRulesReader(instance: object): RulesReader | undefined {
  return rulesReaders.get(instance);
}

export function registerModelRelationOwner(relation: object, observerModelId: ModelId): void {
  if (!__BEHAVON_INSPECTOR__) return;
  modelRelationOwners.set(relation, observerModelId);
}

export function getModelRelationOwner(relation: object): ModelId | undefined {
  return modelRelationOwners.get(relation);
}

export function getTransactionScopeKey(scope: object): number {
  let key = transactionScopeKeys.get(scope);
  if (key === undefined) {
    key = nextTransactionKey++;
    transactionScopeKeys.set(scope, key);
  }
  return key;
}

export function getTransactionRootKey(root: object): number {
  let key = transactionRootKeys.get(root);
  if (key === undefined) {
    key = nextTransactionKey++;
    transactionRootKeys.set(root, key);
  }
  return key;
}

export function setTransactionRootOperation(root: object, operationId: OperationId, startTime: number): void {
  if (!__BEHAVON_INSPECTOR__) return;
  if (!transactionRootOperationIds.has(root)) {
    transactionRootOperationIds.set(root, operationId);
    transactionRootStartTimes.set(root, startTime);
  }
}

export function getTransactionRootOperation(root: object): {
  readonly operationId?: OperationId;
  readonly startTime?: number;
} {
  return {
    operationId: transactionRootOperationIds.get(root),
    startTime: transactionRootStartTimes.get(root),
  };
}

export function recordTransactionStagedValue(
  root: object,
  cell: object,
  previousValue: unknown,
  nextValue: unknown,
): void {
  if (!__BEHAVON_INSPECTOR__ || subscribers.size === 0) return;
  let map = transactionRootStagedValues.get(root);
  if (map === undefined) {
    map = new Map();
    transactionRootStagedValues.set(root, map);
  }
  const existing = map.get(cell);
  map.set(cell, {
    previousValue: existing !== undefined ? existing.previousValue : previousValue,
    nextValue,
  });
}

export function consumeTransactionStagedValues(
  root: object,
): ReadonlyMap<object, { previousValue: unknown; nextValue: unknown }> | undefined {
  const map = transactionRootStagedValues.get(root);
  transactionRootStagedValues.delete(root);
  return map;
}

export function recordDeferredSubjectCause(
  root: object,
  subject: object,
  cause: ExecutionCause,
): void {
  if (!__BEHAVON_INSPECTOR__ || subscribers.size === 0) return;
  let map = deferredSubjectCauses.get(root);
  if (map === undefined) {
    map = new Map();
    deferredSubjectCauses.set(root, map);
  }
  const list = map.get(subject) ?? [];
  list.push(Object.freeze(cause));
  map.set(subject, list);
}

export function drainDeferredSubjectCauses(root: object, subject: object): ExecutionCause[] {
  if (!__BEHAVON_INSPECTOR__ || subscribers.size === 0) return [];
  const map = deferredSubjectCauses.get(root);
  if (map === undefined) return [];
  const list = map.get(subject);
  if (list === undefined) return [];
  map.delete(subject);
  if (map.size === 0) deferredSubjectCauses.delete(root);
  return list;
}

export function clearDeferredRootCauses(root: object): void {
  deferredSubjectCauses.delete(root);
  transactionRootStagedValues.delete(root);
}

export function getFutureRunKey(run: object): number {
  let key = futureRunKeys.get(run);
  if (key === undefined) {
    key = nextFutureRunKey++;
    futureRunKeys.set(run, key);
  }
  return key;
}

export function setFutureRunOriginOperation(run: object, operationId: OperationId): void {
  if (!__BEHAVON_INSPECTOR__ || subscribers.size === 0) return;
  futureRunOriginOps.set(run, operationId);
}

export function getFutureRunOriginOperation(run: object): OperationId | undefined {
  return futureRunOriginOps.get(run);
}

export function setFutureTransitionOperation(transition: object, operationId: OperationId): void {
  if (!__BEHAVON_INSPECTOR__ || subscribers.size === 0) return;
  futureTransitionOps.set(transition, operationId);
}

export function getFutureTransitionOperation(transition: object): OperationId | undefined {
  return futureTransitionOps.get(transition);
}

export function setResourceOperationOrigin(operation: object, operationId: OperationId): void {
  if (!__BEHAVON_INSPECTOR__ || subscribers.size === 0) return;
  resourceOperationOriginOps.set(operation, operationId);
}

export function getResourceOperationOrigin(operation: object | undefined): OperationId | undefined {
  if (operation === undefined) return undefined;
  return resourceOperationOriginOps.get(operation);
}

export function setDraftEvalOperation(
  draft: object,
  operationId: OperationId,
  attempt: number,
  startTime: number,
): void {
  if (!__BEHAVON_INSPECTOR__ || subscribers.size === 0) return;
  draftEvalOperationIds.set(draft, { operationId, attempt, startTime, completed: false });
}

export function getDraftEvalOperation(draft: object): {
  readonly operationId: OperationId;
  readonly attempt: number;
  readonly startTime: number;
  completed: boolean;
} | undefined {
  return draftEvalOperationIds.get(draft);
}

export function setDraftCommitOperation(draft: object, operationId: OperationId): void {
  if (!__BEHAVON_INSPECTOR__ || subscribers.size === 0) return;
  draftCommitOperationIds.set(draft, operationId);
}

export function getDraftCommitOperation(draft: object): OperationId | undefined {
  return draftCommitOperationIds.get(draft);
}

function scrubPendingSubscriberState(): void {
  for (const instance of liveInstances.values()) {
    const meta = instanceMeta.get(instance);
    if (meta !== undefined) {
      meta.pendingCauses.length = 0;
      meta.renderPhaseCauses.length = 0;
    }
  }
}

export function liveModelCountInternal(): number {
  return __BEHAVON_INSPECTOR__ && pullAdapter !== undefined ? liveInstances.size : 0;
}

export const runtimeInspectorInternal: RuntimeInspector = Object.freeze({
  runtimeId,
  get enabled(): boolean {
    return __BEHAVON_INSPECTOR__;
  },
  getModels(): readonly ModelSummary[] {
    if (!__BEHAVON_INSPECTOR__ || pullAdapter === undefined) return Object.freeze([]);
    const results: ModelSummary[] = [];
    for (const instance of liveInstances.values()) {
      const meta = instanceMeta.get(instance);
      if (meta !== undefined) {
        results.push(pullAdapter.getSummary(instance, meta));
      }
    }
    results.sort((left, right) => left.id - right.id);
    return Object.freeze(results);
  },
  getModel(id: ModelId): ModelInspection | undefined {
    if (!__BEHAVON_INSPECTOR__ || pullAdapter === undefined) return undefined;
    const instance = liveInstances.get(id);
    if (instance === undefined) return undefined;
    const meta = instanceMeta.get(instance);
    if (meta === undefined) return undefined;
    return pullAdapter.getInspection(instance, meta);
  },
  getHookSites(id: ModelId): ModelHookSites | undefined {
    if (!__BEHAVON_INSPECTOR__ || pullAdapter?.getHookSites === undefined) return undefined;
    const instance = liveInstances.get(id);
    if (instance === undefined) return finalizingHookSites?.(id);
    const meta = instanceMeta.get(instance);
    if (meta === undefined) return undefined;
    return pullAdapter.getHookSites(instance, meta);
  },
  getRelations(id?: ModelId): readonly ModelRelation[] {
    if (!__BEHAVON_INSPECTOR__ || pullAdapter === undefined) return Object.freeze([]);
    return pullAdapter.getRelations(liveInstances.values(), id);
  },
  getModelId(refOrProxy: object): ModelId | undefined {
    if (!__BEHAVON_INSPECTOR__) return undefined;
    if ((typeof refOrProxy !== "object" && typeof refOrProxy !== "function") || refOrProxy === null) {
      return undefined;
    }
    const instance = getInterfaceTarget<{ readonly id?: number }>(refOrProxy);
    return typeof instance?.id === "number" ? instance.id : undefined;
  },
  subscribe(listener: (event: InspectionEvent) => void): () => void {
    if (typeof listener !== "function") {
      throw new TypeError("Behavon runtimeInspector.subscribe requires a listener function");
    }
    if (!__BEHAVON_INSPECTOR__) return () => undefined;
    const record: InspectionSubscriberRecord = { listener, active: true };
    subscribers.add(record);
    return () => {
      if (!record.active) return;
      record.active = false;
      subscribers.delete(record);
      if (subscribers.size === 0) {
        scrubPendingSubscriberState();
      }
    };
  },
});

export function dispatchModelSignalInternal(
  modelId: ModelId,
  signal: string,
  args: unknown[],
): RuntimeDispatchSignalOutcome {
  if (!__BEHAVON_INSPECTOR__ || pullAdapter?.dispatchSignal === undefined) {
    throw new Error("Signal dispatch is disabled in production builds");
  }
  const instance = liveInstances.get(modelId);
  if (instance === undefined) {
    throw new Error(`Model #${modelId} is not live or does not exist`);
  }
  const dispatcher = pullAdapter.dispatchSignal;
  return withInspectionReasonInternal("devtools-dispatch", () => dispatcher(instance, signal, args));
}

export type { TransactionStateChange };
