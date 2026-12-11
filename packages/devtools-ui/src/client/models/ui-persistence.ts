import type { ModelId, ModelRelation, OperationId } from "behavon/inspector";
import type {
  CausalityDiagramMode,
  InspectorViewState,
  InspectorWorkspaceTab,
  ModelStatusFilter,
  TimelineCategoryFilter,
} from "./inspector-model.js";

const STORAGE_KEY = "behavon.devtools.ui.context.v1";

const VALID_TABS = new Set<InspectorWorkspaceTab>([
  "inspector",
  "timeline",
  "causality",
  "relationships",
  "signal-structure",
  "signals-transactions",
  "diagnostics",
]);

const VALID_MODEL_STATUS = new Set<ModelStatusFilter>(["all", "active", "disposed", "error"]);

const VALID_TIMELINE_CATEGORIES = new Set<TimelineCategoryFilter>([
  "all",
  "lifecycle",
  "signal-slot",
  "rules",
  "state",
  "evaluation",
  "effect-snapshot",
  "transaction",
  "async-machine",
  "external",
]);

const VALID_CAUSALITY_MODES = new Set<CausalityDiagramMode>(["dag", "sequence", "timing"]);

/** Relation kinds of contexts saved without `knownRelationKinds`. Do not extend. */
const FIRST_RELATION_KINDS: readonly ModelRelation["kind"][] = [
  "observation",
  "port-reference",
  "connection",
  "snapshot-channel",
  "external-store",
];

const VALID_RELATION_KINDS = new Set<ModelRelation["kind"]>([
  ...FIRST_RELATION_KINDS,
  "listener",
  "rule-input",
]);

export interface PersistedInspectorContext {
  readonly activeTab?: InspectorWorkspaceTab;
  readonly modelStatusFilter?: ModelStatusFilter;
  readonly includeDisposed?: boolean;
  readonly timelineCategory?: TimelineCategoryFilter;
  readonly timelineOnlySelectedModel?: boolean;
  readonly causalityViewMode?: CausalityDiagramMode;
  readonly timingCompressGaps?: boolean;
  readonly relationshipNeighborhoodOnly?: boolean;
  readonly enabledRelationKinds?: readonly ModelRelation["kind"][];
  readonly showActivityOverlay?: boolean;
  readonly signalsSubTab?: "signals" | "transactions";
}

export interface DeepLinkContext {
  readonly bridgeId?: string;
  readonly field?: string;
  readonly eventSequence?: number;
  readonly tab?: InspectorWorkspaceTab;
  readonly modelId?: ModelId;
  readonly operationId?: OperationId;
  readonly direction?: "backward" | "forward";
  readonly fromSequence?: number;
  readonly toSequence?: number;
}

function parsePositiveInt(raw: string | null): number | undefined {
  if (raw === null || raw.trim().length === 0) return undefined;
  if (!/^\d+$/.test(raw.trim())) return undefined;
  const n = Number(raw.trim());
  return Number.isSafeInteger(n) && n >= 1 ? n : undefined;
}

export function loadPersistedInspectorContext(): PersistedInspectorContext {
  try {
    if (typeof window === "undefined" || !window.localStorage) return {};
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};
    const rec = parsed as Record<string, unknown>;
    const out: {
      activeTab?: InspectorWorkspaceTab;
      modelStatusFilter?: ModelStatusFilter;
      includeDisposed?: boolean;
      timelineCategory?: TimelineCategoryFilter;
      timelineOnlySelectedModel?: boolean;
      causalityViewMode?: CausalityDiagramMode;
      timingCompressGaps?: boolean;
      relationshipNeighborhoodOnly?: boolean;
      enabledRelationKinds?: readonly ModelRelation["kind"][];
      showActivityOverlay?: boolean;
      signalsSubTab?: "signals" | "transactions";
    } = {};

    if (typeof rec.activeTab === "string" && VALID_TABS.has(rec.activeTab as InspectorWorkspaceTab)) {
      out.activeTab = rec.activeTab as InspectorWorkspaceTab;
    }
    if (
      typeof rec.modelStatusFilter === "string" &&
      VALID_MODEL_STATUS.has(rec.modelStatusFilter as ModelStatusFilter)
    ) {
      out.modelStatusFilter = rec.modelStatusFilter as ModelStatusFilter;
    }
    if (typeof rec.includeDisposed === "boolean") out.includeDisposed = rec.includeDisposed;
    if (
      typeof rec.timelineCategory === "string" &&
      VALID_TIMELINE_CATEGORIES.has(rec.timelineCategory as TimelineCategoryFilter)
    ) {
      out.timelineCategory = rec.timelineCategory as TimelineCategoryFilter;
    }
    if (typeof rec.timelineOnlySelectedModel === "boolean") {
      out.timelineOnlySelectedModel = rec.timelineOnlySelectedModel;
    }
    if (
      typeof rec.causalityViewMode === "string" &&
      VALID_CAUSALITY_MODES.has(rec.causalityViewMode as CausalityDiagramMode)
    ) {
      out.causalityViewMode = rec.causalityViewMode as CausalityDiagramMode;
    }
    if (typeof rec.timingCompressGaps === "boolean") out.timingCompressGaps = rec.timingCompressGaps;
    if (typeof rec.relationshipNeighborhoodOnly === "boolean") {
      out.relationshipNeighborhoodOnly = rec.relationshipNeighborhoodOnly;
    }
    if (Array.isArray(rec.enabledRelationKinds)) {
      const validKinds = rec.enabledRelationKinds.filter(
        (k): k is ModelRelation["kind"] =>
          typeof k === "string" && VALID_RELATION_KINDS.has(k as ModelRelation["kind"]),
      );
      // A kind the saving version did not know was never turned off by the user, so it starts enabled.
      const known: readonly unknown[] = Array.isArray(rec.knownRelationKinds)
        ? rec.knownRelationKinds
        : FIRST_RELATION_KINDS;
      const added = [...VALID_RELATION_KINDS].filter((k) => !known.includes(k) && !validKinds.includes(k));
      out.enabledRelationKinds = Object.freeze([...validKinds, ...added]);
    }
    if (typeof rec.showActivityOverlay === "boolean") out.showActivityOverlay = rec.showActivityOverlay;
    if (rec.signalsSubTab === "signals" || rec.signalsSubTab === "transactions") {
      out.signalsSubTab = rec.signalsSubTab;
    }
    return out;
  } catch {
    return {};
  }
}

export function savePersistedInspectorContext(ctx: PersistedInspectorContext): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({
      ...ctx,
      ...(ctx.enabledRelationKinds !== undefined ? { knownRelationKinds: [...VALID_RELATION_KINDS] } : {}),
    }));
  } catch {
    // Ignore SecurityError / QuotaExceededError in private or restricted storage contexts.
  }
}

export function parseDeepLinkParams(search: string): DeepLinkContext {
  const sp = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const rawTab = sp.get("tab");
  const tab = rawTab !== null && VALID_TABS.has(rawTab as InspectorWorkspaceTab)
    ? (rawTab as InspectorWorkspaceTab)
    : undefined;
  const eventSequence = parsePositiveInt(sp.get("event"));
  const modelId = parsePositiveInt(sp.get("model"));
  const operationId = parsePositiveInt(sp.get("op"));
  const rawDir = sp.get("dir");
  const direction = rawDir === "backward" || rawDir === "forward" ? rawDir : undefined;
  const fromSequence = parsePositiveInt(sp.get("from"));
  const toSequence = parsePositiveInt(sp.get("to"));

  return {
    ...(modelId !== undefined && sp.get("field") ? { field: sp.get("field")! } : {}),
    ...(eventSequence !== undefined ? { eventSequence } : {}),
    ...(sp.has("bridge") ? { bridgeId: sp.get("bridge")! } : {}),
    ...(tab !== undefined ? { tab } : {}),
    ...(modelId !== undefined ? { modelId } : {}),
    ...(operationId !== undefined ? { operationId } : {}),
    ...(direction !== undefined ? { direction } : {}),
    ...(fromSequence !== undefined ? { fromSequence } : {}),
    ...(toSequence !== undefined ? { toSequence } : {}),
  };
}

function isShareableHttpOrigin(origin: string): boolean {
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    if (parsed.hostname === "tauri.localhost") return false;
    return true;
  } catch {
    return false;
  }
}

export function buildDeepLinkUrl(
  ctx: DeepLinkContext,
  baseUrl?: string,
): string {
  const sp = new URLSearchParams();
  if (ctx.field && ctx.modelId !== undefined) sp.set("field", ctx.field);
  if (ctx.eventSequence !== undefined) sp.set("event", String(ctx.eventSequence));
  if (ctx.bridgeId) sp.set("bridge", ctx.bridgeId);
  if (ctx.tab !== undefined) sp.set("tab", ctx.tab);
  if (ctx.modelId !== undefined) sp.set("model", String(ctx.modelId));
  if (ctx.operationId !== undefined) sp.set("op", String(ctx.operationId));
  if (ctx.direction !== undefined) sp.set("dir", ctx.direction);
  if (ctx.fromSequence !== undefined) sp.set("from", String(ctx.fromSequence));
  if (ctx.toSequence !== undefined) sp.set("to", String(ctx.toSequence));
  const query = sp.toString();
  const rel = query.length > 0 ? `?${query}` : "";

  if (baseUrl === "") {
    return rel;
  }
  if (baseUrl !== undefined && isShareableHttpOrigin(baseUrl)) {
    const clean = new URL(baseUrl);
    clean.hash = "";
    clean.search = query;
    return clean.toString();
  }
  if (typeof window !== "undefined" && isShareableHttpOrigin(window.location.origin)) {
    const clean = new URL(window.location.pathname || "/", window.location.origin);
    clean.hash = "";
    clean.search = query;
    return clean.toString();
  }
  return rel;
}

export function buildAgentContextMarkdown(
  view: InspectorViewState,
  deepLinkUrl: string,
): string {
  const activeSession = view.sessions.find((s) => s.sessionId === view.activeSessionId);
  const selectedModel = view.selectedModelId !== null
    ? view.models.find((m) => m.id === view.selectedModelId)
    : undefined;
  const lines: string[] = [
    "### Behavon DevTools Context",
    `- Session: \`${view.activeSessionId ?? "none"}\`${activeSession?.label ? ` (${activeSession.label})` : ""}`,
    `- Tab: \`${view.activeTab}\``,
  ];
  if (activeSession?.kind === "offline") {
    lines.push("- Offline snapshot. The link does not identify the file. Open the same export and select its session before querying.");
  }
  const build = activeSession?.status?.build;
  if (build) lines.push("- Build: " + [build.mode, build.version, build.appVersion, build.appCommit].filter(Boolean).join(" · "));
  if (activeSession?.status?.bridgeId) {
    lines.push(`- MCP sessionId: \`bridge:${activeSession.status.bridgeId}\``);
    const recording = activeSession.status.recording;
    if (recording) lines.push(`- Recording: ${recording.state}, interval ${recording.interval}, revision ${recording.revision}`);
  }
  if (view.selectedModelId !== null) {
    lines.push(
      `- Model: \`#${view.selectedModelId}\`${selectedModel ? ` (${selectedModel.name}, ${selectedModel.status})` : ""}`,
    );
  }
  if (view.causalityRootOperationId !== null) {
    lines.push(
      `- Operation: \`op #${view.causalityRootOperationId}\` (${view.causalityDirection})`,
    );
  }
  if (view.focusFromSequence !== null || view.focusToSequence !== null) {
    lines.push(`- Focus Window: seq \`${view.focusFromSequence ?? "*"}\`..\`${view.focusToSequence ?? "*"}\``);
  }
  if (deepLinkUrl.length > 0) {
    lines.push(`- UI Deep Link: ${deepLinkUrl}`);
  }
  const hints: string[] = [];
  if (view.activeTab === "timeline" && view.selectedEventSequence !== null) {
    const seq = view.selectedEventSequence;
    lines.push(`- Selected event: #${seq}`);
    hints.push(`get_timeline_events(fromSequence=${seq}, toSequence=${seq})`);
  }
  if (view.selectedModelId !== null) {
    const path = view.activeTab === "inspector" && view.selectedField ? `, path=${JSON.stringify(view.selectedField).replaceAll("`", "\\u0060")}` : "";
    hints.push(`inspect_model(modelId=${view.selectedModelId}${path})`);
  }
  if (view.causalityRootOperationId !== null) {
    hints.push(`trace_causality(operationId=${view.causalityRootOperationId}, direction="${view.causalityDirection}")`);
  }
  if (hints.length > 0) {
    lines.push(`- Suggested MCP calls: ${hints.map((h) => `\`${h}\``).join(", ")}`);
  }
  return lines.join("\n");
}
