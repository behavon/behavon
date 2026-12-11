import type {
  CausalityGraph,
  ExportedInspectionSession,
  AnomalyQueryOptions,
  FailureContextQueryOptions,
  HookInspection,
  InspectionTypedArrayValue,
  PendingOperationsQueryOptions,
  PerformanceProfileOptions,
  RuleFactInspection,
  LongTermQueryOptions,
  InspectionViewDefaults,
  InspectionBridgeClient,
  InspectionBridgeClientOptions,
  InspectionBridgeQueryMethod,
  InspectionBridgeRequestMessage,
  InspectionBridgeResponseMessage,
  InspectionBridgeHelloMessage,
  InspectionBridgeProtocolMismatchMessage,
  InspectionBridgeSessionStatus,
  InspectionBridgeSocket,
  InspectionCollector,
  InspectionEvent,
  InspectionSerializeOptions,
  InspectionValueCaptureContext,
  ModelInspection,
  SnapshotPortInspection,
} from "../inspector.js";
import {
  captureModelInspectionInternal,
  type BridgeRecordingPolicy,
  createInspectionCollectorInternal,
  getCollectorCaptureOptionInternal,
  getGuardedCaptureOptionInternal,
  isOfflineCollectorInternal,
  readCollectorCountsInternal,
} from "./inspection-collector.js";
import {
  acquireHookSiteTrackingInternal,
  dispatchModelSignalInternal,
  mapRecord,
  runtimeInspectorInternal,
  inspectionNow,
} from "./runtime-inspection.js";
import {
  inspectLiveObjectInternal,
  joinInspectionPath,
  serializeInspectionValueInternal,
  serializeInspectionValueWithIdsInternal,
} from "./inspection-serializer.js";
import {
  diffInspectionValuesInternal,
  filterObjectIdsByPath,
  lookupInspectionPathInternal,
  parseInspectionPath,
} from "./inspection-diff.js";
import { getValueHistory } from "./inspection-value-history.js";

import {
  BRIDGE_HANDSHAKE_TIMEOUT_MS,
  BRIDGE_MAX_FRAME_BYTES,
  INSPECTION_BRIDGE_PROTOCOL_V2,
  createBridgePqcClientHandshake,
  prepareBridgeConnectUrl,
  type PqcClientHandshake,
  type PqcEncryptedFrameMessage,
  type PqcServerFinishMessage,
  type PqcServerInitMessage,
  type PqcTransportChannel,
} from "./inspection-pqc.js";

export const INSPECTION_BRIDGE_PROTOCOL = INSPECTION_BRIDGE_PROTOCOL_V2;

function utf8ByteLength(text: string): number {
  let bytes = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length && (text.charCodeAt(i + 1) & 0xfc00) === 0xdc00) {
      bytes += 4;
      i += 1;
    } else bytes += 3;
  }
  return bytes;
}

const PQC_FRAME_ENVELOPE_BYTES = JSON.stringify({
  protocol: INSPECTION_BRIDGE_PROTOCOL_V2,
  kind: "pqc-frame",
  seq: Number.MAX_SAFE_INTEGER,
  ciphertext: "",
}).length;

/** Upper bound of the bytes of the encrypted frame that carries `plaintext` (16-byte tag, base64, envelope). */
function encryptedFrameBytes(plaintext: string): number {
  return PQC_FRAME_ENVELOPE_BYTES + 4 * Math.ceil((utf8ByteLength(plaintext) + 16) / 3);
}

/**
 * Query capabilities a bridge advertises in its hello message. A host must not call a query
 * whose capability is missing: older bridges answer it with "Unsupported inspection query method".
 */
export const INSPECTION_QUERY_CAPABILITIES = Object.freeze([
  "anomalies-v1",
  "pending-ops-v1",
  "failure-context-v1",
  "perf-profile-v1",
  "long-term-stats-v1",
  "value-history-v1",
  "hook-sites-v1",
  ...(__BEHAVON_INSPECTOR__ ? ["view-defaults-v1"] : []),
] as const);

function serializeHookInspection(
  hook: HookInspection,
  hookIndex: number,
  snap: (val: unknown, path: string) => unknown,
): HookInspection {
  const basePath = `hooks[${hookIndex}]`;
  switch (hook.kind) {
    case "state":
    case "labelState":
      return Object.freeze({ ...hook, value: snap(hook.value, `${basePath}.value`) });
    case "arrayState":
      return Object.freeze({
        ...hook,
        value: snap(hook.value, `${basePath}.value`) as readonly unknown[] | InspectionTypedArrayValue,
      });
    case "reducer":
      return Object.freeze({ ...hook, value: snap(hook.value, `${basePath}.value`) });
    case "mutable":
      return Object.freeze({ ...hook, value: snap(hook.value, `${basePath}.value`) });
    case "memo":
      return Object.freeze({
        ...hook,
        value: snap(hook.value, `${basePath}.value`),
        dependencies: Object.freeze(
          hook.dependencies.map((dep, depIndex) => snap(dep, `${basePath}.dependencies[${depIndex}]`)),
        ),
      });
    case "callback":
      return Object.freeze({
        ...hook,
        dependencies: Object.freeze(
          hook.dependencies.map((dep, depIndex) => snap(dep, `${basePath}.dependencies[${depIndex}]`)),
        ),
      });
    case "effect":
      return Object.freeze({
        ...hook,
        dependencies: hook.dependencies === undefined
          ? undefined
          : Object.freeze(
            hook.dependencies.map((dep, depIndex) => snap(dep, `${basePath}.dependencies[${depIndex}]`)),
          ),
      });
    case "externalStore":
      return Object.freeze({ ...hook, value: snap(hook.value, `${basePath}.value`) });
    case "model":
      return Object.freeze({ ...hook, cachedOutput: snap(hook.cachedOutput, `${basePath}.cachedOutput`) });
    case "snapshot":
      return Object.freeze({ ...hook, currentValue: snap(hook.currentValue, `${basePath}.currentValue`) });
    case "future":
      return Object.freeze({
        ...hook,
        snapshot: snap(hook.snapshot, `${basePath}.snapshot`) as HookInspection & { kind: "future" } extends { snapshot: infer S } ? S : never,
      });
    case "resource":
      return Object.freeze({
        ...hook,
        input: snap(hook.input, `${basePath}.input`),
        snapshot: snap(hook.snapshot, `${basePath}.snapshot`) as HookInspection & { kind: "resource" } extends { snapshot: infer S } ? S : never,
      });
    case "machine":
      return Object.freeze({
        ...hook,
        term: snap(hook.term, `${basePath}.term`) as HookInspection & { kind: "machine" } extends { term: infer T } ? T : never,
        ...(hook.traceEntries !== undefined
          ? { traceEntries: snap(hook.traceEntries, `${basePath}.traceEntries`) as typeof hook.traceEntries }
          : {}),
        ...(hook.rules !== undefined
          ? {
              rules: Object.freeze(
                hook.rules.map((rule, ruleIndex) =>
                  Object.freeze({
                    label: rule.label,
                    lhs: snap(rule.lhs, `${basePath}.rules[${ruleIndex}].lhs`) as typeof rule.lhs,
                    rhs: snap(rule.rhs, `${basePath}.rules[${ruleIndex}].rhs`) as typeof rule.rhs,
                    conditional: rule.conditional,
                  })),
              ),
            }
          : {}),
        ...(hook.candidates !== undefined
          ? {
              candidates: Object.freeze(
                hook.candidates.map((cand, candIndex) =>
                  Object.freeze({
                    ruleLabel: cand.ruleLabel,
                    path: cand.path,
                    bindings: snap(cand.bindings, `${basePath}.candidates[${candIndex}].bindings`) as typeof cand.bindings,
                    conditional: cand.conditional,
                    conditionEvaluated: cand.conditionEvaluated,
                  })),
              ),
            }
          : {}),
      });
    case "rules":
      return Object.freeze({
        ...hook,
        rules: mapRecord(hook.rules, (rule, ruleName) => Object.freeze({
          facts: mapRecord(rule.facts, (fact, factName): RuleFactInspection => {
            const rulePath = joinInspectionPath(`${basePath}.rules`, ruleName);
            const factPath = joinInspectionPath(`${rulePath}.facts`, factName);
            return Object.freeze(fact.kind === "fold"
              ? { ...fact, state: snap(fact.state, `${factPath}.state`) }
              : {
                  ...fact,
                  items: Object.freeze(fact.items.map((item, itemIndex) =>
                    Object.freeze({ at: item.at, value: snap(item.value, `${factPath}.items[${itemIndex}].value`) }))),
                });
          }),
        })),
      });
    default:
      return hook;
  }
}

/** `redact` runs on each value before it is serialized. */
export function serializeModelInspectionSnapshot(
  inspection: ModelInspection,
  options?: InspectionSerializeOptions,
  redact?: (value: unknown, context: InspectionValueCaptureContext) => unknown,
): ModelInspection {
  const objectIds: Record<string, number> = {};
  const effectiveMaxDepth = options?.maxDepth ?? 6;
  const snap = (val: unknown, path: string): unknown => {
    if (redact === undefined) {
      return serializeInspectionValueWithIdsInternal(val, options, objectIds, path);
    }
    const ctx: InspectionValueCaptureContext = Object.freeze({
      maxDepth: effectiveMaxDepth,
      serialize: (v: unknown, overrides?: InspectionSerializeOptions) =>
        serializeInspectionValueWithIdsInternal(
          v,
          overrides === undefined ? options : { ...options, ...overrides },
          objectIds,
          path,
        ),
    });
    return redact(val, ctx);
  };
  const hooks = Object.freeze(
    inspection.hooks.map((hook, hookIndex) => serializeHookInspection(hook, hookIndex, snap)),
  );
  const snapshots = Object.freeze(
    inspection.ports.snapshots.map((portSnap, snapIndex): SnapshotPortInspection =>
      Object.freeze({
        ...portSnap,
        currentValue: snap(portSnap.currentValue, `ports.snapshots[${snapIndex}].currentValue`),
      })),
  );
  return Object.freeze({
    ...inspection,
    input: snap(inspection.input, "input"),
    output: snap(inspection.output, "output"),
    ...("terminalError" in inspection && inspection.terminalError !== undefined
      ? { terminalError: snap(inspection.terminalError, "terminalError") }
      : {}),
    hooks,
    ports: Object.freeze({
      endpoints: inspection.ports.endpoints,
      snapshots,
    }),
    ...(objectIds !== undefined && Object.keys(objectIds).length > 0
      ? { objectIds: Object.freeze(objectIds) }
      : {}),
  });
}

export function buildCollectorStatus(
  collector: InspectionCollector,
  runtimeId: string,
  sessionLabel?: string,
): InspectionBridgeSessionStatus {
  const recording = collector.recording;
  const config = collector.getConfig();
  const ltStatus = collector.getLongTermStatsStatus();
  return Object.freeze({
    runtimeId,
    ...(sessionLabel !== undefined ? { sessionLabel } : {}),
    ...(collector.build ? { build: collector.build } : {}),
    ...(recording ? { recording } : {}),
    connected: collector.connected,
    paused: collector.paused,
    ...readCollectorCountsInternal(collector),
    maxEvents: config.maxEvents,
    maxDepth: config.maxDepth,
    captureValues: config.captureValues,
    trackDisposedAccess: config.trackDisposedAccess,
    longTermStatsActive: ltStatus.active,
    longTermStatsLightweightCapture: ltStatus.lightweightCapture,
  });
}

function clampLimit(raw: unknown, fallback: number, max = 2000): number {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return fallback;
  return Math.max(1, Math.min(max, Math.trunc(raw)));
}

function boundCausalityGraph(
  graph: CausalityGraph,
  maxNodes: number | undefined,
): CausalityGraph & { readonly truncatedNodeCount?: number } {
  if (maxNodes === undefined || graph.nodes.length <= maxNodes) return graph;
  const limit = Math.max(1, Math.trunc(maxNodes));
  // Preserve nodes closest to rootOperationId in causal distance by O(V + E) BFS over indexed adjacency.
  const nodeMap = new Map(graph.nodes.map((node) => [node.operationId, node]));
  const adjacency = new Map<number, number[]>();
  const backward = graph.direction === "backward";
  for (const edge of graph.edges) {
    const src = backward ? edge.toOperationId : edge.fromOperationId;
    const dst = backward ? edge.fromOperationId : edge.toOperationId;
    let list = adjacency.get(src);
    if (list === undefined) {
      list = [];
      adjacency.set(src, list);
    }
    list.push(dst);
  }
  const keptIds = new Set<number>();
  const queue: number[] = [];
  if (nodeMap.has(graph.rootOperationId)) {
    keptIds.add(graph.rootOperationId);
    queue.push(graph.rootOperationId);
  }
  for (let qIdx = 0; qIdx < queue.length && keptIds.size < limit; qIdx += 1) {
    const current = queue[qIdx]!;
    const neighbors = adjacency.get(current);
    if (neighbors === undefined) continue;
    for (const neighbor of neighbors) {
      if (nodeMap.has(neighbor) && !keptIds.has(neighbor)) {
        keptIds.add(neighbor);
        queue.push(neighbor);
        if (keptIds.size >= limit) break;
      }
    }
  }
  const nodes = Object.freeze(graph.nodes.filter((node) => keptIds.has(node.operationId)));
  const edges = Object.freeze(
    graph.edges.filter((edge) => keptIds.has(edge.fromOperationId) && keptIds.has(edge.toOperationId)),
  );
  const unobservedBoundaries = Object.freeze(
    graph.unobservedBoundaries.filter((b) => keptIds.has(b.targetOperationId)),
  );
  return Object.freeze({
    ...graph,
    nodes,
    edges,
    unobservedBoundaries,
    truncatedNodeCount: graph.nodes.length - nodes.length,
  });
}

const ANOMALY_SEVERITIES: ReadonlySet<string> = new Set(["info", "warning", "critical"]);

/** Keeps only finite numeric fields of a JSON object parameter. */
function numericRecord(value: unknown): Record<string, number> | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const result: Record<string, number> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === "number" && Number.isFinite(entry)) result[key] = entry;
  }
  return result;
}

export function executeInspectionQueryInternal(
  collector: InspectionCollector,
  method: InspectionBridgeQueryMethod,
  params: Readonly<Record<string, unknown>> = {},
  context?: {
    readonly runtimeId?: string;
    readonly sessionLabel?: string;
    readonly allowControl?: boolean;
    readonly allowDispatch?: boolean;
  },
): unknown {
  const runtimeId = context?.runtimeId ?? runtimeInspectorInternal.runtimeId;
  const sessionLabel = context?.sessionLabel;

  switch (method) {
    case "ping":
      return buildCollectorStatus(collector, runtimeId, sessionLabel);

    case "listModels": {
      const includeDisposed = typeof params.includeDisposed === "boolean" ? params.includeDisposed : true;
      const statusFilter = typeof params.status === "string" ? params.status : undefined;
      const search = typeof params.search === "string" ? params.search.trim().toLowerCase() : "";
      const limit = clampLimit(params.limit, 200, 5000);
      let models = [...collector.getModels({ includeDisposed })];
      if (statusFilter !== undefined) {
        models = models.filter((model) => model.status === statusFilter);
      }
      if (search.length > 0) {
        models = models.filter(
          (model) =>
            model.name.toLowerCase().includes(search) ||
            String(model.id) === search ||
            `#${model.id}` === search,
        );
      }
      const totalCount = models.length;
      const sliced = models.slice(0, limit);
      return Object.freeze({
        totalCount,
        returnedCount: sliced.length,
        models: Object.freeze(sliced),
      });
    }

    case "inspectObject": {
      const objectId = Number(params.objectId);
      if (!Number.isInteger(objectId) || objectId < 1) {
        throw new Error("inspectObject requires a positive integer objectId");
      }
      if (isOfflineCollectorInternal(collector)) {
        return Object.freeze({ found: false, objectId, reason: "offline" });
      }
      const captureOption = getGuardedCaptureOptionInternal(collector);
      if (captureOption === false) {
        return Object.freeze({ found: false, objectId, reason: "disabled" });
      }
      const inspectOpts = {
        ...(typeof params.offset === "number" ? { offset: params.offset } : {}),
        ...(typeof params.limit === "number" ? { limit: params.limit } : {}),
        ...(typeof params.includeNonEnumerable === "boolean"
          ? { includeNonEnumerable: params.includeNonEnumerable }
          : {}),
        ...(typeof params.includeSymbols === "boolean" ? { includeSymbols: params.includeSymbols } : {}),
        ...(typeof params.includePrototype === "boolean" ? { includePrototype: params.includePrototype } : {}),
        ...(typeof params.evaluateGetterKey === "string" ? { evaluateGetterKey: params.evaluateGetterKey } : {}),
      };
      const serializeOpts: InspectionSerializeOptions | undefined =
        typeof captureOption === "object" && captureOption !== null ? captureOption : undefined;
      const redact = typeof captureOption === "function"
        ? (v: unknown) => {
            const currentMaxDepth = collector.getConfig().maxDepth;
            return captureOption(v, Object.freeze({
              maxDepth: currentMaxDepth,
              serialize: (inner: unknown, overrides?: InspectionSerializeOptions) =>
                serializeInspectionValueInternal(
                  inner,
                  overrides === undefined ? { maxDepth: currentMaxDepth } : { maxDepth: currentMaxDepth, ...overrides },
                ),
            }));
          }
        : undefined;
      return inspectLiveObjectInternal(objectId, inspectOpts, serializeOpts, redact);
    }

    case "inspectModel": {
      const modelId = Number(params.modelId);
      if (!Number.isInteger(modelId) || modelId < 1) {
        throw new Error("inspectModel requires a positive integer modelId");
      }
      const path = typeof params.path === "string" && params.path.trim().length > 0
        ? params.path.trim()
        : undefined;
      const sanitizeBoundedInt = (raw: unknown, min: number, max: number): number | undefined => {
        if (typeof raw !== "number" || !Number.isFinite(raw)) return undefined;
        return Math.min(max, Math.max(min, Math.floor(raw)));
      };
      const maxDepth = sanitizeBoundedInt(params.maxDepth, 0, 32);
      const maxEntries = sanitizeBoundedInt(params.maxEntries, 1, 1000);
      const maxStringLength = sanitizeBoundedInt(params.maxStringLength, 1, 65536);
      const serializeOptions: InspectionSerializeOptions = {
        ...(maxDepth !== undefined ? { maxDepth } : {}),
        ...(maxEntries !== undefined ? { maxEntries } : {}),
        ...(maxStringLength !== undefined ? { maxStringLength } : {}),
      };
      const live = collector.getModel(modelId);
      if (live !== undefined) {
        const model = captureModelInspectionInternal(collector, live, serializeOptions);
        if (path !== undefined) {
          const lookup = lookupInspectionPathInternal(model, path, params.qaObservation === true);
          const filteredObjectIds = filterObjectIdsByPath(model.objectIds, path);
          const policy = getCollectorCaptureOptionInternal(collector);
          const observation = params.qaObservation === true ? {
            observedAt: inspectionNow(),
            reason: isOfflineCollectorInternal(collector) ? "offline"
              : policy === false || lookup.omitted ? "omitted"
              : typeof policy === "function" || (typeof policy === "object" && policy?.mask) ? "transformed"
              : !lookup.pathFound ? "missing-or-truncated"
              : typeof lookup.value === "string" && /…\(\+\d+ chars\)$/.test(lookup.value) ? "truncated"
              : lookup.value === null || typeof lookup.value === "string" || typeof lookup.value === "boolean" ||
                (typeof lookup.value === "number" && Number.isFinite(lookup.value)) ? "observed" : "unsupported",
          } : undefined;
          return Object.freeze({
            found: true,
            live: true,
            modelId: model.id,
            modelName: model.name,
            ...lookup,
            ...(observation ? { observation } : {}),
            ...(filteredObjectIds !== undefined ? { objectIds: filteredObjectIds } : {}),
          });
        }
        return Object.freeze({
          found: true,
          live: true,
          model,
        });
      }
      const recorded = collector.getRecordedModel(modelId);
      if (recorded !== undefined) {
        if (path !== undefined) {
          return Object.freeze({
            found: true,
            live: false,
            modelId: recorded.id,
            modelName: recorded.name,
            path,
            pathFound: false,
            omitted: false,
            error: "Model is disposed; live hook and output tree is unavailable",
            recorded,
          });
        }
        return Object.freeze({
          found: true,
          live: false,
          recorded,
        });
      }
      return Object.freeze({ found: false, modelId });
    }

    case "getRelationshipGraph": {
      const modelId = typeof params.modelId === "number" && Number.isInteger(params.modelId)
        ? params.modelId
        : undefined;
      return collector.getRelationshipGraph(modelId);
    }

    case "getEvents": {
      const modelId = typeof params.modelId === "number" && Number.isInteger(params.modelId)
        ? params.modelId
        : undefined;
      const types = Array.isArray(params.types)
        ? new Set(params.types.filter((item): item is string => typeof item === "string"))
        : undefined;
      const source = typeof params.source === "string" && params.source.length > 0
        ? params.source
        : undefined;
      const fromSequence = typeof params.fromSequence === "number" ? params.fromSequence : undefined;
      const toSequence = typeof params.toSequence === "number" ? params.toSequence : undefined;
      const limit = clampLimit(params.limit, 50, 2000);
      const tail = params.tail !== false;

      const filtered = collector.getEvents((event: InspectionEvent) => {
        if (modelId !== undefined && event.modelId !== modelId) return false;
        if (types !== undefined && types.size > 0 && !types.has(event.type)) return false;
        if (source !== undefined && (event.type !== "external-operation" || event.source !== source)) return false;
        if (fromSequence !== undefined && event.sequence < fromSequence) return false;
        if (toSequence !== undefined && event.sequence > toSequence) return false;
        return true;
      });
      const recordingIntervals = params.includeIntervals === false ? undefined : collector.getRecordingIntervals?.();
      const sliced = tail
        ? filtered.slice(Math.max(0, filtered.length - limit))
        : filtered.slice(0, limit);
      return Object.freeze({
        totalMatching: filtered.length,
        returnedCount: sliced.length,
        events: Object.freeze(sliced),
        ...(recordingIntervals ? { recordingIntervals } : {}),
        drops: collector.getDrops(),
      });
    }

    case "getValueHistory":
      return getValueHistory(collector, params);
    case "getEvaluationHistory": {
      const modelId = typeof params.modelId === "number" && Number.isInteger(params.modelId)
        ? params.modelId
        : undefined;
      const outcome = typeof params.outcome === "string" ? params.outcome : undefined;
      const fromSequence = typeof params.fromSequence === "number" ? params.fromSequence : undefined;
      const toSequence = typeof params.toSequence === "number" ? params.toSequence : undefined;
      const includeDiff = params.includeDiff === true;
      const limit = clampLimit(params.limit, 50, 1000);
      const historyFilter =
        modelId !== undefined || fromSequence !== undefined || toSequence !== undefined
          ? {
              ...(modelId !== undefined ? { modelId } : {}),
              ...(fromSequence !== undefined ? { fromSequence } : {}),
              ...(toSequence !== undefined ? { toSequence } : {}),
            }
          : undefined;
      const allForRange = [...collector.getEvaluationHistory(historyFilter)];
      const prevInputByOp = new Map<number, { hasPrevious: boolean; input: unknown }>();
      if (includeDiff) {
        const lastInputByModel = new Map<number, unknown>();
        for (const rec of allForRange) {
          if (lastInputByModel.has(rec.modelId)) {
            prevInputByOp.set(rec.operationId, { hasPrevious: true, input: lastInputByModel.get(rec.modelId) });
          } else {
            prevInputByOp.set(rec.operationId, { hasPrevious: false, input: undefined });
          }
          lastInputByModel.set(rec.modelId, rec.input);
        }
      }
      let records = outcome !== undefined
        ? allForRange.filter((record) => record.outcome === outcome)
        : allForRange;
      const totalMatching = records.length;
      const sliced = records.slice(Math.max(0, records.length - limit));
      const evaluations = includeDiff
        ? sliced.map((rec) => {
            const hasPrevOutput = rec.outcome === "commit" && "previousOutput" in rec;
            const outputDiff = hasPrevOutput
              ? diffInspectionValuesInternal(rec.previousOutput, rec.output, { basePath: "output" })
              : Object.freeze({ previousUnavailable: true });
            const prevIn = prevInputByOp.get(rec.operationId);
            const inputDiff = prevIn?.hasPrevious
              ? diffInspectionValuesInternal(prevIn.input, rec.input, { basePath: "input" })
              : Object.freeze({ previousUnavailable: true });
            return Object.freeze({
              ...rec,
              outputDiff,
              inputDiff,
            });
          })
        : sliced;
      return Object.freeze({
        totalMatching,
        returnedCount: evaluations.length,
        evaluations: Object.freeze(evaluations),
      });
    }

    case "getSignalHistory": {
      const modelId = typeof params.modelId === "number" && Number.isInteger(params.modelId)
        ? params.modelId
        : undefined;
      const signal = typeof params.signal === "string" && params.signal.length > 0
        ? params.signal
        : undefined;
      const fromSequence = typeof params.fromSequence === "number" ? params.fromSequence : undefined;
      const toSequence = typeof params.toSequence === "number" ? params.toSequence : undefined;
      const limit = clampLimit(params.limit, 50, 1000);
      const filterArg =
        modelId !== undefined || signal !== undefined || fromSequence !== undefined || toSequence !== undefined
          ? {
              ...(modelId !== undefined ? { modelId } : {}),
              ...(signal !== undefined ? { signal } : {}),
              ...(fromSequence !== undefined ? { fromSequence } : {}),
              ...(toSequence !== undefined ? { toSequence } : {}),
            }
          : undefined;
      const records = collector.getSignalHistory(filterArg);
      const sliced = records.slice(Math.max(0, records.length - limit));
      return Object.freeze({
        totalMatching: records.length,
        returnedCount: sliced.length,
        signals: Object.freeze(sliced),
      });
    }

    case "getTransactionHistory": {
      const status = typeof params.status === "string" ? params.status : undefined;
      const fromSequence = typeof params.fromSequence === "number" ? params.fromSequence : undefined;
      const toSequence = typeof params.toSequence === "number" ? params.toSequence : undefined;
      const limit = clampLimit(params.limit, 50, 1000);
      const rangeFilter =
        fromSequence !== undefined || toSequence !== undefined
          ? {
              ...(fromSequence !== undefined ? { fromSequence } : {}),
              ...(toSequence !== undefined ? { toSequence } : {}),
            }
          : undefined;
      let records = [...collector.getTransactionHistory(rangeFilter)];
      if (status !== undefined) {
        records = records.filter((record) => record.status === status);
      }
      const sliced = records.slice(Math.max(0, records.length - limit));
      return Object.freeze({
        totalMatching: records.length,
        returnedCount: sliced.length,
        transactions: Object.freeze(sliced),
      });
    }

    case "getDiagnosticsSummary": {
      const limit = clampLimit(params.limit, 20, 200);
      const fromSequence = typeof params.fromSequence === "number" ? params.fromSequence : undefined;
      const toSequence = typeof params.toSequence === "number" ? params.toSequence : undefined;
      return collector.getDiagnosticsSummary({
        limit,
        ...(fromSequence !== undefined ? { fromSequence } : {}),
        ...(toSequence !== undefined ? { toSequence } : {}),
      });
    }

    case "getAnomalies": {
      const options: Record<string, unknown> = {};
      for (const key of ["fromSequence", "toSequence", "modelId", "referenceTimestamp", "limit"] as const) {
        if (typeof params[key] === "number") options[key] = params[key];
      }
      if (typeof params.minSeverity === "string") {
        if (!ANOMALY_SEVERITIES.has(params.minSeverity)) {
          throw new Error(`getAnomalies minSeverity must be one of ${[...ANOMALY_SEVERITIES].join(", ")}`);
        }
        options.minSeverity = params.minSeverity;
      }
      if (Array.isArray(params.ruleIds)) {
        options.ruleIds = params.ruleIds.filter((ruleId): ruleId is string => typeof ruleId === "string");
      }
      const thresholds = numericRecord(params.thresholds);
      if (thresholds !== undefined) options.thresholds = thresholds;
      return collector.getAnomalies(options as AnomalyQueryOptions);
    }

    case "getPendingOperations": {
      const options: Record<string, unknown> = {};
      for (const key of ["stalledThresholdMs", "modelId", "referenceTimestamp"] as const) {
        if (typeof params[key] === "number") options[key] = params[key];
      }
      if (typeof params.onlyStalled === "boolean") options.onlyStalled = params.onlyStalled;
      const thresholds = numericRecord(params.thresholds);
      if (thresholds !== undefined) options.thresholds = thresholds;
      return collector.getPendingOperations(options as PendingOperationsQueryOptions);
    }

    case "getFailureContext": {
      const options: Record<string, unknown> = {};
      for (const key of ["operationId", "modelId", "limit"] as const) {
        if (typeof params[key] === "number") options[key] = params[key];
      }
      return collector.getFailureContext(options as FailureContextQueryOptions);
    }

    case "getPerformanceProfile": {
      const options: Record<string, unknown> = {};
      for (const key of ["fromSequence", "toSequence", "limit"] as const) {
        if (typeof params[key] === "number") options[key] = params[key];
      }
      return collector.getPerformanceProfile(options as PerformanceProfileOptions);
    }

    case "getLongTermStats": {
      const options: Record<string, unknown> = {};
      if (typeof params.limit === "number") options.limit = params.limit;
      return collector.getLongTermStats(options as LongTermQueryOptions);
    }

    case "getCausalityNode": {
      const operationId = Number(params.operationId);
      if (!Number.isInteger(operationId) || operationId < 1) {
        throw new Error("getCausalityNode requires a positive integer operationId");
      }
      const node = collector.getCausalityNode(operationId);
      return node ?? null;
    }

    case "traceBackward": {
      const operationId = Number(params.operationId);
      if (!Number.isInteger(operationId) || operationId < 1) {
        throw new Error("traceBackward requires a positive integer operationId");
      }
      const maxNodes = typeof params.maxNodes === "number" ? params.maxNodes : undefined;
      return boundCausalityGraph(collector.traceBackward(operationId), maxNodes);
    }

    case "traceForward": {
      const operationId = Number(params.operationId);
      if (!Number.isInteger(operationId) || operationId < 1) {
        throw new Error("traceForward requires a positive integer operationId");
      }
      const maxNodes = typeof params.maxNodes === "number" ? params.maxNodes : undefined;
      return boundCausalityGraph(collector.traceForward(operationId), maxNodes);
    }

    case "control": {
      if (context?.allowControl === false) {
        throw new Error("Recording control is not supported on an offline session");
      }
      const action = params.action;
      if (action === "pause") collector.pause();
      else if (action === "resume") collector.resume();
      else if (action === "clear") collector.clear();
      else if (action === "startLongTermStats") {
        collector.startLongTermStats({
          ...(typeof params.lightweightCapture === "boolean" ? { lightweightCapture: params.lightweightCapture } : {}),
          ...(typeof params.reset === "boolean" ? { reset: params.reset } : {}),
        });
      } else if (action === "stopLongTermStats") {
        collector.stopLongTermStats();
      } else if (action === "resetLongTermStats") {
        collector.resetLongTermStats();
      } else if (action === "configure") {
        const update: { maxEvents?: number; maxDepth?: number; trackDisposedAccess?: boolean } = {};
        if (params.trackDisposedAccess !== undefined) {
          if (typeof params.trackDisposedAccess !== "boolean") {
            throw new Error("control configure trackDisposedAccess must be a boolean");
          }
          update.trackDisposedAccess = params.trackDisposedAccess;
        }
        if (params.maxEvents !== undefined) {
          if (typeof params.maxEvents !== "number") {
            throw new Error("control configure maxEvents must be a number");
          }
          update.maxEvents = params.maxEvents;
        }
        if (params.maxDepth !== undefined) {
          if (typeof params.maxDepth !== "number") {
            throw new Error("control configure maxDepth must be a number");
          }
          update.maxDepth = params.maxDepth;
        }
        collector.setConfig(update);
      } else throw new Error(`Unsupported control action: ${String(action)}`);
      return buildCollectorStatus(collector, runtimeId, sessionLabel);
    }

    case "dispatchSignal": {
      if (isOfflineCollectorInternal(collector)) {
        throw new Error("Signal dispatch is not supported on an offline session");
      }
      if (context?.allowDispatch !== true) {
        throw new Error(
          "Signal dispatch is disabled for this session (opt in with allowDispatch: true)",
        );
      }
      const modelId = Number(params.modelId);
      if (!Number.isInteger(modelId) || modelId < 1) {
        throw new Error("dispatchSignal requires a positive integer modelId");
      }
      const signal = typeof params.signal === "string" ? params.signal.trim() : "";
      if (signal.length === 0) {
        throw new Error("dispatchSignal requires a non-empty signal name");
      }
      const rawArgs = params.args === undefined ? [] : params.args;
      if (!Array.isArray(rawArgs)) {
        throw new Error("dispatchSignal args must be a JSON array");
      }
      const outcome = dispatchModelSignalInternal(modelId, signal, rawArgs);
      if (!outcome.ok) {
        const captureOption = getGuardedCaptureOptionInternal(collector);
        const serializedError =
          captureOption === false
            ? Object.freeze({ __behavonInspect__: "Omitted" })
            : typeof captureOption === "function"
              ? (() => {
                  const currentMaxDepth = collector.getConfig().maxDepth;
                  return captureOption(outcome.error, Object.freeze({
                    maxDepth: currentMaxDepth,
                    serialize: (inner: unknown, overrides?: InspectionSerializeOptions) =>
                      serializeInspectionValueInternal(
                        inner,
                        overrides === undefined ? { maxDepth: currentMaxDepth } : { maxDepth: currentMaxDepth, ...overrides },
                      ),
                  }));
                })()
              : serializeInspectionValueInternal(
                  outcome.error,
                  typeof captureOption === "object" && captureOption !== null ? captureOption : undefined,
                );
        return Object.freeze({
          ok: false,
          modelId: outcome.modelId,
          signal: outcome.signal,
          ...(outcome.operationId !== undefined ? { operationId: outcome.operationId } : {}),
          error: serializedError,
        });
      }
      return Object.freeze({
        ok: true,
        modelId: outcome.modelId,
        signal: outcome.signal,
        ...(outcome.operationId !== undefined ? { operationId: outcome.operationId } : {}),
      });
    }

    case "exportSession": {
      const session: ExportedInspectionSession = collector.exportSession();
      return session;
    }

    case "getViewDefaults":
      return collector.getViewDefaults?.() ?? { viewDefaults: null };

    case "getHookSites": {
      const modelId = Number(params.modelId);
      if (!Number.isInteger(modelId) || modelId < 1) {
        throw new Error("getHookSites requires a positive integer modelId");
      }
      const sites = collector.getHookSites?.(modelId);
      if (sites === undefined) {
        return Object.freeze({
          found: false,
          modelId,
          stacks: Object.freeze([]),
          names: Object.freeze([]),
        });
      }
      return Object.freeze({
        found: true,
        modelId: sites.modelId,
        ...(sites.modelName !== undefined ? { modelName: sites.modelName } : {}),
        stacks: sites.stacks,
        ...(sites.sharedSiteIndices && { sharedSiteIndices: sites.sharedSiteIndices }),
        ...(sites.names !== undefined ? { names: sites.names } : {}),
      });
    }

    default:
      throw new Error(`Unsupported inspection query method: ${String(method)}`);
  }
}

// The standard WebSocket's close() accepts only 1000 and 3000-4999; any other code throws and leaves the socket open.
const BRIDGE_CLIENT_ABORT_CLOSE_CODE = 4008;

function checkedText(value: unknown, field: string, limit: number): string {
  if (typeof value !== "string" || value.length > limit || !value.trim()) {
    throw new TypeError(`viewDefaults.${field} requires a nonblank string of at most ${limit} characters`);
  }
  return value;
}

function checkedWatchPath(value: unknown): string {
  const path = checkedText(value, "path", 512);
  const tokens = parseInspectionPath(path);
  if ("error" in tokens || tokens.some(({ key }) =>
    key === "__proto__" || key === "constructor" || key === "prototype"
  )) {
    throw new TypeError("Invalid viewDefaults.watch path");
  }
  return path;
}

function modelName(model: unknown): string {
  return checkedText(typeof model === "function" ? model.name || "AnonymousModel" : model, "model", 200);
}

function normalizeViewDefaults(input: InspectionBridgeClientOptions["viewDefaults"]): InspectionViewDefaults | null {
  if (input === undefined) return null;
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new TypeError("viewDefaults requires an object");
  }
  const { watch, watchSignal } = input;
  if (watch !== undefined && (!Array.isArray(watch) || watch.length > 50)) {
    throw new TypeError("viewDefaults.watch requires an array of at most 50 entries");
  }
  if (watchSignal !== undefined && (!watchSignal || typeof watchSignal !== "object" || Array.isArray(watchSignal))) {
    throw new TypeError("viewDefaults.watchSignal requires an object");
  }
  return Object.freeze({
    ...(watch === undefined ? {} : {
      watch: Object.freeze(Array.from(watch, entry => Object.freeze({
        model: modelName(entry?.model),
        path: checkedWatchPath(entry?.path),
      }))),
    }),
    ...(watchSignal === undefined ? {} : {
      watchSignal: Object.freeze({
        model: modelName(watchSignal.model),
        signal: checkedText(watchSignal.signal, "signal", 200),
      }),
    }),
  });
}

function defaultCreateSocket(url: string): InspectionBridgeSocket {
  const GlobalWebSocket = (globalThis as {
    WebSocket?: new (endpoint: string) => InspectionBridgeSocket;
  }).WebSocket;
  if (typeof GlobalWebSocket !== "function") {
    throw new Error(
      "Behavon connectInspectionBridge could not find a global WebSocket constructor; pass createSocket in options",
    );
  }
  return new GlobalWebSocket(url);
}

function extractMessageText(raw: unknown): string | undefined {
  if (typeof raw === "string") return raw;
  if (raw instanceof ArrayBuffer) return new TextDecoder().decode(raw);
  if (ArrayBuffer.isView(raw)) return new TextDecoder().decode(raw);
  return undefined;
}

export function connectInspectionBridgeInternal(
  options?: InspectionBridgeClientOptions,
): InspectionBridgeClient {
  const enabled = __BEHAVON_INSPECTOR__;
  const viewDefaults = enabled ? normalizeViewDefaults(options?.viewDefaults) : null;
  const mcpHostUrl = options?.mcpHostUrl ?? "ws://127.0.0.1:9228";
  const uiHostUrl = options?.uiHostUrl ?? "ws://127.0.0.1:9229";
  const bridgeId = globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  const ownsCollector = options?.collector === undefined;
  const eagerCollector = options?.collectorOptions?.autoConnect === true;
  const manual = ownsCollector && !eagerCollector && options?.recordingMode !== "on-connect";
  if (options?.recordingMode === "manual" && (eagerCollector || !ownsCollector)) {
    throw new Error("Manual recording requires a bridge-owned collector without autoConnect: true");
  }
  const policy: BridgeRecordingPolicy = { source: "app", includeValues: true };
  const collector = options?.collector ?? createInspectionCollectorInternal(
    enabled && eagerCollector ? options?.collectorOptions : { ...options?.collectorOptions, autoConnect: false },
    policy,
  );
  const runtimeId = options?.runtimeId ?? runtimeInspectorInternal.runtimeId;
  const sessionLabel = options?.sessionLabel;
  const allowDispatch = options?.allowDispatch === true;
  const capabilities = Object.freeze([
    "live-handles",
    "rules-v1",
    ...(manual ? ["manual-recording-v1"] : []),
    ...(options?.allowPeerControl === true ? ["peer-control-v1"] : []),
    "pqc-v2",
    ...(allowDispatch ? ["dispatch-signal"] : []),
    ...INSPECTION_QUERY_CAPABILITIES,
  ]);
  const createSocket = options?.createSocket ?? defaultCreateSocket;
  const reconnect = options?.reconnect ?? false;
  const reconnectIntervalMs = options?.reconnectIntervalMs ?? 2000;
  const releaseHookSiteTracking = acquireHookSiteTrackingInternal();

  let closedByClient = false;
  let activeHostCount = 0;

  const markHostConnected = (): void => {
    activeHostCount += 1;
    if (ownsCollector && !eagerCollector && !manual && !collector.connected) {
      collector.connect();
    }
  };

  const stopRecording = (): void => {
    if (collector.getLongTermStatsStatus().active) collector.stopLongTermStats();
    collector.disconnect();
    if (collector.paused) collector.resume();
  };
  const markHostDisconnected = (): void => {
    activeHostCount = Math.max(0, activeHostCount - 1);
    if (ownsCollector && !eagerCollector && activeHostCount === 0 && collector.connected) {
      if (manual) {
        policy.source = "disconnect";
        try { stopRecording(); } finally { policy.source = "app"; }
      } else collector.disconnect();
    }
  };

  const formatBridgeErrorMessage = (error: unknown): string => {
    if (error instanceof Error) return error.message;
    try {
      return String(error);
    } catch {
      return "Unknown error";
    }
  };

  // One connection to one host. Each host gets its own socket, PQC handshake, hello, and encrypted responses.
  // The bridge owns the policy and host lifetime. Direct and offline queries cannot start a subscription.
  let controlling = false;
  const runQuery = (method: InspectionBridgeQueryMethod, params: Readonly<Record<string, unknown>>, source: "ui" | "mcp") => {
    if (method === "getViewDefaults") return { viewDefaults };
    const execute = () => executeInspectionQueryInternal(collector, method, params, {
      runtimeId, sessionLabel, allowControl: true, allowDispatch,
    });
    if (method !== "control") return execute();
    const action = params.action;
    if (controlling || closedByClient || activeHostCount === 0) throw new Error("Recording control unavailable");
    if (manual) {
      if (params.expectedRevision !== collector.recording?.revision) {
        throw new Error("Recording state changed or revision missing. Refresh recording status before retrying.");
      }
      if (action === "clear" && params.confirmClear !== true) throw new Error("Confirm clearing this session's history");
      if (!collector.connected && (action === "pause" || action === "resume" || action === "startLongTermStats")) {
        throw new Error("Start recording first");
      }
    }
    controlling = true;
    policy.source = source;
    try {
      if (manual && action === "start") {
        if (params.includeValues !== undefined && typeof params.includeValues !== "boolean") {
          throw new Error("includeValues must be a boolean");
        }
        if (!collector.connected) {
          policy.includeValues = params.includeValues !== false;
          collector.resume();
          collector.connect();
        }
      } else if (manual && action === "stop") {
        if (collector.connected) stopRecording();
      } else return execute();
      return buildCollectorStatus(collector, runtimeId, sessionLabel);
    } finally {
      policy.source = "app";
      controlling = false;
    }
  };

  const connectHost = (rawUrl: string, source: "ui" | "mcp") => {
    let socketOpen = false;
    let socket: InspectionBridgeSocket | undefined;
    let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
    let handshakeTimer: ReturnType<typeof setTimeout> | undefined;
    let activeChannel: PqcTransportChannel | undefined;
    let activePendingHandshake: Awaited<ReturnType<PqcClientHandshake["processServerInit"]>> | undefined;

    let connectUrl = rawUrl;
    let token: string | undefined;
    // Set when another attempt cannot succeed (no usable token, failed authentication, another bridge
    // protocol). The host is then left alone: no reconnect, whatever `reconnect` says.
    let connectCancelled = false;
    if (enabled) {
      try {
        const prepared = prepareBridgeConnectUrl(rawUrl);
        connectUrl = prepared.connectUrl;
        token = prepared.token;
      } catch (error: unknown) {
        connectCancelled = true;
        console.warn(`Behavon inspection bridge: ${formatBridgeErrorMessage(error)}`);
      }
    }

    const safeSendRaw = (target: InspectionBridgeSocket | undefined, text: string): void => {
      if (target === undefined || target !== socket || target.readyState !== 1) return;
      try {
        target.send(text);
      } catch {
        // Transport errors are strictly isolated from application execution.
      }
    };

    const safeSendPlain = (
      target: InspectionBridgeSocket | undefined,
      payload: InspectionBridgeProtocolMismatchMessage,
    ): void => {
      if (target === undefined || target !== socket || target.readyState !== 1) return;
      try {
        safeSendRaw(target, JSON.stringify(payload));
      } catch {
        // Transport errors are strictly isolated from application execution.
      }
    };

    const clearHandshakeTimer = (): void => {
      if (handshakeTimer !== undefined) {
        clearTimeout(handshakeTimer);
        handshakeTimer = undefined;
      }
    };

    const scheduleReconnect = (): void => {
      if (closedByClient || !reconnect || connectCancelled || reconnectTimer !== undefined) return;
      reconnectTimer = setTimeout(() => {
        reconnectTimer = undefined;
        if (!closedByClient && !connectCancelled) openSocket();
      }, reconnectIntervalMs);
    };

    const cleanupConnectionCrypto = (): void => {
      activePendingHandshake?.destroy();
      activePendingHandshake = undefined;
      activeChannel?.destroy();
      activeChannel = undefined;
    };

    const openSocket = (): void => {
      if (!enabled || closedByClient || connectCancelled) return;
      try {
        const current = createSocket(connectUrl);
        socket = current;
        let protocolMismatchReported = false;
        let authenticated = false;
        let channel: PqcTransportChannel | undefined;
        let pendingHandshake: Awaited<ReturnType<PqcClientHandshake["processServerInit"]>> | undefined;
        let recvQueue: Promise<void> = Promise.resolve();

        // Leaves this connection without waiting for its close event. `permanent` also stops reconnecting.
        const abortConnection = (reason: string, permanent = false): void => {
          if (socket !== current) return;
          if (permanent) connectCancelled = true;
          clearHandshakeTimer();
          const wasOpen = socketOpen;
          socketOpen = false;
          if (wasOpen) markHostDisconnected();
          pendingHandshake?.destroy();
          pendingHandshake = undefined;
          channel?.destroy();
          channel = undefined;
          cleanupConnectionCrypto();
          // Cleared first: a close event raised inside close() must not run onClose for this socket.
          socket = undefined;
          try {
            current.close(BRIDGE_CLIENT_ABORT_CLOSE_CODE, reason);
          } catch {
            // Isolated from runtime.
          }
          scheduleReconnect();
        };

        const startHandshakeTimer = (): void => {
          if (handshakeTimer !== undefined || channel !== undefined || closedByClient || socket !== current) return;
          handshakeTimer = setTimeout(() => {
            handshakeTimer = undefined;
            if (socket !== current || closedByClient || channel !== undefined) return;
            abortConnection("PQC handshake timed out");
          }, BRIDGE_HANDSHAKE_TIMEOUT_MS);
        };

        const processMessage = async (event: { readonly data?: unknown }): Promise<void> => {
          if (socket !== current || closedByClient) return;
          const text = extractMessageText(event?.data);
          if (text === undefined) return;
          let parsed: unknown;
          try {
            parsed = JSON.parse(text);
          } catch {
            return;
          }
          if (typeof parsed !== "object" || parsed === null) return;
          const msg = parsed as { protocol?: unknown; kind?: unknown };

          if (typeof msg.protocol === "string" && msg.protocol !== INSPECTION_BRIDGE_PROTOCOL) {
            if (!protocolMismatchReported) {
              protocolMismatchReported = true;
              console.warn(
                `Behavon inspection bridge: the DevTools host at ${connectUrl} speaks bridge protocol '${msg.protocol}' and this Behavon speaks '${INSPECTION_BRIDGE_PROTOCOL}'. The connection to this host is cancelled and is not tried again. Install versions of behavon and the DevTools package that use the same protocol, then start the app again to connect.`,
              );
              if (msg.kind !== "protocol-mismatch") {
                safeSendPlain(current, {
                  protocol: INSPECTION_BRIDGE_PROTOCOL,
                  kind: "protocol-mismatch",
                  received: msg.protocol,
                });
              }
              // Another attempt meets the same protocol: leave this host for good.
              abortConnection("Bridge protocol mismatch", true);
            }
            return;
          }

          if (msg.protocol !== INSPECTION_BRIDGE_PROTOCOL) return;

          // Phase 1: Hybrid PQC handshake (X25519 + ML-KEM-768 + scrypt PSK)
          if (channel === undefined) {
            if (msg.kind === "pqc-server-init") {
              if (pendingHandshake !== undefined) {
                abortConnection("Unexpected duplicate PQC handshake init");
                return;
              }
              if (token === undefined) {
                abortConnection("Missing bridge token for PQC handshake", true);
                return;
              }
              try {
                const handshake = createBridgePqcClientHandshake(token);
                const pending = await handshake.processServerInit(msg as PqcServerInitMessage);
                if (socket !== current || closedByClient) {
                  pending.destroy();
                  return;
                }
                pendingHandshake = pending;
                activePendingHandshake = pending;
                safeSendRaw(current, JSON.stringify(pending.clientFinish));
              } catch (error: unknown) {
                console.warn(`Behavon inspection bridge PQC handshake failed: ${formatBridgeErrorMessage(error)}`);
                abortConnection("PQC handshake failed");
              }
              return;
            }
            if (msg.kind === "pqc-server-finish" && pendingHandshake !== undefined) {
              try {
                const established = pendingHandshake.verifyServerFinish(msg as PqcServerFinishMessage);
                pendingHandshake = undefined;
                activePendingHandshake = undefined;
                if (socket !== current || closedByClient) {
                  established.destroy();
                  return;
                }
                clearHandshakeTimer();
                authenticated = true;
                channel = established;
                activeChannel = established;
                socketOpen = true;
                markHostConnected();
                const status = { ...buildCollectorStatus(collector, runtimeId, sessionLabel), bridgeId };
                const helloPayload: InspectionBridgeHelloMessage = {
                  protocol: INSPECTION_BRIDGE_PROTOCOL,
                  kind: "hello",
                  runtimeId,
                  ...(sessionLabel !== undefined ? { sessionLabel } : {}),
                  connectedAt: inspectionNow(),
                  status,
                  capabilities,
                };
                const encryptedHello = channel.encrypt(JSON.stringify(helloPayload));
                safeSendRaw(current, JSON.stringify(encryptedHello));
              } catch (error: unknown) {
                console.warn(`Behavon inspection bridge PQC verification failed: ${formatBridgeErrorMessage(error)}`);
                abortConnection("PQC server authentication failed", true);
              }
              return;
            }
            // Reject any application message received before PQC handshake completes.
            abortConnection("PQC handshake required");
            return;
          }

          // Phase 2: Encrypted application frames
          if (msg.kind !== "pqc-frame") {
            abortConnection("Expected encrypted PQC frame");
            return;
          }
          let innerText: string;
          try {
            innerText = channel.decrypt(msg as PqcEncryptedFrameMessage);
          } catch {
            abortConnection("PQC frame decryption or sequence check failed");
            return;
          }

          let innerParsed: unknown;
          try {
            innerParsed = JSON.parse(innerText);
          } catch {
            return;
          }
          if (typeof innerParsed !== "object" || innerParsed === null) return;
          const req = innerParsed as Partial<InspectionBridgeRequestMessage>;
          if (
            req.protocol !== INSPECTION_BRIDGE_PROTOCOL ||
            req.kind !== "request" ||
            typeof req.requestId !== "number" ||
            typeof req.method !== "string"
          ) {
            return;
          }

          let responseText: string;
          try {
            const value = runQuery(
              req.method as InspectionBridgeQueryMethod,
              (typeof req.params === "object" && req.params !== null ? req.params : {}) as Readonly<Record<string, unknown>>,
              source,
            );
            const result = req.method === "ping" || req.method === "control"
              ? { ...(value as InspectionBridgeSessionStatus), bridgeId }
              : value;
            responseText = JSON.stringify({
              protocol: INSPECTION_BRIDGE_PROTOCOL,
              kind: "response",
              requestId: req.requestId,
              ok: true,
              result,
            } satisfies InspectionBridgeResponseMessage);
          } catch (error: unknown) {
            const message = formatBridgeErrorMessage(error);
            responseText = JSON.stringify({
              protocol: INSPECTION_BRIDGE_PROTOCOL,
              kind: "response",
              requestId: req.requestId,
              ok: false,
              error: { message },
            } satisfies InspectionBridgeResponseMessage);
          }
          const frameBytes = encryptedFrameBytes(responseText);
          if (frameBytes > BRIDGE_MAX_FRAME_BYTES) {
            responseText = JSON.stringify({
              protocol: INSPECTION_BRIDGE_PROTOCOL,
              kind: "response",
              requestId: req.requestId,
              ok: false,
              error: {
                message: `Response to '${req.method}' is ${frameBytes} bytes as a frame, over the ${BRIDGE_MAX_FRAME_BYTES}-byte bridge frame limit; reduce maxEntries, maxStringLength, or maxDepth`,
              },
            } satisfies InspectionBridgeResponseMessage);
          }
          try {
            const encrypted = channel.encrypt(responseText);
            safeSendRaw(current, JSON.stringify(encrypted));
          } catch {
            abortConnection("PQC frame encryption failed");
          }
        };

        const onMessage = (event: { readonly data?: unknown }): void => {
          recvQueue = recvQueue.then(() => processMessage(event)).catch(() => {
            // Transport errors are strictly isolated from application execution.
          });
        };

        const onOpen = (): void => {
          // Wait for server's pqc-server-init to complete mutual PQC handshake before sending hello.
          startHandshakeTimer();
        };
        const onClose = (event?: { readonly data?: unknown; readonly code?: unknown; readonly reason?: unknown }): void => {
          if (socket !== current) return;
          const isTimeoutClose =
            (typeof event?.reason === "string" && /timed out/i.test(event.reason));
          if (!authenticated && event?.code === 1008 && !isTimeoutClose) {
            connectCancelled = true;
          }
          clearHandshakeTimer();
          const wasOpen = socketOpen;
          socketOpen = false;
          if (wasOpen) markHostDisconnected();
          socket = undefined;
          pendingHandshake?.destroy();
          pendingHandshake = undefined;
          channel?.destroy();
          channel = undefined;
          cleanupConnectionCrypto();
          scheduleReconnect();
        };
        const onError = (): void => {
          // Handled by subsequent close event; isolated from runtime.
        };
        current.addEventListener("open", onOpen);
        current.addEventListener("message", onMessage);
        current.addEventListener("close", onClose);
        current.addEventListener("error", onError);
        if (current.readyState === 1) {
          startHandshakeTimer();
        }
      } catch {
        clearHandshakeTimer();
        socketOpen = false;
        socket = undefined;
        cleanupConnectionCrypto();
        scheduleReconnect();
      }
    };

    openSocket();

    return {
      get connected(): boolean {
        return socketOpen;
      },
      close(): void {
        clearHandshakeTimer();
        const wasOpen = socketOpen;
        socketOpen = false;
        if (wasOpen) markHostDisconnected();
        cleanupConnectionCrypto();
        if (reconnectTimer !== undefined) {
          clearTimeout(reconnectTimer);
          reconnectTimer = undefined;
        }
        const activeSocket = socket;
        socket = undefined;
        try {
          activeSocket?.close(1000, "Behavon inspection bridge closed");
        } catch {
          // Ignore close errors.
        }
      },
    };
  };

  const mcpHost = connectHost(mcpHostUrl, "mcp");
  const uiHost = connectHost(uiHostUrl, "ui");

  return Object.freeze({
    mcpHostUrl,
    uiHostUrl,
    runtimeId,
    ...(sessionLabel !== undefined ? { sessionLabel } : {}),
    collector,
    get connected(): boolean {
      return mcpHost.connected || uiHost.connected;
    },
    close(): void {
      if (closedByClient) return;
      closedByClient = true;
      releaseHookSiteTracking();
      mcpHost.close();
      uiHost.close();
      if (ownsCollector) {
        collector.disconnect();
      }
    },
  });
}
