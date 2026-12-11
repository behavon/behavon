import { useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import Behavon from "behavon";
import {
  InspectorApp,
  InspectorAppModel,
  createDevToolsClientAdapter,
} from "../../devtools-ui/src/client/index.js";
import { SettingsModal } from "./SettingsModal.js";
import {
  buildConnectSnippet,
  buildMcpClientConfigJson,
  formatPeerStatusBadge,
  type AppSettings,
  type RuntimeAppState,
  type RuntimePeerStatus,
} from "./settings.js";
import {
  applyAppSettings,
  createTauriProxyFetch,
  getRuntimeAppState,
  getRuntimePeerStatus,
  isTauriRuntime,
  saveExportJsonFile,
  openInEditor,
} from "./tauri-bridge.js";

function PeerBadgeSummary({ peerStatus }: { readonly peerStatus: RuntimePeerStatus | null }): ReactElement | null {
  const uiActive = peerStatus?.ui && peerStatus.ui.state !== "off";
  const mcpActive = peerStatus?.mcp && peerStatus.mcp.state !== "off";
  if (!uiActive && !mcpActive) return null;
  const parts: string[] = [];
  if (uiActive) parts.push(`UI Peer: ${formatPeerStatusBadge(peerStatus.ui)}`);
  if (mcpActive) parts.push(`MCP Peer: ${formatPeerStatusBadge(peerStatus.mcp)}`);
  return (
    <span className="dt-hint" data-testid="topbar-peer-badge" style={{ margin: "0 8px 0 0" }}>
      {parts.join(" · ")}
    </span>
  );
}

function LiveInspectorShell({
  refreshTick,
  peerStatus,
  onOpenSettings,
}: {
  readonly refreshTick: number;
  readonly peerStatus: RuntimePeerStatus | null;
  readonly onOpenSettings: () => void;
}): ReactElement {
  const adapter = useMemo(
    () =>
      createDevToolsClientAdapter({
        apiBaseUrl: "",
        ...(isTauriRuntime() ? { fetchImpl: createTauriProxyFetch() } : {}),
      }),
    [],
  );

  const appModel = useMemo(
    () =>
      Behavon.createModel(InspectorAppModel, {
        adapter,
        pollIntervalMs: 1500,
        defaultAutoRefresh: false,
        persistState: true,
      }),
    [adapter],
  );

  // REVIEW-160: the shell mounts only once startup is over, so refresh once on mount as well.
  const lastRefresh = useRef<number | null>(null);
  useEffect(() => {
    if (lastRefresh.current === refreshTick) return;
    lastRefresh.current = refreshTick;
    appModel.refreshNow();
  }, [appModel, refreshTick]);

  useEffect(() => {
    return () => {
      appModel.dispose();
    };
  }, [appModel]);

  return (
    <InspectorApp
      appModel={appModel}
      adapter={adapter}
      // BUG-049 & REVIEW-100: local ui-sidecar runs with --no-static and tauri dev uses localhost:1420, so force "" to emit relative ?tab=... links.
      deepLinkBaseUrl=""
      {...(isTauriRuntime() ? { onOpenInEditor: openInEditor } : {})}
      saveExportFile={async (filename, json) => {
        await saveExportJsonFile(filename, json);
      }}
      topbarActions={
        <>
          <PeerBadgeSummary peerStatus={peerStatus} />
          <button
            type="button"
            className="btn-secondary"
            onClick={onOpenSettings}
            data-testid="open-settings-btn"
          >
            Settings
          </button>
        </>
      }
    />
  );
}

export function DesktopApp(): ReactElement {
  const [runtimeState, setRuntimeState] = useState<RuntimeAppState | null>(null);
  const [peerStatus, setPeerStatus] = useState<RuntimePeerStatus | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    let active = true;
    void getRuntimeAppState().then((state) => {
      if (!active) return;
      setRuntimeState(state);
      setRefreshTick((n) => n + 1);
    });
    void getRuntimePeerStatus().then((status) => {
      if (!active) return;
      setPeerStatus(status);
    });
    const timer = setInterval(() => {
      if (!isTauriRuntime()) return;
      void getRuntimePeerStatus().then((status) => {
        if (!active) return;
        setPeerStatus(status);
        setRuntimeState((prev) => {
          if (
            prev !== null &&
            ((status.uiSidecarReady !== undefined && status.uiSidecarReady !== prev.uiSidecarReady) ||
              (status.mcpSidecarReady !== undefined && status.mcpSidecarReady !== prev.mcpSidecarReady))
          ) {
            // REVIEW-125: a sidecar that started or stopped changes what the Inspector can read.
            void getRuntimeAppState().then((fresh) => {
              if (!active) return;
              setRuntimeState(fresh);
              setRefreshTick((n) => n + 1);
            });
          }
          return prev;
        });
      });
    }, 3000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  // REVIEW-160: the sidecars start in the background. Poll until startup ends, then let the
  // Inspector read again; the 3 s peer poll above does not bump refreshTick.
  const starting = runtimeState?.startupPhase === "starting";
  useEffect(() => {
    if (!starting) return;
    let active = true;
    const timer = setInterval(() => {
      void getRuntimeAppState().then((fresh) => {
        if (!active || fresh.startupPhase === "starting") return;
        active = false;
        clearInterval(timer);
        setRuntimeState(fresh);
        setRefreshTick((n) => n + 1);
        void getRuntimePeerStatus().then(setPeerStatus);
      });
    }, 300);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [starting]);

  const handleApplySettings = async (next: AppSettings) => {
    const updated = await applyAppSettings(next);
    setRuntimeState(updated);
    const updatedPeer = await getRuntimePeerStatus();
    setPeerStatus(updatedPeer);
    setRefreshTick((n) => n + 1);
  };

  const openSettings = async () => {
    if (isTauriRuntime()) {
      // The native folder picker can update project roots between modal visits.
      // Mount the draft only after reading the current settings.
      try {
        setRuntimeState(await getRuntimeAppState());
      } catch (error) {
        setRuntimeState((prev) => prev && { ...prev, lastError: String(error) });
        return;
      }
    }
    setSettingsOpen(true);
  };

  const handlePairedSettingsSync = (kind: "ui" | "mcp", patch: Partial<AppSettings["uiPeer"]>) => {
    setRuntimeState((prev) => {
      if (prev === null) return prev;
      return {
        ...prev,
        settings:
          kind === "ui"
            ? { ...prev.settings, uiPeer: { ...prev.settings.uiPeer, ...patch } }
            : { ...prev.settings, mcpPeer: { ...prev.settings.mcpPeer, ...patch } },
      };
    });
  };

  return (
    <>
      {runtimeState?.lastError && (
        <div className="dt-error" role="alert" data-testid="runtime-error-banner">
          {runtimeState.lastError}
        </div>
      )}

      {runtimeState === null || runtimeState.startupPhase === "starting" ? (
        // REVIEW-160: until the sidecars are up, the Inspector would only see "Local UI sidecar is not running".
        <div className="dt-modal-body" data-testid="startup-pending-view" style={{ padding: "24px", maxWidth: "720px", margin: "0 auto" }}>
          <header className="dt-modal-header" style={{ padding: "0 0 16px 0", borderBottom: "1px solid var(--border, #333)" }}>
            <h2>Behavon DevTools</h2>
            {runtimeState !== null && (
              <div>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={openSettings}
                  data-testid="open-settings-btn"
                >
                  Settings
                </button>
              </div>
            )}
          </header>
          <p className="dt-hint" role="status" data-testid="startup-pending-status">
            Starting the local servers…
          </p>
        </div>
      ) : runtimeState.settings.uiEnabled ? (
        <LiveInspectorShell
          refreshTick={refreshTick}
          peerStatus={peerStatus}
          onOpenSettings={openSettings}
        />
      ) : (
        <div className="dt-modal-body" data-testid="headless-desktop-view" style={{ padding: "24px", maxWidth: "720px", margin: "0 auto" }}>
          <header className="dt-modal-header" style={{ padding: "0 0 16px 0", borderBottom: "1px solid var(--border, #333)" }}>
            <h2>
              {runtimeState.settings.mcpEnabled
                ? "Behavon DevTools — MCP Server Mode"
                : "Behavon DevTools — Idle (All Local Sidecars Off)"}
            </h2>
            <div>
              <PeerBadgeSummary peerStatus={peerStatus} />
              <button
                type="button"
                className="btn-secondary"
                onClick={openSettings}
                data-testid="open-settings-btn"
              >
                Settings
              </button>
            </div>
          </header>

          {runtimeState.settings.mcpEnabled ? (
            <>
              <p className="dt-hint" data-testid="mcp-only-status">
                Local UI sidecar is disabled. MCP Streamable HTTP server is{" "}
                <strong>{runtimeState.mcpSidecarReady ? "running" : "stopped"}</strong> at{" "}
                <code>{runtimeState.activeMcpHttpUrl ?? `http://127.0.0.1:${runtimeState.settings.mcpPort}/mcp`}</code>.
              </p>
              <div className="dt-snippet-block">
                <div className="dt-snippet-header">
                  <span>MCP Client Config JSON (Streamable HTTP)</span>
                </div>
                <pre data-testid="mcp-only-config">
                  {buildMcpClientConfigJson(runtimeState.settings, runtimeState.activeMcpHttpUrl)}
                </pre>
              </div>
              <div className="dt-snippet-block">
                <div className="dt-snippet-header">
                  <span>Behavon App Snippet</span>
                </div>
                <pre data-testid="mcp-only-connect">
                  {buildConnectSnippet(runtimeState.settings, null, runtimeState.activeMcpBridgeUrl)}
                </pre>
              </div>
            </>
          ) : (
            <p className="dt-hint" data-testid="idle-desktop-hint">
              Both local UI and MCP sidecars are disabled. Click <strong>Settings</strong> to enable either sidecar.
            </p>
          )}
        </div>
      )}

      {settingsOpen && runtimeState !== null && (
        <SettingsModal
          runtimeState={runtimeState}
          peerStatus={peerStatus}
          onClose={() => setSettingsOpen(false)}
          onApply={handleApplySettings}
          onPairedSettingsSync={handlePairedSettingsSync}
        />
      )}
    </>
  );
}
