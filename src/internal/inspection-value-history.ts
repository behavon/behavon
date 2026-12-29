import type {
  InspectionCollector,
  ValueHistoryOptions,
  ValueHistoryResult,
  ValueHistoryRow,
  ValueHistoryScalar,
} from "../inspector.js";
import {
  areValuesTransformedInternal,
  cachedValueHistory,
  getCollectorCaptureOptionInternal,
  isOfflineCollectorInternal,
  visitRetainedEvents,
} from "./inspection-collector.js";
import {
  BLOCKED_PATH_SEGMENTS,
  formatCanonicalPath,
  isInspectionSentinel,
  parseInspectionPath,
} from "./inspection-diff.js";
import { joinInspectionPath } from "./inspection-serializer.js";

type Condition = NonNullable<ValueHistoryOptions["where"]>;
type Key = string | number;
type ObjectIds = Readonly<Record<string, number>> | undefined;
type Observation = { status: ValueHistoryRow["status"]; raw?: unknown; value?: ValueHistoryScalar };

function scalar(value: unknown): value is ValueHistoryScalar {
  return value === null || typeof value === "string" || typeof value === "boolean" ||
    (typeof value === "number" && Number.isFinite(value));
}

function validate(params: Readonly<Record<string, unknown>>) {
  const { modelId, path, fromSequence, toSequence, limit = 200, order = "oldest", where } = params;
  if (typeof modelId !== "number" || !Number.isSafeInteger(modelId) || modelId < 1) {
    throw new TypeError("Invalid modelId");
  }
  if (typeof path !== "string" || path.length > 512) throw new TypeError("Invalid path (maximum 512 characters)");
  const tokens = parseInspectionPath(path);
  if ("error" in tokens) throw new TypeError(tokens.error);
  const root = tokens[0]?.key;
  if (root !== "input" && root !== "output") {
    throw new TypeError("Hook state has no recorded history. Use an output or input path");
  }
  for (const { key } of tokens) {
    if (typeof key === "string" ? BLOCKED_PATH_SEGMENTS.has(key) || key === "__behavonTruncatedKeys__"
      : !Number.isSafeInteger(key)) throw new TypeError("Invalid or forbidden path segment");
  }
  if (typeof limit !== "number" || !Number.isInteger(limit) || limit < 1 || limit > 2000) {
    throw new TypeError("Invalid limit (1–2000)");
  }
  if (order !== "oldest" && order !== "newest") throw new TypeError("Invalid order");
  for (const sequence of [fromSequence, toSequence]) {
    if (sequence !== undefined && (typeof sequence !== "number" || !Number.isSafeInteger(sequence) || sequence < 0)) {
      throw new TypeError("Invalid sequence");
    }
  }
  const from = (fromSequence as number | undefined) ?? 0;
  const to = (toSequence as number | undefined) ?? Number.MAX_SAFE_INTEGER;
  if (from > to) throw new TypeError("Invalid sequence range");
  let condition: Condition | undefined;
  if (where !== undefined) {
    if (!where || typeof where !== "object" || Array.isArray(where) || Object.keys(where).length !== 2 ||
      !("op" in where) || !("value" in where) || typeof where.op !== "string" ||
      !["<", "<=", ">", ">=", "==", "!="].includes(where.op) || !scalar(where.value)) {
      throw new TypeError("Invalid where condition");
    }
    condition = { op: where.op as Condition["op"], value: where.value };
  }
  return { modelId, path, root: root as "input" | "output", keys: tokens.slice(1).map(token => token.key),
    canonicalPath: formatCanonicalPath(tokens), from, to, limit, order, condition };
}

function matches(value: ValueHistoryScalar, condition: Condition): boolean {
  const target = condition.value;
  if (condition.op === "==") return value === target;
  if (condition.op === "!=") return value !== target;
  if (!(typeof value === "number" && typeof target === "number") &&
    !(typeof value === "string" && typeof target === "string")) return false;
  switch (condition.op) {
    case "<": return value < target;
    case "<=": return value <= target;
    case ">": return value > target;
    case ">=": return value >= target;
  }
}

function isCutString(value: unknown): boolean {
  return typeof value === "string" && /…\(\+\d+ chars\)$/.test(value);
}

/** Whether a serialization limit hid any part of a recorded value. Deeper than 256, `equal` never reports equality. */
function containsCut(value: unknown, depth = 0): boolean {
  if (value === null || typeof value !== "object") return isCutString(value);
  if (depth >= 256) return false;
  if (isInspectionSentinel(value)) {
    if (value.__behavonInspect__ === "Truncated" || (value as { truncated?: unknown }).truncated === true) return true;
  } else if (Object.hasOwn(value, "__behavonTruncatedKeys__")) return true;
  return Object.values(value).some(item => containsCut(item, depth + 1));
}

function observe(raw: unknown, keys: readonly (string | number)[], transformed: boolean): Observation {
  if (isInspectionSentinel(raw) && raw.__behavonInspect__ === "Omitted") return { status: "omitted" };
  if (transformed) return { status: "unsupported" };
  let current = raw;
  for (let index = 0; index <= keys.length; index++) {
    const key = keys[index];
    if (isInspectionSentinel(current)) {
      const marker = current as Record<string, unknown>;
      if (marker.__behavonInspect__ === "Hole") return { status: "missing" };
      if (marker.__behavonInspect__ === "Undefined" && key !== undefined) return { status: "missing" };
      if (marker.__behavonInspect__ === "Omitted") return { status: "omitted" };
      if (marker.__behavonInspect__ === "TypedArray" && typeof key === "number") {
        if (typeof marker.length === "number" && key >= marker.length) return { status: "missing" };
        if (marker.truncated && (!Array.isArray(marker.items) || key >= marker.items.length)) {
          return { status: "cut" };
        }
        current = marker.items;
      } else {
        if (marker.truncated === true || marker.__behavonInspect__ === "Truncated") return { status: "cut" };
        if (key !== undefined) return { status: "unsupported" };
        return containsCut(current) ? { status: "cut" } : { status: "unsupported", raw: current };
      }
    }
    if (isCutString(current)) return { status: "cut" };
    if (key === undefined) {
      if (scalar(current)) return { status: "value", value: current };
      return containsCut(current) ? { status: "cut" } : { status: "unsupported", raw: current };
    }
    if (Array.isArray(current) && typeof key === "number") {
      if (key >= current.length) {
        const last = current[current.length - 1];
        return { status: isInspectionSentinel(last) && last.__behavonInspect__ === "Truncated" ? "cut" : "missing" };
      }
      current = current[key];
    } else if (current !== null && typeof current === "object" && !Array.isArray(current) && typeof key === "string") {
      if (!Object.hasOwn(current, key)) {
        return { status: Object.hasOwn(current, "__behavonTruncatedKeys__") ? "cut" : "missing" };
      }
      current = (current as Record<string, unknown>)[key];
    } else return { status: "missing" };
  }
  return { status: "missing" };
}

/**
 * Whether two recorded values are known to be equal. Getter and Unreadable record nothing to compare, and a Function
 * records only its name, so `sameFunction` decides by its object ID at `keys` (the position being compared).
 */
function equal(a: unknown, b: unknown, keys: Key[], sameFunction: (keys: readonly Key[]) => boolean, depth = 0): boolean {
  if (isInspectionSentinel(a)) {
    const tag = a.__behavonInspect__;
    if (tag === "Getter" || tag === "Unreadable") return false;
    if (tag === "Function") {
      return isInspectionSentinel(b) && b.__behavonInspect__ === "Function" && sameFunction(keys);
    }
  }
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return a === b;
  if (depth >= 256 || Array.isArray(a) !== Array.isArray(b)) return false;
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const names = Object.keys(left);
  return names.length === Object.keys(right).length && names.every(name => {
    if (!Object.hasOwn(right, name)) return false;
    keys.push(Array.isArray(a) ? Number(name) : name);
    const same = equal(left[name], right[name], keys, sameFunction, depth + 1);
    keys.pop();
    return same;
  });
}

function preview(value: ValueHistoryScalar): ValueHistoryScalar {
  return typeof value === "string" && value.length > 200 ? value.slice(0, 199) + "…" : value;
}

function scan(collector: InspectionCollector, options: ReturnType<typeof validate>): ValueHistoryResult {
  const { modelId, path, root, keys, canonicalPath, from, to, limit, order, condition } = options;
  const offline = isOfflineCollectorInternal(collector);
  const policy = getCollectorCaptureOptionInternal(collector);
  const valuesTransformed = areValuesTransformedInternal(collector);
  const transformed = valuesTransformed === true;
  const drops = collector.getDrops();
  const recordingIntervals = collector.getRecordingIntervals?.() ?? [];
  let valuesCaptured = collector.recording?.includeValues !== false && policy !== false;
  let modelName: string | undefined;
  let firstMatch: ValueHistoryResult["firstMatch"];
  let previousInput: Observation | undefined;
  let previousInputIds: ObjectIds;
  let matchingRowCount = 0;
  let undecidedCommitCount = 0;
  let commitCount = 0;
  let recordedCommitCount = 0;
  let firstSequence: number | undefined;
  let lastSequence: number | undefined;
  // Complete only when one uninterrupted subscription covers the Model from its creation to now (offline: to the
  // export). A restart without events adds no interval row, so the retained row must also be the current interval.
  const recording = collector.recording;
  let complete = drops.length === 0 && valuesTransformed === false && recording?.state === "recording" &&
    recordingIntervals.length === 1 && recordingIntervals[0]![0] === recording.interval;
  let creationRecorded = false;
  const rows: ValueHistoryRow[] = [];
  visitRetainedEvents(collector, event => {
    if (event.type === "model-created" && event.modelId === modelId) creationRecorded = true;
    if (event.type !== "model-committed" || event.modelId !== modelId) return;
    modelName = event.modelName ?? `Model#${modelId}`;
    const { sequence, timestamp, operationId, evaluationOperationId } = event;
    const current: Observation = Object.hasOwn(event, root)
      ? observe(event[root], keys, transformed) : { status: "unsupported" };
    if (current.status === "omitted") valuesCaptured = false;
    recordedCommitCount++;
    const initialUndefined = creationRecorded && recordedCommitCount === 1 &&
      isInspectionSentinel(event.previousOutput) && event.previousOutput.__behavonInspect__ === "Undefined";
    const previous = root === "input" ? previousInput :
      !Object.hasOwn(event, "previousOutput") || initialUndefined ? undefined : observe(event.previousOutput, keys, transformed);
    const objectIds = event.objectIds;
    const previousIds = root === "input" ? previousInputIds : objectIds;
    if (root === "input") {
      previousInput = current;
      previousInputIds = objectIds;
    }
    // Completeness covers every recorded commit; the range narrows only what is counted and returned below.
    if (current.status === "cut" || current.status === "unsupported" ||
      previous?.status === "cut" || previous?.status === "unsupported" ||
      (root === "output" && !Object.hasOwn(event, "previousOutput") && recordedCommitCount > 1)) complete = false;
    if (sequence < from || sequence > to) return;
    firstSequence ??= sequence;
    lastSequence = sequence;
    commitCount++;
    let matched: boolean | undefined;
    if (condition) {
      if (current.value === undefined) undecidedCommitCount++;
      else {
        matched = matches(current.value, condition);
        if (matched && !firstMatch) firstMatch = Object.freeze({ sequence, operationId, value: preview(current.value) });
      }
    }
    if (current.status === "omitted") return;
    if (root === "output" && !event.outputChanged && current.status !== "cut" && current.status !== "unsupported") return;
    if (current.status === previous?.status && current.status !== "cut") {
      if (current.status === "missing" || (current.status === "value" && current.value === previous.value)) return;
      if (current.status === "unsupported" && Object.hasOwn(current, "raw") && Object.hasOwn(previous, "raw") && equal(current.raw, previous.raw, [...keys], at => {
        const id = objectIds?.[at.reduce<string>(joinInspectionPath, root)];
        const previousRoot = root === "input" ? "input" : "previousOutput";
        return id !== undefined && id === previousIds?.[at.reduce<string>(joinInspectionPath, previousRoot)];
      })) return;
    }
    if (!previous && current.status === "missing") return;
    const index = matchingRowCount++;
    if (index >= limit && order === "oldest") return;
    rows[index % limit] = Object.freeze({
      sequence, timestamp, operationId, evaluationOperationId, status: current.status,
      ...(previous?.value !== undefined ? { previous: preview(previous.value) } : {}),
      ...(current.value !== undefined ? { value: preview(current.value) } : {}),
      ...(matched !== undefined ? { matches: matched } : {}),
    });
  });
  if (modelName === undefined) {
    const model = collector.getRecordedModel(modelId);
    if (!model) throw new Error("Unknown modelId");
    modelName = model.name;
  }
  if (order === "newest") {
    const start = matchingRowCount % limit;
    if (matchingRowCount > limit && start) rows.push(...rows.splice(0, start));
    rows.reverse();
  }
  return Object.freeze({
    modelId, modelName, path, ...(canonicalPath !== path ? { canonicalPath } : {}),
    rows: Object.freeze(rows), matchingRowCount, truncated: matchingRowCount > limit,
    ...(firstMatch ? { firstMatch } : {}), undecidedCommitCount,
    scanned: Object.freeze({ commitCount, firstSequence, lastSequence }),
    completeness: Object.freeze({ complete: complete && creationRecorded && valuesCaptured, drops, recordingIntervals, valuesCaptured, offline }),
  });
}

export function getValueHistory(collector: InspectionCollector, params: Readonly<Record<string, unknown>>): ValueHistoryResult {
  const options = validate(params);
  if (typeof options.condition?.value === "string" && options.condition.value.length > 4096) {
    return scan(collector, options);
  }
  return cachedValueHistory(collector, JSON.stringify(options), () => scan(collector, options));
}
