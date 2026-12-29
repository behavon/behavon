import type {
  InspectionSerializeOptions,
  LiveObjectGetterEvaluation,
  LiveObjectInspectOptions,
  LiveObjectInspectionResult,
  LiveObjectPropertyEntry,
} from "../inspector.js";
import { getInterfaceTarget } from "./model-inspection.js";

const DEFAULT_MAX_DEPTH = 6;
const DEFAULT_MAX_ENTRIES = 100;
const DEFAULT_MAX_STRING_LENGTH = 4096;
const DEFAULT_LIVE_INSPECT_LIMIT = 50;
const MAX_LIVE_INSPECT_LIMIT = 200;

const UNREADABLE = Object.freeze({ __behavonInspect__: "Unreadable" });
const UNDEFINED = Object.freeze({ __behavonInspect__: "Undefined" });
const HOLE = Object.freeze({ __behavonInspect__: "Hole" });

// Built-ins are read through these captured functions, so a subclass override or accessor on the value never runs.
const mapEntries = Map.prototype.entries;
const mapSizeOf = Object.getOwnPropertyDescriptor(Map.prototype, "size")!.get as (this: unknown) => number;
const setValues = Set.prototype.values;
const setSizeOf = Object.getOwnPropertyDescriptor(Set.prototype, "size")!.get as (this: unknown) => number;
const dateGetTime = Date.prototype.getTime;
const dateToISOString = Date.prototype.toISOString;
const regExpSourceOf = Object.getOwnPropertyDescriptor(RegExp.prototype, "source")!.get as (this: unknown) => string;
// The built-in `flags` getter reads each flag property from the value, so the per-flag getters are used instead.
const regExpFlagReaders: ReadonlyArray<readonly [string, (this: unknown) => boolean]> = (
  [["d", "hasIndices"], ["g", "global"], ["i", "ignoreCase"], ["m", "multiline"], ["s", "dotAll"], ["u", "unicode"], ["v", "unicodeSets"], ["y", "sticky"]] as const
).flatMap(([flag, property]) => {
  const getter = Object.getOwnPropertyDescriptor(RegExp.prototype, property)?.get;
  return getter === undefined ? [] : [[flag, getter as (this: unknown) => boolean] as const];
});

function readRegExpText(value: RegExp): string {
  let flags = "";
  for (let index = 0; index < regExpFlagReaders.length; index += 1) {
    const reader = regExpFlagReaders[index]!;
    if (reader[1].call(value)) flags += reader[0];
  }
  return `/${regExpSourceOf.call(value)}/${flags}`;
}

const MAX_PROTOTYPE_CHAIN = 64;

// Annex B built-in: returns the getter found along the prototype chain without calling it and without building descriptors.
const lookupGetter: ((this: unknown, key: string) => unknown) | undefined =
  typeof (Object.prototype as { __lookupGetter__?: unknown }).__lookupGetter__ === "function"
    ? (Object.prototype as unknown as { __lookupGetter__: (this: unknown, key: string) => unknown }).__lookupGetter__
    : undefined;

/** The getter that a read of `key` would run, or `undefined` when the read runs none. */
function findGetterOnPrototypeChain(target: object, key: string): unknown {
  if (lookupGetter !== undefined) return lookupGetter.call(target, key);
  let cursor: object | null = target;
  for (let depth = 0; depth < MAX_PROTOTYPE_CHAIN && cursor !== null; depth += 1) {
    const descriptor = Object.getOwnPropertyDescriptor(cursor, key);
    if (descriptor !== undefined) return descriptor.get;
    cursor = Object.getPrototypeOf(cursor);
  }
  return undefined;
}

function isObjectLike(value: unknown): boolean {
  return (typeof value === "object" && value !== null) || typeof value === "function";
}

let builtInStackGetter: unknown;
let builtInStackGetterKnown = false;

/** The engine's own `stack` accessor (V8 puts it on each Error, SpiderMonkey on `Error.prototype`), or `undefined` where `stack` is a data property. */
function getBuiltInStackGetter(): unknown {
  if (!builtInStackGetterKnown) {
    builtInStackGetter = findGetterOnPrototypeChain(new Error(""), "stack");
    builtInStackGetterKnown = true;
  }
  return builtInStackGetter;
}

/** Reads `name`, `message` and `stack` of an Error without running an accessor defined by the value or its class. */
function serializeError(value: Error): unknown {
  const nameIsData = findGetterOnPrototypeChain(value, "name") === undefined;
  const messageIsData = findGetterOnPrototypeChain(value, "message") === undefined;
  const name: unknown = nameIsData ? value.name : undefined;
  const message: unknown = messageIsData ? value.message : undefined;
  let stack: unknown;
  // The engine builds `stack` from `name` and `message` on its first read, which would run their accessors
  // or convert an object held there to a string.
  if (nameIsData && messageIsData && !isObjectLike(name) && !isObjectLike(message)) {
    const stackGetter = findGetterOnPrototypeChain(value, "stack");
    if (stackGetter === undefined || stackGetter === getBuiltInStackGetter()) stack = value.stack;
  }
  return Object.freeze({
    __behavonInspect__: "Error",
    name: typeof name === "string" ? name : "Error",
    message: typeof message === "string" ? message : "",
    ...(typeof stack === "string" ? { stack } : {}),
  });
}

const objectIdentityIds = new WeakMap<object, number>();
let nextObjectIdentityId = 1;

const liveObjectRefs: Map<number, WeakRef<object>> | undefined =
  __BEHAVON_INSPECTOR__ && typeof WeakRef === "function" ? new Map() : undefined;

const liveObjectFinalizer: FinalizationRegistry<number> | undefined =
  __BEHAVON_INSPECTOR__ && typeof FinalizationRegistry === "function"
    ? new FinalizationRegistry<number>((id) => {
        liveObjectRefs?.delete(id);
      })
    : undefined;

export function getObjectIdentityIdInternal(value: object | ((...args: never[]) => unknown)): number {
  const key = value as object;
  let id = objectIdentityIds.get(key);
  if (id === undefined) {
    id = nextObjectIdentityId;
    nextObjectIdentityId += 1;
    objectIdentityIds.set(key, id);
    if (__BEHAVON_INSPECTOR__ && liveObjectRefs !== undefined) {
      liveObjectRefs.set(id, new WeakRef(key));
      liveObjectFinalizer?.register(key, id);
    }
  } else if (__BEHAVON_INSPECTOR__ && liveObjectRefs !== undefined && !liveObjectRefs.has(id)) {
    liveObjectRefs.set(id, new WeakRef(key));
    liveObjectFinalizer?.register(key, id);
  }
  return id;
}

export function joinInspectionPath(base: string, segment: string | number): string {
  if (typeof segment === "number") return `${base}[${segment}]`;
  if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(segment)) {
    return base === "" ? segment : `${base}.${segment}`;
  }
  const escaped = JSON.stringify(segment);
  return base === "" ? `[${escaped}]` : `${base}[${escaped}]`;
}

export function serializeInspectionValueWithIdsInternal(
  rootValue: unknown,
  options?: InspectionSerializeOptions,
  idSink?: Record<string, number>,
  rootPath = "",
  skipRootMask = false,
): unknown {
  const maxDepth = typeof options?.maxDepth === "number" && Number.isFinite(options.maxDepth)
    ? Math.max(0, Math.floor(options.maxDepth))
    : DEFAULT_MAX_DEPTH;
  const maxEntries = typeof options?.maxEntries === "number" && Number.isFinite(options.maxEntries)
    ? Math.max(0, Math.floor(options.maxEntries))
    : DEFAULT_MAX_ENTRIES;
  const maxStringLength = typeof options?.maxStringLength === "number" && Number.isFinite(options.maxStringLength)
    ? Math.max(0, Math.floor(options.maxStringLength))
    : DEFAULT_MAX_STRING_LENGTH;
  const mask = options?.mask;
  const activeAncestors = new Set<object>();
  // Stays true when `mask` throws, so that error passes through the value boundaries below.
  let maskRunning = false;

  const visit = (
    rawValue: unknown,
    depth: number,
    key: string | number | undefined,
    path: string,
  ): unknown => {
    const applyMask = mask !== undefined && !(skipRootMask && depth === 0);
    let value = rawValue;
    if (applyMask) {
      maskRunning = true;
      value = mask(key, rawValue);
      maskRunning = false;
    }
    const wasMasked = applyMask && !Object.is(value, rawValue);

    if (value === undefined) return UNDEFINED;
    if (value === null || typeof value === "boolean") return value;
    if (typeof value === "number") {
      if (Number.isNaN(value)) return Object.freeze({ __behavonInspect__: "Number", value: "NaN" });
      if (!Number.isFinite(value)) {
        return Object.freeze({
          __behavonInspect__: "Number",
          value: value > 0 ? "Infinity" : "-Infinity",
        });
      }
      return value;
    }
    if (typeof value === "string") {
      if (value.length <= maxStringLength) return value;
      return `${value.slice(0, maxStringLength)}…(+${value.length - maxStringLength} chars)`;
    }
    if (typeof value === "bigint") {
      return Object.freeze({ __behavonInspect__: "BigInt", value: value.toString() });
    }
    if (typeof value === "symbol") {
      return Object.freeze({ __behavonInspect__: "Symbol", description: value.description ?? "" });
    }
    if (typeof value !== "function" && typeof value !== "object") return String(value);

    // A value that throws while it is read (Proxy trap, accessor) becomes Unreadable; the values around it are kept.
    try {
      if (typeof value === "function") {
        if (!wasMasked && idSink !== undefined) {
          idSink[path] = getObjectIdentityIdInternal(value);
        }
        const name: unknown = value.name;
        return Object.freeze({
          __behavonInspect__: "Function",
          name: typeof name === "string" && name !== "" ? name : "anonymous",
        });
      }

      if (!wasMasked && idSink !== undefined) {
        idSink[path] = getObjectIdentityIdInternal(value);
      }

      const modelTarget = getInterfaceTarget<{ readonly id?: number; readonly status?: string }>(value);
      if (modelTarget !== undefined && typeof modelTarget.id === "number") {
        return Object.freeze({
          __behavonInspect__: "ModelRef",
          modelId: modelTarget.id,
          status: modelTarget.status ?? "unknown",
        });
      }

      if (activeAncestors.has(value)) {
        return Object.freeze({ __behavonInspect__: "Circular" });
      }

      let isArray = false;
      try {
        isArray = Array.isArray(value);
      } catch {
        return UNREADABLE;
      }

      if (!isArray && ArrayBuffer.isView(value)) {
        if (value instanceof DataView) {
          let byteLength: number;
          let byteOffset: number;
          try {
            byteLength = value.byteLength;
            byteOffset = value.byteOffset;
          } catch {
            return UNREADABLE;
          }
          return Object.freeze({
            __behavonInspect__: "Object",
            tag: "[object DataView]",
            byteLength,
            byteOffset,
            truncated: true,
          });
        }
        let type: string;
        let length: number;
        try {
          type = Object.prototype.toString.call(value).slice(8, -1);
          length = (value as unknown as { readonly length: number }).length;
        } catch {
          return UNREADABLE;
        }
        if (depth >= maxDepth) {
          return Object.freeze({ __behavonInspect__: "TypedArray", type, length, truncated: true });
        }
        // Only the view's own indices are read, so bytes of the underlying buffer outside the view never appear.
        const view = value as unknown as ArrayLike<unknown>;
        const limit = Math.min(length, maxEntries);
        const items: unknown[] = [];
        for (let index = 0; index < limit; index += 1) {
          items.push(visit(view[index], depth + 1, index, joinInspectionPath(path, index)));
        }
        return Object.freeze({
          __behavonInspect__: "TypedArray",
          type,
          length,
          items: Object.freeze(items),
          ...(length > limit ? { truncated: true } : {}),
        });
      }

      if (value instanceof Date) {
        return Object.freeze({
          __behavonInspect__: "Date",
          iso: Number.isNaN(dateGetTime.call(value)) ? "Invalid Date" : dateToISOString.call(value),
        });
      }

      if (value instanceof RegExp) {
        return Object.freeze({
          __behavonInspect__: "RegExp",
          source: readRegExpText(value),
        });
      }

      if (value instanceof Error) {
        return serializeError(value);
      }

      if (depth >= maxDepth) {
        if (isArray) {
          return Object.freeze({ __behavonInspect__: "Array", length: (value as unknown[]).length, truncated: true });
        }
        if (value instanceof Map) {
          return Object.freeze({ __behavonInspect__: "Map", size: mapSizeOf.call(value), truncated: true });
        }
        if (value instanceof Set) {
          return Object.freeze({ __behavonInspect__: "Set", size: setSizeOf.call(value), truncated: true });
        }
        let tag = "[object Object]";
        try {
          tag = Object.prototype.toString.call(value);
        } catch {
          return UNREADABLE;
        }
        return Object.freeze({
          __behavonInspect__: "Object",
          tag,
          truncated: true,
        });
      }

      activeAncestors.add(value);
      try {
        if (isArray) {
          const arr = value as unknown[];
          const limit = Math.min(arr.length, maxEntries);
          const items: unknown[] = [];
          for (let index = 0; index < limit; index += 1) {
            let descriptor: PropertyDescriptor | undefined;
            try {
              descriptor = Object.getOwnPropertyDescriptor(arr, index);
            } catch {
              items.push(UNREADABLE);
              continue;
            }
            if (descriptor === undefined) {
              items.push(HOLE);
            } else if (!("value" in descriptor)) {
              items.push(Object.freeze({ __behavonInspect__: "Getter" }));
            } else {
              items.push(visit(descriptor.value, depth + 1, index, joinInspectionPath(path, index)));
            }
          }
          if (arr.length > maxEntries) {
            items.push(Object.freeze({
              __behavonInspect__: "Truncated",
              remaining: arr.length - maxEntries,
            }));
          }
          return Object.freeze(items);
        }

        if (value instanceof Map) {
          const entries: Array<readonly [unknown, unknown]> = [];
          const entriesBase = joinInspectionPath(path, "entries");
          let count = 0;
          for (const [entryKey, entryValue] of mapEntries.call(value)) {
            if (count >= maxEntries) break;
            const pairPath = joinInspectionPath(entriesBase, count);
            entries.push(Object.freeze([
              visit(entryKey, depth + 1, undefined, joinInspectionPath(pairPath, 0)),
              visit(
                entryValue,
                depth + 1,
                typeof entryKey === "string" || typeof entryKey === "number" ? entryKey : undefined,
                joinInspectionPath(pairPath, 1),
              ),
            ] as const));
            count += 1;
          }
          const size = mapSizeOf.call(value);
          return Object.freeze({
            __behavonInspect__: "Map",
            size,
            entries: Object.freeze(entries),
            ...(size > maxEntries ? { truncated: true, remaining: size - maxEntries } : {}),
          });
        }

        if (value instanceof Set) {
          const items: unknown[] = [];
          const valuesBase = joinInspectionPath(path, "values");
          let count = 0;
          for (const item of setValues.call(value)) {
            if (count >= maxEntries) break;
            items.push(visit(item, depth + 1, count, joinInspectionPath(valuesBase, count)));
            count += 1;
          }
          const size = setSizeOf.call(value);
          return Object.freeze({
            __behavonInspect__: "Set",
            size,
            values: Object.freeze(items),
            ...(size > maxEntries ? { truncated: true, remaining: size - maxEntries } : {}),
          });
        }

        // Inspect own enumerable data properties via descriptors without invoking getters.
        let keys: string[];
        try {
          keys = Object.keys(value);
        } catch {
          return UNREADABLE;
        }
        const result: Record<string, unknown> = {};
        // An own `__proto__` key is not recorded; it does not use up `maxEntries` and counts as hidden.
        let shownCount = 0;
        for (let index = 0; index < keys.length && shownCount < maxEntries; index += 1) {
          const propKey = keys[index];
          if (propKey === "__proto__") continue;
          shownCount += 1;
          let descriptor: PropertyDescriptor | undefined;
          try {
            descriptor = Object.getOwnPropertyDescriptor(value, propKey);
          } catch {
            result[propKey] = UNREADABLE;
            continue;
          }
          if (descriptor === undefined) continue;
          if (!("value" in descriptor)) {
            result[propKey] = Object.freeze({ __behavonInspect__: "Getter" });
          } else {
            result[propKey] = visit(descriptor.value, depth + 1, propKey, joinInspectionPath(path, propKey));
          }
        }
        if (keys.length > shownCount) {
          result.__behavonTruncatedKeys__ = keys.length - shownCount;
        }
        return Object.freeze(result);
      } finally {
        activeAncestors.delete(value);
      }
    } catch (error) {
      if (maskRunning) throw error;
      return UNREADABLE;
    }
  };

  return visit(rootValue, 0, undefined, rootPath);
}

export function serializeInspectionValueInternal(
  rootValue: unknown,
  options?: InspectionSerializeOptions,
): unknown {
  return serializeInspectionValueWithIdsInternal(rootValue, options);
}

function findGetterOnChain(target: object, key: string): ((this: unknown) => unknown) | undefined {
  let cursor: object | null = target;
  for (let depth = 0; depth < 12 && cursor !== null; depth += 1) {
    let desc: PropertyDescriptor | undefined;
    try {
      desc = Object.getOwnPropertyDescriptor(cursor, key);
    } catch {
      return undefined;
    }
    if (desc !== undefined) {
      return typeof desc.get === "function" ? desc.get : undefined;
    }
    try {
      cursor = Object.getPrototypeOf(cursor);
    } catch {
      return undefined;
    }
  }
  return undefined;
}

export function inspectLiveObjectInternal(
  objectId: number,
  options?: LiveObjectInspectOptions,
  serializeOptions?: InspectionSerializeOptions,
  redact?: (value: unknown) => unknown,
): LiveObjectInspectionResult {
  if (!__BEHAVON_INSPECTOR__ || liveObjectRefs === undefined) {
    return Object.freeze({ found: false, objectId, reason: "disabled" });
  }
  const ref = liveObjectRefs.get(objectId);
  const target = ref?.deref();
  if (target === undefined) {
    liveObjectRefs.delete(objectId);
    return Object.freeze({ found: false, objectId, reason: "expired" });
  }

  let isArray = false;
  let tag = "[object Object]";
  try {
    isArray = Array.isArray(target);
    tag = Object.prototype.toString.call(target);
  } catch {
    return Object.freeze({ found: false, objectId, reason: "revoked-proxy" });
  }

  const offset =
    typeof options?.offset === "number" && Number.isFinite(options.offset)
      ? Math.max(0, Math.floor(options.offset))
      : 0;
  const limit =
    typeof options?.limit === "number" && Number.isFinite(options.limit)
      ? Math.min(MAX_LIVE_INSPECT_LIMIT, Math.max(1, Math.floor(options.limit)))
      : DEFAULT_LIVE_INSPECT_LIMIT;

  const { mask, ...restSerializeOptions } = serializeOptions ?? {};
  const shallowNoMaskOptions: InspectionSerializeOptions = {
    ...restSerializeOptions,
    maxDepth: 1,
  };
  const shallowWithMaskOptions: InspectionSerializeOptions = {
    ...(serializeOptions ?? {}),
    maxDepth: 1,
  };
  const objectIds: Record<string, number> = {};
  // Serialization no longer throws on its own, so an error that leaves a child comes from `mask` or `redact` and is passed on.
  let serializingChild = false;
  const serializeChild = (
    rawValue: unknown,
    path: string,
    propKey?: string | number,
    trackIds = true,
  ): { value: unknown; valueObjectId?: number } => {
    serializingChild = true;
    const child = serializeChildValue(rawValue, path, propKey, trackIds);
    serializingChild = false;
    return child;
  };
  const serializeChildValue = (
    rawValue: unknown,
    path: string,
    propKey: string | number | undefined,
    trackIds: boolean,
  ): { value: unknown; valueObjectId?: number } => {
    const hasPropKey = propKey !== undefined;
    const maskedValue = mask !== undefined && hasPropKey ? mask(propKey, rawValue) : rawValue;
    const wasMasked = mask !== undefined && hasPropKey && !Object.is(maskedValue, rawValue);
    if (redact !== undefined) {
      const redacted = redact(maskedValue);
      return {
        value: serializeInspectionValueWithIdsInternal(
          redacted,
          mask !== undefined ? shallowWithMaskOptions : shallowNoMaskOptions,
          undefined,
          path,
          true,
        ),
      };
    }
    if (wasMasked || !trackIds) {
      return {
        value: serializeInspectionValueWithIdsInternal(
          maskedValue,
          shallowWithMaskOptions,
          undefined,
          path,
          hasPropKey,
        ),
      };
    }
    const serialized = serializeInspectionValueWithIdsInternal(
      maskedValue,
      shallowWithMaskOptions,
      objectIds,
      path,
      hasPropKey,
    );
    const childId = objectIds[path];
    return childId !== undefined ? { value: serialized, valueObjectId: childId } : { value: serialized };
  };

  let getterEvaluation: LiveObjectGetterEvaluation | undefined;
  if (typeof options?.evaluateGetterKey === "string" && options.evaluateGetterKey.length > 0) {
    const getterKey = options.evaluateGetterKey;
    const getter = findGetterOnChain(target, getterKey);
    if (getter === undefined) {
      getterEvaluation = Object.freeze({
        key: getterKey,
        ok: false,
        error: `No getter found for property '${getterKey}'`,
      });
    } else {
      try {
        const result = getter.call(target);
        const child = serializeChild(result, joinInspectionPath("getter", getterKey), getterKey);
        getterEvaluation = Object.freeze({
          key: getterKey,
          ok: true,
          value: child.value,
          ...(child.valueObjectId !== undefined ? { valueObjectId: child.valueObjectId } : {}),
        });
      } catch (err: unknown) {
        const errChild = serializeChild(err, joinInspectionPath("getterError", getterKey), getterKey, false);
        getterEvaluation = Object.freeze({
          key: getterKey,
          ok: false,
          error: errChild.value,
        });
      }
    }
  }

  let prototypeInfo: { readonly tag: string; readonly objectId?: number } | undefined;
  if (options?.includePrototype === true) {
    try {
      const proto: unknown = Object.getPrototypeOf(target);
      if (proto !== null && (typeof proto === "object" || typeof proto === "function")) {
        let protoWasMasked = false;
        if (mask !== undefined) {
          try {
            const maskedProto = mask(undefined, proto);
            if (!Object.is(maskedProto, proto)) {
              protoWasMasked = true;
            }
          } catch {
            protoWasMasked = true;
          }
        }
        const protoTag = protoWasMasked ? "[object Masked]" : Object.prototype.toString.call(proto);
        const protoId = redact === undefined && !protoWasMasked ? getObjectIdentityIdInternal(proto) : undefined;
        prototypeInfo = Object.freeze({
          tag: protoTag,
          ...(protoId !== undefined ? { objectId: protoId } : {}),
        });
      }
    } catch {
      // Ignore hostile getPrototypeOf traps.
    }
  }

  const entries: LiveObjectPropertyEntry[] = [];
  let totalCount = 0;
  let kind = typeof target === "function" ? "Function" : "Object";

  try {
    if (tag === "[object Promise]") {
      kind = "Promise";
      totalCount = 0;
    } else if (!isArray && ArrayBuffer.isView(target)) {
      if (target instanceof DataView) {
        let byteLength: number;
        let byteOffset: number;
        try {
          byteLength = target.byteLength;
          byteOffset = target.byteOffset;
        } catch {
          return Object.freeze({ found: false, objectId, reason: "unreadable" });
        }
        kind = "DataView";
        const metaEntries: ReadonlyArray<readonly [string, number]> = [
          ["byteLength", byteLength],
          ["byteOffset", byteOffset],
        ];
        totalCount = metaEntries.length;
        const end = Math.min(totalCount, offset + limit);
        for (let i = offset; i < end; i += 1) {
          const [metaKey, metaVal] = metaEntries[i]!;
          const child = serializeChild(metaVal, joinInspectionPath("entries", metaKey), metaKey);
          entries.push(Object.freeze({
            key: metaKey,
            enumerable: false,
            value: child.value,
          }));
        }
      } else {
        let viewLength: number;
        let viewKind: string;
        try {
          viewKind = Object.prototype.toString.call(target).slice(8, -1);
          viewLength = (target as unknown as { readonly length: number }).length;
        } catch {
          return Object.freeze({ found: false, objectId, reason: "unreadable" });
        }
        kind = viewKind;
        totalCount = viewLength;
        const view = target as unknown as ArrayLike<unknown>;
        const end = Math.min(totalCount, offset + limit);
        // Read only the requested slice of view indices in O(limit); never allocate Object.keys(target) or touch bytes outside the view.
        for (let i = offset; i < end; i += 1) {
          let elem: unknown;
          try {
            elem = view[i];
          } catch {
            entries.push(Object.freeze({
              key: String(i),
              enumerable: true,
              value: UNREADABLE,
            }));
            continue;
          }
          const child = serializeChild(elem, `entries[${i}]`, i);
          entries.push(Object.freeze({
            key: String(i),
            enumerable: true,
            value: child.value,
            ...(child.valueObjectId !== undefined ? { valueObjectId: child.valueObjectId } : {}),
          }));
        }
      }
    } else if (isArray) {
      kind = "Array";
      const arr = target as unknown[];
      totalCount = arr.length;
      const end = Math.min(totalCount, offset + limit);
      for (let i = offset; i < end; i += 1) {
        let desc: PropertyDescriptor | undefined;
        try {
          desc = Object.getOwnPropertyDescriptor(arr, i);
        } catch {
          entries.push(Object.freeze({ key: String(i), enumerable: true, value: UNREADABLE }));
          continue;
        }
        if (desc === undefined) continue;
        if (!("value" in desc)) {
          entries.push(Object.freeze({
            key: String(i),
            enumerable: desc.enumerable ?? true,
            isGetter: typeof desc.get === "function",
            hasSetter: typeof desc.set === "function",
          }));
        } else {
          const child = serializeChild(desc.value, `entries[${i}]`, i);
          entries.push(Object.freeze({
            key: String(i),
            enumerable: desc.enumerable ?? true,
            value: child.value,
            ...(child.valueObjectId !== undefined ? { valueObjectId: child.valueObjectId } : {}),
          }));
        }
      }
    } else if (target instanceof Map) {
      kind = "Map";
      totalCount = mapSizeOf.call(target);
      let index = 0;
      for (const [entryKey, entryVal] of mapEntries.call(target)) {
        if (index >= offset + limit) break;
        if (index >= offset) {
          const child = serializeChild(
            entryVal,
            `entries[${index}]`,
            typeof entryKey === "string" || typeof entryKey === "number" ? entryKey : undefined,
          );
          entries.push(Object.freeze({
            key: typeof entryKey === "string" || typeof entryKey === "number" ? String(entryKey) : `[${index}]`,
            enumerable: true,
            value: child.value,
            ...(child.valueObjectId !== undefined ? { valueObjectId: child.valueObjectId } : {}),
          }));
        }
        index += 1;
      }
    } else if (target instanceof Set) {
      kind = "Set";
      totalCount = setSizeOf.call(target);
      let index = 0;
      for (const item of setValues.call(target)) {
        if (index >= offset + limit) break;
        if (index >= offset) {
          const child = serializeChild(item, `entries[${index}]`, index);
          entries.push(Object.freeze({
            key: String(index),
            enumerable: true,
            value: child.value,
            ...(child.valueObjectId !== undefined ? { valueObjectId: child.valueObjectId } : {}),
          }));
        }
        index += 1;
      }
    } else {
      if (target instanceof Error) kind = "Error";
      else if (target instanceof Date) kind = "Date";
      else if (target instanceof RegExp) kind = "RegExp";

      let rawKeys: Array<{ readonly prop: string | symbol; readonly isSymbol: boolean }> = [];
      try {
        const names = options?.includeNonEnumerable === true
          ? Object.getOwnPropertyNames(target)
          : Object.keys(target);
        rawKeys = names.map((name) => ({ prop: name, isSymbol: false }));
        if (options?.includeSymbols === true) {
          for (const sym of Object.getOwnPropertySymbols(target)) {
            rawKeys.push({ prop: sym, isSymbol: true });
          }
        }
      } catch {
        return Object.freeze({ found: false, objectId, reason: "unreadable" });
      }

      totalCount = rawKeys.length;
      const end = Math.min(totalCount, offset + limit);
      for (let i = offset; i < end; i += 1) {
        const { prop, isSymbol } = rawKeys[i]!;
        const label = isSymbol ? String(prop) : (prop as string);
        let desc: PropertyDescriptor | undefined;
        try {
          desc = Object.getOwnPropertyDescriptor(target, prop);
        } catch {
          entries.push(Object.freeze({
            key: label,
            ...(isSymbol ? { isSymbol: true } : {}),
            enumerable: false,
            value: UNREADABLE,
          }));
          continue;
        }
        if (desc === undefined) continue;
        if (!("value" in desc)) {
          entries.push(Object.freeze({
            key: label,
            ...(isSymbol ? { isSymbol: true } : {}),
            enumerable: desc.enumerable ?? false,
            isGetter: typeof desc.get === "function",
            hasSetter: typeof desc.set === "function",
          }));
        } else {
          const child = serializeChild(desc.value, joinInspectionPath("entries", label), isSymbol ? undefined : label);
          entries.push(Object.freeze({
            key: label,
            ...(isSymbol ? { isSymbol: true } : {}),
            enumerable: desc.enumerable ?? false,
            value: child.value,
            ...(child.valueObjectId !== undefined ? { valueObjectId: child.valueObjectId } : {}),
          }));
        }
      }
    }
  } catch (error) {
    if (serializingChild) throw error;
    return Object.freeze({ found: false, objectId, reason: "unreadable" });
  }

  return Object.freeze({
    found: true,
    objectId,
    evaluatedAt: Date.now(),
    kind,
    tag,
    offset,
    limit,
    totalCount,
    hasMore: offset + limit < totalCount,
    entries: Object.freeze(entries),
    ...(prototypeInfo !== undefined ? { prototype: prototypeInfo } : {}),
    ...(getterEvaluation !== undefined ? { getterEvaluation } : {}),
    ...(Object.keys(objectIds).length > 0 ? { objectIds: Object.freeze(objectIds) } : {}),
  });
}
