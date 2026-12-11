import type {
  InspectionDiffEntry,
  InspectionDiffOptions,
  InspectionDiffResult,
  InspectionPathLookupResult,
} from "../inspector.js";

const DEFAULT_MAX_DIFF_ENTRIES = 200;
const DEFAULT_MAX_DIFF_DEPTH = 12;
// Separate from the diff depth: one Map level is three levels of its sentinel (entries, pair, value).
const MAX_SENTINEL_CONTENT_DEPTH = 256;

export const BLOCKED_PATH_SEGMENTS = new Set(["__proto__", "constructor", "prototype"]);

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export function isInspectionSentinel(value: unknown): value is { readonly __behavonInspect__: string } {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    typeof (value as { __behavonInspect__?: unknown }).__behavonInspect__ === "string"
  );
}

function isOmittedSentinel(value: unknown): boolean {
  return isInspectionSentinel(value) && value.__behavonInspect__ === "Omitted";
}

interface TypedArraySentinel {
  readonly __behavonInspect__: "TypedArray";
  readonly type: unknown;
  readonly length: unknown;
  readonly items?: unknown;
  readonly truncated?: unknown;
}

function isTypedArraySentinel(value: unknown): value is TypedArraySentinel {
  return isInspectionSentinel(value) && value.__behavonInspect__ === "TypedArray";
}

function isTruncatedSentinel(value: unknown): boolean {
  return isInspectionSentinel(value) && value.__behavonInspect__ === "Truncated";
}

function formatChildPath(basePath: string, key: string): string {
  if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(key)) {
    return basePath.length === 0 ? key : `${basePath}.${key}`;
  }
  const escaped = JSON.stringify(key);
  return basePath.length === 0 ? `[${escaped}]` : `${basePath}[${escaped}]`;
}

function formatIndexPath(basePath: string, index: number): string {
  return `${basePath}[${index}]`;
}

function shallowSentinelEqual(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (!Object.prototype.hasOwnProperty.call(b, key)) return false;
    if (!Object.is(a[key], b[key])) return false;
  }
  return true;
}

/** A numeric option that is not a number or is NaN falls back to its default; Infinity is kept. */
export function numericOption(value: unknown, fallback: number): number {
  return typeof value === "number" && !Number.isNaN(value) ? value : fallback;
}

export function diffInspectionValuesInternal(
  before: unknown,
  after: unknown,
  options?: InspectionDiffOptions,
): InspectionDiffResult {
  const maxEntries = Math.max(1, Math.trunc(numericOption(options?.maxEntries, DEFAULT_MAX_DIFF_ENTRIES)));
  const maxDepth = Math.max(1, Math.trunc(numericOption(options?.maxDepth, DEFAULT_MAX_DIFF_DEPTH)));
  const rootPath = options?.basePath ?? "";

  const entries: InspectionDiffEntry[] = [];
  let truncated = false;
  let partial = false;
  let omitted = false;

  const pushEntry = (entry: InspectionDiffEntry): void => {
    if (entries.length >= maxEntries) {
      truncated = true;
      return;
    }
    entries.push(Object.freeze(entry));
  };

  const noteCut = (record: Record<string, unknown>): void => {
    const kind = record.__behavonInspect__;
    if (kind === "Omitted") {
      omitted = true;
      partial = true;
    } else if (
      kind === "Truncated" ||
      (typeof kind === "string" && record.truncated === true) ||
      Object.prototype.hasOwnProperty.call(record, "__behavonTruncatedKeys__")
    ) {
      partial = true;
    }
  };

  // The serializer builds new arrays for the entries of a Map and the values of a Set on every call,
  // so two sentinels are compared by what they hold. Equal with a cut part on either side is reported as partial.
  const recordContentEqual = (a: Record<string, unknown>, b: Record<string, unknown>, depth: number): boolean => {
    noteCut(a);
    noteCut(b);
    const keysA = Object.keys(a);
    if (keysA.length !== Object.keys(b).length) return false;
    for (const key of keysA) {
      if (!Object.prototype.hasOwnProperty.call(b, key)) return false;
      if (!contentEqual(a[key], b[key], depth + 1)) return false;
    }
    return true;
  };

  const contentEqual = (a: unknown, b: unknown, depth: number): boolean => {
    if (Object.is(a, b)) return true;
    if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
    if (depth >= MAX_SENTINEL_CONTENT_DEPTH) {
      partial = true;
      return false;
    }
    const aIsArray = Array.isArray(a);
    if (aIsArray !== Array.isArray(b)) return false;
    if (aIsArray) {
      const itemsA = a as readonly unknown[];
      const itemsB = b as readonly unknown[];
      if (itemsA.length !== itemsB.length) return false;
      for (let index = 0; index < itemsA.length; index += 1) {
        if (!contentEqual(itemsA[index], itemsB[index], depth + 1)) return false;
      }
      return true;
    }
    return recordContentEqual(a as Record<string, unknown>, b as Record<string, unknown>, depth);
  };

  const walk = (prev: unknown, next: unknown, path: string, depth: number): void => {
    if (truncated) return;
    // Live collectors reuse the omitted marker. JSON replay creates distinct markers.
    if (isOmittedSentinel(prev) || isOmittedSentinel(next)) {
      omitted = true;
      partial = true;
      if (isOmittedSentinel(prev) && isOmittedSentinel(next)) return;
      pushEntry({ path, kind: "changed", before: prev, after: next });
      return;
    }

    if (isTruncatedSentinel(prev) || isTruncatedSentinel(next)) {
      partial = true;
      if (
        isTruncatedSentinel(prev) &&
        isTruncatedSentinel(next) &&
        shallowSentinelEqual(prev as Record<string, unknown>, next as Record<string, unknown>)
      ) {
        return;
      }
      pushEntry({ path, kind: "changed", before: prev, after: next });
      return;
    }

    if (Object.is(prev, next)) return;

    if (isTypedArraySentinel(prev) && isTypedArraySentinel(next) && prev.type === next.type) {
      const prevItems = prev.items;
      const nextItems = next.items;
      if (!Array.isArray(prevItems) || !Array.isArray(nextItems)) {
        partial = true;
        if (prev.length !== next.length || Array.isArray(prevItems) !== Array.isArray(nextItems)) {
          pushEntry({ path, kind: "changed", before: prev, after: next });
        }
        return;
      }
      if (prev.truncated === true || next.truncated === true) partial = true;
      const before = entries.length;
      walk(prevItems, nextItems, path, depth);
      if (entries.length === before && prev.length !== next.length) {
        pushEntry({ path, kind: "changed", before: prev, after: next });
      }
      return;
    }

    if (isInspectionSentinel(prev) || isInspectionSentinel(next)) {
      if (
        isInspectionSentinel(prev) &&
        isInspectionSentinel(next) &&
        recordContentEqual(prev as Record<string, unknown>, next as Record<string, unknown>, 0)
      ) {
        return;
      }
      pushEntry({ path, kind: "changed", before: prev, after: next });
      return;
    }

    if (depth >= maxDepth) {
      partial = true;
      pushEntry({ path, kind: "changed", before: prev, after: next });
      return;
    }

    if (Array.isArray(prev) && Array.isArray(next)) {
      const prevHasTrunc = prev.some((item) => isTruncatedSentinel(item));
      const nextHasTrunc = next.some((item) => isTruncatedSentinel(item));
      if (prevHasTrunc || nextHasTrunc) partial = true;
      const len = Math.max(prev.length, next.length);
      for (let i = 0; i < len; i += 1) {
        if (truncated) return;
        const itemPath = formatIndexPath(path, i);
        if (i >= prev.length) {
          pushEntry({ path: itemPath, kind: "added", after: next[i] });
        } else if (i >= next.length) {
          pushEntry({ path: itemPath, kind: "removed", before: prev[i] });
        } else {
          walk(prev[i], next[i], itemPath, depth + 1);
        }
      }
      return;
    }

    if (isPlainRecord(prev) && isPlainRecord(next)) {
      if (
        Object.prototype.hasOwnProperty.call(prev, "__behavonTruncatedKeys__") ||
        Object.prototype.hasOwnProperty.call(next, "__behavonTruncatedKeys__")
      ) {
        partial = true;
      }
      const keySet = new Set<string>([...Object.keys(prev), ...Object.keys(next)]);
      for (const key of keySet) {
        if (truncated) return;
        if (key === "__behavonTruncatedKeys__") continue;
        const hasPrev = Object.prototype.hasOwnProperty.call(prev, key);
        const hasNext = Object.prototype.hasOwnProperty.call(next, key);
        const childPath = formatChildPath(path, key);
        if (!hasPrev && hasNext) {
          pushEntry({ path: childPath, kind: "added", after: next[key] });
        } else if (hasPrev && !hasNext) {
          pushEntry({ path: childPath, kind: "removed", before: prev[key] });
        } else {
          walk(prev[key], next[key], childPath, depth + 1);
        }
      }
      return;
    }

    pushEntry({ path, kind: "changed", before: prev, after: next });
  };

  walk(before, after, rootPath, 0);

  return Object.freeze({
    changed: entries.length > 0,
    entries: Object.freeze(entries),
    truncated,
    partial,
    omitted,
  });
}

type PathToken = { readonly key: string | number; readonly raw: string };

export function parseInspectionPath(path: string): readonly PathToken[] | { readonly error: string } {
  const trimmed = path.trim();
  if (trimmed.length === 0) return [];
  const tokens: PathToken[] = [];
  let i = 0;

  while (i < trimmed.length) {
    const ch = trimmed[i];
    if (ch === ".") {
      if (tokens.length === 0) return { error: "Path cannot start with '.'" };
      i += 1;
      if (i >= trimmed.length) return { error: "Path cannot end with '.'" };
      continue;
    }
    if (ch === "[") {
      i += 1;
      while (i < trimmed.length && trimmed[i] === " ") i += 1;
      if (i >= trimmed.length) return { error: "Unterminated '[' in path" };
      const quote = trimmed[i];
      if (quote === '"' || quote === "'") {
        i += 1;
        let value = "";
        let closed = false;
        while (i < trimmed.length) {
          const c = trimmed[i];
          if (c === "\\" && i + 1 < trimmed.length) {
            const next = trimmed[i + 1];
            if (next === "n") {
              value += "\n";
              i += 2;
            } else if (next === "r") {
              value += "\r";
              i += 2;
            } else if (next === "t") {
              value += "\t";
              i += 2;
            } else if (next === "b") {
              value += "\b";
              i += 2;
            } else if (next === "f") {
              value += "\f";
              i += 2;
            } else if (next === "\\" || next === '"' || next === "'" || next === "/") {
              value += next;
              i += 2;
            } else if (next === "u") {
              const hex = trimmed.slice(i + 2, i + 6);
              if (/^[0-9a-fA-F]{4}$/.test(hex)) {
                value += String.fromCharCode(parseInt(hex, 16));
                i += 6;
              } else {
                return { error: `Invalid unicode escape '\\u${hex}' in path` };
              }
            } else {
              value += next;
              i += 2;
            }
            continue;
          }
          if (c === quote) {
            closed = true;
            i += 1;
            break;
          }
          value += c;
          i += 1;
        }
        if (!closed) return { error: "Unterminated quoted key in path" };
        while (i < trimmed.length && trimmed[i] === " ") i += 1;
        if (trimmed[i] !== "]") return { error: "Expected ']' after quoted key" };
        i += 1;
        tokens.push({ key: value, raw: `[${JSON.stringify(value)}]` });
      } else {
        const end = trimmed.indexOf("]", i);
        if (end < 0) return { error: "Unterminated '[' in path" };
        const inside = trimmed.slice(i, end).trim();
        if (!/^\d+$/.test(inside)) {
          return { error: `Invalid bracket index '${inside}'; use integer index or quoted key` };
        }
        const index = Number(inside);
        i = end + 1;
        tokens.push({ key: index, raw: `[${index}]` });
      }
      continue;
    }
    const start = i;
    while (i < trimmed.length && trimmed[i] !== "." && trimmed[i] !== "[") {
      i += 1;
    }
    const ident = trimmed.slice(start, i);
    if (ident.length === 0) return { error: "Empty path segment" };
    tokens.push({ key: ident, raw: ident });
  }

  return tokens;
}

export function lookupInspectionPathInternal(
  root: unknown,
  path: string,
  scalarObservation = false,
): InspectionPathLookupResult {
  const parsed = parseInspectionPath(path);
  if (!Array.isArray(parsed)) {
    return Object.freeze({
      path,
      pathFound: false,
      omitted: false,
      error: (parsed as { readonly error: string }).error,
    });
  }

  let current: unknown = root;
  for (const token of parsed) {
    if (typeof token.key === "string" && BLOCKED_PATH_SEGMENTS.has(token.key)) {
      return Object.freeze({
        path,
        pathFound: false,
        omitted: false,
        failedAtSegment: token.raw,
        error: `Access to '${token.key}' is not allowed`,
      });
    }
    if (isOmittedSentinel(current)) {
      return Object.freeze({
        path,
        pathFound: false,
        omitted: true,
        failedAtSegment: token.raw,
        value: current,
      });
    }
    if (scalarObservation && (isInspectionSentinel(current) || token.key === "__behavonTruncatedKeys__")) {
      return Object.freeze({ path, pathFound: false, omitted: false, error: "Serialized representation" });
    }
    if (typeof token.key === "number") {
      if (isTypedArraySentinel(current) && Array.isArray(current.items)) {
        current = current.items;
      }
      if (!Array.isArray(current) || token.key < 0 || token.key >= current.length) {
        return Object.freeze({
          path,
          pathFound: false,
          omitted: false,
          failedAtSegment: token.raw,
        });
      }
      current = current[token.key];
      continue;
    }
    if (typeof current !== "object" || current === null || Array.isArray(current)) {
      return Object.freeze({
        path,
        pathFound: false,
        omitted: false,
        failedAtSegment: token.raw,
      });
    }
    if (!Object.prototype.hasOwnProperty.call(current, token.key)) {
      return Object.freeze({
        path,
        pathFound: false,
        omitted: false,
        failedAtSegment: token.raw,
      });
    }
    current = (current as Record<string, unknown>)[token.key];
  }

  const canonicalPath = formatCanonicalPath(parsed);
  if (isOmittedSentinel(current)) {
    return Object.freeze({
      path,
      ...(canonicalPath === path ? {} : { canonicalPath }),
      pathFound: true,
      omitted: true,
      value: current,
    });
  }

  return Object.freeze({
    path,
    ...(canonicalPath === path ? {} : { canonicalPath }),
    pathFound: true,
    omitted: false,
    value: current,
  });
}

export function formatCanonicalPath(tokens: readonly PathToken[]): string {
  let path = "";
  for (const token of tokens) {
    path = typeof token.key === "number"
      ? formatIndexPath(path, token.key)
      : formatChildPath(path, token.key);
  }
  return path;
}

export function filterObjectIdsByPath(
  objectIds: Readonly<Record<string, number>> | undefined,
  path: string,
): Readonly<Record<string, number>> | undefined {
  if (objectIds === undefined) return undefined;
  const trimmed = path.trim();
  if (trimmed.length === 0) return objectIds;
  const parsed = parseInspectionPath(trimmed);
  const canonical = Array.isArray(parsed) ? formatCanonicalPath(parsed) : trimmed;
  const filtered: Record<string, number> = {};
  let count = 0;
  for (const [key, id] of Object.entries(objectIds)) {
    if (key === canonical || key.startsWith(`${canonical}.`) || key.startsWith(`${canonical}[`)) {
      filtered[key] = id;
      count += 1;
    }
  }
  return count > 0 ? Object.freeze(filtered) : undefined;
}
