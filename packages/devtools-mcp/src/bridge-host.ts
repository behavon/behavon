import { randomBytes } from "node:crypto";
import type { IncomingMessage, Server as HttpServer } from "node:http";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { AddressInfo, Socket } from "node:net";
import type { Duplex } from "node:stream";
import { WebSocketServer, WebSocket } from "ws";
import {
  createBridgeHandshakeRateLimiter,
  createBridgePqcServerHandshake,
  createDevToolsPeerController,
  createOfflineInspectionCollector,
  executeInspectionQuery,
  inspectionBridgeHandshakeTimeoutMs,
  inspectionBridgeMaxFrameBytes,
  inspectionBridgePreAuthMaxFrameBytes,
  inspectionBridgePreAuthMaxTotalBytes,
  isInspectionBridgeProtocolString,
  inspectionQueryCapabilities,
  inspectionBridgeProtocol,
  isSafeBridgeUpgradeUrl,
  validateBridgeToken,
  type DevToolsPeerConfig,
  type DevToolsPeerController,
  type DevToolsPeerPairingOffer,
  type DevToolsPeerStatus,
  type ExportedInspectionSession,
  type InspectionBridgeHelloMessage,
  type InspectionBridgeQueryMethod,
  type InspectionBridgeRequestMessage,
  type InspectionBridgeResponseMessage,
  type InspectionBridgeProtocolMismatch,
  type InspectionBridgeProtocolMismatchMessage,
  type InspectionBridgeSessionStatus,
  type InspectionCollector,
  type PeerSessionDescriptor,
  type PeerSessionRemoteMeta,
  type PqcClientFinishMessage,
  type PqcEncryptedFrameMessage,
  type PqcServerHandshake,
  type PqcTransportChannel,
  type RemotePeerSessionRecord,
} from "behavon/inspector";
import { createConnectionGuard, type ConnectionFailureKind } from "./connection-guard.js";
import { createNodePeerTransportAdapter } from "./peer-transport.js";
import { guardPreAuthBytes } from "./pre-auth-guard.js";
import { resolveListenHost } from "./host-option.js";

export interface DevToolsSessionInfo {
  readonly sessionId: string;
  readonly kind: "live" | "offline" | "in-process";
  readonly runtimeId: string;
  readonly label?: string;
  readonly connected: boolean;
  readonly createdAt: number;
  readonly sourcePath?: string;
  readonly status?: InspectionBridgeSessionStatus;
  readonly capabilities?: readonly string[];
  /** Set when the connected Behavon speaks another bridge protocol version; its queries then fail. */
  readonly protocolMismatch?: InspectionBridgeProtocolMismatch;
  /** Present when this session is proxied from a remote DevTools peer over PQC v2. */
  readonly remote?: PeerSessionRemoteMeta;
}

interface PendingRpcRequest {
  readonly resolve: (value: unknown) => void;
  readonly reject: (reason: Error) => void;
  readonly timer: ReturnType<typeof setTimeout>;
}

function rawDataByteLength(rawData: WebSocket.RawData): number {
  if (Array.isArray(rawData)) return rawData.reduce((sum, part) => sum + part.length, 0);
  return rawData.byteLength;
}

function protocolMismatchMessage(session: { readonly sessionId: string; readonly protocolMismatch?: InspectionBridgeProtocolMismatch }): string {
  const mismatch = session.protocolMismatch;
  return `Live session '${session.sessionId}' uses bridge protocol '${mismatch?.received}' and behavon-devtools-mcp uses '${mismatch?.expected}'. Update behavon or behavon-devtools-mcp so both use the same protocol, then start the app again to connect.`;
}

interface LiveSocketSession {
  readonly kind: "live";
  readonly sessionId: string;
  runtimeId: string;
  label?: string;
  readonly createdAt: number;
  readonly socket: WebSocket;
  status?: InspectionBridgeSessionStatus;
  capabilities?: readonly string[];
  protocolMismatch?: InspectionBridgeProtocolMismatch;
  pqcHandshake?: PqcServerHandshake;
  pqcChannel?: PqcTransportChannel;
  handshakeTimer?: ReturnType<typeof setTimeout>;
  mismatchCloseTimer?: ReturnType<typeof setTimeout>;
  readonly handshakeReady: Promise<void>;
  resolveHandshakeReady?: () => void;
  rejectHandshakeReady?: (err: Error) => void;
  recvQueue: Promise<void>;
  readonly pendingRequests: Map<number, PendingRpcRequest>;
}

interface LocalCollectorSession {
  readonly kind: "offline" | "in-process";
  readonly sessionId: string;
  readonly runtimeId: string;
  readonly label?: string;
  readonly createdAt: number;
  readonly sourcePath?: string;
  readonly collector: InspectionCollector;
  readonly allowControl: boolean;
  readonly allowDispatch: boolean;
  readonly allowPeerControl?: boolean;
}

type ManagedSession = LiveSocketSession | LocalCollectorSession;

export interface BridgeListenOptions {
  readonly host?: string;
  readonly port?: number;
  /**
   * The token an inspected app must present to connect (`?token=` on the bridge URL).
   * Omitted, the bridge makes a random one each time it starts.
   */
  readonly token?: string;
  /**
   * Optional already-listening HTTP server to share the same port via WebSocket `upgrade` on `/`.
   * When provided, `stopBridge()` detaches the upgrade handler and closes only the WebSocketServer.
   */
  readonly httpServer?: HttpServer;
}

export interface BridgeEndpointInfo {
  readonly host: string;
  readonly port: number;
  /** The URL for `connectInspectionBridge({ mcpHostUrl })`, with the token in its query. */
  readonly url: string;
  readonly token: string;
}

export interface DevToolsSessionManagerOptions {
  readonly requestTimeoutMs?: number;
  /** A listening peer paired and now uses `peerToken`; store it. Throwing fails the pairing. */
  readonly onPeerTokenPaired?: (peerToken: string) => void | Promise<void>;
  /**
   * Delayed-block failures in a row (another protocol version, a wrong token, a handshake timeout)
   * after which an IP goes into the block list file. Default 3 (FEAT-047).
   */
  readonly blockAfterDelayedFailures?: number;
  /**
   * Failures of the permanent kind (a first message not in our format, more bytes than the limits
   * before authentication) after which an IP goes into the block list file. Default 1 (FEAT-047).
   */
  readonly blockAfterPermanentFailures?: number;
}

export interface DevToolsPeerPairingAcceptResult {
  readonly status: DevToolsPeerStatus;
  /** Compare with the code the listening peer shows. */
  readonly sas: string;
  readonly peerToken: string;
  readonly remoteUrl: string;
}

export interface DevToolsSessionManager {
  readonly bridgeEndpoint: BridgeEndpointInfo | undefined;
  startBridge(options?: BridgeListenOptions): Promise<BridgeEndpointInfo>;
  stopBridge(): Promise<void>;
  getPeerStatus(): DevToolsPeerStatus;
  configurePeer(config: DevToolsPeerConfig): Promise<DevToolsPeerStatus>;
  /** Listening peers: a one-time pairing URI for the other peer. */
  startPeerPairing(options?: { readonly url?: string; readonly ttlMs?: number }): DevToolsPeerPairingOffer;
  cancelPeerPairing(): DevToolsPeerStatus;
  /** Pairs with the listener of `pairingUri`, then connects to it in the given role with the new token. */
  acceptPeerPairing(input: {
    readonly pairingUri: string;
    readonly role: "host" | "consumer";
    readonly label?: string;
  }): Promise<DevToolsPeerPairingAcceptResult>;
  /** The peer token in use, for an app that stores its own settings. */
  getPeerToken(): string | undefined;
  listSessions(): readonly DevToolsSessionInfo[];
  /** The session a query with this `sessionId` would target (the active session when omitted), without querying it. */
  resolveSession(sessionId?: string): DevToolsSessionInfo;
  setActiveSession(sessionId: string): DevToolsSessionInfo;
  loadOfflineSession(
    session: ExportedInspectionSession,
    options?: { readonly label?: string; readonly sourcePath?: string },
  ): DevToolsSessionInfo;
  loadOfflineSessionFromFile(filePath: string, label?: string): Promise<DevToolsSessionInfo>;
  registerCollectorSession(
    collector: InspectionCollector,
    options?: { readonly runtimeId?: string; readonly label?: string; readonly allowDispatch?: boolean; readonly allowPeerControl?: boolean },
  ): DevToolsSessionInfo;
  closeSession(sessionId: string): boolean;
  query(
    method: InspectionBridgeQueryMethod,
    params?: Readonly<Record<string, unknown>>,
    sessionId?: string,
  ): Promise<{ readonly session: DevToolsSessionInfo; readonly data: unknown }>;
  exportSessionToFile(
    outputPath: string,
    sessionId?: string,
    exclusive?: boolean,
  ): Promise<{
    readonly session: DevToolsSessionInfo;
    readonly outputPath: string;
    readonly modelCount: number;
    readonly eventCount: number;
  }>;
  closeAll(): Promise<void>;
}

function summarizeLocalSession(session: LocalCollectorSession): InspectionBridgeSessionStatus {
  return executeInspectionQuery(
    session.collector,
    "ping",
    {},
    {
      runtimeId: session.runtimeId,
      ...(session.label !== undefined ? { sessionLabel: session.label } : {}),
      allowControl: session.allowControl,
    },
  ) as InspectionBridgeSessionStatus;
}

/** Queries an older bridge may lack, with the hello capability that advertises each. */
const QUERY_CAPABILITY: Readonly<Partial<Record<InspectionBridgeQueryMethod, string>>> = Object.freeze({
  getAnomalies: "anomalies-v1",
  getPendingOperations: "pending-ops-v1",
  getFailureContext: "failure-context-v1",
  getPerformanceProfile: "perf-profile-v1",
  getLongTermStats: "long-term-stats-v1",
  getValueHistory: "value-history-v1",
  getViewDefaults: "view-defaults-v1",
  getHookSites: "hook-sites-v1",
});

/** Throws when a live bridge did not advertise the capability a query needs. */
export function assertQuerySupported(
  method: InspectionBridgeQueryMethod,
  capabilities: readonly string[] | undefined,
): void {
  const capability = QUERY_CAPABILITY[method];
  if (capability === undefined || capabilities?.includes(capability) === true) return;
  throw new Error(
    `This session's bridge does not support ${method} (no '${capability}' capability; the app uses an older behavon). Use get_diagnostics_summary and the history tools instead, or update behavon in the app.`,
  );
}

function localCapabilities(allowDispatch: boolean, allowPeerControl = false): readonly string[] {
  return Object.freeze([
    ...(allowPeerControl ? ["peer-control-v1"] : []),
    ...(allowDispatch ? ["live-handles", "dispatch-signal"] : []),
    ...inspectionQueryCapabilities,
  ]);
}

/** Pairs, then switches the controller to the connecting mode of `role` with the issued token. */
export async function acceptPeerPairingWith(
  controller: DevToolsPeerController,
  input: { readonly pairingUri: string; readonly role: "host" | "consumer"; readonly label?: string },
): Promise<DevToolsPeerPairingAcceptResult> {
  if (input.role !== "host" && input.role !== "consumer") {
    throw new RangeError("Pairing role must be 'host' or 'consumer'");
  }
  const paired = await controller.pairWith(input.pairingUri);
  const label = input.label ?? controller.getConfig().label;
  const status = await controller.reconfigure({
    mode: input.role === "host" ? "host-reverse" : "consumer-connect",
    remoteUrl: paired.remoteUrl,
    peerToken: paired.peerToken,
    ...(label !== undefined && label.length > 0 ? { label } : {}),
  });
  return { status, sas: paired.sas, peerToken: paired.peerToken, remoteUrl: paired.remoteUrl };
}

function toSessionInfo(session: ManagedSession): DevToolsSessionInfo {
  if (session.kind === "live") {
    return Object.freeze({
      sessionId: session.sessionId,
      kind: "live",
      runtimeId: session.runtimeId,
      ...(session.label !== undefined ? { label: session.label } : {}),
      connected: session.socket.readyState === WebSocket.OPEN,
      createdAt: session.createdAt,
      ...(session.status !== undefined ? { status: session.status } : {}),
      ...(session.capabilities !== undefined ? { capabilities: session.capabilities } : {}),
      ...(session.protocolMismatch !== undefined ? { protocolMismatch: session.protocolMismatch } : {}),
    });
  }
  return Object.freeze({
    sessionId: session.sessionId,
    kind: session.kind,
    runtimeId: session.runtimeId,
    ...(session.label !== undefined ? { label: session.label } : {}),
    connected: true,
    createdAt: session.createdAt,
    ...(session.sourcePath !== undefined ? { sourcePath: session.sourcePath } : {}),
    status: summarizeLocalSession(session),
    capabilities: localCapabilities(session.allowDispatch, session.allowPeerControl),
  });
}

function isLoopbackHost(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase();
  return (
    normalized === "127.0.0.1" ||
    normalized === "localhost" ||
    normalized === "::1" ||
    normalized === "[::1]" ||
    normalized === "tauri.localhost"
  );
}

function isAllowedBridgeUpgradeOrigin(req: IncomingMessage, boundHost: string): boolean {
  const origin = req.headers.origin;
  if (origin === undefined) return true;
  if (origin === "tauri://localhost") return true;
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
  if (isLoopbackHost(parsed.hostname)) return true;
  const hostHeader = req.headers.host;
  if (hostHeader !== undefined && (origin === `http://${hostHeader}` || origin === `https://${hostHeader}`)) {
    return true;
  }
  if (!isLoopbackHost(boundHost) && parsed.hostname.toLowerCase() === boundHost.trim().toLowerCase()) {
    return true;
  }
  return false;
}

// Failures and blocks are counted per IP: an Origin header is whatever a non-browser client writes, so
// it cannot tell callers apart (REVIEW-112).
function handshakeRateLimitKey(req: IncomingMessage): string {
  return req.socket.remoteAddress ?? "unknown";
}

function requestOrigin(req: IncomingMessage): string | undefined {
  return typeof req.headers.origin === "string" ? req.headers.origin : undefined;
}

function isAuthenticatedOrLocalSession(session: ManagedSession | undefined): boolean {
  if (session === undefined) return false;
  if (session.kind !== "live") return true;
  return session.pqcChannel !== undefined && session.protocolMismatch === undefined;
}

const MAX_AUTHENTICATED_LIVE_SESSIONS = 64;
const MAX_UNAUTHENTICATED_LIVE_SESSIONS = 8;
const PROTOCOL_MISMATCH_IDLE_CLOSE_MS = 15_000;

export function createDevToolsSessionManager(
  options?: DevToolsSessionManagerOptions,
): DevToolsSessionManager {
  const requestTimeoutMs = options?.requestTimeoutMs ?? 5000;
  const sessions = new Map<string, ManagedSession>();
  let activeSessionId: string | undefined;
  let nextLiveIndex = 1;
  let nextOfflineIndex = 1;
  let nextInProcessIndex = 1;
  let nextRpcRequestId = 1;

  let wss: WebSocketServer | undefined;
  let detachExternalUpgrade: (() => void) | undefined;
  let bridgeEndpoint: BridgeEndpointInfo | undefined;
  let peerController: DevToolsPeerController | undefined;

  const toRemoteSessionInfo = (record: RemotePeerSessionRecord): DevToolsSessionInfo =>
    Object.freeze({
      sessionId: record.localSessionId,
      kind: record.descriptor.kind,
      runtimeId: record.descriptor.runtimeId,
      ...(record.descriptor.label !== undefined ? { label: record.descriptor.label } : {}),
      connected: record.descriptor.connected,
      createdAt: record.descriptor.createdAt,
      ...(record.descriptor.status !== undefined ? { status: record.descriptor.status } : {}),
      ...(record.descriptor.capabilities !== undefined ? { capabilities: record.descriptor.capabilities } : {}),
      ...(record.descriptor.protocolMismatch !== undefined
        ? { protocolMismatch: record.descriptor.protocolMismatch }
        : {}),
      remote: record.remote,
    });

  const notifyPeerLocalSessions = (): void => {
    peerController?.notifyLocalSessionsChanged();
  };

  const rejectAllPending = (session: LiveSocketSession, reason: string): void => {
    for (const [id, pending] of session.pendingRequests) {
      clearTimeout(pending.timer);
      pending.reject(new Error(reason));
      session.pendingRequests.delete(id);
    }
  };

  const removeLiveSession = (session: LiveSocketSession, reason: string): void => {
    if (session.handshakeTimer !== undefined) {
      clearTimeout(session.handshakeTimer);
      session.handshakeTimer = undefined;
    }
    if (session.mismatchCloseTimer !== undefined) {
      clearTimeout(session.mismatchCloseTimer);
      session.mismatchCloseTimer = undefined;
    }
    session.rejectHandshakeReady?.(new Error(reason));
    session.resolveHandshakeReady = undefined;
    session.rejectHandshakeReady = undefined;
    session.pqcHandshake?.destroy();
    session.pqcHandshake = undefined;
    session.pqcChannel?.destroy();
    session.pqcChannel = undefined;
    rejectAllPending(session, reason);
    sessions.delete(session.sessionId);
    if (activeSessionId === session.sessionId) {
      const remaining = [...sessions.values()];
      const preferred = [...remaining].reverse().find((s) => isAuthenticatedOrLocalSession(s));
      activeSessionId = preferred?.sessionId;
    }
    notifyPeerLocalSessions();
  };

  // Only the cap on concurrent handshakes; failures and blocks go to the connection guard.
  const handshakeLimiter = createBridgeHandshakeRateLimiter();
  const connectionGuard = createConnectionGuard({
    ...(options?.blockAfterDelayedFailures !== undefined ? { blockAfterDelayedFailures: options.blockAfterDelayedFailures } : {}),
    ...(options?.blockAfterPermanentFailures !== undefined ? { blockAfterPermanentFailures: options.blockAfterPermanentFailures } : {}),
  });

  const evictExcessUnauthenticatedSessions = (): void => {
    const unauth: LiveSocketSession[] = [];
    for (const s of sessions.values()) {
      if (s.kind === "live" && s.pqcChannel === undefined) {
        unauth.push(s);
      }
    }
    while (unauth.length >= MAX_UNAUTHENTICATED_LIVE_SESSIONS) {
      const victim =
        unauth.find((s) => s.protocolMismatch !== undefined) ?? unauth[0]!;
      const idx = unauth.indexOf(victim);
      if (idx >= 0) unauth.splice(idx, 1);
      removeLiveSession(victim, "Evicted stale unauthenticated bridge socket");
      try {
        victim.socket.close(1013, "Evicted unauthenticated bridge socket");
      } catch {
        // Ignore.
      }
    }
  };

  const handleIncomingConnection = (
    socket: WebSocket,
    bridgeToken: string,
    rateLimitKey?: string,
    netSocket?: Socket,
    origin?: string,
  ): void => {
    if (!handshakeLimiter.tryAcquirePending()) {
      try {
        socket.close(1013, "Too many concurrent handshakes");
      } catch {
        // Ignore.
      }
      return;
    }
    let pendingReleased = false;
    const releasePendingOnce = (): void => {
      if (!pendingReleased) {
        pendingReleased = true;
        handshakeLimiter.releasePending();
      }
    };
    socket.once("close", releasePendingOnce);

    evictExcessUnauthenticatedSessions();

    const sessionId = `live-${nextLiveIndex++}`;
    const pqcHandshake = createBridgePqcServerHandshake(bridgeToken);
    let resolveHandshakeReady!: () => void;
    let rejectHandshakeReady!: (err: Error) => void;
    const handshakeReady = new Promise<void>((resolve, reject) => {
      resolveHandshakeReady = resolve;
      rejectHandshakeReady = reject;
    });
    handshakeReady.catch(() => {
      // Avoid unhandled rejection when a handshake closes without pending RPCs.
    });
    const liveSession: LiveSocketSession = {
      kind: "live",
      sessionId,
      runtimeId: "pending-handshake",
      createdAt: Date.now(),
      socket,
      pqcHandshake,
      handshakeReady,
      resolveHandshakeReady,
      rejectHandshakeReady,
      recvQueue: Promise.resolve(),
      pendingRequests: new Map(),
    };
    // Not made active here: a socket becomes the active session only by its authenticated hello.
    sessions.set(sessionId, liveSession);

    liveSession.handshakeTimer = setTimeout(() => {
      liveSession.handshakeTimer = undefined;
      if (liveSession.pqcChannel === undefined && liveSession.protocolMismatch === undefined) {
        liveSession.pqcHandshake?.destroy();
        liveSession.pqcHandshake = undefined;
        failHandshake("delayed", "PQC handshake timed out");
        releasePendingOnce();
        try {
          socket.close(1008, "PQC handshake timed out");
        } catch {
          // Ignore.
        }
      }
    }, inspectionBridgeHandshakeTimeoutMs);

    try {
      socket.send(JSON.stringify(pqcHandshake.serverInit));
    } catch {
      removeLiveSession(liveSession, "Failed sending PQC server init");
      return;
    }

    let handshakeSucceeded = false;
    // The first frame before authentication, for the connection log (FEAT-046).
    let firstFrame: { readonly text: string; readonly length: number } | undefined;
    const failHandshake = (kind: ConnectionFailureKind, reason: string): void => {
      connectionGuard.fail(kind, {
        port: "bridge",
        ip: rateLimitKey,
        origin,
        reason,
        ...(firstFrame !== undefined ? { sample: firstFrame.text, length: firstFrame.length } : {}),
      });
    };
    // Not a Behavon app (REVIEW-113) or a frame over the pre-authentication limit (REVIEW-174): no
    // session is kept, nothing it sent is stored, and the attempt counts as one handshake failure.
    let rejected = false;
    const rejectSocket = (code: 1008 | 1009, reason: string): void => {
      if (rejected) return;
      rejected = true;
      // Something a Behavon app never sends: the permanent kind (FEAT-047).
      failHandshake("permanent", reason);
      releasePendingOnce();
      removeLiveSession(liveSession, reason);
      try {
        socket.close(code, reason);
      } catch {
        // Ignore.
      }
    };
    // Counts raw bytes so a large frame is cut off before it is complete; lifted on authentication.
    const stopPreAuthGuard =
      netSocket === undefined
        ? (): void => undefined
        : guardPreAuthBytes(netSocket, inspectionBridgePreAuthMaxTotalBytes, () => {
            if (rejected) return;
            rejected = true;
            failHandshake("permanent", "Too many bytes before authentication");
            releasePendingOnce();
            removeLiveSession(liveSession, "Too many bytes before authentication");
            socket.terminate();
          });
    socket.once("close", stopPreAuthGuard);
    const handleMessage = async (rawData: WebSocket.RawData): Promise<void> => {
      if (rejected) return;
      if (liveSession.pqcChannel === undefined && !handshakeSucceeded && firstFrame === undefined) {
        const buf = Array.isArray(rawData) ? Buffer.concat(rawData) : Buffer.from(rawData as Buffer);
        firstFrame = { text: buf.toString("utf8", 0, Math.min(buf.length, 4096)), length: buf.length };
      }
      if (liveSession.pqcChannel === undefined && rawDataByteLength(rawData) > inspectionBridgePreAuthMaxFrameBytes) {
        rejectSocket(1009, "Frame too large before authentication");
        return;
      }
      const text = typeof rawData === "string"
        ? rawData
        : Buffer.isBuffer(rawData)
          ? rawData.toString("utf8")
          : Array.isArray(rawData)
            ? Buffer.concat(rawData).toString("utf8")
            : Buffer.from(rawData).toString("utf8");
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = undefined;
      }
      if (typeof parsed !== "object" || parsed === null) {
        // Before authentication a frame that is not a JSON object is not a Behavon app (FEAT-047).
        if (liveSession.pqcChannel === undefined && !handshakeSucceeded) rejectSocket(1008, "Bridge protocol not recognized");
        return;
      }
      const outer = parsed as { protocol?: unknown; kind?: unknown };
      if (outer.protocol !== inspectionBridgeProtocol) {
        if (!isInspectionBridgeProtocolString(outer.protocol)) {
          rejectSocket(1008, "Bridge protocol not recognized");
          return;
        }
        if (liveSession.handshakeTimer !== undefined) {
          clearTimeout(liveSession.handshakeTimer);
          liveSession.handshakeTimer = undefined;
        }
        liveSession.pqcHandshake?.destroy();
        liveSession.pqcHandshake = undefined;
        releasePendingOnce();
        if (liveSession.protocolMismatch === undefined) {
          // Another version of Behavon: recorded for the warning, and counted like any failed handshake.
          failHandshake("delayed", "Bridge protocol mismatch");
          liveSession.protocolMismatch = Object.freeze({ received: outer.protocol, expected: inspectionBridgeProtocol });
          const mismatchMessage = protocolMismatchMessage(liveSession);
          liveSession.rejectHandshakeReady?.(new Error(mismatchMessage));
          liveSession.resolveHandshakeReady = undefined;
          liveSession.rejectHandshakeReady = undefined;
          rejectAllPending(liveSession, mismatchMessage);
          if (outer.kind !== "protocol-mismatch") {
            const notice: InspectionBridgeProtocolMismatchMessage = {
              protocol: inspectionBridgeProtocol,
              kind: "protocol-mismatch",
              received: outer.protocol,
            };
            socket.send(JSON.stringify(notice));
          }
          const closeTimer = setTimeout(() => {
            liveSession.mismatchCloseTimer = undefined;
            try {
              socket.close(1002, "Bridge protocol mismatch");
            } catch {
              // Ignore.
            }
          }, PROTOCOL_MISMATCH_IDLE_CLOSE_MS);
          closeTimer.unref?.();
          liveSession.mismatchCloseTimer = closeTimer;
        }
        return;
      }

      if (liveSession.pqcChannel === undefined) {
        // After a successful handshake the channel is gone only because this host is closing the socket.
        // Frames still queued behind that close are dropped; they are not failed handshakes.
        if (handshakeSucceeded) return;
        if (outer.kind !== "pqc-client-finish" || liveSession.pqcHandshake === undefined) {
          failHandshake("delayed", "PQC handshake required");
          releasePendingOnce();
          try {
            socket.close(1008, "PQC handshake required");
          } catch {
            // Ignore.
          }
          return;
        }
        try {
          const { serverFinish, channel } = await liveSession.pqcHandshake.processClientFinish(
            outer as PqcClientFinishMessage,
          );
          if (liveSession.handshakeTimer !== undefined) {
            clearTimeout(liveSession.handshakeTimer);
            liveSession.handshakeTimer = undefined;
          }
          liveSession.pqcHandshake = undefined;
          handshakeSucceeded = true;
          connectionGuard.succeed(rateLimitKey);
          releasePendingOnce();
          let authenticatedLiveCount = 0;
          for (const s of sessions.values()) {
            if (s.kind === "live" && s.pqcChannel !== undefined) {
              authenticatedLiveCount += 1;
            }
          }
          if (authenticatedLiveCount >= MAX_AUTHENTICATED_LIVE_SESSIONS) {
            channel.destroy();
            try {
              socket.close(1013, "Maximum concurrent live sessions reached");
            } catch {
              // Ignore.
            }
            return;
          }
          if (socket.readyState !== WebSocket.OPEN) {
            channel.destroy();
            return;
          }
          stopPreAuthGuard();
          liveSession.pqcChannel = channel;
          liveSession.resolveHandshakeReady?.();
          liveSession.resolveHandshakeReady = undefined;
          liveSession.rejectHandshakeReady = undefined;
          socket.send(JSON.stringify(serverFinish));
        } catch {
          liveSession.pqcHandshake?.destroy();
          liveSession.pqcHandshake = undefined;
          failHandshake("delayed", "PQC handshake authentication failed");
          releasePendingOnce();
          try {
            socket.close(1008, "PQC handshake authentication failed");
          } catch {
            // Ignore.
          }
        }
        return;
      }

      if (outer.kind !== "pqc-frame") {
        try {
          socket.close(1008, "Expected encrypted PQC frame");
        } catch {
          // Ignore.
        }
        return;
      }
      let innerText: string;
      try {
        innerText = liveSession.pqcChannel.decrypt(outer as PqcEncryptedFrameMessage);
      } catch {
        liveSession.pqcChannel.destroy();
        liveSession.pqcChannel = undefined;
        try {
          socket.close(1008, "PQC frame decryption or sequence check failed");
        } catch {
          // Ignore.
        }
        return;
      }

      let innerParsed: unknown;
      try {
        innerParsed = JSON.parse(innerText);
      } catch {
        return;
      }
      if (typeof innerParsed !== "object" || innerParsed === null) return;
      const msg = innerParsed as Partial<InspectionBridgeHelloMessage | InspectionBridgeResponseMessage>;
      if (msg.protocol !== inspectionBridgeProtocol) return;

      if (msg.kind === "hello" && typeof msg.runtimeId === "string") {
        liveSession.runtimeId = msg.runtimeId;
        if (typeof msg.sessionLabel === "string") liveSession.label = msg.sessionLabel;
        if (typeof msg.status === "object" && msg.status !== null) {
          liveSession.status = msg.status as InspectionBridgeSessionStatus;
        }
        if (Array.isArray(msg.capabilities)) {
          liveSession.capabilities = Object.freeze(
            msg.capabilities.filter((item): item is string => typeof item === "string"),
          );
        }
        const currentActive = activeSessionId !== undefined ? sessions.get(activeSessionId) : undefined;
        const hasRemoteActive =
          activeSessionId !== undefined &&
          (peerController?.listRemoteSessions() ?? []).some((r) => r.localSessionId === activeSessionId);
        if (!hasRemoteActive && !isAuthenticatedOrLocalSession(currentActive)) {
          activeSessionId = sessionId;
        }
        notifyPeerLocalSessions();
        return;
      }

      if (msg.kind === "response" && typeof msg.requestId === "number") {
        const pending = liveSession.pendingRequests.get(msg.requestId);
        if (pending === undefined) return;
        liveSession.pendingRequests.delete(msg.requestId);
        clearTimeout(pending.timer);
        if (msg.ok === true) {
          pending.resolve(msg.result);
        } else {
          const rawErr = "error" in msg ? msg.error : undefined;
          const errMessage = typeof rawErr?.message === "string"
            ? rawErr.message
            : "Behavon bridge request failed";
          pending.reject(new Error(errMessage));
        }
      }
    };

    socket.on("message", (rawData) => {
      liveSession.recvQueue = liveSession.recvQueue.then(() => handleMessage(rawData)).catch(() => {
        // Transport errors are isolated.
      });
    });

    socket.on("close", () => {
      removeLiveSession(liveSession, `Live Behavon session '${sessionId}' disconnected`);
    });

    socket.on("error", (err: Error & { code?: string }) => {
      // ws refuses a frame over `maxPayload` from its header alone; that is a failure too (REVIEW-174).
      // After authentication the peer is our app, so the close is not a connection failure (REVIEW-111).
      if (err.code === "WS_ERR_UNSUPPORTED_MESSAGE_LENGTH" && !rejected) {
        rejected = true;
        if (liveSession.pqcChannel === undefined) failHandshake("permanent", "Frame too large");
      }
      // Subsequent close event cleans up the session.
    });
  };

  const resolveAnySession = (
    requestedId?: string,
  ):
    | { readonly isRemote: false; readonly local: ManagedSession }
    | { readonly isRemote: true; readonly remote: RemotePeerSessionRecord } => {
    const remoteRecords = peerController?.listRemoteSessions() ?? [];
    if (requestedId !== undefined && requestedId.trim().length > 0) {
      const key = requestedId.trim();
      if (key.startsWith("bridge:")) {
        const id = key.slice(7);
        const local = [...sessions.values()].filter((s) => s.kind === "live" && s.status?.bridgeId === id);
        const remote = remoteRecords.filter((r) => r.descriptor.kind === "live" && r.descriptor.status?.bridgeId === id);
        if (!id || local.length + remote.length !== 1) throw new Error("Shared bridge missing or ambiguous. Check list_sessions.");
        if (local.length) return { isRemote: false, local: local[0]! };
        return { isRemote: true, remote: remote[0]! };
      }
      const exactLocal = sessions.get(key);
      if (exactLocal !== undefined) return { isRemote: false, local: exactLocal };
      const exactRemote = remoteRecords.find((r) => r.localSessionId === key);
      if (exactRemote !== undefined) return { isRemote: true, remote: exactRemote };
      const localMatches = [...sessions.values()].filter(
        (candidate) => candidate.runtimeId === key || candidate.label === key,
      );
      const remoteMatches = remoteRecords.filter(
        (r) => r.descriptor.runtimeId === key || r.descriptor.label === key,
      );
      if (localMatches.length + remoteMatches.length === 1) {
        if (localMatches.length === 1) return { isRemote: false, local: localMatches[0]! };
        return { isRemote: true, remote: remoteMatches[0]! };
      }
      if (localMatches.length + remoteMatches.length > 1) {
        const matched = [...localMatches.map((s) => s.sessionId), ...remoteMatches.map((r) => r.localSessionId)];
        throw new Error(
          `Session '${key}' is ambiguous: it matches ${matched.length} sessions (${matched.join(", ")}). Pass one of these session IDs.`,
        );
      }
      const available = [...sessions.keys(), ...remoteRecords.map((r) => r.localSessionId)];
      throw new Error(
        `Session '${key}' was not found. Available sessions: ${available.length > 0 ? available.join(", ") : "(none)"}`,
      );
    }

    if (activeSessionId !== undefined) {
      const activeLocal = sessions.get(activeSessionId);
      if (activeLocal !== undefined && isAuthenticatedOrLocalSession(activeLocal)) {
        return { isRemote: false, local: activeLocal };
      }
      const activeRemote = remoteRecords.find((r) => r.localSessionId === activeSessionId);
      if (activeRemote !== undefined) return { isRemote: true, remote: activeRemote };
    }

    const allLocal = [...sessions.values()];
    const authLive = allLocal.filter(
      (item): item is LiveSocketSession => item.kind === "live" && isAuthenticatedOrLocalSession(item),
    );
    if (authLive.length > 0) {
      return { isRemote: false, local: authLive[authLive.length - 1]! };
    }
    const localCollectors = allLocal.filter((item) => item.kind !== "live");
    if (localCollectors.length > 0) {
      return { isRemote: false, local: localCollectors[localCollectors.length - 1]! };
    }
    if (remoteRecords.length > 0) {
      return { isRemote: true, remote: remoteRecords[remoteRecords.length - 1]! };
    }

    const hint = bridgeEndpoint !== undefined
      ? `Connect a running app with connectInspectionBridge({ mcpHostUrl: "${bridgeEndpoint.url}" }) or load an exported JSON session with load_offline_session.`
      : "Load an exported JSON session with load_offline_session or start the WebSocket bridge.";
    throw new Error(`No Behavon inspection session is currently connected. ${hint}`);
  };

  const sendLiveRpc = async (
    session: LiveSocketSession,
    method: InspectionBridgeQueryMethod,
    params: Readonly<Record<string, unknown>>,
  ): Promise<unknown> => {
    if (session.protocolMismatch !== undefined) {
      throw new Error(protocolMismatchMessage(session));
    }
    if (session.pqcChannel === undefined) {
      await session.handshakeReady;
    }
    if (session.protocolMismatch !== undefined) {
      throw new Error(protocolMismatchMessage(session));
    }
    if (session.socket.readyState !== WebSocket.OPEN) {
      throw new Error(`Live session '${session.sessionId}' socket is not open`);
    }
    if (session.pqcChannel === undefined || !session.pqcChannel.established) {
      throw new Error(`Live session '${session.sessionId}' PQC handshake is not complete`);
    }
    const requestId = nextRpcRequestId++;
    const message: InspectionBridgeRequestMessage = {
      protocol: inspectionBridgeProtocol,
      kind: "request",
      requestId,
      method,
      params,
    };
    const wirePayload = JSON.stringify(session.pqcChannel.encrypt(JSON.stringify(message)));
    return new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        session.pendingRequests.delete(requestId);
        reject(new Error(`Timed out waiting for '${method}' response from live session '${session.sessionId}'`));
      }, requestTimeoutMs);
      session.pendingRequests.set(requestId, { resolve, reject, timer });
      session.socket.send(wirePayload, (err) => {
        if (err !== undefined && err !== null) {
          clearTimeout(timer);
          session.pendingRequests.delete(requestId);
          reject(err instanceof Error ? err : new Error(String(err)));
        }
      });
    });
  };

  /** Answers a query on a session of this host, asked here or by a remote peer. */
  const queryLocalOnly = async (
    target: ManagedSession,
    method: InspectionBridgeQueryMethod,
    params: Readonly<Record<string, unknown>>,
  ): Promise<unknown> => {
    let data: unknown;
    if (target.kind === "live") {
      assertQuerySupported(method, target.capabilities);
      data = await sendLiveRpc(target, method, params);
      if ((method === "ping" || method === "control") && typeof data === "object" && data !== null) {
        const previousStatus = target.status;
        target.status = data as InspectionBridgeSessionStatus;
        if (method === "ping" && previousStatus?.recording?.revision !== target.status.recording?.revision) {
          peerController?.notifyLocalSessionStatusChanged(target.sessionId, target.status);
        }
      }
    } else {
      data = executeInspectionQuery(target.collector, method, params, {
        runtimeId: target.runtimeId,
        ...(target.label !== undefined ? { sessionLabel: target.label } : {}),
        allowControl: target.allowControl,
        allowDispatch: target.allowDispatch,
      });
    }
    // Sent before the answer, so a remote consumer lists the new revision when its control returns.
    if (method === "control" && typeof data === "object" && data !== null) {
      peerController?.notifyLocalSessionStatusChanged(target.sessionId, data as InspectionBridgeSessionStatus);
    }
    return data;
  };

  const manager: DevToolsSessionManager = {
    get bridgeEndpoint(): BridgeEndpointInfo | undefined {
      return bridgeEndpoint;
    },
    async startBridge(listenOptions?: BridgeListenOptions): Promise<BridgeEndpointInfo> {
      if (wss !== undefined && bridgeEndpoint !== undefined) {
        return bridgeEndpoint;
      }
      const host = resolveListenHost(listenOptions?.host, "startBridge({ host })");
      const requestedPort = listenOptions?.port ?? 9228;
      if (listenOptions?.token !== undefined) {
        validateBridgeToken(listenOptions.token);
      }
      const token = listenOptions?.token ?? randomBytes(24).toString("base64url");

      if (listenOptions?.httpServer !== undefined) {
        const externalHttpServer = listenOptions.httpServer;
        const addr = externalHttpServer.address();
        if (addr === null || typeof addr === "string") {
          throw new Error("External httpServer must be listening on a TCP port before attaching the WebSocket bridge");
        }
        const resolvedHost = listenOptions.host ?? addr.address;
        const server = new WebSocketServer({ noServer: true, maxPayload: inspectionBridgeMaxFrameBytes });
        server.on("connection", (socket, req) => {
          let authenticatedLiveCount = 0;
          for (const s of sessions.values()) {
            if (s.kind === "live" && s.pqcChannel !== undefined) authenticatedLiveCount += 1;
          }
          if (authenticatedLiveCount >= MAX_AUTHENTICATED_LIVE_SESSIONS) {
            try {
              socket.close(1013, "Maximum concurrent live sessions reached");
            } catch {
              // Ignore.
            }
            return;
          }
          handleIncomingConnection(socket, token, handshakeRateLimitKey(req), req.socket, requestOrigin(req));
        });

        const onUpgrade = (req: IncomingMessage, socket: Duplex, head: Buffer): void => {
          let pathname = "/";
          try {
            pathname = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
          } catch {
            socket.write("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
            socket.destroy();
            return;
          }
          if (pathname !== "/") {
            socket.write("HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n");
            socket.destroy();
            return;
          }
          if (!isSafeBridgeUpgradeUrl(req.url)) {
            socket.write("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
            socket.destroy();
            return;
          }
          if (!isAllowedBridgeUpgradeOrigin(req, resolvedHost)) {
            socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
            socket.destroy();
            return;
          }
          const blocked = connectionGuard.check({ port: "bridge", ip: handshakeRateLimitKey(req), origin: requestOrigin(req) });
          if (blocked !== undefined) {
            socket.write(
              blocked === "permanent"
                ? "HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n"
                : "HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\n\r\n",
            );
            socket.destroy();
            return;
          }
          server.handleUpgrade(req, socket, head, (ws) => {
            server.emit("connection", ws, req);
          });
        };
        externalHttpServer.on("upgrade", onUpgrade);
        detachExternalUpgrade = () => {
          externalHttpServer.off("upgrade", onUpgrade);
        };

        const urlHost = resolvedHost.includes(":") && !resolvedHost.startsWith("[") ? `[${resolvedHost}]` : resolvedHost;
        const endpoint: BridgeEndpointInfo = Object.freeze({
          host: resolvedHost,
          port: addr.port,
          url: `ws://${urlHost}:${addr.port}/?token=${encodeURIComponent(token)}`,
          token,
        });
        wss = server;
        bridgeEndpoint = endpoint;
        return endpoint;
      }

      const server = new WebSocketServer({
        host,
        port: requestedPort,
        maxPayload: inspectionBridgeMaxFrameBytes,
        verifyClient: (
          info: { readonly req: IncomingMessage },
          cb: (res: boolean, code?: number, message?: string) => void,
        ) => {
          if (!isSafeBridgeUpgradeUrl(info.req.url)) {
            cb(false, 400, "Raw token is not allowed in WebSocket URL");
            return;
          }
          if (!isAllowedBridgeUpgradeOrigin(info.req, host)) {
            cb(false, 403, "Cross-origin WebSocket bridge upgrade rejected");
            return;
          }
          const blocked = connectionGuard.check({
            port: "bridge",
            ip: handshakeRateLimitKey(info.req),
            origin: requestOrigin(info.req),
          });
          if (blocked !== undefined) {
            cb(false, blocked === "permanent" ? 403 : 429, blocked === "permanent" ? "Blocked" : "Too many failed handshakes");
            return;
          }
          cb(true);
        },
      });
      server.on("connection", (socket, req) => {
        let authenticatedLiveCount = 0;
        for (const s of sessions.values()) {
          if (s.kind === "live" && s.pqcChannel !== undefined) authenticatedLiveCount += 1;
        }
        if (authenticatedLiveCount >= MAX_AUTHENTICATED_LIVE_SESSIONS) {
          try {
            socket.close(1013, "Maximum concurrent live sessions reached");
          } catch {
            // Ignore.
          }
          return;
        }
        handleIncomingConnection(socket, token, handshakeRateLimitKey(req), req.socket, requestOrigin(req));
      });

      await new Promise<void>((resolve, reject) => {
        const onListening = (): void => {
          server.off("error", onError);
          resolve();
        };
        const onError = (error: Error): void => {
          server.off("listening", onListening);
          reject(error);
        };
        server.once("listening", onListening);
        server.once("error", onError);
      });

      const address = server.address() as AddressInfo;
      const urlHost = host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;
      const endpoint: BridgeEndpointInfo = Object.freeze({
        host,
        port: address.port,
        url: `ws://${urlHost}:${address.port}/?token=${encodeURIComponent(token)}`,
        token,
      });
      wss = server;
      bridgeEndpoint = endpoint;
      return endpoint;
    },
    async stopBridge(): Promise<void> {
      const detach = detachExternalUpgrade;
      detachExternalUpgrade = undefined;
      detach?.();
      const server = wss;
      wss = undefined;
      bridgeEndpoint = undefined;
      for (const session of [...sessions.values()]) {
        if (session.kind === "live") {
          try {
            session.socket.close(1000, "Behavon MCP bridge stopping");
          } catch {
            // Ignore socket close error.
          }
          removeLiveSession(session, "Behavon MCP bridge stopped");
        }
      }
      if (server !== undefined) {
        await new Promise<void>((resolve) => {
          server.close(() => resolve());
        });
      }
    },
    getPeerStatus(): DevToolsPeerStatus {
      return peerController!.getStatus();
    },
    async configurePeer(config: DevToolsPeerConfig): Promise<DevToolsPeerStatus> {
      return peerController!.reconfigure(config);
    },
    startPeerPairing(pairingOptions?: { readonly url?: string; readonly ttlMs?: number }): DevToolsPeerPairingOffer {
      return peerController!.startPairing(pairingOptions);
    },
    cancelPeerPairing(): DevToolsPeerStatus {
      peerController!.cancelPairing();
      return peerController!.getStatus();
    },
    async acceptPeerPairing(input): Promise<DevToolsPeerPairingAcceptResult> {
      return acceptPeerPairingWith(peerController!, input);
    },
    getPeerToken(): string | undefined {
      const token = peerController!.getConfig().peerToken;
      return token !== undefined && token.length > 0 ? token : undefined;
    },
    listSessions(): readonly DevToolsSessionInfo[] {
      const localItems = [...sessions.values()].map(toSessionInfo);
      const remoteItems = (peerController?.listRemoteSessions() ?? []).map(toRemoteSessionInfo);
      return Object.freeze([...localItems, ...remoteItems]);
    },
    resolveSession(sessionId?: string): DevToolsSessionInfo {
      const resolved = resolveAnySession(sessionId);
      return resolved.isRemote ? toRemoteSessionInfo(resolved.remote) : toSessionInfo(resolved.local);
    },
    setActiveSession(sessionId: string): DevToolsSessionInfo {
      const resolved = resolveAnySession(sessionId);
      if (resolved.isRemote) {
        activeSessionId = resolved.remote.localSessionId;
        return toRemoteSessionInfo(resolved.remote);
      }
      activeSessionId = resolved.local.sessionId;
      return toSessionInfo(resolved.local);
    },
    loadOfflineSession(
      session: ExportedInspectionSession,
      loadOptions?: { readonly label?: string; readonly sourcePath?: string },
    ): DevToolsSessionInfo {
      const collector = createOfflineInspectionCollector(session);
      const sessionId = `offline-${nextOfflineIndex++}`;
      const record: LocalCollectorSession = {
        kind: "offline",
        sessionId,
        runtimeId: session.runtimeId || "behavon-offline-runtime",
        ...(loadOptions?.label !== undefined ? { label: loadOptions.label } : {}),
        ...(loadOptions?.sourcePath !== undefined ? { sourcePath: loadOptions.sourcePath } : {}),
        createdAt: Date.now(),
        collector,
        allowControl: false,
        allowDispatch: false,
      };
      sessions.set(sessionId, record);
      activeSessionId = sessionId;
      notifyPeerLocalSessions();
      return toSessionInfo(record);
    },
    async loadOfflineSessionFromFile(filePath: string, label?: string): Promise<DevToolsSessionInfo> {
      const resolvedPath = path.resolve(filePath);
      const rawText = await readFile(resolvedPath, "utf8");
      let parsed: unknown;
      try {
        parsed = JSON.parse(rawText);
      } catch (error: unknown) {
        throw new Error(
          `Failed to parse JSON session file '${resolvedPath}': ${error instanceof Error ? error.message : String(error)}`,
        );
      }
      if (typeof parsed !== "object" || parsed === null || !Array.isArray((parsed as { events?: unknown }).events)) {
        throw new Error(
          `File '${resolvedPath}' is not a valid Behavon ExportedInspectionSession JSON (missing events array)`,
        );
      }
      return manager.loadOfflineSession(parsed as ExportedInspectionSession, {
        label: label ?? path.basename(resolvedPath),
        sourcePath: resolvedPath,
      });
    },
    registerCollectorSession(
      collector: InspectionCollector,
      regOptions?: { readonly runtimeId?: string; readonly label?: string; readonly allowDispatch?: boolean; readonly allowPeerControl?: boolean },
    ): DevToolsSessionInfo {
      const sessionId = `inproc-${nextInProcessIndex++}`;
      const record: LocalCollectorSession = {
        kind: "in-process",
        sessionId,
        runtimeId: regOptions?.runtimeId ?? "behavon-in-process",
        ...(regOptions?.label !== undefined ? { label: regOptions.label } : {}),
        createdAt: Date.now(),
        collector,
        allowControl: true,
        allowDispatch: regOptions?.allowDispatch === true,
        allowPeerControl: regOptions?.allowPeerControl === true,
      };
      sessions.set(sessionId, record);
      activeSessionId = sessionId;
      notifyPeerLocalSessions();
      return toSessionInfo(record);
    },
    closeSession(sessionId: string): boolean {
      const target = sessions.get(sessionId);
      if (target === undefined) {
        const remoteRecord = (peerController?.listRemoteSessions() ?? []).find(
          (r) => r.localSessionId === sessionId,
        );
        if (remoteRecord !== undefined && peerController !== undefined) {
          if (!remoteRecord.descriptor.capabilities?.includes("peer-control-v1")) return false;
          void peerController.closeRemoteSession(sessionId).catch(() => {
            // Ignore disconnect/timeout errors when closing a remote session asynchronously.
          });
          return true;
        }
        return false;
      }
      if (target.kind === "live") {
        try {
          target.socket.close(1000, "Session closed by MCP");
        } catch {
          // Ignore close error.
        }
        removeLiveSession(target, `Session '${sessionId}' closed`);
      } else {
        sessions.delete(sessionId);
        if (activeSessionId === sessionId) activeSessionId = undefined;
        notifyPeerLocalSessions();
      }
      return true;
    },
    async query(
      method: InspectionBridgeQueryMethod,
      params: Readonly<Record<string, unknown>> = {},
      sessionId?: string,
    ): Promise<{ readonly session: DevToolsSessionInfo; readonly data: unknown }> {
      const resolved = resolveAnySession(sessionId);
      if (resolved.isRemote) {
        if (peerController === undefined) {
          throw new Error(`Remote session '${resolved.remote.localSessionId}' is not available`);
        }
        const data = await peerController.queryRemoteSession(
          resolved.remote.localSessionId,
          method,
          params,
        );
        return Object.freeze({
          session: toRemoteSessionInfo((method === "ping" || method === "control") && typeof data === "object" && data !== null
            ? { ...resolved.remote, descriptor: { ...resolved.remote.descriptor, status: data as InspectionBridgeSessionStatus } }
            : resolved.remote),
          data,
        });
      }
      const data = await queryLocalOnly(resolved.local, method, params);
      return Object.freeze({
        session: toSessionInfo(resolved.local),
        data,
      });
    },
    async exportSessionToFile(
      outputPath: string,
      sessionId?: string,
      exclusive?: boolean,
    ): Promise<{
      readonly session: DevToolsSessionInfo;
      readonly outputPath: string;
      readonly modelCount: number;
      readonly eventCount: number;
    }> {
      const resolvedPath = path.resolve(outputPath);
      const { session, data } = await manager.query("exportSession", {}, sessionId);
      const exported = data as ExportedInspectionSession;
      if (!exclusive) await mkdir(path.dirname(resolvedPath), { recursive: true });
      await writeFile(resolvedPath, JSON.stringify(exported, null, 2), {
        encoding: "utf8", flag: exclusive ? "wx" : "w", ...(exclusive ? { mode: 0o600 } : {}),
      });
      return Object.freeze({
        session,
        outputPath: resolvedPath,
        modelCount: exported.models.length,
        eventCount: exported.events.length,
      });
    },
    async closeAll(): Promise<void> {
      connectionGuard.flush();
      await peerController?.stop();
      await manager.stopBridge();
      sessions.clear();
      activeSessionId = undefined;
    },
  };

  peerController = createDevToolsPeerController({
    adapter: createNodePeerTransportAdapter({ guard: connectionGuard }),
    requestTimeoutMs,
    callbacks: {
      listLocalSessions: (): readonly PeerSessionDescriptor[] =>
        [...sessions.values()]
          .filter((s) => s.kind !== "live" || s.pqcChannel !== undefined || s.protocolMismatch !== undefined)
          .map((s) => {
            const info = toSessionInfo(s);
            return {
              sessionId: info.sessionId,
              kind: info.kind,
              runtimeId: info.runtimeId,
              ...(info.label !== undefined ? { label: info.label } : {}),
              connected: info.connected,
              createdAt: info.createdAt,
              ...(info.status !== undefined ? { status: info.status } : {}),
              ...(info.capabilities !== undefined ? { capabilities: info.capabilities } : {}),
              ...(info.protocolMismatch !== undefined ? { protocolMismatch: info.protocolMismatch } : {}),
            };
          }),
      ...(options?.onPeerTokenPaired !== undefined ? { onPeerTokenPaired: options.onPeerTokenPaired } : {}),
      canControlSession: (sid) => {
        const local = sessions.get(sid);
        return local?.kind === "live" ? local.capabilities?.includes("peer-control-v1") === true
          : local?.allowPeerControl === true;
      },
      queryLocalSession: async (sid, method, params) => {
        const local = sessions.get(sid);
        if (local === undefined) {
          throw new Error(`Local session '${sid}' not found`);
        }
        return queryLocalOnly(local, method, params);
      },
      closeLocalSession: (sid) => {
        if (!sessions.has(sid)) return false;
        return manager.closeSession(sid);
      },
      onRemoteSessionsChanged: (remoteList) => {
        if (activeSessionId === undefined && remoteList.length > 0) {
          activeSessionId = remoteList[0]!.localSessionId;
        }
      },
    },
  });

  return manager;
}
