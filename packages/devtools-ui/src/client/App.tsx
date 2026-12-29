import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ChangeEvent, type ReactElement } from "react";
import Behavon, { type ModelInstance } from "behavon";
import type {
  DispatchSignalResult,
  ExportedInspectionSession,
  HookSourceLocation,
  LiveObjectInspectOptions,
  LiveObjectInspectionResult,
  ModelId,
} from "behavon/inspector";
import { fetchValueHistory, sessionSupports, type DevToolsClientAdapter } from "./api/devtools-client.js";
import { EditorContext } from "./components/EditorButton.js";
import { CausalityGraphPanel } from "./components/CausalityGraphPanel.js";
import { CommandPalette, type CommandPaletteItem } from "./components/CommandPalette.js";
import { DiagnosticsPanel, countActiveAnomalies } from "./components/DiagnosticsPanel.js";
import { ModelExplorerSidebar } from "./components/ModelExplorerSidebar.js";
import { createIssueReport, readIssueReport, type IssueReport } from "./models/qa-report.js";
import { FieldLocation } from "./components/ValueTreeView.js";
import { ModelInspectorPanel } from "./components/ModelInspectorPanel.js";
import { RelationshipGraphPanel } from "./components/RelationshipGraphPanel.js";
import { SignalStructurePanel } from "./components/SignalStructurePanel.js";
import { SignalsTransactionsPanel } from "./components/SignalsTransactionsPanel.js";
import { TimelinePanel } from "./components/TimelinePanel.js";
import { copyTextToClipboard } from "./models/clipboard.js";
import type {
  InspectorModelInput,
  InspectorPort,
  InspectorViewState,
  InspectorWorkspaceTab,
} from "./models/inspector-model.js";
import { watchListKey } from "./models/inspector-model.js";

const NO_WATCHED_PATHS: readonly string[] = Object.freeze([]);
import {
  applyThemeMode,
  loadThemeMode,
  saveThemeMode,
  subscribeSystemThemeChange,
  type InspectorThemeMode,
} from "./models/theme.js";
import {
  buildAgentContextMarkdown,
  buildDeepLinkUrl,
  parseDeepLinkParams,
} from "./models/ui-persistence.js";

export interface InspectorAppProps {
  readonly appModel: ModelInstance<InspectorModelInput, InspectorViewState, InspectorPort>;
  readonly adapter: DevToolsClientAdapter;
  readonly saveExportFile?: (filename: string, json: string) => Promise<void> | void;
  readonly onOpenInEditor?: (location: HookSourceLocation) => Promise<void>;
  readonly topbarActions?: ReactElement;
  readonly deepLinkBaseUrl?: string;
  readonly syncUrl?: boolean;
}

const WORKSPACE_TABS: readonly { readonly id: InspectorWorkspaceTab; readonly label: string }[] = [
  { id: "inspector", label: "Model Inspector" },
  { id: "timeline", label: "Execution Timeline" },
  { id: "causality", label: "Causality (DAG / UML)" },
  { id: "relationships", label: "Relationship Graph" },
  { id: "signal-structure", label: "Signal Structure" },
  { id: "signals-transactions", label: "Signals & Transactions" },
  { id: "diagnostics", label: "Problems / Performance" },
];

export function InspectorApp({
  appModel,
  adapter,
  saveExportFile,
  topbarActions,
  onOpenInEditor,
  deepLinkBaseUrl,
  syncUrl = false,
}: InspectorAppProps): ReactElement {
  const reportDialog = useRef<HTMLDialogElement>(null);
  const [report, setReport] = useState<{ data: IssueReport; attached: boolean } | null>(null);
  const [reportTarget, setReportTarget] = useState<{ id: string; url: string } | null>(null);
  const [savingReport, setSavingReport] = useState(false);
  const [reportError, setReportError] = useState("");
  const locationDialog = useRef<HTMLDialogElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [liveCache, setLiveCache] = useState<Readonly<Record<number, LiveObjectInspectionResult>>>({});
  /** Raised whenever liveCache is cleared; a live-object response issued under an older value is not cached. */
  const liveCacheGenerationRef = useRef(0);
  const [themeMode, setThemeMode] = useState<InspectorThemeMode>(() => loadThemeMode());
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);
  const [ioError, setIoError] = useState<string | null>(null);
  const view = useSyncExternalStore(
    Behavon.subscribe(appModel.view),
    Behavon.getSnapshot(appModel.view),
  );

  const activeSessionId = view?.activeSessionId ?? null;
  const activeSession = view?.sessions.find((s) => s.sessionId === activeSessionId);
  const [includeValues, setIncludeValues] = useState(true);
  const readOnlyPeer = activeSession?.remote !== undefined && !activeSession.capabilities?.includes("peer-control-v1");
  const manual = activeSession?.capabilities?.includes("manual-recording-v1") === true;
  const subscribed = activeSession?.status?.connected === true;
  const recording = activeSession?.status?.recording;
  const build = activeSession?.status?.build;
  const activeRuntimeId = activeSession?.runtimeId ?? null;
  const watchedModelId = view?.modelDetail?.model?.id;
  const watchKey = watchedModelId !== undefined
    ? watchListKey(activeSession?.runtimeId, view?.activeSessionId ?? null, watchedModelId)
    : null;
  const canDispatch = !readOnlyPeer &&
    activeSession !== undefined &&
    activeSession.kind !== "offline" &&
    Array.isArray(activeSession.capabilities) &&
    activeSession.capabilities.includes("dispatch-signal");

  useEffect(() => {
    applyThemeMode(themeMode);
    saveThemeMode(themeMode);
    if (themeMode !== "system") return undefined;
    return subscribeSystemThemeChange(() => {
      applyThemeMode("system");
    });
  }, [themeMode]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        // Suppress if another modal (e.g. SettingsModal) is open.
        if (!paletteOpen && document.querySelector('[role="dialog"][aria-modal="true"]') !== null) {
          return;
        }
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [paletteOpen]);

  useEffect(() => {
    liveCacheGenerationRef.current += 1;
    setLiveCache({});
  }, [activeSessionId, activeRuntimeId]);

  useEffect(() => {
    if (!syncUrl || view === undefined || !activeSession) return;
    try {
      const sp = new URLSearchParams();
      sp.set("tab", view.activeTab);
      if (activeSession.status?.bridgeId) sp.set("bridge", activeSession.status.bridgeId);
      if (view.activeTab === "inspector" && view.selectedField && view.selectedModelId !== null) sp.set("field", view.selectedField);
      if (view.activeTab === "timeline" && view.selectedEventSequence !== null) sp.set("event", String(view.selectedEventSequence));
      if (view.selectedModelId !== null) sp.set("model", String(view.selectedModelId));
      if (view.causalityRootOperationId !== null) {
        sp.set("op", String(view.causalityRootOperationId));
        sp.set("dir", view.causalityDirection);
      }
      if (view.focusFromSequence !== null) sp.set("from", String(view.focusFromSequence));
      if (view.focusToSequence !== null) sp.set("to", String(view.focusToSequence));
      const nextUrl = `${window.location.pathname}?${sp.toString()}`;
      window.history.replaceState(null, "", nextUrl);
    } catch {
      // Ignore history API errors in restricted environments.
    }
  }, [
    syncUrl,
    activeSession,
    view?.activeTab,
    view?.selectedModelId,
    view?.selectedField,
    view?.selectedEventSequence,
    view?.causalityRootOperationId,
    view?.causalityDirection,
    view?.focusFromSequence,
    view?.focusToSequence,
  ]);

  const handleDispatchSignal = useCallback(
    async (modelId: ModelId, signal: string, args: unknown[]): Promise<DispatchSignalResult> => {
      if (activeSessionId === null) {
        throw new Error("No active session");
      }
      const res = await adapter.query<DispatchSignalResult>(activeSessionId, "dispatchSignal", {
        modelId,
        signal,
        args,
      });
      appModel.refreshNow();
      return res;
    },
    [activeSessionId, adapter, appModel],
  );

  const cycleTheme = useCallback(() => {
    setThemeMode((prev) => (prev === "dark" ? "light" : prev === "light" ? "system" : "dark"));
  }, []);

  const currentDeepLinkUrl = useMemo(() => {
    if (view === undefined) return "";
    return buildDeepLinkUrl(
      {
        tab: view.activeTab,
        ...(view.activeTab === "inspector" && view.selectedField ? { field: view.selectedField } : {}),
        ...(view.activeTab === "timeline" && view.selectedEventSequence !== null ? { eventSequence: view.selectedEventSequence } : {}),
        ...(activeSession?.status?.bridgeId ? { bridgeId: activeSession.status.bridgeId } : {}),
        ...(view.selectedModelId !== null ? { modelId: view.selectedModelId } : {}),
        ...(view.causalityRootOperationId !== null
          ? { operationId: view.causalityRootOperationId, direction: view.causalityDirection }
          : {}),
        ...(view.focusFromSequence !== null ? { fromSequence: view.focusFromSequence } : {}),
        ...(view.focusToSequence !== null ? { toSequence: view.focusToSequence } : {}),
      },
      deepLinkBaseUrl,
    );
  }, [view, deepLinkBaseUrl, activeSession]);

  const copyFeedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearCopyFeedbackTimer = useCallback(() => {
    if (copyFeedbackTimerRef.current !== null) {
      clearTimeout(copyFeedbackTimerRef.current);
      copyFeedbackTimerRef.current = null;
    }
  }, []);
  useEffect(() => clearCopyFeedbackTimer, [clearCopyFeedbackTimer]);

  const triggerCopyFeedback = useCallback(
    (label: string) => {
      // Each mark gets its own 1800 ms; an earlier copy's timer must not clear a later mark.
      clearCopyFeedbackTimer();
      setCopyFeedback(label);
      copyFeedbackTimerRef.current = setTimeout(() => {
        copyFeedbackTimerRef.current = null;
        setCopyFeedback(null);
      }, 1800);
    },
    [clearCopyFeedbackTimer],
  );

  const handleCopyDeepLink = useCallback(async () => {
    const ok = await copyTextToClipboard(currentDeepLinkUrl);
    triggerCopyFeedback(ok ? "Link copied" : "Copy failed");
  }, [currentDeepLinkUrl, triggerCopyFeedback]);

  const handleCopyAgentContext = useCallback(async () => {
    if (view === undefined) return;
    const text = buildAgentContextMarkdown(view, currentDeepLinkUrl);
    const ok = await copyTextToClipboard(text);
    triggerCopyFeedback(ok ? "Agent context copied" : "Copy failed");
  }, [view, currentDeepLinkUrl, triggerCopyFeedback]);

  const clearHistory = useCallback(() => {
    if (!activeSession || !window.confirm(
      `Clear the recorded history for ${activeSession.label ?? activeSession.runtimeId} (${activeSession.sessionId}) in all tools?`,
    )) return;
    liveCacheGenerationRef.current += 1;
    setLiveCache({});
    appModel.controlRecording("clear");
  }, [activeSession, appModel]);

  const commandPaletteItems = useMemo((): readonly CommandPaletteItem[] => {
    if (view === undefined) return [];
    const items: CommandPaletteItem[] = [];
    for (const tab of WORKSPACE_TABS) {
      items.push({
        id: `tab:${tab.id}`,
        group: "View",
        label: tab.label,
        keywords: tab.id,
        run: () => appModel.setActiveTab(tab.id),
      });
    }
    items.push(
      { id: "action:open-location", group: "Action", label: "Open shared location", run: () => locationDialog.current?.showModal() },
      {
        id: "action:refresh",
        group: "Action",
        label: "Refresh Snapshot Now",
        run: () => {
          setIoError(null);
          appModel.refreshNow();
        },
      },
      {
        id: "action:theme",
        group: "Action",
        label: `Cycle Theme (current: ${themeMode})`,
        keywords: "dark light system theme",
        run: cycleTheme,
      },
      {
        id: "action:copy-link",
        group: "Action",
        label: "Copy Deep Link URL",
        keywords: "url share link",
        run: () => void handleCopyDeepLink(),
      },
      {
        id: "action:copy-agent",
        group: "Action",
        label: "Copy Agent Context (MCP)",
        keywords: "ai chat mcp context",
        run: () => void handleCopyAgentContext(),
      },
    );
    if (activeSession !== undefined && activeSession.kind !== "offline" && !readOnlyPeer) {
      const paused = activeSession.status?.paused === true;
      if (manual) items.push({
        id: "action:start-stop",
        group: "Recording",
        label: subscribed ? "Stop Recording (all tools)" : "Start Recording (all tools)",
        run: () => appModel.controlRecording(subscribed ? "stop" : "start", includeValues),
      });
      if (subscribed) items.push(
        {
          id: "action:pause-resume",
          group: "Recording",
          label: paused ? "Resume Recording" : "Pause Recording",
          run: () => appModel.controlRecording(paused ? "resume" : "pause"),
        },
      );
      items.push(
        {
          id: "action:clear",
          group: "Recording",
          label: "Clear Recorded Buffer",
          run: clearHistory,
        },
      );
    }
    for (const m of view.models.slice(0, 60)) {
      items.push({
        id: `model:${m.id}`,
        group: "Model",
        label: `${m.name} #${m.id}`,
        detail: m.status,
        keywords: `#${m.id} ${m.status}`,
        run: () => {
          appModel.selectModel(m.id, true);
        },
      });
    }
    return items;
  }, [
    view,
    appModel,
    themeMode,
    cycleTheme,
    handleCopyDeepLink,
    handleCopyAgentContext,
    activeSession,
    subscribed, manual, includeValues, clearHistory, readOnlyPeer,
  ]);

  const handleInspectObject = useCallback(
    async (objectId: number, options?: LiveObjectInspectOptions): Promise<LiveObjectInspectionResult> => {
      if (activeSessionId === null) {
        return { found: false, objectId, reason: "offline" };
      }
      const generation = liveCacheGenerationRef.current;
      const result = await adapter.query<LiveObjectInspectionResult>(
        activeSessionId,
        "inspectObject",
        {
          objectId,
          ...(options?.offset !== undefined ? { offset: options.offset } : {}),
          ...(options?.limit !== undefined ? { limit: options.limit } : {}),
          ...(options?.includeNonEnumerable !== undefined
            ? { includeNonEnumerable: options.includeNonEnumerable }
            : {}),
          ...(options?.includeSymbols !== undefined ? { includeSymbols: options.includeSymbols } : {}),
          ...(options?.includePrototype !== undefined ? { includePrototype: options.includePrototype } : {}),
          ...(options?.evaluateGetterKey !== undefined ? { evaluateGetterKey: options.evaluateGetterKey } : {}),
        },
      );
      if (generation === liveCacheGenerationRef.current) {
        setLiveCache((prev) => ({ ...prev, [objectId]: result }));
      }
      return result;
    },
    [activeSessionId, adapter],
  );

  if (view === undefined) {
    return <div className="loading-screen">Initializing Behavon DevTools Inspector…</div>;
  }

  const isOffline = activeSession?.kind === "offline";
  const diagnosticsBadgeCount =
    (view.diagnosticsSummary !== undefined
      ? view.diagnosticsSummary.duplicateConnections.length +
        view.diagnosticsSummary.errorModels.length +
        view.diagnosticsSummary.retryModels.length
      : 0) + countActiveAnomalies(view.anomalies);
  const isPaused = activeSession?.status?.paused === true;

  const handleImportFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file === undefined) return;
    setIoError(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as ExportedInspectionSession;
      const data = readIssueReport(parsed);
      if (data) {
        const attached = Array.isArray(parsed.events);
        if (attached) {
          const info = adapter.importBrowserOfflineSession(parsed, file.name);
          appModel.selectSession(info.sessionId, parseDeepLinkParams(data.location));
        }
        setReport({ data, attached });
        setReportError("");
        reportDialog.current?.showModal();
        return;
      }
      if (typeof parsed !== "object" || parsed === null || !Array.isArray(parsed.events)) {
        throw new Error("Selected JSON file is not a valid ExportedInspectionSession");
      }
      appModel.importOfflineSession(parsed, file.name);
    } catch (err: unknown) {
      setIoError(err instanceof Error ? err.message : String(err));
    } finally {
      e.target.value = "";
    }
  };

  const handleExportDownload = async (form?: FormData) => {
    if (view.activeSessionId === null) return;
    setIoError(null);
    try {
      if (form) {
        if (!reportTarget || reportTarget.id !== view.activeSessionId) throw new Error("Session changed. Reopen QA Report.");
        setSavingReport(true);
        setReportError("");
      }
      const exported = form
        ? await createIssueReport(adapter, view.activeSessionId, reportTarget!.url, {
            steps: String(form.get("steps")), expected: String(form.get("expected")), actual: String(form.get("actual")),
          }, form.has("attach"))
        : await adapter.exportCurrentSession(view.activeSessionId);
      const filename = form ? `behavon-issue-${Date.now()}.json` : `behavon-session-${exported.runtimeId}-${Date.now()}.json`;
      const json = JSON.stringify(exported, null, 2);
      if (saveExportFile !== undefined) {
        await saveExportFile(filename, json);
        if (form) reportDialog.current?.close();
        return;
      }
      const blob = new Blob([json], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = filename;
      anchor.click();
      if (form) reportDialog.current?.close();
      setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch (err: unknown) {
      (form ? setReportError : setIoError)(err instanceof Error ? err.message : String(err));
    } finally {
      if (form) setSavingReport(false);
    }
  };

  return (
    <div className="devtools-shell" data-testid="devtools-shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">◈</span>
          <span className="brand-title">Behavon DevTools</span>
          <span
            className={`conn-indicator ${view.serverReachable ? "conn-live" : "conn-offline"}`}
            title={
              view.bridgeUrls.length > 0
                ? `Bridge endpoints: ${view.bridgeUrls.join(", ")}`
                : "Offline / standalone browser mode"
            }
          >
            {view.serverReachable
              ? `Bridge ${view.bridgeUrls[0] ?? "active"}`
              : "Browser Offline Mode"}
          </span>
        </div>

        <div className="session-controls">
          <select
            className="select-session"
            aria-label="Active inspection session"
            value={view.activeSessionId ?? ""}
            onChange={(e) => {
              if (e.target.value.length > 0) {
                setIoError(null);
                appModel.selectSession(e.target.value);
              }
            }}
          >
            {view.sessions.length === 0 ? (
              <option value="">No sessions — connect bridge or import JSON</option>
            ) : (
              view.sessions.map((s) => (
                <option key={s.sessionId} value={s.sessionId}>
                  [{s.kind.toUpperCase()}]
                  {s.remote !== undefined ? ` [REMOTE: ${s.remote.peerLabel ?? s.remote.peerNodeId}]` : ""}{" "}
                  {s.label ?? s.runtimeId} ({s.sessionId})
                  {s.status !== undefined
                    ? ` · ${s.status.activeModelCount} models · ${s.status.bufferedEventCount} events`
                    : ""}
                  {s.protocolMismatch !== undefined ? " · protocol mismatch" : ""}
                </option>
              ))
            )}
          </select>

          <button
            type="button"
            className="btn-secondary"
            aria-label="Close imported session"
            title="Close the session imported with Import JSON"
            disabled={view.activeSessionId === null || !view.activeSessionId.startsWith("browser-offline-")}
            onClick={() => {
              if (view.activeSessionId !== null) appModel.closeSession(view.activeSessionId);
            }}
          >
            Close
          </button>

          <button
            type="button"
            className="btn-secondary"
            onClick={() => {
              setIoError(null);
              appModel.refreshNow();
            }}
          >
            Refresh
          </button>

          <label
            className="checkbox-inline"
            title={
              view.activeTab === "relationships" || view.activeTab === "diagnostics"
                ? "Live Poll pauses automatically on Relationships and Diagnostics tabs to avoid layout jitter and heavy repeated analysis; click Refresh for an on-demand snapshot."
                : undefined
            }
          >
            <input
              type="checkbox"
              checked={view.autoRefresh}
              onChange={(e) => appModel.setAutoRefresh(e.target.checked)}
            />
            <span>
              Live Poll
              {view.autoRefresh && (view.activeTab === "relationships" || view.activeTab === "diagnostics")
                ? " (paused)"
                : ""}
            </span>
          </label>
          <label className="checkbox-inline" title="Repeated analysis on all tabs can slow down the inspected app">
            <input type="checkbox" disabled={!activeSession || !sessionSupports(activeSession, "anomalies-v1")}
              checked={view.watchAnomalies ?? false}
              onChange={(e) => appModel.setWatchAnomalies(e.target.checked)} />
            Watch anomalies
          </label>

          {activeSession !== undefined && !isOffline && !readOnlyPeer && (
            <>
              {manual && !subscribed && (
                <label className="checkbox-inline">
                  <input type="checkbox" checked={includeValues && activeSession.status?.captureValues !== false}
                    disabled={activeSession.status?.captureValues === false}
                    onChange={(e) => setIncludeValues(e.target.checked)} />
                  Include Event Values
                </label>
              )}
              {manual && (
                <button type="button" className="btn-secondary"
                  onClick={() => appModel.controlRecording(subscribed ? "stop" : "start", includeValues)}>
                  {subscribed ? "Stop Recording" : "Start Recording"}
                </button>
              )}
              {subscribed && <button
                type="button"
                className="btn-secondary"
                onClick={() => appModel.controlRecording(isPaused ? "resume" : "pause")}
              >
                {isPaused ? "Resume" : "Pause"}
              </button>}
              <button
                type="button"
                className="btn-secondary"
                onClick={clearHistory}
              >
                Clear
              </button>
            </>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            style={{ display: "none" }}
            data-testid="import-json-input"
            onChange={(e) => void handleImportFile(e)}
          />
          <button
            type="button"
            className="btn-secondary"
            onClick={() => fileInputRef.current?.click()}
          >
            Import JSON
          </button>

          {view.activeSessionId !== null && (
            <>
              <button
                type="button"
                className="btn-secondary"
                data-testid="copy-agent-context-btn"
                title="Copy selected Model, operationId, deep link, and MCP hints"
                onClick={() => void handleCopyAgentContext()}
              >
                {copyFeedback ?? "Copy Agent Context"}
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => void handleExportDownload()}
              >
                Export JSON
              </button>
              <button type="button" className="btn-secondary" onClick={() => {
                setReportTarget({ id: view.activeSessionId!, url: currentDeepLinkUrl });
                setReport(null);
                setReportError("");
                reportDialog.current?.showModal();
              }}>QA Report</button>
            </>
          )}
          <button
            type="button"
            className="btn-secondary"
            data-testid="command-palette-btn"
            title="Command Palette (Ctrl+K / Cmd+K)"
            onClick={() => setPaletteOpen(true)}
          >
            ⌘K
          </button>
          <button
            type="button"
            className="btn-secondary"
            data-testid="theme-toggle-btn"
            title={`Theme: ${themeMode} (click to switch)`}
            onClick={cycleTheme}
          >
            Theme: {themeMode}
          </button>
          {topbarActions}
        </div>
      </header>

      <nav className="workspace-tabs" aria-label="Inspector views">
        {WORKSPACE_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            data-testid={`tab-${tab.id}`}
            title={tab.id === "diagnostics" && !view.anomalies
              ? "Anomalies not checked or unavailable. Open this tab to analyze."
              : undefined}
            className={`tab-btn ${view.activeTab === tab.id ? "active" : ""}`}
            onClick={() => appModel.setActiveTab(tab.id)}
          >
            {tab.label}
            {tab.id === "timeline" && view.events.length > 0 && (
              <span className="tab-count">{view.events.length}</span>
            )}
            {tab.id === "relationships" && view.activeTab !== "signal-structure" && view.relationshipGraph.relations.length > 0 && (
              <span className="tab-count">{view.relationshipGraph.relations.length}</span>
            )}
            {tab.id === "diagnostics" && diagnosticsBadgeCount > 0 && (
              <span className="tab-count tab-count-warn" data-testid="diagnostics-tab-badge">
                {diagnosticsBadgeCount > 99 ? "99+" : diagnosticsBadgeCount}
              </span>
            )}
          </button>
        ))}
      </nav>

      {activeSession && (
        <div className="tag-muted" data-testid="recording-status" role="status">
          {build
            ? [build.mode.toUpperCase(), "Behavon " + build.version, build.appVersion, build.appCommit].filter(Boolean).join(" · ")
            : "Build unknown"} ·{" "}
          {isOffline ? "Offline snapshot · Links do not identify this file. Open the same file before navigating." : readOnlyPeer ? "Read-only remote session" : "Shared across all tools"} · {recording
            ? `Recording: ${recording.state} · interval ${recording.interval} · last change: ${recording.source}`
            : "Recording coverage unknown"}
          {!isOffline && subscribed && isPaused && " · Paused events are dropped. Runtime overhead continues."}
          {recording && !recording.includeValues && " · Event values omitted"}
          {recording?.clearedAt !== undefined && " · History cleared"}
          {recording && (recording.interval > 1 || !subscribed) && " · Unrecorded time is not covered by history."}
        </div>
      )}
      {activeSession?.protocolMismatch !== undefined && (
        <div className="global-error-bar" role="alert" data-testid="protocol-mismatch">
          This Behavon speaks bridge protocol '{activeSession.protocolMismatch.received}' and this DevTools UI
          speaks '{activeSession.protocolMismatch.expected}'. Its data cannot be read. Update behavon or
          behavon-devtools-ui so both use the same protocol, then start the app again to connect.
        </div>
      )}

      {(view.errorMessage !== null || ioError !== null) && (
        <div className="global-error-bar" role="alert">
          {ioError !== null && <div>{ioError}</div>}
          {view.errorMessage !== null && <div>{view.errorMessage}</div>}
        </div>
      )}

      <EditorContext.Provider value={
        onOpenInEditor && activeSession && !isOffline && sessionSupports(activeSession, "hook-sites-v1")
          ? { adapter, sessionId: activeSession.sessionId, runtimeId: activeSession.runtimeId, onOpenInEditor }
          : null
      }>
      <div className="workspace-body">
        <ModelExplorerSidebar
          allModels={view.models}
          totalModelCount={view.modelTotalCount}
          declaredWatchCount={view.declaredWatchCount}
          unmatchedDefaults={view.unmatchedDefaults}
          statusCounts={view.modelStatusCounts}
          filteredModels={view.filteredModels}
          selectedModelId={view.selectedModelId}
          search={view.modelSearch}
          statusFilter={view.modelStatusFilter}
          includeDisposed={view.includeDisposed}
          showActivityOverlay={view.showActivityOverlay}
          recentActivity={view.recentActivity}
          onSelectModel={(id) => appModel.selectModel(id)}
          onSearchChange={(q) => appModel.setModelSearch(q)}
          onStatusFilterChange={(f) => appModel.setModelStatusFilter(f)}
          onIncludeDisposedChange={(inc) => appModel.setIncludeDisposed(inc)}
        />

        <main className="workspace-main" aria-busy={view.loading}>
          {view.activeSessionId === null ? (
            <div className="welcome-card" data-testid="welcome-empty-state">
              <h2>Connect a Live Behavon Runtime or Import an Offline Session</h2>
              <p>
                Call <code>connectInspectionBridge()</code> from <code>"behavon/inspector"</code> in your application:
              </p>
              <pre className="code-snippet">
{`import { connectInspectionBridge } from "behavon/inspector";

connectInspectionBridge({
  uiHostUrl: "${view.bridgeUrls[0] ?? "ws://127.0.0.1:9229"}",
  sessionLabel: "my-app",
});`}
              </pre>
              <p>
                Or click <strong>Import JSON</strong> above to analyze an exported{" "}
                <code>ExportedInspectionSession</code> offline.
              </p>
            </div>
          ) : view.activeTab === "inspector" ? (
            <>
              <label className="checkbox-inline">
                <input type="checkbox" checked={view.evaluationHistory ?? false}
                  onChange={(e) => appModel.setEvaluationHistory(e.target.checked)} />
                Evaluation history
              </label>
              {view.selectedField && (
                <div role="status" className="field-location">
                  <code>{view.selectedField}</code>
                  <span>Field unavailable in this snapshot</span>
                  <button type="button" onClick={() => appModel.selectField(null)}>Clear selection</button>
                </div>
              )}
              <FieldLocation.Provider value={{ selected: view.selectedField ?? null, select: (path) => appModel.selectField(path) }}>
                <ModelInspectorPanel
                  key={JSON.stringify([activeSessionId, activeRuntimeId])}
                  historySessionId={activeSessionId ?? undefined}
                  onValueHistory={activeSession && ((options) => fetchValueHistory(adapter, activeSession, options))}
                  showHistory={view.evaluationHistory ?? false}
                  detail={view.modelDetail}
                  hookNamesByModel={view.hookNamesByModel}
                  evaluations={view.evaluations}
                  liveCache={liveCache}
                  onInspectObject={
                    activeSession !== undefined && activeSession.kind !== "offline"
                      ? handleInspectObject
                      : undefined
                  }
                  canDispatch={canDispatch}
                  onDispatchSignal={canDispatch ? handleDispatchSignal : undefined}
                  onSelectModel={(id) => appModel.selectModel(id)}
                  onTraceOperation={(opId, dir) => appModel.traceOperation(opId, dir)}
                  declaredPaths={view.declaredPaths}
                  watchedPaths={watchKey !== null ? (view.watchedPaths ?? NO_WATCHED_PATHS) : undefined}
                  onToggleWatch={watchKey !== null ? (path) => appModel.toggleWatchedPath(watchKey, path) : undefined}
                />
              </FieldLocation.Provider>
            </>
          ) : view.activeTab === "timeline" ? (
            <TimelinePanel
              events={view.filteredEvents}
              drops={view.drops}
              recordingIntervals={view.recordingIntervals}
              models={view.models}
              signals={view.signals}
              hookNamesByModel={view.hookNamesByModel}
              category={view.timelineCategory}
              sourceFilter={view.timelineSourceFilter}
              search={view.timelineSearch}
              onlySelectedModel={view.timelineOnlySelectedModel}
              selectedModelId={view.selectedModelId}
              selectedSequence={view.selectedEventSequence}
              focusFromSequence={view.focusFromSequence}
              focusToSequence={view.focusToSequence}
              watchedSignal={view.watchedSignal}
              watchedSignals={view.watchedSignals}
              activeSession={activeSession}
              onCategoryChange={(c) => appModel.setTimelineCategory(c)}
              onSourceFilterChange={(s) => appModel.setTimelineSourceFilter(s)}
              onSearchChange={(s) => appModel.setTimelineSearch(s)}
              onOnlySelectedModelChange={(only) => appModel.setTimelineOnlySelectedModel(only)}
              onSelectEvent={(seq) => appModel.selectTimelineEvent(seq)}
              onSelectModel={(id) => {
                appModel.selectModel(id, true);
              }}
              onTraceOperation={(opId, dir) => appModel.traceOperation(opId, dir)}
              onSetFocusWindow={(fromSeq, toSeq) => appModel.setFocusWindow(fromSeq, toSeq)}
              {...(!readOnlyPeer ? { onConfigureCollector: (update) => appModel.configureCollector(update) } : {})}
              onSetWatchedSignal={(target) => appModel.setWatchedSignal(target)}
            />
          ) : view.activeTab === "diagnostics" ? (
            <DiagnosticsPanel
              summary={view.diagnosticsSummary}
              hookNamesByModel={view.hookNamesByModel}
              onSelectModel={(id) => {
                appModel.selectModel(id, true);
              }}
              onTraceOperation={(opId, dir) => appModel.traceOperation(opId, dir)}
              anomalies={view.anomalies}
              pendingOperations={view.pendingOperations}
              failureContext={view.failureContext}
              performanceProfile={view.performanceProfile}
              longTermStats={view.longTermStats}
              {...(activeSession !== undefined && !isOffline && !readOnlyPeer
                ? {
                    trackDisposedAccess: activeSession.status?.trackDisposedAccess === true,
                    onToggleDisposedAccess: (enabled: boolean) =>
                      appModel.configureCollector({ trackDisposedAccess: enabled }),
                    onControlLongTermStats: (
                      action: "startLongTermStats" | "stopLongTermStats" | "resetLongTermStats",
                      opts?: { readonly lightweightCapture?: boolean },
                    ) => appModel.controlLongTermStats(action, opts),
                  }
                : {})}
            />
          ) : view.activeTab === "causality" ? (
            <CausalityGraphPanel
              graph={view.causalityGraph}
              hookNamesByModel={view.hookNamesByModel}
              rootOperationId={view.causalityRootOperationId}
              direction={view.causalityDirection}
              viewMode={view.causalityViewMode}
              timingCompressGaps={view.timingCompressGaps}
              selectedOperationId={view.selectedCausalityOperationId}
              models={view.models}
              evaluations={view.evaluations}
              signals={view.signals}
              events={view.events}
              onTraceOperation={(opId, dir) => appModel.traceOperation(opId, dir)}
              onSelectNode={(opId) => appModel.selectCausalityNode(opId)}
              onViewModeChange={(mode) => appModel.setCausalityViewMode(mode)}
              onTimingCompressGapsChange={(compress) => appModel.setTimingCompressGaps(compress)}
              onSelectModel={(id) => {
                appModel.selectModel(id, true);
              }}
            />
          ) : view.activeTab === "relationships" ? (
            <RelationshipGraphPanel
              graph={view.relationshipGraph}
              hookNamesByModel={view.hookNamesByModel}
              selectedModelId={view.selectedModelId}
              neighborhoodOnly={view.relationshipNeighborhoodOnly}
              enabledKinds={view.enabledRelationKinds}
              showActivityOverlay={view.showActivityOverlay}
              recentActivity={view.recentActivity}
              onSelectModel={(id) => appModel.selectModel(id)}
              onOpenInInspector={(id) => {
                appModel.selectModel(id, true);
              }}
              onOpenSignalStructure={(id) => appModel.openSignalStructure(id)}
              onNeighborhoodOnlyChange={(only) => appModel.setRelationshipNeighborhoodOnly(only)}
              onToggleKind={(kind) => appModel.toggleRelationKind(kind)}
              onShowActivityOverlayChange={(enabled) => appModel.setShowActivityOverlay(enabled)}
              onTraceOperation={(opId, dir) => appModel.traceOperation(opId, dir)}
            />
          ) : view.activeTab === "signal-structure" ? (
            <SignalStructurePanel
              detail={view.modelDetail}
              selectedModelId={view.selectedModelId}
              graph={view.relationshipGraph}
              models={view.models}
              hookNamesByModel={view.hookNamesByModel}
              loading={view.loading}
              ruleRecords={activeSession?.capabilities?.includes("rules-v1") === true
                ? "supported"
                : activeSession !== undefined && sessionSupports(activeSession, "rules-v1") ? "by-data" : "missing"}
              onSelectModel={(id) => appModel.selectModel(id)}
            />
          ) : (
            <SignalsTransactionsPanel
              subTab={view.signalsSubTab}
              signals={view.signals}
              ruleFactLoads={view.ruleFactLoads}
              transactions={view.transactions}
              hookNamesByModel={view.hookNamesByModel}
              onSubTabChange={(sub) => appModel.setSignalsSubTab(sub)}
              onSelectModel={(id) => {
                appModel.selectModel(id, true);
              }}
              onTraceOperation={(opId, dir) => appModel.traceOperation(opId, dir)}
            />
          )}
        </main>
      </div>
      </EditorContext.Provider>
      <dialog ref={reportDialog} className="qa-report" aria-label="QA report"
        onClose={() => { setReport(null); setReportTarget(null); }}>
        <h2>QA report</h2>
        {report ? <>
          <p>{report.attached ? "Attached snapshot opened offline." : "Location only. No session attached."}</p>
          <code>{report.data.location}</code>
          <p>Build {report.data.build
            ? [report.data.build.mode, report.data.build.version, report.data.build.appVersion, report.data.build.appCommit]
              .filter((v) => typeof v === "string").join(" · ") : "unknown"}</p>
          <p>Recording {report.data.recording ? String(report.data.recording.state) : "unknown"}
            {typeof report.data.recording?.interval === "number" && ` · interval ${report.data.recording.interval}`}
            {report.data.recording?.clearedAt !== undefined && " · History cleared"}
            {typeof report.data.retainedEvents === "number" && ` · ${report.data.retainedEvents} retained events`}
            {" · "}Event {report.data.event}</p>
          <h3>Steps</h3><pre>{report.data.steps}</pre>
          <h3>Expected</h3><pre>{report.data.expected}</pre>
          <h3>Actual</h3><pre>{report.data.actual}</pre>
          {!report.attached && parseDeepLinkParams(report.data.location).bridgeId && (
            <button type="button" onClick={() => {
              const target = parseDeepLinkParams(report.data.location);
              appModel.selectSession("bridge:" + target.bridgeId, target);
              reportDialog.current?.close();
            }}>Open live location</button>
          )}
        </> : reportTarget && (
          <form onSubmit={(event) => {
            event.preventDefault();
            void handleExportDownload(new FormData(event.currentTarget));
          }}>
            <p>Includes the current location and build. Keep secrets out of notes and field names.</p>
            <label>Steps to reproduce<textarea required name="steps" /></label>
            <label>Expected<textarea required name="expected" /></label>
            <label>Actual<textarea required name="actual" /></label>
            <label><input type="checkbox" name="attach" /> Attach full session for offline replay</label>
            <p>Attachment includes all retained events and available model details, even outside the selected range.</p>
            <button disabled={savingReport || !activeSession} type="submit">Save QA report</button>
          </form>
        )}
        {reportError && <p role="alert">{reportError}</p>}
        <button type="button" onClick={() => reportDialog.current?.close()}>Close</button>
      </dialog>
      <dialog ref={locationDialog} aria-label="Open shared location">
        <form method="dialog" onSubmit={(e) => {
          const field = e.currentTarget.elements.namedItem("location") as HTMLInputElement;
          const input = field.value.trim();
          const target = parseDeepLinkParams(input.slice(input.indexOf("?") + 1).split("#")[0]!);
          if (!target.tab || !target.bridgeId) {
            e.preventDefault();
            field.setCustomValidity("Paste a shared link with a tab and bridge ID.");
            field.reportValidity();
            return;
          }
          appModel.selectSession("bridge:" + target.bridgeId, target);
          field.value = "";
        }}>
          <label>Shared UI link <input name="location" required onInput={(e) => e.currentTarget.setCustomValidity("")} /></label>
          <button type="submit">Open</button>
          <button type="button" onClick={() => locationDialog.current?.close()}>Cancel</button>
        </form>
      </dialog>
      <CommandPalette
        open={paletteOpen}
        items={commandPaletteItems}
        onClose={() => setPaletteOpen(false)}
      />
    </div>
  );
}
