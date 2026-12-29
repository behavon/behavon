import {
  BRIDGE_HANDSHAKE_TIMEOUT_MS,
  BRIDGE_PRE_AUTH_MAX_FRAME_BYTES,
  isBridgeProtocolString,
  INSPECTION_BRIDGE_PROTOCOL_V2,
  createBridgePqcClientHandshake,
  createBridgePqcServerHandshake,
  validateBridgeToken,
  type PqcClientFinishMessage,
  type PqcEncryptedFrameMessage,
  type PqcServerFinishMessage,
  type PqcServerHandshake,
  type PqcServerInitMessage,
  type PqcTransportChannel,
} from "./inspection-pqc.js";
import {
  DEFAULT_PEER_PAIRING_TTL_MS,
  PEER_PAIRING_MAX_FAILURES,
  PEER_PAIRING_PATH,
  createPeerSecretInternal,
  formatPeerPairingUri,
  pairWithPeerInternal,
  pairingAddressFor,
  servePeerPairingLink,
  type DevToolsPeerPairingOffer,
  type DevToolsPeerPairingResult,
  type DevToolsPeerPairingStatus,
} from "./devtools-peer-pairing.js";
import type {
  InspectionBridgeProtocolMismatch,
  InspectionBridgeQueryMethod,
  InspectionBridgeSessionStatus,
} from "../inspector.js";

export const DEVTOOLS_PEER_PROTOCOL_V2 = "behavon-devtools-peer/v2" as const;

export type DevToolsPeerMode =
  | "off"
  | "host-listen"
  | "host-reverse"
  | "consumer-connect"
  | "consumer-listen";

export type DevToolsPeerRole = "host" | "consumer";

export interface DevToolsPeerConfig {
  readonly mode: DevToolsPeerMode;
  readonly listenHost?: string;
  readonly listenPort?: number;
  readonly remoteUrl?: string;
  readonly peerToken?: string;
  readonly label?: string;
}

export interface PeerSessionRemoteMeta {
  readonly peerNodeId: string;
  readonly peerLabel?: string;
  readonly remoteSessionId: string;
}

export interface PeerSessionDescriptor {
  readonly sessionId: string;
  readonly kind: "live" | "offline" | "in-process";
  readonly runtimeId: string;
  readonly label?: string;
  readonly connected: boolean;
  readonly createdAt: number;
  readonly status?: InspectionBridgeSessionStatus;
  readonly capabilities?: readonly string[];
  readonly protocolMismatch?: InspectionBridgeProtocolMismatch;
}

export interface DevToolsPeerStatus {
  readonly mode: DevToolsPeerMode;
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
  readonly pairing?: DevToolsPeerPairingStatus;
}

export interface DevToolsPeerSocketLike {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  /** `byteLength` is the received frame size in bytes; without it the text length is used. */
  onMessage(handler: (text: string, byteLength?: number) => void): void;
  /** `code` and `reason` are those of the WebSocket close frame, when the transport knows them. */
  onClose(handler: (code?: number, reason?: string) => void): void;
  onError(handler: (err: Error) => void): void;
  /** Called once the PQC handshake of a `/peer` link completes; lifts pre-authentication limits. */
  markAuthenticated?(): void;
  /**
   * Total bytes the transport has received on this connection, including a frame not yet complete.
   * Keepalive and peer RPC limits count growth here as activity (REVIEW-176).
   */
  bytesReceived?(): number;
}

export interface DevToolsPeerListenerHandle {
  readonly port: number;
  readonly listenUrl: string;
  close(): Promise<void>;
}

export interface DevToolsPeerTransportAdapter {
  listen(options: {
    readonly host: string;
    readonly port: number;
    readonly peerToken: string;
    /** `path` is `/peer` or the pairing path `/peer-pair`. */
    readonly onConnection: (socket: DevToolsPeerSocketLike, info?: { readonly path?: string }) => void;
  }): Promise<DevToolsPeerListenerHandle>;
  connect(options: {
    readonly url: string;
    readonly onOpen: (socket: DevToolsPeerSocketLike) => void;
    readonly onError: (err: Error) => void;
    readonly onClose: (code?: number, reason?: string) => void;
  }): { close(): void };
}

export interface DevToolsPeerHostCallbacks {
  listLocalSessions(): readonly PeerSessionDescriptor[];
  /** Resolved by the host from the local application, never from request parameters. */
  canControlSession?(sessionId: string): boolean;
  queryLocalSession(
    sessionId: string,
    method: InspectionBridgeQueryMethod,
    params: Readonly<Record<string, unknown>>,
  ): Promise<unknown>;
  closeLocalSession(sessionId: string): boolean;
  onRemoteSessionsChanged?: (sessions: readonly RemotePeerSessionRecord[]) => void;
  /**
   * A listening peer paired: store `peerToken` as its peer token. Throwing fails the pairing and
   * keeps the previous token.
   */
  onPeerTokenPaired?: (peerToken: string) => void | Promise<void>;
}

export interface RemotePeerSessionRecord {
  readonly localSessionId: string;
  readonly descriptor: PeerSessionDescriptor;
  readonly remote: PeerSessionRemoteMeta;
}

export interface DevToolsPeerControllerOptions {
  readonly nodeId?: string;
  readonly adapter: DevToolsPeerTransportAdapter;
  readonly callbacks: DevToolsPeerHostCallbacks;
  readonly requestTimeoutMs?: number;
  readonly keepaliveIntervalMs?: number;
  readonly reconnectBaseMs?: number;
  readonly reconnectMaxMs?: number;
}

export interface DevToolsPeerController {
  readonly nodeId: string;
  getStatus(): DevToolsPeerStatus;
  getConfig(): DevToolsPeerConfig;
  reconfigure(next: DevToolsPeerConfig): Promise<DevToolsPeerStatus>;
  notifyLocalSessionsChanged(): void;
  /** Update one known session without rebuilding the session inventory. */
  notifyLocalSessionStatusChanged(sessionId: string, status: InspectionBridgeSessionStatus): void;
  listRemoteSessions(): readonly RemotePeerSessionRecord[];
  queryRemoteSession(
    localSessionId: string,
    method: InspectionBridgeQueryMethod,
    params: Readonly<Record<string, unknown>>,
  ): Promise<unknown>;
  closeRemoteSession(localSessionId: string): Promise<boolean>;
  /**
   * Listening modes: creates a one-time pairing offer (replacing an unused one). `url` is the
   * address the other peer dials; it defaults to the listener URL unless that is a wildcard address.
   */
  startPairing(options?: { readonly url?: string; readonly ttlMs?: number }): DevToolsPeerPairingOffer;
  cancelPairing(): void;
  /** Pairs with the listening peer of `pairingUri`. The caller stores the token and reconfigures. */
  pairWith(pairingUri: string): Promise<DevToolsPeerPairingResult>;
  stop(): Promise<void>;
}

interface PeerHelloMessage {
  readonly protocol: typeof DEVTOOLS_PEER_PROTOCOL_V2;
  readonly kind: "peer-hello";
  readonly nodeId: string;
  readonly label?: string;
  readonly role: DevToolsPeerRole;
}

interface PeerSessionsMessage {
  readonly protocol: typeof DEVTOOLS_PEER_PROTOCOL_V2;
  readonly kind: "peer-sessions";
  readonly sessions: readonly PeerSessionDescriptor[];
}

interface PeerQueryRequestMessage {
  readonly protocol: typeof DEVTOOLS_PEER_PROTOCOL_V2;
  readonly kind: "peer-query-request";
  readonly requestId: number;
  readonly sessionId: string;
  readonly method: InspectionBridgeQueryMethod;
  readonly params?: Readonly<Record<string, unknown>>;
}

interface PeerSessionStatusMessage {
  readonly protocol: typeof DEVTOOLS_PEER_PROTOCOL_V2;
  readonly kind: "peer-session-status";
  readonly sessionId: string;
  readonly status: InspectionBridgeSessionStatus;
}

interface PeerQueryResponseMessage {
  readonly protocol: typeof DEVTOOLS_PEER_PROTOCOL_V2;
  readonly kind: "peer-query-response";
  readonly requestId: number;
  readonly ok: boolean;
  readonly result?: unknown;
  readonly error?: string;
}

interface PeerCloseSessionMessage {
  readonly protocol: typeof DEVTOOLS_PEER_PROTOCOL_V2;
  readonly kind: "peer-close-session";
  readonly requestId: number;
  readonly sessionId: string;
}

interface PeerCloseSessionResponseMessage {
  readonly protocol: typeof DEVTOOLS_PEER_PROTOCOL_V2;
  readonly kind: "peer-close-session-response";
  readonly requestId: number;
  readonly closed: boolean;
}

interface PeerPingMessage {
  readonly protocol: typeof DEVTOOLS_PEER_PROTOCOL_V2;
  readonly kind: "peer-ping";
  readonly ts: number;
}

interface PeerPongMessage {
  readonly protocol: typeof DEVTOOLS_PEER_PROTOCOL_V2;
  readonly kind: "peer-pong";
  readonly ts: number;
}

type PeerInnerMessage =
  | PeerHelloMessage
  | PeerSessionsMessage
  | PeerSessionStatusMessage
  | PeerQueryRequestMessage
  | PeerQueryResponseMessage
  | PeerCloseSessionMessage
  | PeerCloseSessionResponseMessage
  | PeerPingMessage
  | PeerPongMessage;

interface PendingPeerRpc {
  readonly resolve: (value: unknown) => void;
  readonly reject: (reason: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

interface ActivePeerLink {
  readonly id: string;
  readonly socket: DevToolsPeerSocketLike;
  readonly pqcRole: "server" | "client";
  pqcServerHandshake?: PqcServerHandshake;
  pqcClientVerify?: (msg: PqcServerFinishMessage) => PqcTransportChannel;
  pqcClientDestroy?: () => void;
  /** This side's handshake timer closed the link (REVIEW-111). */
  handshakeTimedOut?: boolean;
  pqcChannel?: PqcTransportChannel;
  handshakeTimer?: ReturnType<typeof setTimeout>;
  keepaliveTimer?: ReturnType<typeof setInterval>;
  /** Complete messages received, counted on arrival (REVIEW-176). */
  receivedMessages: number;
  /** Activity mark seen at the last keepalive tick, and ticks since it last changed. */
  keepaliveMark: number;
  idleTicks: number;
  recvQueue: Promise<void>;
  remoteNodeId?: string;
  remoteLabel?: string;
  remoteRole?: DevToolsPeerRole;
  helloComplete: boolean;
  remoteSessions: Map<string, PeerSessionDescriptor>;
  pendingRpcs: Map<number, PendingPeerRpc>;
  closed: boolean;
}

const SOCKET_OPEN = 1;
// Added to `requestTimeoutMs` for a peer RPC with nothing received (REVIEW-176).
const PEER_RPC_IDLE_MARGIN_MS = 1000;

function randomNodeId(): string {
  if (typeof globalThis.crypto !== "undefined" && typeof globalThis.crypto.randomUUID === "function") {
    return globalThis.crypto.randomUUID().slice(0, 8);
  }
  return Math.random().toString(36).slice(2, 10);
}

const PEER_CLOSE_REASON_MAX_BYTES = 123;

// A WebSocket close reason holds at most 123 UTF-8 bytes; `ws` throws on a longer one and leaves the socket open.
function truncatePeerCloseReason(reason: string): string {
  // A UTF-16 code unit encodes to at most three UTF-8 bytes.
  if (reason.length * 3 <= PEER_CLOSE_REASON_MAX_BYTES) return reason;
  let bytes = 0;
  let end = 0;
  for (const char of reason) {
    const codePoint = char.codePointAt(0)!;
    const size = codePoint < 0x80 ? 1 : codePoint < 0x800 ? 2 : codePoint < 0x10000 ? 3 : 4;
    if (bytes + size > PEER_CLOSE_REASON_MAX_BYTES) break;
    bytes += size;
    end += char.length;
  }
  return reason.slice(0, end);
}

function closePeerSocket(socket: DevToolsPeerSocketLike, code: number, reason: string): void {
  try {
    socket.close(code, truncatePeerCloseReason(reason));
  } catch {
    // Ignore.
  }
}

export function isPeerListenMode(mode: DevToolsPeerMode): boolean {
  return mode === "host-listen" || mode === "consumer-listen";
}

export function isPeerConnectMode(mode: DevToolsPeerMode): boolean {
  return mode === "host-reverse" || mode === "consumer-connect";
}

function isPeerSessionDescriptor(item: unknown): item is PeerSessionDescriptor {
  if (typeof item !== "object" || item === null) return false;
  const value = item as Record<string, unknown>;
  return typeof value.sessionId === "string" && value.sessionId.length > 0 &&
    typeof value.kind === "string" &&
    typeof value.runtimeId === "string" &&
    (value.label === undefined || typeof value.label === "string") &&
    (value.capabilities === undefined ||
      (Array.isArray(value.capabilities) && value.capabilities.every((entry) => typeof entry === "string")));
}

export function getPeerRoleForMode(mode: DevToolsPeerMode): DevToolsPeerRole | null {
  if (mode === "host-listen" || mode === "host-reverse") return "host";
  if (mode === "consumer-connect" || mode === "consumer-listen") return "consumer";
  return null;
}

export function preparePeerConnectUrl(rawUrl: string, peerToken: string): string {
  validateBridgeToken(peerToken);
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== "ws:" && parsed.protocol !== "wss:") {
    throw new RangeError(`Peer connect URL must use ws:// or wss:// scheme (got '${parsed.protocol}')`);
  }
  if (!parsed.pathname || parsed.pathname === "/") {
    parsed.pathname = "/peer";
  }
  parsed.searchParams.delete("token");
  parsed.searchParams.delete("tokenId");
  return parsed.toString();
}

export function validatePeerConfig(config: DevToolsPeerConfig): void {
  const mode = config.mode;
  if (mode === "off") return;
  if (
    mode !== "host-listen" &&
    mode !== "host-reverse" &&
    mode !== "consumer-connect" &&
    mode !== "consumer-listen"
  ) {
    throw new RangeError(`Unsupported peer mode: ${String(mode)}`);
  }
  const token = config.peerToken?.trim() ?? "";
  // A listener may start without a token and get one by pairing.
  if (!(isPeerListenMode(mode) && token.length === 0)) validateBridgeToken(token);
  if (isPeerListenMode(mode)) {
    const port = config.listenPort;
    if (port === undefined || !Number.isInteger(port) || port < 0 || port > 65535) {
      throw new RangeError(`Invalid peer listenPort: ${String(port)}`);
    }
  }
  if (isPeerConnectMode(mode)) {
    const url = config.remoteUrl?.trim() ?? "";
    if (url.length === 0) {
      throw new RangeError("Peer remoteUrl is required for connect modes");
    }
    const parsed = new URL(url);
    if (parsed.protocol !== "ws:" && parsed.protocol !== "wss:") {
      throw new RangeError("Peer remoteUrl must use ws:// or wss:// scheme");
    }
  }
}

export function createDevToolsPeerController(
  options: DevToolsPeerControllerOptions,
): DevToolsPeerController {
  const nodeId = options.nodeId ?? `node-${randomNodeId()}`;
  const requestTimeoutMs = options.requestTimeoutMs ?? 5000;
  const keepaliveIntervalMs = options.keepaliveIntervalMs ?? 15_000;
  const reconnectBaseMs = options.reconnectBaseMs ?? 1000;
  const reconnectMaxMs = options.reconnectMaxMs ?? 15_000;

  let currentConfig: DevToolsPeerConfig = { mode: "off" };
  let activeListener: DevToolsPeerListenerHandle | undefined;
  let activeDialHandle: { close(): void } | undefined;
  let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  let reconnectAttempts = 0;
  /** A dial the listener refused before authentication (BUG-207); cleared by applyConfig. */
  let dialRefused = false;
  let lastError: string | undefined;
  let nextLinkSeq = 1;
  let nextRpcId = 1;
  let generation = 0;

  const links = new Map<string, ActivePeerLink>();

  interface PairingOfferState {
    readonly secret: string;
    readonly expiresAt: number;
    failures: number;
    busy: boolean;
  }
  let pairingOffer: PairingOfferState | undefined;
  let pairingStatus: DevToolsPeerPairingStatus | undefined;

  const endPairingOffer = (state: DevToolsPeerPairingStatus["state"], extra?: { readonly sas?: string; readonly error?: string }): void => {
    if (pairingOffer === undefined) return;
    pairingStatus = Object.freeze({ state, expiresAt: pairingOffer.expiresAt, ...extra });
    pairingOffer = undefined;
  };

  const acceptPairingConnection = (socket: DevToolsPeerSocketLike): void => {
    const offer = pairingOffer;
    if (offer !== undefined && offer.expiresAt <= Date.now()) endPairingOffer("expired");
    if (pairingOffer === undefined) {
      try {
        socket.close(1008, "No pairing offer is open");
      } catch {
        // Ignore.
      }
      return;
    }
    const active = pairingOffer;
    // The offer is held only by a connection that proved the secret, so one that proves nothing blocks no one.
    let holdsOffer = false;
    servePeerPairingLink({
      socket,
      secret: active.secret,
      onHandshakeFailed: () => {
        active.failures += 1;
      },
      onAuthenticated: () => {
        if (pairingOffer !== active) return "No pairing offer is open";
        if (active.busy) return "Another pairing is in progress";
        active.busy = true;
        holdsOffer = true;
        return undefined;
      },
      commit: async (peerToken) => {
        if (pairingOffer !== active) throw new Error("The pairing offer was cancelled");
        await options.callbacks.onPeerTokenPaired?.(peerToken);
        // Connections already authenticated keep running; new ones need the new token.
        currentConfig = Object.freeze({ ...currentConfig, peerToken });
      },
      onDone: (result) => {
        if (holdsOffer) active.busy = false;
        if (pairingOffer !== active) return;
        if (result.ok) endPairingOffer("paired", { sas: result.sas });
        // A connection that holds the offer may be storing the token; it ends the offer itself.
        else if (active.busy) return;
        else if (active.failures >= PEER_PAIRING_MAX_FAILURES) endPairingOffer("revoked", { error: result.error });
        else pairingStatus = Object.freeze({ state: "waiting", expiresAt: active.expiresAt, error: result.error });
      },
    });
  };

  const collectRemoteSessions = (): RemotePeerSessionRecord[] => {
    const out: RemotePeerSessionRecord[] = [];
    for (const link of links.values()) {
      if (!link.helloComplete || link.remoteRole !== "host" || link.remoteNodeId === undefined) {
        continue;
      }
      for (const desc of link.remoteSessions.values()) {
        const localSessionId = `remote:${link.remoteNodeId}:${desc.sessionId}`;
        out.push(
          Object.freeze({
            localSessionId,
            descriptor: desc,
            remote: Object.freeze({
              peerNodeId: link.remoteNodeId,
              ...(link.remoteLabel !== undefined ? { peerLabel: link.remoteLabel } : {}),
              remoteSessionId: desc.sessionId,
            }),
          }),
        );
      }
    }
    return out;
  };

  const emitRemoteSessionsChanged = (): void => {
    options.callbacks.onRemoteSessionsChanged?.(collectRemoteSessions());
  };

  const sendEncrypted = (link: ActivePeerLink, message: PeerInnerMessage): void => {
    if (link.closed || link.pqcChannel === undefined || !link.pqcChannel.established) {
      throw new Error("Peer PQC channel is not established");
    }
    const frame = link.pqcChannel.encrypt(JSON.stringify(message));
    link.socket.send(JSON.stringify(frame));
  };

  const pushLocalSessionsToLink = (link: ActivePeerLink): void => {
    if (link.closed || !link.helloComplete || getPeerRoleForMode(currentConfig.mode) !== "host") {
      return;
    }
    const localSessions = options.callbacks.listLocalSessions();
    try {
      sendEncrypted(link, {
        protocol: DEVTOOLS_PEER_PROTOCOL_V2,
        kind: "peer-sessions",
        sessions: localSessions,
      });
    } catch {
      // Ignore send errors on closing link.
    }
  };

  const cleanupLink = (link: ActivePeerLink, reason: string): void => {
    if (link.closed) return;
    link.closed = true;
    links.delete(link.id);
    if (link.handshakeTimer !== undefined) {
      clearTimeout(link.handshakeTimer);
      link.handshakeTimer = undefined;
    }
    if (link.keepaliveTimer !== undefined) {
      clearInterval(link.keepaliveTimer);
      link.keepaliveTimer = undefined;
    }
    link.pqcServerHandshake?.destroy();
    link.pqcServerHandshake = undefined;
    link.pqcClientDestroy?.();
    link.pqcClientDestroy = undefined;
    link.pqcClientVerify = undefined;
    link.pqcChannel?.destroy();
    link.pqcChannel = undefined;

    for (const [id, pending] of link.pendingRpcs) {
      clearTimeout(pending.timer);
      pending.reject(new Error(reason));
      link.pendingRpcs.delete(id);
    }

    const hadRemoteSessions = link.remoteSessions.size > 0;
    link.remoteSessions.clear();
    if (hadRemoteSessions) {
      emitRemoteSessionsChanged();
    }
  };

  // Grows whenever anything arrives on the link: both terms only increase.
  const activityMark = (link: ActivePeerLink): number =>
    link.receivedMessages + (link.socket.bytesReceived?.() ?? 0);

  const startKeepalive = (link: ActivePeerLink): void => {
    if (keepaliveIntervalMs <= 0) return;
    link.keepaliveMark = activityMark(link);
    link.idleTicks = 0;
    link.keepaliveTimer = setInterval(() => {
      if (link.closed || link.pqcChannel === undefined) return;
      // A link is dead when nothing at all came in for two whole intervals: no message (the other
      // side's ping included) and no transport bytes, so a long frame still crossing keeps it (REVIEW-176).
      const mark = activityMark(link);
      if (mark !== link.keepaliveMark) {
        link.keepaliveMark = mark;
        link.idleTicks = 0;
      } else {
        link.idleTicks += 1;
      }
      if (link.idleTicks >= 2) {
        try {
          link.socket.close(1001, "Peer keepalive timeout");
        } catch {
          // Ignore.
        }
        cleanupLink(link, "Peer keepalive timed out");
        return;
      }
      try {
        sendEncrypted(link, {
          protocol: DEVTOOLS_PEER_PROTOCOL_V2,
          kind: "peer-ping",
          ts: Date.now(),
        });
      } catch {
        cleanupLink(link, "Peer keepalive send failed");
      }
    }, keepaliveIntervalMs);
  };

  const onPqcEstablished = (link: ActivePeerLink, channel: PqcTransportChannel): void => {
    link.socket.markAuthenticated?.();
    if (link.handshakeTimer !== undefined) {
      clearTimeout(link.handshakeTimer);
      link.handshakeTimer = undefined;
    }
    if (link.closed || link.socket.readyState !== SOCKET_OPEN) {
      channel.destroy();
      return;
    }
    link.pqcChannel = channel;
    const localRole = getPeerRoleForMode(currentConfig.mode);
    if (localRole === null) {
      link.socket.close(1000, "Peer disabled");
      cleanupLink(link, "Peer disabled");
      return;
    }
    const label = currentConfig.label?.trim();
    sendEncrypted(link, {
      protocol: DEVTOOLS_PEER_PROTOCOL_V2,
      kind: "peer-hello",
      nodeId,
      ...(label && label.length > 0 ? { label } : {}),
      role: localRole,
    });
    startKeepalive(link);
  };

  const handleInnerMessage = async (link: ActivePeerLink, msg: PeerInnerMessage): Promise<void> => {
    if (msg.kind === "peer-ping") {
      try {
        sendEncrypted(link, {
          protocol: DEVTOOLS_PEER_PROTOCOL_V2,
          kind: "peer-pong",
          ts: msg.ts,
        });
      } catch {
        // Ignore.
      }
      return;
    }

    if (msg.kind === "peer-pong") {
      // Counted as activity on arrival, like any other message (REVIEW-176).
      return;
    }

    if (msg.kind === "peer-hello") {
      const localRole = getPeerRoleForMode(currentConfig.mode);
      const validRemoteRole = msg.role === "host" || msg.role === "consumer";
      const validNodeId = typeof msg.nodeId === "string" && msg.nodeId.trim().length > 0;
      if (!validRemoteRole || !validNodeId || localRole === null || msg.role === localRole) {
        lastError = !validRemoteRole || !validNodeId
          ? "Invalid peer-hello payload"
          : `Incompatible peer role: local=${String(localRole)}, remote=${msg.role}`;
        try {
          link.socket.close(1008, lastError);
        } catch {
          // Ignore.
        }
        cleanupLink(link, lastError);
        return;
      }
      for (const existing of [...links.values()]) {
        if (existing !== link && existing.remoteNodeId === msg.nodeId) {
          try {
            existing.socket.close(1000, "Superseded by reconnected peer");
          } catch {
            // Ignore.
          }
          cleanupLink(existing, "Superseded by reconnected peer");
        }
      }
      link.remoteNodeId = msg.nodeId;
      link.remoteLabel = msg.label;
      link.remoteRole = msg.role;
      link.helloComplete = true;
      lastError = undefined;
      reconnectAttempts = 0;

      if (localRole === "host") {
        pushLocalSessionsToLink(link);
      }
      return;
    }

    if (!link.helloComplete) {
      try {
        link.socket.close(1008, "Expected peer-hello first");
      } catch {
        // Ignore.
      }
      cleanupLink(link, "Expected peer-hello first");
      return;
    }

    if (msg.kind === "peer-sessions") {
      if (getPeerRoleForMode(currentConfig.mode) !== "consumer") return;
      // Not our form: a Behavon host does not send this, so the link is closed and nothing is kept.
      if (!Array.isArray(msg.sessions) || !msg.sessions.every(isPeerSessionDescriptor)) {
        lastError = "Invalid peer-sessions payload";
        try {
          link.socket.close(1008, lastError);
        } catch {
          // Ignore.
        }
        cleanupLink(link, lastError);
        return;
      }
      link.remoteSessions.clear();
      for (const item of msg.sessions) link.remoteSessions.set(item.sessionId, item);
      emitRemoteSessionsChanged();
      return;
    }

    if (msg.kind === "peer-session-status") {
      if (getPeerRoleForMode(currentConfig.mode) !== "consumer") return;
      const previous = link.remoteSessions.get(msg.sessionId);
      if (previous !== undefined && typeof msg.status === "object" && msg.status !== null) {
        link.remoteSessions.set(msg.sessionId, { ...previous, status: msg.status });
      }
      return;
    }

    if (msg.kind === "peer-query-request") {
      if (getPeerRoleForMode(currentConfig.mode) !== "host") return;
      void (async () => {
        try {
          if ((msg.method === "control" || msg.method === "dispatchSignal" ||
            (msg.method === "inspectObject" && msg.params?.evaluateGetterKey !== undefined)) &&
            options.callbacks.canControlSession?.(msg.sessionId) !== true) {
            throw new Error("Remote peer is read-only. The application must enable allowPeerControl.");
          }
          const result = await options.callbacks.queryLocalSession(
            msg.sessionId,
            msg.method,
            msg.params ?? {},
          );
          if (link.closed) return;
          sendEncrypted(link, {
            protocol: DEVTOOLS_PEER_PROTOCOL_V2,
            kind: "peer-query-response",
            requestId: msg.requestId,
            ok: true,
            result,
          });
        } catch (err: unknown) {
          if (link.closed) return;
          const errMsg = err instanceof Error ? err.message : String(err);
          try {
            sendEncrypted(link, {
              protocol: DEVTOOLS_PEER_PROTOCOL_V2,
              kind: "peer-query-response",
              requestId: msg.requestId,
              ok: false,
              error: errMsg,
            });
          } catch {
            // Ignore send errors on closed socket.
          }
        }
      })();
      return;
    }

    if (msg.kind === "peer-query-response") {
      const pending = link.pendingRpcs.get(msg.requestId);
      if (pending === undefined) return;
      link.pendingRpcs.delete(msg.requestId);
      clearTimeout(pending.timer);
      if (msg.ok) {
        pending.resolve(msg.result);
      } else {
        pending.reject(new Error(msg.error ?? "Remote peer query failed"));
      }
      return;
    }

    if (msg.kind === "peer-close-session") {
      if (getPeerRoleForMode(currentConfig.mode) !== "host") return;
      const closed = options.callbacks.canControlSession?.(msg.sessionId) === true &&
        options.callbacks.closeLocalSession(msg.sessionId);
      try {
        sendEncrypted(link, {
          protocol: DEVTOOLS_PEER_PROTOCOL_V2,
          kind: "peer-close-session-response",
          requestId: msg.requestId,
          closed,
        });
      } catch {
        // Ignore.
      }
      if (closed) {
        controller.notifyLocalSessionsChanged();
      }
      return;
    }

    if (msg.kind === "peer-close-session-response") {
      const pending = link.pendingRpcs.get(msg.requestId);
      if (pending === undefined) return;
      link.pendingRpcs.delete(msg.requestId);
      clearTimeout(pending.timer);
      pending.resolve(msg.closed);
    }
  };

  const attachLink = (
    socket: DevToolsPeerSocketLike,
    pqcRole: "server" | "client",
    peerToken: string,
    onDisconnected?: (close: {
      readonly code?: number;
      readonly reason?: string;
      readonly authenticated: boolean;
      readonly handshakeTimedOut: boolean;
    }) => void,
  ): ActivePeerLink => {
    const link: ActivePeerLink = {
      id: `peer-link-${nextLinkSeq++}`,
      socket,
      pqcRole,
      receivedMessages: 0,
      keepaliveMark: 0,
      idleTicks: 0,
      recvQueue: Promise.resolve(),
      helloComplete: false,
      remoteSessions: new Map(),
      pendingRpcs: new Map(),
      closed: false,
    };
    links.set(link.id, link);

    link.handshakeTimer = setTimeout(() => {
      link.handshakeTimer = undefined;
      if (link.pqcChannel === undefined) {
        lastError = "Peer PQC handshake timed out";
        link.handshakeTimedOut = true;
        try {
          socket.close(1008, lastError);
        } catch {
          // Ignore.
        }
        cleanupLink(link, lastError);
      }
    }, BRIDGE_HANDSHAKE_TIMEOUT_MS);

    if (pqcRole === "server") {
      const serverHandshake = createBridgePqcServerHandshake(peerToken);
      link.pqcServerHandshake = serverHandshake;
      try {
        socket.send(JSON.stringify(serverHandshake.serverInit));
      } catch {
        cleanupLink(link, "Failed sending peer PQC server init");
        return link;
      }
    }

    const handleRawText = async (text: string, byteLength?: number): Promise<void> => {
      if (link.closed) return;
      if (link.pqcChannel === undefined && (byteLength ?? text.length) > BRIDGE_PRE_AUTH_MAX_FRAME_BYTES) {
        lastError = "Peer frame too large before authentication";
        closePeerSocket(socket, 1009, lastError);
        cleanupLink(link, lastError);
        return;
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = undefined;
      }
      if (typeof parsed !== "object" || parsed === null) {
        // Before authentication a frame that is not a JSON object is not a Behavon peer (FEAT-047).
        if (link.pqcChannel === undefined) {
          lastError = "Peer protocol not recognized";
          closePeerSocket(socket, 1008, lastError);
          cleanupLink(link, lastError);
        }
        return;
      }
      const outer = parsed as { protocol?: unknown; kind?: unknown };
      if (outer.protocol !== INSPECTION_BRIDGE_PROTOCOL_V2) {
        // Only a Behavon protocol string is quoted back; anything else is not a Behavon peer (REVIEW-113).
        lastError = isBridgeProtocolString(outer.protocol)
          ? `Peer protocol mismatch: expected '${INSPECTION_BRIDGE_PROTOCOL_V2}', got '${outer.protocol}'`
          : "Peer protocol not recognized";
        closePeerSocket(socket, 1008, lastError);
        cleanupLink(link, lastError);
        return;
      }

      if (link.pqcChannel === undefined) {
        if (pqcRole === "server") {
          if (outer.kind !== "pqc-client-finish" || link.pqcServerHandshake === undefined) {
            socket.close(1008, "PQC handshake required");
            cleanupLink(link, "PQC handshake required");
            return;
          }
          try {
            const { serverFinish, channel } = await link.pqcServerHandshake.processClientFinish(
              outer as PqcClientFinishMessage,
            );
            link.pqcServerHandshake = undefined;
            if (link.closed || socket.readyState !== SOCKET_OPEN) {
              channel.destroy();
              return;
            }
            socket.send(JSON.stringify(serverFinish));
            onPqcEstablished(link, channel);
          } catch {
            lastError = "Peer PQC handshake authentication failed";
            try {
              socket.close(1008, lastError);
            } catch {
              // Ignore.
            }
            cleanupLink(link, lastError);
          }
          return;
        }

        // pqcRole === "client"
        if (outer.kind === "pqc-server-init" && link.pqcClientVerify === undefined) {
          try {
            const clientHandshake = createBridgePqcClientHandshake(peerToken);
            const pending = await clientHandshake.processServerInit(outer as PqcServerInitMessage);
            if (link.closed || socket.readyState !== SOCKET_OPEN) {
              pending.destroy();
              return;
            }
            link.pqcClientVerify = pending.verifyServerFinish;
            link.pqcClientDestroy = pending.destroy;
            socket.send(JSON.stringify(pending.clientFinish));
          } catch {
            lastError = "Peer PQC client handshake failed";
            try {
              socket.close(1008, lastError);
            } catch {
              // Ignore.
            }
            cleanupLink(link, lastError);
          }
          return;
        }
        if (outer.kind === "pqc-server-finish" && link.pqcClientVerify !== undefined) {
          try {
            const verify = link.pqcClientVerify;
            link.pqcClientVerify = undefined;
            link.pqcClientDestroy = undefined;
            const channel = verify(outer as PqcServerFinishMessage);
            onPqcEstablished(link, channel);
          } catch {
            lastError = "Peer PQC server authentication failed";
            try {
              socket.close(1008, lastError);
            } catch {
              // Ignore.
            }
            cleanupLink(link, lastError);
          }
          return;
        }
        socket.close(1008, "Unexpected peer handshake message");
        cleanupLink(link, "Unexpected peer handshake message");
        return;
      }

      if (outer.kind !== "pqc-frame") {
        socket.close(1008, "Expected encrypted PQC frame");
        cleanupLink(link, "Expected encrypted PQC frame");
        return;
      }

      let innerText: string;
      try {
        innerText = link.pqcChannel.decrypt(outer as PqcEncryptedFrameMessage);
      } catch {
        lastError = "Peer PQC frame decryption or sequence check failed";
        try {
          socket.close(1008, lastError);
        } catch {
          // Ignore.
        }
        cleanupLink(link, lastError);
        return;
      }

      let innerParsed: unknown;
      try {
        innerParsed = JSON.parse(innerText);
      } catch {
        return;
      }
      if (typeof innerParsed !== "object" || innerParsed === null) return;
      const inner = innerParsed as Partial<PeerInnerMessage>;
      if (inner.protocol !== DEVTOOLS_PEER_PROTOCOL_V2 || typeof inner.kind !== "string") {
        lastError = `Unexpected inner peer protocol: ${String(inner.protocol)}`;
        closePeerSocket(socket, 1008, lastError);
        cleanupLink(link, lastError);
        return;
      }
      await handleInnerMessage(link, inner as PeerInnerMessage);
    };

    socket.onMessage((text, byteLength) => {
      link.receivedMessages += 1;
      link.recvQueue = link.recvQueue.then(() => handleRawText(text, byteLength)).catch(() => {
        // Isolate per-message errors.
      });
    });
    socket.onClose((code, reason) => {
      const authenticated = link.pqcChannel !== undefined;
      cleanupLink(link, "Peer connection closed");
      onDisconnected?.({ code, reason, authenticated, handshakeTimedOut: link.handshakeTimedOut === true });
    });
    socket.onError((err) => {
      lastError = err.message;
    });
    return link;
  };

  const stopActiveTransport = async (): Promise<void> => {
    generation += 1;
    endPairingOffer("cancelled");
    if (reconnectTimer !== undefined) {
      clearTimeout(reconnectTimer);
      reconnectTimer = undefined;
    }
    if (activeDialHandle !== undefined) {
      const handle = activeDialHandle;
      activeDialHandle = undefined;
      try {
        handle.close();
      } catch {
        // Ignore.
      }
    }
    for (const link of [...links.values()]) {
      try {
        link.socket.close(1000, "Peer stopping");
      } catch {
        // Ignore.
      }
      cleanupLink(link, "Peer stopped");
    }
    if (activeListener !== undefined) {
      const listener = activeListener;
      activeListener = undefined;
      await listener.close();
    }
  };

  const startOutboundDial = (gen: number, config: DevToolsPeerConfig): void => {
    if (gen !== generation || !isPeerConnectMode(config.mode)) return;
    const peerToken = config.peerToken!.trim();
    const wireUrl = preparePeerConnectUrl(config.remoteUrl!.trim(), peerToken);

    const scheduleReconnect = (): void => {
      if (gen !== generation || !isPeerConnectMode(currentConfig.mode)) return;
      if (reconnectTimer !== undefined) return;
      const delay = Math.min(reconnectBaseMs * 2 ** reconnectAttempts, reconnectMaxMs);
      reconnectAttempts += 1;
      reconnectTimer = setTimeout(() => {
        reconnectTimer = undefined;
        startOutboundDial(gen, currentConfig);
      }, delay);
    };

    let opened = false;
    activeDialHandle = options.adapter.connect({
      url: wireUrl,
      onOpen: (socket) => {
        if (gen !== generation) {
          socket.close(1000, "Stale dial");
          return;
        }
        opened = true;
        attachLink(socket, "client", peerToken, (close) => {
          // The listener refused this dial before authentication (a wrong token, another version):
          // dialing again gives the same answer and counts toward its block list (BUG-207). The reason
          // stays in `lastError`; applying the configuration again dials again. A handshake timeout, on
          // either side, may pass on the next try, so it dials again with the reason kept (REVIEW-111).
          const timedOut = close.handshakeTimedOut || (close.reason !== undefined && /timed out/i.test(close.reason));
          if (!close.authenticated && close.code === 1008 && timedOut) {
            if (gen !== generation) return;
            lastError = close.reason !== undefined && close.reason.length > 0 ? close.reason : "Peer PQC handshake timed out";
            scheduleReconnect();
            return;
          }
          if (!close.authenticated && close.code === 1008) {
            if (gen !== generation) return;
            dialRefused = true;
            lastError = close.reason !== undefined && close.reason.length > 0
              ? close.reason
              : "The peer refused the connection";
            return;
          }
          scheduleReconnect();
        });
      },
      onError: (err) => {
        if (gen !== generation) return;
        lastError = err.message;
      },
      onClose: () => {
        if (gen !== generation) return;
        if (!opened) {
          scheduleReconnect();
        }
      },
    });
  };

  const applyConfigInternal = async (next: DevToolsPeerConfig): Promise<void> => {
    const normalized: DevToolsPeerConfig = {
      mode: next.mode,
      ...(next.listenHost !== undefined ? { listenHost: next.listenHost.trim() } : {}),
      ...(next.listenPort !== undefined ? { listenPort: next.listenPort } : {}),
      ...(next.remoteUrl !== undefined ? { remoteUrl: next.remoteUrl.trim() } : {}),
      ...(next.peerToken !== undefined ? { peerToken: next.peerToken.trim() } : {}),
      ...(next.label !== undefined ? { label: next.label.trim() } : {}),
    };
    validatePeerConfig(normalized);

    await stopActiveTransport();
    currentConfig = normalized;
    reconnectAttempts = 0;
    dialRefused = false;
    lastError = undefined;
    const myGen = generation;

    if (normalized.mode === "off") {
      return;
    }

    if (isPeerListenMode(normalized.mode)) {
      const host = normalized.listenHost && normalized.listenHost.length > 0 ? normalized.listenHost : "0.0.0.0";
      const port = normalized.listenPort!;
      const listener = await options.adapter.listen({
        host,
        port,
        peerToken: normalized.peerToken ?? "",
        onConnection: (socket, info) => {
          if (myGen !== generation) {
            socket.close(1000, "Stale listener");
            return;
          }
          if (info?.path === PEER_PAIRING_PATH) {
            acceptPairingConnection(socket);
            return;
          }
          // Read at connection time: pairing replaces the token while the listener runs.
          const token = currentConfig.peerToken ?? "";
          if (token.length === 0) {
            socket.close(1008, "This peer is not paired yet");
            return;
          }
          attachLink(socket, "server", token);
        },
      });
      if (myGen !== generation) {
        try {
          await listener.close();
        } catch {
          // Ignore close errors on stale listener.
        }
        return;
      }
      activeListener = listener;
      return;
    }

    if (isPeerConnectMode(normalized.mode)) {
      startOutboundDial(myGen, normalized);
    }
  };

  const sendPeerRpc = (
    link: ActivePeerLink,
    buildMsg: (requestId: number) => PeerInnerMessage,
  ): Promise<unknown> => {
    if (link.closed || !link.helloComplete || link.pqcChannel === undefined) {
      return Promise.reject(new Error("Remote peer is not connected"));
    }
    const requestId = nextRpcId++;
    return new Promise<unknown>((resolve, reject) => {
      // The limit is time with nothing received, not total time: while the answer (or anything else)
      // keeps arriving the timer is set again (REVIEW-176). The margin covers the host's own
      // `requestTimeoutMs` towards its app plus the trip back.
      const idleLimitMs = requestTimeoutMs + PEER_RPC_IDLE_MARGIN_MS;
      let mark = activityMark(link);
      const onTimer = (): void => {
        const pending = link.pendingRpcs.get(requestId);
        if (pending === undefined) return;
        const now = activityMark(link);
        if (now !== mark && !link.closed) {
          mark = now;
          pending.timer = setTimeout(onTimer, idleLimitMs);
          return;
        }
        link.pendingRpcs.delete(requestId);
        reject(new Error(`Timed out waiting for remote peer RPC #${requestId}`));
      };
      const entry: PendingPeerRpc = { resolve, reject, timer: setTimeout(onTimer, idleLimitMs) };
      link.pendingRpcs.set(requestId, entry);
      try {
        sendEncrypted(link, buildMsg(requestId));
      } catch (err: unknown) {
        clearTimeout(entry.timer);
        link.pendingRpcs.delete(requestId);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  };

  const findLinkForRemoteSession = (
    localSessionId: string,
  ): { readonly link: ActivePeerLink; readonly remoteSessionId: string } | undefined => {
    for (const link of links.values()) {
      if (!link.helloComplete || link.remoteRole !== "host" || link.remoteNodeId === undefined) {
        continue;
      }
      const prefix = `remote:${link.remoteNodeId}:`;
      if (localSessionId.startsWith(prefix)) {
        const remoteSessionId = localSessionId.slice(prefix.length);
        if (link.remoteSessions.has(remoteSessionId)) {
          return { link, remoteSessionId };
        }
      }
    }
    return undefined;
  };

  let configOpQueue: Promise<unknown> = Promise.resolve();
  const enqueueConfigOp = <T>(op: () => Promise<T>): Promise<T> => {
    const run = configOpQueue.then(op, op);
    configOpQueue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  };

  const controller: DevToolsPeerController = {
    nodeId,
    getConfig(): DevToolsPeerConfig {
      return Object.freeze({ ...currentConfig });
    },
    getStatus(): DevToolsPeerStatus {
      if (pairingOffer !== undefined && pairingOffer.expiresAt <= Date.now() && !pairingOffer.busy) {
        endPairingOffer("expired");
      }
      const connectedCount = [...links.values()].filter((l) => l.helloComplete && !l.closed).length;
      const remoteSessionCount = collectRemoteSessions().length;
      let state: DevToolsPeerStatus["state"];
      if (currentConfig.mode === "off") {
        state = "off";
      } else if (connectedCount > 0) {
        state = "connected";
      } else if (isPeerListenMode(currentConfig.mode)) {
        state = activeListener !== undefined ? "listening" : "error";
      } else if (dialRefused) {
        // The listener refused the dial before authentication; nothing redials until the next applyConfig.
        state = "error";
      } else if (reconnectAttempts > 0) {
        state = "reconnecting";
      } else {
        state = "connecting";
      }
      return Object.freeze({
        mode: currentConfig.mode,
        state,
        nodeId,
        ...(currentConfig.label ? { label: currentConfig.label } : {}),
        ...(activeListener !== undefined
          ? { listenUrl: activeListener.listenUrl, listenPort: activeListener.port }
          : {}),
        ...(currentConfig.remoteUrl ? { remoteUrl: currentConfig.remoteUrl } : {}),
        connectedPeerCount: connectedCount,
        remoteSessionCount,
        ...(lastError !== undefined ? { lastError } : {}),
        ...(pairingStatus !== undefined ? { pairing: pairingStatus } : {}),
      });
    },
    reconfigure(next: DevToolsPeerConfig): Promise<DevToolsPeerStatus> {
      return enqueueConfigOp(async () => {
        const prev = currentConfig;
        try {
          await applyConfigInternal(next);
          return controller.getStatus();
        } catch (err: unknown) {
          // Attempt rollback to previous peer config so existing peer isn't lost on e.g. EADDRINUSE.
          try {
            await applyConfigInternal(prev);
          } catch {
            currentConfig = { mode: "off" };
          }
          const message = err instanceof Error ? err.message : String(err);
          lastError = message;
          throw err;
        }
      });
    },
    notifyLocalSessionsChanged(): void {
      if (getPeerRoleForMode(currentConfig.mode) !== "host") return;
      for (const link of links.values()) {
        if (link.helloComplete && link.remoteRole === "consumer") {
          pushLocalSessionsToLink(link);
        }
      }
    },
    notifyLocalSessionStatusChanged(sessionId, status): void {
      if (getPeerRoleForMode(currentConfig.mode) !== "host") return;
      for (const link of links.values()) {
        if (link.helloComplete && link.remoteRole === "consumer") {
          sendEncrypted(link, { protocol: DEVTOOLS_PEER_PROTOCOL_V2, kind: "peer-session-status", sessionId, status });
        }
      }
    },
    listRemoteSessions(): readonly RemotePeerSessionRecord[] {
      return Object.freeze(collectRemoteSessions());
    },
    async queryRemoteSession(
      localSessionId: string,
      method: InspectionBridgeQueryMethod,
      params: Readonly<Record<string, unknown>>,
    ): Promise<unknown> {
      const found = findLinkForRemoteSession(localSessionId);
      if (found === undefined) {
        throw new Error(`Remote session '${localSessionId}' is not connected`);
      }
      const result = await sendPeerRpc(found.link, (requestId) => ({
        protocol: DEVTOOLS_PEER_PROTOCOL_V2,
        kind: "peer-query-request",
        requestId,
        sessionId: found.remoteSessionId,
        method,
        params,
      }));
      // Also recover from older hosts which do not push status changes on ping.
      if ((method === "ping" || method === "control") && typeof result === "object" && result !== null) {
        const previous = found.link.remoteSessions.get(found.remoteSessionId);
        if (previous !== undefined) {
          found.link.remoteSessions.set(found.remoteSessionId, { ...previous, status: result as InspectionBridgeSessionStatus });
        }
      }
      return result;
    },
    async closeRemoteSession(localSessionId: string): Promise<boolean> {
      const found = findLinkForRemoteSession(localSessionId);
      if (found === undefined) return false;
      const result = await sendPeerRpc(found.link, (requestId) => ({
        protocol: DEVTOOLS_PEER_PROTOCOL_V2,
        kind: "peer-close-session",
        requestId,
        sessionId: found.remoteSessionId,
      }));
      return result === true;
    },
    startPairing(pairingOptions?: { readonly url?: string; readonly ttlMs?: number }): DevToolsPeerPairingOffer {
      if (!isPeerListenMode(currentConfig.mode) || activeListener === undefined) {
        throw new Error("Pairing offers are created by a listening peer (host-listen or consumer-listen)");
      }
      const ttlMs = pairingOptions?.ttlMs ?? DEFAULT_PEER_PAIRING_TTL_MS;
      if (!Number.isFinite(ttlMs) || ttlMs < 1000 || ttlMs > 60 * 60_000) {
        throw new RangeError("Pairing ttlMs must be between 1000 and 3600000");
      }
      const url = pairingAddressFor(activeListener.listenUrl, pairingOptions?.url);
      endPairingOffer("cancelled");
      const secret = createPeerSecretInternal();
      const expiresAt = Date.now() + ttlMs;
      pairingOffer = { secret, expiresAt, failures: 0, busy: false };
      pairingStatus = Object.freeze({ state: "waiting", expiresAt });
      return Object.freeze({ pairingUri: formatPeerPairingUri({ url, secret, expiresAt }), expiresAt });
    },
    cancelPairing(): void {
      endPairingOffer("cancelled");
    },
    pairWith(pairingUri: string): Promise<DevToolsPeerPairingResult> {
      return pairWithPeerInternal(options.adapter, pairingUri);
    },
    stop(): Promise<void> {
      return enqueueConfigOp(async () => {
        await stopActiveTransport();
        currentConfig = { mode: "off" };
        lastError = undefined;
      });
    },
  };

  return controller;
}
