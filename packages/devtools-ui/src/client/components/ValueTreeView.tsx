import { createContext, useContext, useEffect, useRef, useState, type ReactElement } from "react";
import type {
  ExecutionCause,
  InspectionDiffKind,
  LiveObjectInspectOptions,
  LiveObjectInspectionResult,
  ModelId,
} from "behavon/inspector";
import { formatHookSlot, lookupHookName, type HookNamesByModel } from "../models/hook-names.js";

export const FieldLocation = createContext<{
  readonly selected: string | null;
  readonly select: (path: string | null) => void;
} | null>(null);

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// The serializer ends an array it cut at the entry limit with one Truncated marker.
// The marker stands for `remaining` elements and is not an element itself.
function arrayLengthLabel(value: readonly unknown[]): string {
  const last = value[value.length - 1];
  if (!isRecord(last) || last.__behavonInspect__ !== "Truncated") return String(value.length);
  return typeof last.remaining === "number" ? String(value.length - 1 + last.remaining) : "?";
}

export function joinTreePath(base: string | undefined, segment: string | number): string | undefined {
  if (base === undefined) return undefined;
  if (typeof segment === "number") return `${base}[${segment}]`;
  if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(segment)) {
    return base === "" ? segment : `${base}.${segment}`;
  }
  const quoted = `[${JSON.stringify(segment)}]`;
  return base === "" ? quoted : `${base}${quoted}`;
}

// The text a sentinel row shows. Rendering and data search share it so a search hits what the row shows.
export function sentinelDisplayText(value: Readonly<Record<string, unknown>>): string | undefined {
  const tag = value.__behavonInspect__;
  switch (tag) {
    case "Undefined": return "undefined";
    case "ModelRef": {
      const status = typeof value.status === "string" && value.status !== "unknown" ? ` (${value.status})` : "";
      return `${typeof value.modelName === "string" ? value.modelName : "Model"} #${String(value.modelId)}${status}`;
    }
    case "Function": return `ƒ ${String(value.name ?? "anonymous")}()`;
    case "Symbol": return `Symbol(${String(value.description ?? "")})`;
    case "BigInt": return `${String(value.value ?? "0")}n`;
    case "Number": return String(value.value ?? "NaN");
    case "Date": return `Date(${String(value.iso ?? "Invalid Date")})`;
    case "RegExp": return String(value.source ?? "/(?:)/");
    case "Truncated": return undefined;
    case "TypedArray": return `${String(value.type ?? "TypedArray")}(${typeof value.length === "number" ? value.length : "?"})`;
    case "Array": return `Array(${String(value.length ?? "?")})`;
    case "Object": return String(value.tag ?? "[object Object]");
    case "Map":
    case "Set": return `${tag}(${String(value.size ?? "?")})`;
    case "Circular":
    case "MaxDepth":
    case "Getter":
    case "Hole":
    case "Unreadable":
    case "Omitted": return `[${tag}]`;
    case "Error": return `${String(value.name ?? "Error")}: ${String(value.message ?? "")}`;
    default: return undefined;
  }
}

export function collectSearchMatchPaths(
  value: unknown,
  basePath: string,
  query: string,
): { readonly matched: Set<string>; readonly ancestors: Set<string> } {
  const matched = new Set<string>();
  const ancestors = new Set<string>();
  const needle = query.trim().toLowerCase();
  if (needle.length === 0) return { matched, ancestors };

  const walk = (node: unknown, path: string, keyLabel: string | undefined, trail: string[]): void => {
    let hit = false;
    if (keyLabel !== undefined && keyLabel.toLowerCase().includes(needle)) {
      hit = true;
    }
    if (
      node === null ||
      node === undefined ||
      typeof node === "string" ||
      typeof node === "number" ||
      typeof node === "boolean"
    ) {
      if (String(node).toLowerCase().includes(needle)) hit = true;
    } else if (isRecord(node) && typeof node.__behavonInspect__ === "string") {
      const shown = sentinelDisplayText(node);
      if (shown !== undefined && shown.toLowerCase().includes(needle)) hit = true;
    }

    if (hit) {
      matched.add(path);
      for (const anc of trail) ancestors.add(anc);
    }

    if (isRecord(node) && node.__behavonInspect__ === "TypedArray" && Array.isArray(node.items)) {
      const nextTrail = [...trail, path];
      const items = node.items as readonly unknown[];
      for (let i = 0; i < items.length; i += 1) {
        walk(items[i], joinTreePath(path, i) ?? `${path}[${i}]`, undefined, nextTrail);
      }
      return;
    }
    const collectionItems = isRecord(node)
      ? node.__behavonInspect__ === "Map" ? node.entries : node.__behavonInspect__ === "Set" ? node.values : undefined
      : undefined;
    if (isRecord(node) && Array.isArray(collectionItems)) {
      const nextTrail = [...trail, path];
      const itemsPath = joinTreePath(path, node.__behavonInspect__ === "Map" ? "entries" : "values") ?? path;
      const items = collectionItems as readonly unknown[];
      for (let i = 0; i < items.length; i += 1) {
        walk(items[i], joinTreePath(itemsPath, i) ?? `${itemsPath}[${i}]`, undefined, nextTrail);
      }
      return;
    }
    if (Array.isArray(node)) {
      const nextTrail = [...trail, path];
      for (let i = 0; i < node.length; i += 1) {
        walk(node[i], joinTreePath(path, i) ?? `${path}[${i}]`, undefined, nextTrail);
      }
      return;
    }
    if (isRecord(node) && typeof node.__behavonInspect__ !== "string") {
      const nextTrail = [...trail, path];
      for (const [k, v] of Object.entries(node)) {
        if (k === "__behavonTruncatedKeys__") continue;
        walk(v, joinTreePath(path, k) ?? `${path}.${k}`, k, nextTrail);
      }
    }
  };

  walk(value, basePath, undefined, []);
  return { matched, ancestors };
}

export interface ValueTreeViewProps {
  readonly value: unknown;
  readonly label?: string;
  readonly depth?: number;
  readonly defaultExpandDepth?: number;
  readonly onSelectModel?: (modelId: ModelId) => void;
  readonly objectIds?: Readonly<Record<string, number>>;
  readonly path?: string;
  readonly liveCache?: Readonly<Record<number, LiveObjectInspectionResult>>;
  readonly onInspectObject?: (
    objectId: number,
    options?: LiveObjectInspectOptions,
  ) => Promise<LiveObjectInspectionResult>;
  readonly diffKindByPath?: ReadonlyMap<string, InspectionDiffKind>;
  readonly searchMatchedPaths?: ReadonlySet<string>;
  readonly searchAncestorPaths?: ReadonlySet<string>;
  readonly watchedPaths?: ReadonlySet<string>;
  readonly onToggleWatch?: (path: string) => void;
}

export function ValueTreeView({
  value,
  label,
  depth = 0,
  defaultExpandDepth = 1,
  onSelectModel,
  objectIds,
  path,
  liveCache,
  onInspectObject,
  diffKindByPath,
  searchMatchedPaths,
  searchAncestorPaths,
  watchedPaths,
  onToggleWatch,
}: ValueTreeViewProps): ReactElement {
  const [expanded, setExpanded] = useState(depth < defaultExpandDepth);
  const [liveOpen, setLiveOpen] = useState(false);
  const [liveLoading, setLiveLoading] = useState(false);
  const [liveError, setLiveError] = useState<string | undefined>(undefined);
  const requestSeqRef = useRef(0);
  const mountedRef = useRef(true);

  const searchForceExpanded =
    path !== undefined && searchAncestorPaths !== undefined && searchAncestorPaths.has(path);
  const location = useContext(FieldLocation);
  const target = location?.selected;
  const selected = !!path && target === path;
  const ancestor = !!path && (target?.startsWith(path + ".") || target?.startsWith(path + "["));
  const marker = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (selected) marker.current?.scrollIntoView?.({ block: "center" });
  }, [selected, path]);
  const isExpanded = ancestor || searchForceExpanded || expanded;
  const isSearchHit =
    path !== undefined && searchMatchedPaths !== undefined && searchMatchedPaths.has(path);
  const diffKind = path !== undefined && diffKindByPath !== undefined ? diffKindByPath.get(path) : undefined;
  const isWatched = path !== undefined && watchedPaths !== undefined && watchedPaths.has(path);

  const rowClasses = [
    diffKind !== undefined ? `vt-diff-${diffKind}` : "",
    selected || isSearchHit ? "vt-search-hit" : "",
  ]
    .filter(Boolean)
    .join(" ");

  const diffBadge =
    diffKind !== undefined ? (
      <span className={`vt-diff-badge vt-diff-badge-${diffKind}`}>{diffKind}</span>
    ) : null;

  const watchBtn =
    path !== undefined && path.length > 0 && onToggleWatch !== undefined ? (
      <>
        {location && (
          <button
            ref={marker}
            type="button"
            className="vt-watch-btn"
            aria-pressed={selected}
            aria-label={`Select field ${path}`}
            title={selected ? "Clear field selection" : "Select field for sharing"}
            onClick={(event) => {
              event.stopPropagation();
              location.select(selected ? null : path);
            }}
          >◎</button>
        )}
        <button
          type="button"
          className={`vt-watch-btn ${isWatched ? "vt-watch-active" : ""}`}
          title={isWatched ? `Unwatch ${path}` : `Watch ${path}`}
          aria-label={isWatched ? `Unwatch ${path}` : `Watch ${path}`}
          onClick={(e) => {
            e.stopPropagation();
            onToggleWatch(path);
          }}
        >
          {isWatched ? "★" : "☆"}
        </button>
      </>
    ) : null;

  const prefix = label !== undefined ? <span className="vt-key">{label}: </span> : null;
  const objectId = path !== undefined && objectIds !== undefined ? objectIds[path] : undefined;
  const liveSnapshot = objectId !== undefined && liveCache !== undefined ? liveCache[objectId] : undefined;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      requestSeqRef.current += 1;
    };
  }, []);

  useEffect(() => {
    requestSeqRef.current += 1;
    setLiveOpen(false);
    setLiveLoading(false);
    setLiveError(undefined);
  }, [objectId]);

  const triggerLiveInspect = async (opts?: LiveObjectInspectOptions) => {
    if (objectId === undefined || onInspectObject === undefined) return;
    const seq = ++requestSeqRef.current;
    setLiveOpen(true);
    setLiveLoading(true);
    setLiveError(undefined);
    try {
      await onInspectObject(objectId, opts);
      if (mountedRef.current && requestSeqRef.current === seq) {
        setLiveError(undefined);
      }
    } catch (error: unknown) {
      if (mountedRef.current && requestSeqRef.current === seq) {
        let message = "Failed to inspect live object";
        if (error instanceof Error && error.message.length > 0) {
          message = error.message;
        } else {
          try {
            const text = String(error);
            if (text.length > 0) message = text;
          } catch {
            // Keep default fallback message.
          }
        }
        setLiveError(message);
      }
    } finally {
      if (mountedRef.current && requestSeqRef.current === seq) {
        setLiveLoading(false);
      }
    }
  };

  const idBadge = objectId !== undefined
    ? onInspectObject !== undefined
      ? (
        <button
          type="button"
          className="vt-id vt-id-live"
          data-testid={`live-handle-${objectId}`}
          title="Click to inspect live object state (evaluated now)"
          onClick={(e) => {
            e.stopPropagation();
            if (liveOpen && (liveSnapshot !== undefined || liveError !== undefined)) {
              requestSeqRef.current += 1;
              setLiveLoading(false);
              setLiveOpen(false);
            } else {
              void triggerLiveInspect();
            }
          }}
        >
          #{objectId}
        </button>
      )
      : <span className="vt-id" title="Object identity in this runtime">#{objectId}</span>
    : null;

  const liveDrawer =
    liveOpen && objectId !== undefined ? (
      <FieldLocation.Provider value={null}>
        <div className="vt-live-drawer" data-testid={`live-drawer-${objectId}`}>
          {liveLoading && <span className="vt-muted">Loading live #{objectId}…</span>}
          {!liveLoading && liveError !== undefined && (
            <div className="vt-live-error">
              <span className="vt-err">{liveError}</span>
              <button type="button" className="vt-mini-btn" onClick={() => void triggerLiveInspect()}>
                Retry
              </button>
            </div>
          )}
          {!liveLoading && liveError === undefined && liveSnapshot !== undefined && !liveSnapshot.found && (
            <span className="vt-badge">[live: {liveSnapshot.reason}]</span>
          )}
          {!liveLoading && liveError === undefined && liveSnapshot !== undefined && liveSnapshot.found && (
            <div className="vt-live-body">
              <div className="vt-live-header">
                <span>Live #{objectId} ({liveSnapshot.kind}, evaluated now)</span>
                <button type="button" className="vt-mini-btn" onClick={() => void triggerLiveInspect()}>
                  Refresh
                </button>
              </div>
              {liveSnapshot.entries.map((entry) => (
                <div key={entry.key} className="vt-leaf">
                  <span className="vt-key">{entry.key}: </span>
                  {entry.isGetter ? (
                    <>
                      <span className="vt-badge">[Getter]</span>
                      <button
                        type="button"
                        className="vt-mini-btn"
                        onClick={() => void triggerLiveInspect({ evaluateGetterKey: entry.key })}
                      >
                        eval
                      </button>
                    </>
                  ) : (
                    <ValueTreeView
                      value={entry.value}
                      depth={depth + 1}
                      defaultExpandDepth={0}
                      onSelectModel={onSelectModel}
                      objectIds={entry.valueObjectId !== undefined ? { "": entry.valueObjectId } : undefined}
                      path={entry.valueObjectId !== undefined ? "" : undefined}
                      liveCache={liveCache}
                      onInspectObject={onInspectObject}
                    />
                  )}
                </div>
              ))}
              {liveSnapshot.getterEvaluation !== undefined && (
                <div className="vt-leaf">
                  <span className="vt-key">getter({liveSnapshot.getterEvaluation.key}): </span>
                  {liveSnapshot.getterEvaluation.ok ? (
                    <ValueTreeView
                      value={liveSnapshot.getterEvaluation.value}
                      depth={depth + 1}
                      defaultExpandDepth={0}
                      onSelectModel={onSelectModel}
                    />
                  ) : (
                    <span className="vt-err">{String(liveSnapshot.getterEvaluation.error ?? "error")}</span>
                  )}
                </div>
              )}
              {(liveSnapshot.offset > 0 || liveSnapshot.hasMore) && (
                <div className="vt-live-pager">
                  {liveSnapshot.offset > 0 && (
                    <button
                      type="button"
                      className="vt-mini-btn"
                      onClick={() =>
                        void triggerLiveInspect({
                          offset: Math.max(0, liveSnapshot.offset - liveSnapshot.limit),
                          limit: liveSnapshot.limit,
                        })
                      }
                    >
                      Previous page
                    </button>
                  )}
                  {liveSnapshot.hasMore && (
                    <button
                      type="button"
                      className="vt-mini-btn"
                      onClick={() =>
                        void triggerLiveInspect({ offset: liveSnapshot.offset + liveSnapshot.limit, limit: liveSnapshot.limit })
                      }
                    >
                      Next page ({liveSnapshot.offset + liveSnapshot.limit}/{liveSnapshot.totalCount})
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </FieldLocation.Provider>
    ) : null;

  if (value === undefined) {
    return (
      <div className={`vt-leaf ${rowClasses}`.trim()}>
        {prefix}
        <span className="vt-muted">undefined</span>
        {diffBadge}
        {watchBtn}
      </div>
    );
  }
  if (value === null) {
    return (
      <div className={`vt-leaf ${rowClasses}`.trim()}>
        {prefix}
        <span className="vt-null">null</span>
        {diffBadge}
        {watchBtn}
      </div>
    );
  }
  if (typeof value === "boolean") {
    return (
      <div className={`vt-leaf ${rowClasses}`.trim()}>
        {prefix}
        <span className="vt-bool">{String(value)}</span>
        {diffBadge}
        {watchBtn}
      </div>
    );
  }
  if (typeof value === "number") {
    return (
      <div className={`vt-leaf ${rowClasses}`.trim()}>
        {prefix}
        <span className="vt-num">{String(value)}</span>
        {diffBadge}
        {watchBtn}
      </div>
    );
  }
  if (typeof value === "string") {
    return (
      <div className={`vt-leaf ${rowClasses}`.trim()}>
        {prefix}
        <span className="vt-str">"{value}"</span>
        {diffBadge}
        {watchBtn}
      </div>
    );
  }

  if (Array.isArray(value)) {
    if (value.length === 0) {
      return (
        <div className="vt-branch">
          <div className={`vt-leaf ${rowClasses}`.trim()}>
            {prefix}
            <span className="vt-muted">[]</span>
            {diffBadge}
            {idBadge}
            {watchBtn}
          </div>
          {liveDrawer}
        </div>
      );
    }
    return (
      <div className="vt-branch">
        <div className={`vt-branch-row ${rowClasses}`.trim()}>
          <button
            type="button"
            className="vt-toggle"
            onClick={() => setExpanded((prev) => !prev)}
          >
            <span className="vt-caret">{isExpanded ? "▾" : "▸"}</span>
            {prefix}
            <span className="vt-meta">Array({arrayLengthLabel(value)})</span>
          </button>
          {diffBadge}
          {idBadge}
          {watchBtn}
        </div>
        {isExpanded && (
          <div className="vt-children">
            {value.map((item, idx) => (
              <ValueTreeView
                key={idx}
                label={String(idx)}
                value={item}
                depth={depth + 1}
                defaultExpandDepth={defaultExpandDepth}
                onSelectModel={onSelectModel}
                objectIds={objectIds}
                path={joinTreePath(path, idx)}
                liveCache={liveCache}
                onInspectObject={onInspectObject}
                diffKindByPath={diffKindByPath}
                searchMatchedPaths={searchMatchedPaths}
                searchAncestorPaths={searchAncestorPaths}
                watchedPaths={watchedPaths}
                onToggleWatch={onToggleWatch}
              />
            ))}
          </div>
        )}
        {liveDrawer}
      </div>
    );
  }

  if (isRecord(value) && typeof value.__behavonInspect__ === "string") {
    const tag = value.__behavonInspect__;
    if (tag === "ModelRef" && typeof value.modelId === "number") {
      const mId = value.modelId;
      return (
        <div className={`vt-leaf ${rowClasses}`.trim()}>
          {prefix}
          <button
            type="button"
            className="chip chip-model"
            onClick={() => onSelectModel?.(mId)}
          >
            {sentinelDisplayText(value)}
          </button>
          {diffBadge}
          {watchBtn}
        </div>
      );
    }
    if (tag === "Function") {
      return (
        <div className="vt-branch">
          <div className={`vt-leaf ${rowClasses}`.trim()}>
            {prefix}
            <span className="vt-fn">{sentinelDisplayText(value)}</span>
            {diffBadge}
            {idBadge}
            {watchBtn}
          </div>
          {liveDrawer}
        </div>
      );
    }
    if (tag === "Symbol") {
      return (
        <div className={`vt-leaf ${rowClasses}`.trim()}>
          {prefix}
          <span className="vt-sym">{sentinelDisplayText(value)}</span>
          {diffBadge}
          {watchBtn}
        </div>
      );
    }
    if (tag === "BigInt") {
      return (
        <div className={`vt-leaf ${rowClasses}`.trim()}>
          {prefix}
          <span className="vt-num">{sentinelDisplayText(value)}</span>
          {diffBadge}
          {watchBtn}
        </div>
      );
    }
    if (tag === "Number") {
      return (
        <div className={`vt-leaf ${rowClasses}`.trim()}>
          {prefix}
          <span className="vt-num">{sentinelDisplayText(value)}</span>
          {diffBadge}
          {watchBtn}
        </div>
      );
    }
    if (tag === "Date") {
      return (
        <div className="vt-branch">
          <div className={`vt-leaf ${rowClasses}`.trim()}>
            {prefix}
            <span className="vt-str">{sentinelDisplayText(value)}</span>
            {diffBadge}
            {idBadge}
            {watchBtn}
          </div>
          {liveDrawer}
        </div>
      );
    }
    if (tag === "RegExp") {
      return (
        <div className="vt-branch">
          <div className={`vt-leaf ${rowClasses}`.trim()}>
            {prefix}
            <span className="vt-str">{sentinelDisplayText(value)}</span>
            {diffBadge}
            {idBadge}
            {watchBtn}
          </div>
          {liveDrawer}
        </div>
      );
    }
    if (tag === "Truncated") {
      return (
        <div className="vt-leaf">
          {prefix}
          <span className="vt-badge">… +{String(value.remaining ?? "?")} more</span>
        </div>
      );
    }
    if (tag === "TypedArray") {
      const typeName = String(value.type ?? "TypedArray");
      const length = typeof value.length === "number" ? value.length : undefined;
      const items = Array.isArray(value.items) ? (value.items as readonly unknown[]) : undefined;
      const header = `${typeName}(${length ?? "?"})`;
      if (items === undefined || items.length === 0) {
        return (
          <div className="vt-branch">
            <div className={`vt-leaf ${rowClasses}`.trim()}>
              {prefix}
              <span className={items === undefined ? "vt-badge" : "vt-meta"}>
                {header} {items === undefined ? "[…]" : "[]"}
              </span>
              {diffBadge}
              {idBadge}
              {watchBtn}
            </div>
            {liveDrawer}
          </div>
        );
      }
      const remaining = length !== undefined ? length - items.length : 0;
      return (
        <div className="vt-branch">
          <div className={`vt-branch-row ${rowClasses}`.trim()}>
            <button
              type="button"
              className="vt-toggle"
              onClick={() => setExpanded((prev) => !prev)}
            >
              <span className="vt-caret">{isExpanded ? "▾" : "▸"}</span>
              {prefix}
              <span className="vt-meta">{header}</span>
            </button>
            {diffBadge}
            {idBadge}
            {watchBtn}
          </div>
          {isExpanded && (
            <div className="vt-children">
              {items.map((item, idx) => (
                <ValueTreeView
                  key={idx}
                  label={String(idx)}
                  value={item}
                  depth={depth + 1}
                  defaultExpandDepth={defaultExpandDepth}
                  onSelectModel={onSelectModel}
                  objectIds={objectIds}
                  path={joinTreePath(path, idx)}
                  liveCache={liveCache}
                  onInspectObject={onInspectObject}
                  diffKindByPath={diffKindByPath}
                  searchMatchedPaths={searchMatchedPaths}
                  searchAncestorPaths={searchAncestorPaths}
                  watchedPaths={watchedPaths}
                  onToggleWatch={onToggleWatch}
                />
              ))}
              {remaining > 0 && (
                <div className="vt-leaf">
                  <span className="vt-badge">… +{remaining} more</span>
                </div>
              )}
            </div>
          )}
          {liveDrawer}
        </div>
      );
    }
    if (tag === "Array" && value.truncated === true) {
      return (
        <div className="vt-branch">
          <div className={`vt-leaf ${rowClasses}`.trim()}>
            {prefix}
            <span className="vt-badge">Array({String(value.length ?? "?")}) […]</span>
            {diffBadge}
            {idBadge}
            {watchBtn}
          </div>
          {liveDrawer}
        </div>
      );
    }
    if (tag === "Object" && value.truncated === true) {
      return (
        <div className="vt-branch">
          <div className={`vt-leaf ${rowClasses}`.trim()}>
            {prefix}
            <span className="vt-badge">{String(value.tag ?? "[object Object]")} {"{…}"}</span>
            {diffBadge}
            {idBadge}
            {watchBtn}
          </div>
          {liveDrawer}
        </div>
      );
    }
    const collectionItems = tag === "Map" ? value.entries : tag === "Set" ? value.values : undefined;
    if ((tag === "Map" || tag === "Set") && Array.isArray(collectionItems)) {
      // The header stands for the collection; items keep the serializer's paths
      // (`<path>.entries[i][0|1]`, `<path>.values[i]`) so object ids, Watch and field links resolve.
      const items = collectionItems as readonly unknown[];
      const size = typeof value.size === "number" ? value.size : items.length;
      const remaining =
        typeof value.remaining === "number" ? value.remaining : Math.max(0, size - items.length);
      const itemsPath = joinTreePath(path, tag === "Map" ? "entries" : "values");
      if (items.length === 0) {
        return (
          <div className="vt-branch">
            <div className={`vt-leaf ${rowClasses}`.trim()}>
              {prefix}
              <span className={remaining > 0 ? "vt-badge" : "vt-meta"}>
                {tag}({size}) {remaining > 0 ? "{…}" : "{}"}
              </span>
              {diffBadge}
              {idBadge}
              {watchBtn}
            </div>
            {liveDrawer}
          </div>
        );
      }
      return (
        <div className="vt-branch">
          <div className={`vt-branch-row ${rowClasses}`.trim()}>
            <button
              type="button"
              className="vt-toggle"
              onClick={() => setExpanded((prev) => !prev)}
            >
              <span className="vt-caret">{isExpanded ? "▾" : "▸"}</span>
              {prefix}
              <span className="vt-meta">{tag}({size})</span>
            </button>
            {diffBadge}
            {idBadge}
            {watchBtn}
          </div>
          {isExpanded && (
            <div className="vt-children">
              {items.map((item, idx) => (
                <ValueTreeView
                  key={idx}
                  label={String(idx)}
                  value={item}
                  depth={depth + 1}
                  defaultExpandDepth={defaultExpandDepth}
                  onSelectModel={onSelectModel}
                  objectIds={objectIds}
                  path={joinTreePath(itemsPath, idx)}
                  liveCache={liveCache}
                  onInspectObject={onInspectObject}
                  diffKindByPath={diffKindByPath}
                  searchMatchedPaths={searchMatchedPaths}
                  searchAncestorPaths={searchAncestorPaths}
                  watchedPaths={watchedPaths}
                  onToggleWatch={onToggleWatch}
                />
              ))}
              {remaining > 0 && (
                <div className="vt-leaf">
                  <span className="vt-badge">… +{remaining} more</span>
                </div>
              )}
            </div>
          )}
          {liveDrawer}
        </div>
      );
    }
    if (tag === "Map" && value.truncated === true && !Array.isArray(value.entries)) {
      return (
        <div className="vt-branch">
          <div className={`vt-leaf ${rowClasses}`.trim()}>
            {prefix}
            <span className="vt-badge">Map({String(value.size ?? "?")}) {"{…}"}</span>
            {diffBadge}
            {idBadge}
            {watchBtn}
          </div>
          {liveDrawer}
        </div>
      );
    }
    if (tag === "Set" && value.truncated === true && !Array.isArray(value.values)) {
      return (
        <div className="vt-branch">
          <div className={`vt-leaf ${rowClasses}`.trim()}>
            {prefix}
            <span className="vt-badge">Set({String(value.size ?? "?")}) {"{…}"}</span>
            {diffBadge}
            {idBadge}
            {watchBtn}
          </div>
          {liveDrawer}
        </div>
      );
    }
    if (tag === "Circular" || tag === "MaxDepth" || tag === "Getter" || tag === "Unreadable" || tag === "Undefined" || tag === "Hole" || tag === "Omitted") {
      return (
        <div className="vt-branch">
          <div className={`vt-leaf ${rowClasses}`.trim()}>
            {prefix}
            <span className="vt-badge">{sentinelDisplayText(value)}</span>
            {diffBadge}
            {idBadge}
            {watchBtn}
          </div>
          {liveDrawer}
        </div>
      );
    }
    if (tag === "Error") {
      return (
        <div className="vt-branch">
          <div className={`vt-leaf ${rowClasses}`.trim()}>
            {prefix}
            <span className="vt-err">{sentinelDisplayText(value)}</span>
            {diffBadge}
            {idBadge}
            {watchBtn}
          </div>
          {liveDrawer}
        </div>
      );
    }
  }

  if (isRecord(value)) {
    // The serializer records keys it left out as a count under this key; it is not a field.
    const truncatedKeys =
      typeof value.__behavonTruncatedKeys__ === "number" ? value.__behavonTruncatedKeys__ : 0;
    const entries =
      truncatedKeys > 0
        ? Object.entries(value).filter(([k]) => k !== "__behavonTruncatedKeys__")
        : Object.entries(value);
    if (entries.length === 0) {
      return (
        <div className="vt-branch">
          <div className={`vt-leaf ${rowClasses}`.trim()}>
            {prefix}
            <span className={truncatedKeys > 0 ? "vt-badge" : "vt-muted"}>
              {truncatedKeys > 0 ? `{… +${truncatedKeys} more}` : "{}"}
            </span>
            {diffBadge}
            {idBadge}
            {watchBtn}
          </div>
          {liveDrawer}
        </div>
      );
    }
    const previewKeys = entries
      .slice(0, 3)
      .map(([k]) => k)
      .join(", ");
    return (
      <div className="vt-branch">
        <div className={`vt-branch-row ${rowClasses}`.trim()}>
          <button
            type="button"
            className="vt-toggle"
            onClick={() => setExpanded((prev) => !prev)}
          >
            <span className="vt-caret">{isExpanded ? "▾" : "▸"}</span>
            {prefix}
            <span className="vt-meta">
              {"{"}
              {previewKeys}
              {entries.length > 3 || truncatedKeys > 0 ? ", …" : ""}
              {"}"}
            </span>
          </button>
          {diffBadge}
          {idBadge}
          {watchBtn}
        </div>
        {isExpanded && (
          <div className="vt-children">
            {entries.map(([k, v]) => (
              <ValueTreeView
                key={k}
                label={k}
                value={v}
                depth={depth + 1}
                defaultExpandDepth={defaultExpandDepth}
                onSelectModel={onSelectModel}
                objectIds={objectIds}
                path={joinTreePath(path, k)}
                liveCache={liveCache}
                onInspectObject={onInspectObject}
                diffKindByPath={diffKindByPath}
                searchMatchedPaths={searchMatchedPaths}
                searchAncestorPaths={searchAncestorPaths}
                watchedPaths={watchedPaths}
                onToggleWatch={onToggleWatch}
              />
            ))}
            {truncatedKeys > 0 && (
              <div className="vt-leaf">
                <span className="vt-badge">… +{truncatedKeys} more</span>
              </div>
            )}
          </div>
        )}
        {liveDrawer}
      </div>
    );
  }

  return (
    <div className="vt-leaf">
      {prefix}
      <span>{String(value)}</span>
    </div>
  );
}

export function describeExecutionCause(cause: ExecutionCause, hookNamesByModel?: HookNamesByModel): string {
  const reasonSuffix = cause.reason !== undefined ? ` [${cause.reason}]` : "";
  switch (cause.kind) {
    case "initial":
      return `initial${reasonSuffix}`;
    case "state-update": {
      const hookName = lookupHookName(hookNamesByModel, cause.modelId, cause.hookIndex);
      return `${formatHookSlot(cause.hookKind, cause.hookIndex, hookName)}${cause.stateIdPath !== undefined ? ` (${cause.stateIdPath})` : ""}${cause.arrayPath !== undefined ? ` [${cause.arrayPath.join(",")}]` : ""}${cause.renderPhase ? " (render-phase)" : ""}${reasonSuffix}`;
    }
    case "reducer-dispatch": {
      const hookName = lookupHookName(hookNamesByModel, cause.modelId, cause.hookIndex);
      return `${formatHookSlot("useReducer", cause.hookIndex, hookName)} dispatch${reasonSuffix}`;
    }
    case "input-change":
      return `input-change${cause.sourceModelId !== undefined ? ` from Model#${cause.sourceModelId}` : ""}${reasonSuffix}`;
    case "model-output":
      return `model-output from Model#${cause.sourceModelId}${reasonSuffix}`;
    case "model-disposed":
      return `observed Model#${cause.sourceModelId} disposed${reasonSuffix}`;
    case "external-store": {
      if (cause.externalSource !== undefined) {
        return `external-store (${cause.externalSource.source}: ${cause.externalSource.label ?? cause.externalSource.externalId})${reasonSuffix}`;
      }
      const hookName = lookupHookName(hookNamesByModel, cause.modelId, cause.hookIndex);
      return `${formatHookSlot("external-store", cause.hookIndex, hookName)}${cause.snapshotPath !== undefined ? ` (${cause.snapshotPath})` : ""}${reasonSuffix}`;
    }
    case "future": {
      const hookName = lookupHookName(hookNamesByModel, cause.modelId, cause.hookIndex);
      return `${formatHookSlot("useFuture", cause.hookIndex, hookName)} run#${cause.runKey} → ${cause.transition}${reasonSuffix}`;
    }
    case "resource": {
      const hookName = lookupHookName(hookNamesByModel, cause.modelId, cause.hookIndex);
      return `${formatHookSlot("useResource", cause.hookIndex, hookName)} → ${cause.phase}${cause.closedBy !== undefined ? ` (${cause.closedBy})` : ""}${reasonSuffix}`;
    }
    case "machine": {
      const hookName = lookupHookName(hookNamesByModel, cause.modelId, cause.hookIndex);
      return `${formatHookSlot("useMachine", cause.hookIndex, hookName)}${cause.machineName !== undefined ? ` (${cause.machineName})` : ""} published${reasonSuffix}`;
    }
    case "transaction":
      return `transaction#${cause.transactionKey} (${cause.role})${reasonSuffix}`;
    case "signal-delivery":
      return `signal-delivery Model#${cause.sourceModelId}.${cause.signal} (conn#${cause.connectionId})${reasonSuffix}`;
    case "evaluation":
      return `evaluation Model#${cause.modelId} (attempt ${cause.attempt})${reasonSuffix}`;
    case "external":
      return `external (${cause.descriptor.source}: ${cause.descriptor.label ?? cause.descriptor.externalId})${reasonSuffix}`;
  }
}
