import { invoke } from "@tauri-apps/api/core";
import {
  DEFAULT_APP_SETTINGS,
  generateRandomToken,
  type AppSettings,
  type RuntimeAppState,
  type RuntimePeerStatus,
} from "./settings.js";

interface ProxyApiResponse {
  readonly status: number;
  readonly body: string;
  readonly contentType: string;
}

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function getRuntimeAppState(): Promise<RuntimeAppState> {
  if (!isTauriRuntime()) {
    return {
      startupPhase: "ready",
      settings: {
        ...DEFAULT_APP_SETTINGS,
        uiToken: generateRandomToken(),
        mcpToken: generateRandomToken(),
      },
      uiSidecarReady: false,
      mcpSidecarReady: false,
      activeUiHttpUrl: null,
      activeUiBridgeUrl: null,
      activeMcpHttpUrl: null,
      activeMcpBridgeUrl: null,
      lastError: null,
    };
  }
  return invoke<RuntimeAppState>("get_runtime_state");
}

export async function getRuntimePeerStatus(): Promise<RuntimePeerStatus> {
  if (!isTauriRuntime()) {
    return { ui: null, mcp: null };
  }
  return invoke<RuntimePeerStatus>("get_peer_status");
}

export type PeerPairingAction = "start" | "cancel" | "accept" | "token";

/** Pairing on the running UI or MCP server; see the `peer_pairing` command. */
export async function peerPairing(
  target: "ui" | "mcp",
  action: PeerPairingAction,
  body?: Readonly<Record<string, unknown>>,
): Promise<unknown> {
  if (!isTauriRuntime()) {
    throw new Error("Pairing needs the desktop app runtime.");
  }
  return invoke<unknown>("peer_pairing", { target, action, body: body ?? null });
}

export async function applyAppSettings(settings: AppSettings): Promise<RuntimeAppState> {
  if (!isTauriRuntime()) {
    return {
      startupPhase: "ready",
      settings,
      uiSidecarReady: settings.uiEnabled,
      mcpSidecarReady: settings.mcpEnabled,
      activeUiHttpUrl: settings.uiEnabled ? `http://127.0.0.1:${settings.uiPort}` : null,
      activeUiBridgeUrl: settings.uiEnabled
        ? `ws://127.0.0.1:${settings.uiPort}/?token=${encodeURIComponent(settings.uiToken.trim())}`
        : null,
      activeMcpHttpUrl: settings.mcpEnabled ? `http://127.0.0.1:${settings.mcpPort}/mcp` : null,
      activeMcpBridgeUrl: settings.mcpEnabled
        ? `ws://127.0.0.1:${settings.mcpPort}/?token=${encodeURIComponent(settings.mcpToken.trim())}`
        : null,
      lastError: null,
    };
  }
  return invoke<RuntimeAppState>("apply_settings", { settings });
}

export async function openInEditor(location: {
  file: string;
  line: number;
  column: number;
  origin?: string;
}): Promise<void> {
  if (!isTauriRuntime()) throw new Error("Opening an editor requires the desktop app.");
  await invoke<void>("open_in_editor", { location });
}

export async function saveExportJsonFile(filename: string, content: string): Promise<boolean> {
  if (!isTauriRuntime()) {
    const blob = new Blob([content], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    URL.revokeObjectURL(url);
    return true;
  }
  return invoke<boolean>("save_json_file", { filename, content });
}

export function createTauriProxyFetch(): typeof fetch {
  return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const rawUrl = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const method = (init?.method ?? "GET").toUpperCase();
    const body = typeof init?.body === "string" ? init.body : null;
    const res = await invoke<ProxyApiResponse>("proxy_api", {
      path: rawUrl,
      method,
      body,
    });
    return new Response(res.body, {
      status: res.status,
      headers: {
        "Content-Type": res.contentType || "application/json; charset=utf-8",
      },
    });
  };
}
