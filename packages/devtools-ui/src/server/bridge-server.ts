import { randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import { type AddressInfo, type Socket } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocket, WebSocketServer } from "ws";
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
  type GetHookSitesQueryResult,
  type InspectionBridgeHelloMessage,
  type InspectionBridgeQueryMethod,
  type InspectionBridgeRequestMessage,
  type InspectionBridgeResponseMessage,
  type InspectionBridgeProtocolMismatch,
  type InspectionBridgeProtocolMismatchMessage,
  type InspectionBridgeSessionStatus,
  type InspectionCollector,
  type LongTermStatsReport,
  type PeerSessionDescriptor,
  type PqcClientFinishMessage,
  type PqcEncryptedFrameMessage,
  type PqcServerHandshake,
  type PqcTransportChannel,
  type RemotePeerSessionRecord,
} from "behavon/inspector";
import { createConnectionGuard, type ConnectionFailureKind } from "./connection-guard.js";
import { createHookSiteResolver } from "./hook-site-resolver.js";
import { createNodePeerTransportAdapter } from "./peer-transport.js";
import { guardPreAuthBytes } from "./pre-auth-guard.js";
import { resolveListenHost } from "./host-option.js";
import { createLongTermStatsStore, type LongTermStatsStore } from "./long-term-stats-store.js";
import type {
  UiLoadOfflineRequest,
  UiQueryRequest,
  UiSessionInfo,
  UiSessionsListResponse,
} from "../shared/protocol.js";

/** True when `candidate` is `root` itself or a path below it; a sibling such as `client-secret` next to `client` is outside. */
function isInsideDirectory(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate);
  if (path.isAbsolute(relative)) return false;
  return relative !== ".." && !relative.startsWith(`..${path.sep}`);
}

function isFile(filePath: string): boolean {
  return statSync(filePath, { throwIfNoEntry: false })?.isFile() === true;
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

function protocolMismatchMessage(
  session: { readonly sessionId: string; readonly protocolMismatch?: InspectionBridgeProtocolMismatch },
  serverName: string,
): string {
  const mismatch = session.protocolMismatch;
  return `Live session '${session.sessionId}' uses bridge protocol '${mismatch?.received}' and ${serverName} uses '${mismatch?.expected}'. Update behavon or ${serverName} so both use the same protocol, then start the app again to connect.`;
}

interface LiveSocketSession {
  readonly kind: "live";
  readonly sessionId: string;
  runtimeId: string;
  label?: string;
  readonly origin?: string;
  readonly createdAt: number;
  readonly socket: WebSocket;
  status?: InspectionBridgeSessionStatus;
  capabilities?: readonly string[];
  protocolMismatch?: InspectionBridgeProtocolMismatch;
  pqcHandshake?: PqcServerHandshake;
  pqcChannel?: PqcTransportChannel;
  handshakeTimer?: ReturnType<typeof setTimeout>;
  mismatchCloseTimer?: ReturnType<typeof setTimeout>;
  lastPingAt?: number;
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
  readonly collector: InspectionCollector;
  readonly allowControl: boolean;
  readonly allowDispatch: boolean;
  readonly allowPeerControl?: boolean;
}

type ManagedSession = LiveSocketSession | LocalCollectorSession;

export interface DevToolsUiServerOptions {
  readonly host?: string;
  readonly port?: number;
  readonly clientDistDir?: string;
  /** When `false`, disables static file serving (API and WebSocket bridge only, e.g. for Tauri sidecar). */
  readonly serveStatic?: boolean;
  /** Display name used in protocol mismatch diagnostics (defaults to `"behavon-devtools-ui"`). */
  readonly serverName?: string;
  readonly requestTimeoutMs?: number;
  /**
   * The token an inspected app must present to connect over WebSocket (`?token=` on the bridge URL).
   * Omitted, the server makes a random one each time it is created.
   */
  readonly token?: string;
  /** Optional initial PQC v2 remote peer configuration (defaults to `{ mode: "off" }`). */
  readonly peer?: DevToolsPeerConfig;
  /** A listening peer paired and now uses `peerToken`; store it. Throwing fails the pairing. */
  readonly onPeerTokenPaired?: (peerToken: string) => void | Promise<void>;
  /** Directory for persistent long-term stats JSONL/checkpoints (defaults to user config `behavon-devtools/long-term-stats`). */
  readonly statsDir?: string;
  /** Whether this server persists long-term stats to disk as the single writer. Default `true`. */
  readonly persistLongTermStats?: boolean;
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

export interface UiPeerPairingAcceptResult {
  readonly status: DevToolsPeerStatus;
  readonly sas: string;
  readonly peerToken: string;
  readonly remoteUrl: string;
}

export interface DevToolsUiServer {
  readonly httpUrl: string;
  /** Bridge URLs for `connectInspectionBridge({ uiHostUrl })`, with the token in their query. */
  readonly bridgeUrls: readonly string[];
  readonly token: string;
  start(): Promise<{ readonly httpUrl: string; readonly bridgeUrls: readonly string[] }>;
  stop(): Promise<void>;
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
  }): Promise<UiPeerPairingAcceptResult>;
  getPeerToken(): string | undefined;
  listSessions(): UiSessionsListResponse;
  setActiveSession(sessionId: string): UiSessionInfo;
  loadOfflineSession(session: ExportedInspectionSession, label?: string): UiSessionInfo;
  registerCollectorSession(
    collector: InspectionCollector,
    options?: { readonly runtimeId?: string; readonly label?: string; readonly allowDispatch?: boolean; readonly allowPeerControl?: boolean },
  ): UiSessionInfo;
  closeSession(sessionId: string): boolean;
  query(
    method: InspectionBridgeQueryMethod,
    params?: Readonly<Record<string, unknown>>,
    sessionId?: string,
  ): Promise<{ readonly session: UiSessionInfo; readonly data: unknown }>;
  readPersistedLongTermStats(label?: string): Promise<LongTermStatsReport | undefined>;
}

const MIME_TYPES: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

function defaultClientDistDir(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidateFromDist = path.resolve(here, "../client");
  if (existsSync(path.join(candidateFromDist, "index.html"))) {
    return candidateFromDist;
  }
  return path.resolve(here, "../../dist/client");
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

function assertQuerySupported(method: InspectionBridgeQueryMethod, capabilities: readonly string[] | undefined): void {
  const capability = QUERY_CAPABILITY[method];
  if (capability === undefined || capabilities?.includes(capability) === true) return;
  throw new Error(
    `This session's bridge does not support ${method} (no '${capability}' capability; the app uses an older behavon)`,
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
async function acceptPeerPairingWith(
  controller: DevToolsPeerController,
  input: { readonly pairingUri: string; readonly role: "host" | "consumer"; readonly label?: string },
): Promise<UiPeerPairingAcceptResult> {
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

function toSessionInfo(session: ManagedSession): UiSessionInfo {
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
    status: summarizeLocalSession(session),
    capabilities: localCapabilities(session.allowDispatch, session.allowPeerControl),
  });
}

class PayloadTooLargeError extends Error {
  constructor() {
    super("Request body exceeds maximum size limit");
    this.name = "PayloadTooLargeError";
  }
}

class InvalidJsonError extends Error {
  constructor() {
    super("Invalid JSON request body");
    this.name = "InvalidJsonError";
  }
}

async function readJsonBody(req: IncomingMessage, maxBytes = 32 * 1024 * 1024): Promise<unknown> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
    total += buf.length;
    if (total > maxBytes) {
      throw new PayloadTooLargeError();
    }
    chunks.push(buf);
  }
  const text = Buffer.concat(chunks).toString("utf8").trim();
  if (text.length === 0) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new InvalidJsonError();
  }
}

function sendJson(res: ServerResponse, statusCode: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(payload);
}

function constantTimeEqual(actual: string, expected: string): boolean {
  const actualBuf = Buffer.from(actual);
  const expectedBuf = Buffer.from(expected);
  return actualBuf.length === expectedBuf.length && timingSafeEqual(actualBuf, expectedBuf);
}

/**
 * Reject cross-origin browser requests (CSRF) while allowing same-origin HTTP/HTTPS requests
 * (including behind a TLS reverse proxy). DNS-named Host headers are allowed once the API token
 * is verified, since DNS rebinding cannot forge the token.
 */
function isSameOriginBrowserRequest(req: IncomingMessage): boolean {
  const hostHeader = req.headers.host;
  if (hostHeader === undefined || hostHeader.length === 0) return false;
  const origin = req.headers.origin;
  if (origin !== undefined && origin !== `http://${hostHeader}` && origin !== `https://${hostHeader}`) {
    return false;
  }
  const fetchSite = req.headers["sec-fetch-site"];
  if (fetchSite !== undefined && fetchSite !== "same-origin" && fetchSite !== "none") return false;
  return true;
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

/** Every long-term series a category can hold: 512 keys and the overflow bucket. */
const FULL_LONG_TERM_SERIES_LIMIT = 515;
const MAX_AUTHENTICATED_LIVE_SESSIONS = 64;
const MAX_UNAUTHENTICATED_LIVE_SESSIONS = 8;
const PROTOCOL_MISMATCH_IDLE_CLOSE_MS = 15_000;
const LIVE_SESSION_PING_STALE_MS = 1_500;

function apiTokenMatches(req: IncomingMessage, token: string): boolean {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === "string") {
    const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
    if (match?.[1] !== undefined && constantTimeEqual(match[1].trim(), token)) {
      return true;
    }
  }
  const customHeader = req.headers["x-behavon-token"];
  if (typeof customHeader === "string" && constantTimeEqual(customHeader.trim(), token)) {
    return true;
  }
  return false;
}

export function createDevToolsUiServer(options?: DevToolsUiServerOptions): DevToolsUiServer {
  const host = resolveListenHost(options?.host, "createDevToolsUiServer({ host })");
  const requestedPort = options?.port ?? 9229;
  const requestTimeoutMs = options?.requestTimeoutMs ?? 5000;
  const serveStatic = options?.serveStatic ?? true;
  const serverName = options?.serverName ?? "behavon-devtools-ui";
  const clientDistDir = serveStatic ? (options?.clientDistDir ?? defaultClientDistDir()) : "";
  if (options?.token !== undefined) {
    validateBridgeToken(options.token);
  }
  const token = options?.token ?? randomBytes(24).toString("base64url");

  const sessions = new Map<string, ManagedSession>();
  const lastLongTermReportBySession = new Map<string, LongTermStatsReport>();
  const statsStore: LongTermStatsStore = createLongTermStatsStore({
    ...(options?.statsDir !== undefined ? { statsDir: options.statsDir } : {}),
    readOnly: options?.persistLongTermStats === false,
  });
  let activeSessionId: string | undefined;
  let nextLiveIndex = 1;
  let nextOfflineIndex = 1;
  let nextInProcessIndex = 1;
  let nextRpcRequestId = 1;

  let httpServer: http.Server | undefined;
  let attachedWss: WebSocketServer | undefined;
  let resolvedHttpUrl = "";
  let resolvedBridgeUrls: string[] = [];
  let peerController: DevToolsPeerController | undefined;

  const toRemoteSessionInfo = (record: RemotePeerSessionRecord): UiSessionInfo =>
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
    const cachedReport = lastLongTermReportBySession.get(session.sessionId);
    lastLongTermReportBySession.delete(session.sessionId);
    if (cachedReport !== undefined) {
      void statsStore.recordLiveSnapshot(session.label, cachedReport, { force: true }).catch(() => {
        // Ignore background disk errors on disconnect.
      });
    }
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

  const attachIncomingBridgeSocket = (socket: WebSocket, rateLimitKey?: string, netSocket?: Socket, origin?: string): void => {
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
    const pqcHandshake = createBridgePqcServerHandshake(token);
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
      ...(origin !== undefined && origin.length > 0 ? { origin } : {}),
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
          const mismatchMessage = protocolMismatchMessage(liveSession, serverName);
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

      // Phase 1: Complete PQC handshake before accepting any application message.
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

      // Phase 2: Decrypt application frames.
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
          liveSession.lastPingAt = Date.now();
        }
        if (Array.isArray(msg.capabilities)) {
          liveSession.capabilities = Object.freeze(
            msg.capabilities.filter((item): item is string => typeof item === "string"),
          );
        }
        activeSessionId = sessionId;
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
          const errMsg = typeof rawErr?.message === "string"
            ? rawErr.message
            : "Behavon bridge request failed";
          pending.reject(new Error(errMsg));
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

  const sendLiveRpc = async (
    session: LiveSocketSession,
    method: InspectionBridgeQueryMethod,
    params?: Readonly<Record<string, unknown>>,
    timeoutMs: number = requestTimeoutMs,
  ): Promise<unknown> => {
    if (session.protocolMismatch !== undefined) {
      throw new Error(protocolMismatchMessage(session, serverName));
    }
    if (session.pqcChannel === undefined) {
      await session.handshakeReady;
    }
    if (session.protocolMismatch !== undefined) {
      throw new Error(protocolMismatchMessage(session, serverName));
    }
    if (session.socket.readyState !== WebSocket.OPEN) {
      throw new Error(`Live session '${session.sessionId}' is no longer connected`);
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
      ...(params !== undefined ? { params } : {}),
    };
    let wirePayload: string;
    try {
      wirePayload = JSON.stringify(session.pqcChannel.encrypt(JSON.stringify(message)));
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error(String(error)));
    }
    return new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        session.pendingRequests.delete(requestId);
        reject(new Error(`Bridge RPC '${method}' timed out after ${timeoutMs}ms`));
      }, timeoutMs);
      session.pendingRequests.set(requestId, { resolve, reject, timer });
      session.socket.send(wirePayload, (err) => {
        if (err !== undefined && err !== null) {
          clearTimeout(timer);
          session.pendingRequests.delete(requestId);
          reject(err);
        }
      });
    });
  };

  const listAllSessionInfos = (): readonly UiSessionInfo[] => {
    const localItems = [...sessions.values()].map(toSessionInfo);
    const remoteItems = (peerController?.listRemoteSessions() ?? []).map(toRemoteSessionInfo);
    return Object.freeze([...localItems, ...remoteItems]);
  };

  const listSessions = (): UiSessionsListResponse => {
    const items = listAllSessionInfos();
    const fallbackItem =
      [...items].reverse().find((item) => item.protocolMismatch === undefined && item.runtimeId !== "pending-handshake");
    const effectiveActive =
      activeSessionId !== undefined && items.some((item) => item.sessionId === activeSessionId)
        ? activeSessionId
        : (fallbackItem?.sessionId ?? null);
    return Object.freeze({
      ok: true,
      bridgeUrls: Object.freeze([...resolvedBridgeUrls]),
      activeSessionId: effectiveActive,
      sessions: items,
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
      throw new Error(`Session '${key}' not found`);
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
    const authLocal = allLocal.filter((s) => isAuthenticatedOrLocalSession(s));
    if (authLocal.length > 0) {
      return { isRemote: false, local: authLocal[authLocal.length - 1]! };
    }
    if (remoteRecords.length > 0) {
      return { isRemote: true, remote: remoteRecords[remoteRecords.length - 1]! };
    }
    throw new Error("No active Behavon inspection sessions connected");
  };

  const setActiveSession = (sessionId: string): UiSessionInfo => {
    const resolved = resolveAnySession(sessionId);
    if (resolved.isRemote) {
      activeSessionId = resolved.remote.localSessionId;
      return toRemoteSessionInfo(resolved.remote);
    }
    activeSessionId = resolved.local.sessionId;
    return toSessionInfo(resolved.local);
  };

  const loadOfflineSession = (sessionData: ExportedInspectionSession, label?: string): UiSessionInfo => {
    const collector = createOfflineInspectionCollector(sessionData);
    const sessionId = `offline-${nextOfflineIndex++}`;
    const entry: LocalCollectorSession = {
      kind: "offline",
      sessionId,
      runtimeId: sessionData.runtimeId,
      ...(label !== undefined ? { label } : {}),
      createdAt: Date.now(),
      collector,
      allowControl: false,
      allowDispatch: false,
    };
    sessions.set(sessionId, entry);
    activeSessionId = sessionId;
    notifyPeerLocalSessions();
    return toSessionInfo(entry);
  };

  const registerCollectorSession = (
    collector: InspectionCollector,
    opts?: { readonly runtimeId?: string; readonly label?: string; readonly allowDispatch?: boolean; readonly allowPeerControl?: boolean },
  ): UiSessionInfo => {
    const sessionId = `inproc-${nextInProcessIndex++}`;
    const entry: LocalCollectorSession = {
      kind: "in-process",
      sessionId,
      runtimeId: opts?.runtimeId ?? `behavon-inproc-${sessionId}`,
      ...(opts?.label !== undefined ? { label: opts.label } : {}),
      createdAt: Date.now(),
      collector,
      allowControl: true,
      allowDispatch: opts?.allowDispatch === true,
      allowPeerControl: opts?.allowPeerControl === true,
    };
    sessions.set(sessionId, entry);
    activeSessionId = sessionId;
    notifyPeerLocalSessions();
    return toSessionInfo(entry);
  };

  const closeSession = (sessionId: string): boolean => {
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
      removeLiveSession(target, "Session closed by user");
      try {
        target.socket.close(1000, "Closed by Behavon DevTools UI");
      } catch {
        // Ignore socket close error.
      }
    } else {
      const cachedReport = lastLongTermReportBySession.get(sessionId);
      lastLongTermReportBySession.delete(sessionId);
      if (cachedReport !== undefined && target.kind === "in-process") {
        void statsStore.recordLiveSnapshot(target.label, cachedReport, { force: true }).catch(() => undefined);
      }
      sessions.delete(sessionId);
      if (activeSessionId === sessionId) {
        activeSessionId = [...sessions.values()].reverse().find((s) => isAuthenticatedOrLocalSession(s))?.sessionId;
      }
      notifyPeerLocalSessions();
    }
    return true;
  };

  const hookSiteResolver = createHookSiteResolver();

  const enrichHookSitesResult = async (
    raw: unknown,
    allowedOrigin?: string,
    cacheScope?: string,
  ): Promise<unknown> => {
    if (typeof raw !== "object" || raw === null) return raw;
    const record = raw as Partial<GetHookSitesQueryResult>;
    if (record.found !== true || typeof record.modelId !== "number") {
      return { found: false, modelId: record.modelId, stacks: [] };
    }
    const rawStacks = Array.isArray(record.stacks) ? record.stacks : [];
    const existingNames = Array.isArray(record.names) && record.names.length > 0 ? record.names : undefined;
    const sites = rawStacks.length > 0
      ? await hookSiteResolver.resolveSites(rawStacks, {
          ...(allowedOrigin !== undefined ? { allowedOrigin } : {}),
          ...(cacheScope !== undefined ? { cacheScope } : {}),
          ...(Array.isArray(record.sharedSiteIndices) && { sharedSiteIndices: record.sharedSiteIndices }),
        })
      : undefined;
    return Object.freeze({
      found: true,
      modelId: record.modelId,
      ...(record.modelName !== undefined ? { modelName: record.modelName } : {}),
      stacks: Object.freeze([]),
      names: existingNames ?? sites?.names ?? Object.freeze([]),
      ...(sites ? { locations: sites.locations } : {}),
    });
  };

  const enrichExportedSessionWithHookNames = async (
    target: ManagedSession,
    exported: ExportedInspectionSession,
  ): Promise<ExportedInspectionSession> => {
    if (target.kind === "offline") return exported;
    if (target.kind === "live" && target.capabilities?.includes("hook-sites-v1") !== true) {
      return exported;
    }
    const allowedOrigin = target.kind === "live" ? target.origin : undefined;
    const hookNames: Record<string, readonly (string | null)[]> = {};
    let hasAny = false;
    for (const model of exported.models) {
      try {
        const raw = target.kind === "live"
          ? await sendLiveRpc(target, "getHookSites", { modelId: model.id })
          : executeInspectionQuery(target.collector, "getHookSites", { modelId: model.id }, {
              runtimeId: target.runtimeId,
              ...(target.label !== undefined ? { sessionLabel: target.label } : {}),
            });
        const enriched = await enrichHookSitesResult(raw, allowedOrigin, target.sessionId) as Partial<GetHookSitesQueryResult>;
        if (enriched.found === true && Array.isArray(enriched.names) && enriched.names.some((n) => typeof n === "string" && n.length > 0)) {
          hookNames[String(model.id)] = Object.freeze(enriched.names.slice());
          hasAny = true;
        }
      } catch {
        // Ignore per-model hook site resolution failures during export.
      }
    }
    if (!hasAny) return exported;
    return Object.freeze({
      ...exported,
      hookNames: Object.freeze(hookNames),
    });
  };

  const queryLocalOnly = async (
    target: ManagedSession,
    method: InspectionBridgeQueryMethod,
    params?: Readonly<Record<string, unknown>>,
  ): Promise<{ readonly session: UiSessionInfo; readonly data: unknown }> => {
    if (target.kind === "live") {
      assertQuerySupported(method, target.capabilities);
      // The runtime is asked for every series so the persisted record is whole; the caller's limit is applied to the answer.
      const rpcParams =
        method === "getLongTermStats" ? { ...params, limit: FULL_LONG_TERM_SERIES_LIMIT } : params;
      let data = await sendLiveRpc(target, method, rpcParams);
      if ((method === "ping" || method === "control") && typeof data === "object" && data !== null) {
        const previousStatus = target.status;
        target.status = data as InspectionBridgeSessionStatus;
        target.lastPingAt = Date.now();
        if (method === "ping" && previousStatus?.recording?.revision !== target.status.recording?.revision) {
          peerController?.notifyLocalSessionStatusChanged(target.sessionId, target.status);
        }
        if (method === "control") {
          if (params?.action === "resetLongTermStats" && params?.keepPersisted !== true) {
            lastLongTermReportBySession.delete(target.sessionId);
            await statsStore.resetStorageKey(target.label);
          } else if (
            params?.action === "stopLongTermStats"
            && target.capabilities?.includes("long-term-stats-v1") === true
          ) {
            try {
              const latest = (await sendLiveRpc(target, "getLongTermStats", { limit: FULL_LONG_TERM_SERIES_LIMIT })) as LongTermStatsReport;
              lastLongTermReportBySession.set(target.sessionId, latest);
              await statsStore.recordLiveSnapshot(target.label, latest, { force: true });
            } catch {
              // Ignore if socket closed mid-stop.
            }
          }
          peerController?.notifyLocalSessionStatusChanged(target.sessionId, target.status);
        }
      } else if (method === "getLongTermStats" && typeof data === "object" && data !== null) {
        const liveReport = data as LongTermStatsReport;
        lastLongTermReportBySession.set(target.sessionId, liveReport);
        const limit = typeof params?.limit === "number" ? params.limit : undefined;
        data = await statsStore.recordLiveSnapshot(target.label, liveReport, {
          ...(limit !== undefined ? { queryOptions: { limit } } : {}),
        });
      } else if (method === "getHookSites") {
        data = await enrichHookSitesResult(data, target.origin, target.sessionId);
      } else if (method === "exportSession" && typeof data === "object" && data !== null) {
        data = await enrichExportedSessionWithHookNames(target, data as ExportedInspectionSession);
      }
      return Object.freeze({ session: toSessionInfo(target), data });
    }
    const localQueryParams =
      target.kind === "in-process" && method === "getLongTermStats"
        ? { ...params, limit: FULL_LONG_TERM_SERIES_LIMIT }
        : params;
    let data = executeInspectionQuery(target.collector, method, localQueryParams, {
      runtimeId: target.runtimeId,
      ...(target.label !== undefined ? { sessionLabel: target.label } : {}),
      allowControl: target.allowControl,
      allowDispatch: target.allowDispatch,
    });
    if (target.kind === "in-process") {
      if (method === "control") {
        if (params?.action === "resetLongTermStats" && params?.keepPersisted !== true) {
          lastLongTermReportBySession.delete(target.sessionId);
          await statsStore.resetStorageKey(target.label);
        } else if (params?.action === "stopLongTermStats") {
          const latest = target.collector.getLongTermStats({ limit: FULL_LONG_TERM_SERIES_LIMIT });
          lastLongTermReportBySession.set(target.sessionId, latest);
          await statsStore.recordLiveSnapshot(target.label, latest, { force: true });
        }
        peerController?.notifyLocalSessionStatusChanged(target.sessionId, data as InspectionBridgeSessionStatus);
      } else if (method === "getLongTermStats" && typeof data === "object" && data !== null) {
        const liveReport = data as LongTermStatsReport;
        lastLongTermReportBySession.set(target.sessionId, liveReport);
        const limit = typeof params?.limit === "number" ? params.limit : undefined;
        data = await statsStore.recordLiveSnapshot(target.label, liveReport, {
          ...(limit !== undefined ? { queryOptions: { limit } } : {}),
        });
      } else if (method === "getHookSites") {
        data = await enrichHookSitesResult(data, undefined, target.sessionId);
      } else if (method === "exportSession" && typeof data === "object" && data !== null) {
        data = await enrichExportedSessionWithHookNames(target, data as ExportedInspectionSession);
      }
    }
    return Object.freeze({ session: toSessionInfo(target), data });
  };

  const query = async (
    method: InspectionBridgeQueryMethod,
    params?: Readonly<Record<string, unknown>>,
    sessionId?: string,
  ): Promise<{ readonly session: UiSessionInfo; readonly data: unknown }> => {
    const resolved = resolveAnySession(sessionId);
    if (resolved.isRemote) {
      if (peerController === undefined) {
        throw new Error(`Remote session '${resolved.remote.localSessionId}' is not available`);
      }
      const data = await peerController.queryRemoteSession(
        resolved.remote.localSessionId,
        method,
        params ?? {},
      );
      return Object.freeze({
        session: toRemoteSessionInfo((method === "ping" || method === "control") && typeof data === "object" && data !== null
          ? { ...resolved.remote, descriptor: { ...resolved.remote.descriptor, status: data as InspectionBridgeSessionStatus } }
          : resolved.remote),
        data,
      });
    }
    return queryLocalOnly(resolved.local, method, params);
  };

  peerController = createDevToolsPeerController({
    adapter: createNodePeerTransportAdapter({ guard: connectionGuard }),
    requestTimeoutMs,
    callbacks: {
      ...(options?.onPeerTokenPaired !== undefined ? { onPeerTokenPaired: options.onPeerTokenPaired } : {}),
      // 1-hop anti-cycle: propagate ONLY local sessions (never re-broadcast remote sessions).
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
        const res = await queryLocalOnly(local, method, params);
        return res.data;
      },
      closeLocalSession: (sid) => {
        if (!sessions.has(sid)) return false;
        return closeSession(sid);
      },
      onRemoteSessionsChanged: (remoteList) => {
        if (activeSessionId === undefined && remoteList.length > 0) {
          activeSessionId = remoteList[0]!.localSessionId;
        }
      },
    },
  });

  const serveStaticAsset = async (reqUrl: string, res: ServerResponse): Promise<void> => {
    let parsedPath: string;
    try {
      parsedPath = decodeURIComponent((reqUrl.split("?")[0] ?? "/"));
    } catch {
      res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Bad Request");
      return;
    }
    const normalizedRel = parsedPath === "/" ? "index.html" : parsedPath.replace(/^\/+/, "");
    const resolvedRoot = path.resolve(clientDistDir);
    const candidatePath = path.resolve(resolvedRoot, normalizedRel);

    if (!isInsideDirectory(resolvedRoot, candidatePath)) {
      res.writeHead(403);
      res.end("Forbidden");
      return;
    }

    let filePathToServe = candidatePath;
    if (!isFile(filePathToServe)) {
      filePathToServe = path.join(resolvedRoot, "index.html");
    }

    if (!isFile(filePathToServe)) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Behavon DevTools UI client bundle not built yet. Run `npm run build` in packages/devtools-ui.");
      return;
    }

    const ext = path.extname(filePathToServe).toLowerCase();
    const contentType = MIME_TYPES[ext] ?? "application/octet-stream";
    const content = await readFile(filePathToServe);
    res.writeHead(200, {
      "Content-Type": contentType,
      "Cache-Control": ext === ".html" ? "no-cache" : "public, max-age=300",
    });
    res.end(content);
  };

  const handleHttpRequest = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const url = req.url ?? "/";
    if (url.startsWith("/api/")) {
      if (!isSameOriginBrowserRequest(req)) {
        sendJson(res, 403, { ok: false, error: "The DevTools API accepts requests only from its own origin" });
        return;
      }
      if (!apiTokenMatches(req, token)) {
        sendJson(res, 401, {
          ok: false,
          error: "Missing or invalid DevTools API token. Supply Authorization: Bearer <token> or X-Behavon-Token.",
        });
        return;
      }
    }
    try {
      if ((url === "/api/sessions" || url.startsWith("/api/sessions?")) && req.method === "GET") {
        const parsedSessionsUrl = new URL(url, "http://127.0.0.1");
        const requestedTarget = parsedSessionsUrl.searchParams.get("sessionId")?.trim() || undefined;
        const now = Date.now();
        const pingLive = async (live: LiveSocketSession): Promise<void> => {
          try {
            const status = await sendLiveRpc(live, "ping", undefined, Math.min(requestTimeoutMs, 500));
            if (typeof status === "object" && status !== null) {
              const previousStatus = live.status;
              live.status = status as InspectionBridgeSessionStatus;
              live.lastPingAt = Date.now();
              if (previousStatus?.recording?.revision !== live.status.recording?.revision) {
                peerController?.notifyLocalSessionStatusChanged(live.sessionId, live.status);
              }
            }
          } catch {
            // Keep previous status if busy/closing.
          }
        };
        const openLiveSessions = [...sessions.values()].filter(
          (s): s is LiveSocketSession =>
            s.kind === "live" &&
            s.socket.readyState === WebSocket.OPEN &&
            s.pqcChannel?.established === true,
        );
        const targetId = requestedTarget ?? activeSessionId;
        if (targetId?.startsWith("remote:") === true) {
          try {
            await query("ping", {}, targetId);
          } catch {
            // Keep the last known status for disconnected or busy peers.
          }
        }
        const targetBridgeId = targetId?.startsWith("bridge:") ? targetId.slice(7) : undefined;
        const foreground: LiveSocketSession[] = [];
        for (const live of openLiveSessions) {
          const isPrimary =
            targetId === undefined ||
            live.sessionId === targetId ||
            (targetBridgeId !== undefined && live.status?.bridgeId === targetBridgeId);
          if (isPrimary) {
            foreground.push(live);
          } else if (live.lastPingAt === undefined || now - live.lastPingAt >= LIVE_SESSION_PING_STALE_MS) {
            // Refresh background sessions asynchronously so a paused debugger tab never stalls active polling.
            void pingLive(live);
          }
        }
        await Promise.all(foreground.map(pingLive));
        sendJson(res, 200, listSessions());
        return;
      }

      if (url === "/api/sessions/select" && req.method === "POST") {
        const body = (await readJsonBody(req)) as { sessionId?: unknown };
        if (typeof body?.sessionId !== "string" || body.sessionId.length === 0) {
          sendJson(res, 400, { ok: false, error: "sessionId is required" });
          return;
        }
        const selected = setActiveSession(body.sessionId);
        sendJson(res, 200, { ok: true, result: selected });
        return;
      }

      if (url === "/api/sessions/offline" && req.method === "POST") {
        const body = (await readJsonBody(req)) as Partial<UiLoadOfflineRequest>;
        if (typeof body?.session !== "object" || body.session === null || !Array.isArray(body.session.events)) {
          sendJson(res, 400, { ok: false, error: "Invalid ExportedInspectionSession JSON" });
          return;
        }
        const info = loadOfflineSession(
          body.session,
          typeof body.label === "string" ? body.label : undefined,
        );
        sendJson(res, 200, { ok: true, result: info });
        return;
      }

      if (url === "/api/sessions/close" && req.method === "POST") {
        const body = (await readJsonBody(req)) as { sessionId?: unknown };
        if (typeof body?.sessionId !== "string" || body.sessionId.length === 0) {
          sendJson(res, 400, { ok: false, error: "sessionId is required" });
          return;
        }
        const closed = closeSession(body.sessionId);
        sendJson(res, 200, { ok: true, result: { closed } });
        return;
      }

      if (url === "/api/query" && req.method === "POST") {
        const body = (await readJsonBody(req)) as Partial<UiQueryRequest>;
        if (typeof body?.method !== "string") {
          sendJson(res, 400, { ok: false, error: "Query method is required" });
          return;
        }
        const response = await query(
          body.method,
          typeof body.params === "object" && body.params !== null ? body.params : {},
          typeof body.sessionId === "string" ? body.sessionId : undefined,
        );
        sendJson(res, 200, { ok: true, result: response });
        return;
      }

      if ((url === "/api/long-term-stats" || url.startsWith("/api/long-term-stats?")) && req.method === "GET") {
        const parsedUrl = new URL(url, "http://127.0.0.1");
        const label = parsedUrl.searchParams.get("label") ?? undefined;
        const report = await statsStore.readMergedReport(label);
        sendJson(res, 200, { ok: true, result: { report: report ?? null } });
        return;
      }

      if (url === "/api/peer/status" && req.method === "GET") {
        sendJson(res, 200, { ok: true, result: peerController!.getStatus() });
        return;
      }

      if (url.startsWith("/api/peer/pair/") || url === "/api/peer/token") {
        const expected = url === "/api/peer/token" ? "GET" : "POST";
        if (req.method !== expected) {
          sendJson(res, 405, { ok: false, error: `Method not allowed: ${String(req.method)}` });
          return;
        }
        try {
          const body = (expected === "POST" ? await readJsonBody(req) : {}) as Record<string, unknown> | undefined;
          const input = body ?? {};
          let result: unknown;
          if (url === "/api/peer/pair/start") {
            result = peerController!.startPairing({
              ...(typeof input.url === "string" && input.url.trim().length > 0 ? { url: input.url } : {}),
              ...(typeof input.ttlMs === "number" ? { ttlMs: input.ttlMs } : {}),
            });
          } else if (url === "/api/peer/pair/cancel") {
            peerController!.cancelPairing();
            result = peerController!.getStatus();
          } else if (url === "/api/peer/pair/accept") {
            if (typeof input.pairingUri !== "string" || (input.role !== "host" && input.role !== "consumer")) {
              throw new Error("Pairing needs 'pairingUri' and 'role' ('host' or 'consumer')");
            }
            result = await acceptPeerPairingWith(peerController!, {
              pairingUri: input.pairingUri,
              role: input.role,
              ...(typeof input.label === "string" ? { label: input.label } : {}),
            });
          } else if (url === "/api/peer/token") {
            const token = peerController!.getConfig().peerToken;
            result = { peerToken: token !== undefined && token.length > 0 ? token : null };
          } else {
            sendJson(res, 404, { ok: false, error: `Unknown API route: ${url}` });
            return;
          }
          sendJson(res, 200, { ok: true, result });
        } catch (err: unknown) {
          if (err instanceof PayloadTooLargeError) throw err;
          sendJson(res, 400, { ok: false, error: err instanceof Error ? err.message : String(err) });
        }
        return;
      }

      if (url === "/api/peer/config" && req.method === "POST") {
        const body = (await readJsonBody(req)) as Partial<DevToolsPeerConfig>;
        if (typeof body?.mode !== "string") {
          sendJson(res, 400, { ok: false, error: "Peer config 'mode' is required" });
          return;
        }
        try {
          const status = await peerController!.reconfigure(body as DevToolsPeerConfig);
          sendJson(res, 200, { ok: true, result: status });
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          const statusCode = msg.includes("EADDRINUSE") ? 409 : 400;
          sendJson(res, statusCode, { ok: false, error: msg });
        }
        return;
      }

      if (url.startsWith("/api/")) {
        sendJson(res, 404, { ok: false, error: `Unknown API route: ${url}` });
        return;
      }

      if (!serveStatic) {
        sendJson(res, 404, { ok: false, error: "Static file serving is disabled" });
        return;
      }

      await serveStaticAsset(url, res);
    } catch (error: unknown) {
      if (error instanceof PayloadTooLargeError) {
        sendJson(res, 413, { ok: false, error: error.message });
        return;
      }
      if (error instanceof InvalidJsonError) {
        sendJson(res, 400, { ok: false, error: error.message });
        return;
      }
      const message = error instanceof Error ? error.message : String(error);
      sendJson(res, 500, { ok: false, error: message });
    }
  };

  return {
    get httpUrl(): string {
      return resolvedHttpUrl;
    },
    get bridgeUrls(): readonly string[] {
      return Object.freeze([...resolvedBridgeUrls]);
    },
    token,
    async start() {
      if (httpServer !== undefined) {
        return { httpUrl: resolvedHttpUrl, bridgeUrls: Object.freeze([...resolvedBridgeUrls]) };
      }

      const srv = http.createServer((req, res) => {
        void handleHttpRequest(req, res);
      });
      const wsAttached = new WebSocketServer({
        server: srv,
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
      // ws re-emits the HTTP server's 'error' here. Until listen finishes, the listen promise below
      // rejects on it, so this listener only keeps the re-emit from throwing; it is removed once
      // listen succeeds, so a later server error surfaces as it did before (REVIEW-161).
      const ignoreErrorBeforeListen = (): void => {};
      wsAttached.on("error", ignoreErrorBeforeListen);
      wsAttached.on("connection", (socket, req) => {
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
        attachIncomingBridgeSocket(socket, handshakeRateLimitKey(req), req.socket, requestOrigin(req));
      });

      await new Promise<void>((resolve, reject) => {
        srv.once("error", reject);
        srv.listen(requestedPort, host, () => {
          srv.off("error", reject);
          wsAttached.off("error", ignoreErrorBeforeListen);
          resolve();
        });
      });

      const addr = srv.address() as AddressInfo;
      const actualPort = addr.port;
      const urlHost = addr.address.includes(":") ? `[${addr.address}]` : addr.address;
      resolvedHttpUrl = `http://${urlHost}:${actualPort}`;
      resolvedBridgeUrls = [`ws://${urlHost}:${actualPort}/?token=${encodeURIComponent(token)}`];
      httpServer = srv;
      attachedWss = wsAttached;

      if (options?.peer !== undefined && options.peer.mode !== "off") {
        try {
          await peerController!.reconfigure(options.peer);
        } catch (err) {
          await peerController!.stop();
          await new Promise<void>((resolve) => wsAttached.close(() => resolve()));
          srv.closeAllConnections();
          await new Promise<void>((resolve) => srv.close(() => resolve()));
          httpServer = undefined;
          attachedWss = undefined;
          resolvedHttpUrl = "";
          resolvedBridgeUrls = [];
          throw err;
        }
      }

      return {
        httpUrl: resolvedHttpUrl,
        bridgeUrls: Object.freeze([...resolvedBridgeUrls]),
      };
    },
    async stop() {
      connectionGuard.flush();
      await peerController?.stop();
      for (const session of [...sessions.values()]) {
        if (session.kind === "live") {
          removeLiveSession(session, "Behavon DevTools UI server shutting down");
          try {
            session.socket.close(1001, "Server shutting down");
          } catch {
            // Ignore.
          }
        } else if (session.kind === "in-process") {
          const cachedReport = lastLongTermReportBySession.get(session.sessionId);
          if (cachedReport !== undefined) {
            // flushAll below waits for this write.
            void statsStore.recordLiveSnapshot(session.label, cachedReport, { force: true }).catch(() => undefined);
          }
        }
      }
      sessions.clear();
      lastLongTermReportBySession.clear();
      activeSessionId = undefined;
      await statsStore.flushAll();

      if (attachedWss !== undefined) {
        const target = attachedWss;
        attachedWss = undefined;
        await new Promise<void>((resolve) => target.close(() => resolve()));
      }
      if (httpServer !== undefined) {
        const srv = httpServer;
        httpServer = undefined;
        srv.closeAllConnections?.();
        await new Promise<void>((resolve) => srv.close(() => resolve()));
      }
      resolvedHttpUrl = "";
      resolvedBridgeUrls = [];
      hookSiteResolver.clearCache();
    },
    getPeerStatus(): DevToolsPeerStatus {
      return peerController!.getStatus();
    },
    async configurePeer(config: DevToolsPeerConfig): Promise<DevToolsPeerStatus> {
      return peerController!.reconfigure(config);
    },
    startPeerPairing: (pairingOptions) => peerController!.startPairing(pairingOptions),
    cancelPeerPairing: () => {
      peerController!.cancelPairing();
      return peerController!.getStatus();
    },
    acceptPeerPairing: (input) => acceptPeerPairingWith(peerController!, input),
    getPeerToken: () => {
      const token = peerController!.getConfig().peerToken;
      return token !== undefined && token.length > 0 ? token : undefined;
    },
    listSessions,
    setActiveSession,
    loadOfflineSession,
    registerCollectorSession,
    closeSession,
    query,
    readPersistedLongTermStats: (label) => statsStore.readMergedReport(label),
  };
}
