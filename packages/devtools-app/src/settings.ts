export type PeerMode =
  | "off"
  | "host-listen"
  | "host-reverse"
  | "consumer-connect"
  | "consumer-listen";

export interface PeerSettings {
  readonly mode: PeerMode;
  readonly listenHost: string;
  readonly listenPort: number;
  readonly remoteUrl: string;
  readonly peerToken: string;
  readonly label: string;
}

export interface PeerStatusInfo {
  readonly mode: PeerMode;
  readonly state: "off" | "listening" | "connecting" | "connected" | "reconnecting" | "error";
  readonly nodeId: string;
  readonly label?: string;
  readonly listenUrl?: string;
  readonly listenPort?: number;
  readonly remoteUrl?: string;
  readonly connectedPeerCount: number;
  readonly remoteSessionCount: number;
  readonly lastError?: string;
  /** The latest pairing offer of a listening peer. */
  readonly pairing?: PeerPairingStatusInfo;
}

export interface PeerPairingStatusInfo {
  readonly state: "waiting" | "paired" | "expired" | "revoked" | "cancelled" | "failed";
  readonly expiresAt: number;
  readonly sas?: string;
  readonly error?: string;
}

export interface RuntimePeerStatus {
  readonly ui: PeerStatusInfo | null;
  readonly mcp: PeerStatusInfo | null;
  readonly uiSidecarReady?: boolean;
  readonly mcpSidecarReady?: boolean;
}

export interface AppSettings {
  readonly editor: "vscode" | "cursor" | "notepad" | "notepad++" | "visualstudio" | "custom";
  readonly editorCommand: string;
  readonly projectRoots: Readonly<Record<string, string>>;
  readonly uiEnabled: boolean;
  readonly mcpEnabled: boolean;
  readonly uiPort: number;
  readonly mcpPort: number;
  readonly uiToken: string;
  readonly mcpToken: string;
  readonly uiPeer: PeerSettings;
  readonly mcpPeer: PeerSettings;
  /** Delayed-block failures in a row after which an IP goes into the block list (FEAT-047). */
  readonly blockAfterDelayedFailures: number;
  /** Failures a Behavon app never causes after which an IP goes into the block list (FEAT-047). */
  readonly blockAfterPermanentFailures: number;
}

/** REVIEW-160: the sidecars start in the background after the window opens. */
export type StartupPhase = "starting" | "ready" | "failed";

export interface RuntimeAppState {
  readonly startupPhase: StartupPhase;
  readonly settings: AppSettings;
  readonly uiSidecarReady: boolean;
  readonly mcpSidecarReady: boolean;
  readonly activeUiHttpUrl: string | null;
  readonly activeUiBridgeUrl: string | null;
  readonly activeMcpHttpUrl: string | null;
  readonly activeMcpBridgeUrl: string | null;
  readonly lastError: string | null;
}

export const DEFAULT_UI_PEER_SETTINGS: PeerSettings = {
  mode: "off",
  listenHost: "0.0.0.0",
  listenPort: 9231,
  remoteUrl: "",
  peerToken: "",
  label: "",
};

export const DEFAULT_MCP_PEER_SETTINGS: PeerSettings = {
  mode: "off",
  listenHost: "0.0.0.0",
  listenPort: 9230,
  remoteUrl: "",
  peerToken: "",
  label: "",
};

export const DEFAULT_APP_SETTINGS: AppSettings = {
  editor: "vscode",
  editorCommand: "",
  projectRoots: {},
  uiEnabled: true,
  mcpEnabled: true,
  uiPort: 9229,
  mcpPort: 9228,
  uiToken: "",
  mcpToken: "",
  uiPeer: DEFAULT_UI_PEER_SETTINGS,
  mcpPeer: DEFAULT_MCP_PEER_SETTINGS,
  blockAfterDelayedFailures: 3,
  blockAfterPermanentFailures: 1,
};

export function isPeerListenMode(mode: PeerMode): boolean {
  return mode === "host-listen" || mode === "consumer-listen";
}

export function isPeerConnectMode(mode: PeerMode): boolean {
  return mode === "host-reverse" || mode === "consumer-connect";
}

export function generateRandomToken(): string {
  const bytes = new Uint8Array(24);
  if (typeof globalThis.crypto !== "undefined" && typeof globalThis.crypto.getRandomValues === "function") {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let base64 = "";
  for (const byte of bytes) {
    base64 += String.fromCharCode(byte);
  }
  return btoa(base64).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function validatePeer(peer: PeerSettings, enabled: boolean, label: string): string | null {
  if (!enabled || peer.mode === "off") return null;
  const tokenLength = peer.peerToken.trim().length;
  // A listener may run without a token and get one by pairing; a token that is set must be long enough.
  if (tokenLength < 8 && !(tokenLength === 0 && isPeerListenMode(peer.mode))) {
    return `${label} peer token must be at least 8 characters long (a listener may leave it empty and pair).`;
  }
  if (isPeerListenMode(peer.mode)) {
    if (!Number.isInteger(peer.listenPort) || peer.listenPort < 1 || peer.listenPort > 65535) {
      return `${label} peer listen port must be an integer between 1 and 65535.`;
    }
  }
  if (isPeerConnectMode(peer.mode)) {
    const trimmed = peer.remoteUrl.trim();
    if (trimmed.length === 0) {
      return `${label} peer remote URL is required.`;
    }
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== "ws:" && parsed.protocol !== "wss:") {
        return `${label} peer remote URL must use ws:// or wss:// scheme.`;
      }
    } catch {
      return `${label} peer remote URL must be a valid ws:// or wss:// URL.`;
    }
  }
  return null;
}

export function validateSettings(draft: AppSettings): string | null {
  if (draft.editor === "custom" && !draft.editorCommand.includes("{file}")) {
    return "The custom editor command must include {file}.";
  }
  const activePorts: Array<{ readonly name: string; readonly port: number }> = [];

  if (draft.uiEnabled) {
    if (!Number.isInteger(draft.uiPort) || draft.uiPort < 1 || draft.uiPort > 65535) {
      return "UI port must be an integer between 1 and 65535.";
    }
    if (draft.uiToken.trim().length < 8) {
      return "UI token must be at least 8 characters long.";
    }
    activePorts.push({ name: "UI port", port: draft.uiPort });
  }
  if (draft.mcpEnabled) {
    if (!Number.isInteger(draft.mcpPort) || draft.mcpPort < 1 || draft.mcpPort > 65535) {
      return "MCP port must be an integer between 1 and 65535.";
    }
    if (draft.mcpToken.trim().length < 8) {
      return "MCP token must be at least 8 characters long.";
    }
    activePorts.push({ name: "MCP port", port: draft.mcpPort });
  }

  for (const count of [draft.blockAfterDelayedFailures, draft.blockAfterPermanentFailures]) {
    if (!Number.isInteger(count) || count < 1 || count > 1_000_000) {
      return "Block counts must be integers between 1 and 1,000,000.";
    }
  }

  const uiPeerErr = validatePeer(draft.uiPeer, draft.uiEnabled, "UI");
  if (uiPeerErr !== null) return uiPeerErr;
  const mcpPeerErr = validatePeer(draft.mcpPeer, draft.mcpEnabled, "MCP");
  if (mcpPeerErr !== null) return mcpPeerErr;

  if (draft.uiEnabled && isPeerListenMode(draft.uiPeer.mode)) {
    activePorts.push({ name: "UI peer listen port", port: draft.uiPeer.listenPort });
  }
  if (draft.mcpEnabled && isPeerListenMode(draft.mcpPeer.mode)) {
    activePorts.push({ name: "MCP peer listen port", port: draft.mcpPeer.listenPort });
  }

  for (let i = 0; i < activePorts.length; i += 1) {
    for (let j = i + 1; j < activePorts.length; j += 1) {
      if (activePorts[i]!.port === activePorts[j]!.port) {
        return `${activePorts[i]!.name} and ${activePorts[j]!.name} must be different (both use port ${activePorts[i]!.port}).`;
      }
    }
  }
  return null;
}

export function buildConnectSnippet(
  settings: AppSettings,
  activeUiBridgeUrl?: string | null,
  activeMcpBridgeUrl?: string | null,
): string {
  const options: string[] = [];
  if (settings.uiEnabled) {
    const uiToken = encodeURIComponent(settings.uiToken.trim());
    const uiHostUrl =
      activeUiBridgeUrl && activeUiBridgeUrl.length > 0
        ? activeUiBridgeUrl
        : `ws://127.0.0.1:${settings.uiPort}/?token=${uiToken}`;
    options.push(`  uiHostUrl: ${JSON.stringify(uiHostUrl)},`);
  }
  if (settings.mcpEnabled) {
    const mcpToken = encodeURIComponent(settings.mcpToken.trim());
    const mcpHostUrl =
      activeMcpBridgeUrl && activeMcpBridgeUrl.length > 0
        ? activeMcpBridgeUrl
        : `ws://127.0.0.1:${settings.mcpPort}/?token=${mcpToken}`;
    options.push(`  mcpHostUrl: ${JSON.stringify(mcpHostUrl)},`);
  }
  options.push(`  reconnect: true,`);

  return [
    `import { connectInspectionBridge } from "behavon/inspector";`,
    ``,
    `connectInspectionBridge({`,
    ...options,
    `});`,
  ].join("\n");
}

export function buildMcpClientConfigJson(settings: AppSettings, activeMcpHttpUrl?: string | null): string {
  const url =
    activeMcpHttpUrl && activeMcpHttpUrl.length > 0
      ? activeMcpHttpUrl
      : `http://127.0.0.1:${settings.mcpPort}/mcp`;
  const config = {
    mcpServers: {
      "behavon-devtools": {
        type: "http",
        url,
        headers: {
          Authorization: `Bearer ${settings.mcpToken.trim()}`,
        },
      },
    },
  };
  return JSON.stringify(config, null, 2);
}

/**
 * Generates ready-to-paste counterpart connection info & standalone CLI command for Listen peer modes.
 */
export function buildCounterpartPeerSnippet(kind: "ui" | "mcp", peer: PeerSettings): string {
  const pkg = kind === "ui" ? "behavon-devtools-ui" : "behavon-devtools-mcp";
  const token = peer.peerToken.trim() || "<peer-token>";
  const targetUrl = `ws://<this-host>:${peer.listenPort}/peer`;
  const counterpartRole = peer.mode === "host-listen" ? "consumer" : "host";
  return [
    `# Counterpart Remote Peer URL: ${targetUrl}`,
    `# Peer Token: ${token}`,
    `npx ${pkg} --peer-role ${counterpartRole} --peer-connect ${targetUrl} --peer-token=${token}`,
  ].join("\n");
}

export function formatPeerStatusBadge(status: PeerStatusInfo | null | undefined): string {
  if (!status || status.state === "off") return "Off";
  if (status.state === "listening") {
    return `Listening :${status.listenPort ?? "?"}`;
  }
  if (status.state === "connected") {
    return `Connected (${status.connectedPeerCount} peer${status.connectedPeerCount === 1 ? "" : "s"})`;
  }
  if (status.state === "reconnecting") return "Reconnecting…";
  if (status.state === "connecting") return "Connecting…";
  return status.lastError ? `Error: ${status.lastError}` : "Error";
}
