import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";
import { resolveListenHost } from "./host-option.js";
import {
  validateBridgeToken,
  type DevToolsPeerConfig,
  type DevToolsPeerPairingOffer,
  type DevToolsPeerStatus,
} from "behavon/inspector";
import {
  createDevToolsSessionManager,
  type DevToolsPeerPairingAcceptResult,
  type DevToolsSessionManager,
} from "./bridge-host.js";
import {
  createBehavonDevToolsMcpServer,
  type BehavonDevToolsMcpInstance,
} from "./mcp-server.js";

export interface DevToolsMcpHttpServerOptions {
  readonly host?: string;
  readonly sessionDir?: string;
  readonly port?: number;
  readonly token?: string;
  readonly enableBridge?: boolean;
  readonly sessionManager?: DevToolsSessionManager;
  readonly maxHttpSessions?: number;
  readonly name?: string;
  readonly version?: string;
  readonly peer?: DevToolsPeerConfig;
  /** A listening peer paired and now uses `peerToken`; store it. Ignored with `sessionManager`. */
  readonly onPeerTokenPaired?: (peerToken: string) => void | Promise<void>;
  /** See `DevToolsSessionManagerOptions.blockAfterDelayedFailures`. Ignored with `sessionManager`. */
  readonly blockAfterDelayedFailures?: number;
  /** See `DevToolsSessionManagerOptions.blockAfterPermanentFailures`. Ignored with `sessionManager`. */
  readonly blockAfterPermanentFailures?: number;
}

export interface DevToolsMcpHttpServerEndpoint {
  readonly host: string;
  readonly port: number;
  readonly httpUrl: string;
  readonly bridgeUrl: string | null;
  readonly token: string;
}

export interface DevToolsMcpHttpServer {
  readonly sessionManager: DevToolsSessionManager;
  readonly token: string;
  readonly httpUrl: string;
  readonly bridgeUrl: string | null;
  readonly activeHttpSessionCount: number;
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
  getPeerToken(): string | undefined;
  start(): Promise<DevToolsMcpHttpServerEndpoint>;
  stop(): Promise<void>;
}

interface HttpMcpSessionEntry {
  readonly transport: StreamableHTTPServerTransport;
  readonly instance: BehavonDevToolsMcpInstance;
  lastActivityAt: number;
  closed: boolean;
}

const MAX_JSON_BODY_BYTES = 16 * 1024 * 1024;
const DEFAULT_HTTP_SESSION_IDLE_TTL_MS = 30 * 60 * 1000;
const MIN_EVICTABLE_IDLE_MS = 60 * 1000;

/** The pairing routes shared by the HTTP API: start, cancel, accept, and reading the token in use. */
async function handlePeerPairRoute(
  sessionManager: DevToolsSessionManager,
  pathname: string,
  body: Readonly<Record<string, unknown>>,
): Promise<unknown> {
  if (pathname === "/api/peer/pair/start") {
    return sessionManager.startPeerPairing({
      ...(typeof body.url === "string" && body.url.trim().length > 0 ? { url: body.url } : {}),
      ...(typeof body.ttlMs === "number" ? { ttlMs: body.ttlMs } : {}),
    });
  }
  if (pathname === "/api/peer/pair/cancel") return sessionManager.cancelPeerPairing();
  if (pathname === "/api/peer/pair/accept") {
    if (typeof body.pairingUri !== "string" || (body.role !== "host" && body.role !== "consumer")) {
      throw new Error("Pairing needs 'pairingUri' and 'role' ('host' or 'consumer')");
    }
    return sessionManager.acceptPeerPairing({
      pairingUri: body.pairingUri,
      role: body.role,
      ...(typeof body.label === "string" ? { label: body.label } : {}),
    });
  }
  return { peerToken: sessionManager.getPeerToken() ?? null };
}

function constantTimeEqual(actual: string, expected: string): boolean {
  const actualBuf = Buffer.from(actual);
  const expectedBuf = Buffer.from(expected);
  return actualBuf.length === expectedBuf.length && timingSafeEqual(actualBuf, expectedBuf);
}

/**
 * Reject cross-origin browser requests (CSRF) while allowing non-browser local clients
 * (such as AI agents / curl / Tauri backend) and same-origin requests.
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

function sendJson(
  res: ServerResponse,
  statusCode: number,
  body: unknown,
  extraHeaders?: Readonly<Record<string, string>>,
): void {
  if (res.headersSent) return;
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...extraHeaders,
  });
  res.end(JSON.stringify(body));
}

function sendJsonRpcError(
  res: ServerResponse,
  statusCode: number,
  code: number,
  message: string,
  extraHeaders?: Readonly<Record<string, string>>,
): void {
  sendJson(
    res,
    statusCode,
    {
      jsonrpc: "2.0",
      error: { code, message },
      id: null,
    },
    extraHeaders,
  );
}

class PayloadTooLargeError extends Error {
  constructor() {
    super("Request body exceeds maximum size limit");
  }
}

class InvalidJsonError extends Error {
  constructor() {
    super("Invalid JSON request body");
  }
}

async function readJsonBody(req: IncomingMessage, maxBytes = MAX_JSON_BODY_BYTES): Promise<unknown> {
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

function getHeaderString(value: string | string[] | undefined): string | undefined {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }
  if (Array.isArray(value) && value.length > 0) {
    const trimmed = value[0]?.trim();
    return trimmed && trimmed.length > 0 ? trimmed : undefined;
  }
  return undefined;
}

export function createDevToolsMcpHttpServer(
  options?: DevToolsMcpHttpServerOptions,
): DevToolsMcpHttpServer {
  const host = resolveListenHost(options?.host, "createDevToolsMcpHttpServer({ host })");
  const requestedPort = options?.port ?? 9228;
  const enableBridge = options?.enableBridge ?? true;
  const maxHttpSessions = options?.maxHttpSessions ?? 64;
  if (options?.token !== undefined) {
    validateBridgeToken(options.token);
  }
  const token = options?.token ?? randomBytes(24).toString("base64url");
  const ownsSessionManager = options?.sessionManager === undefined;
  const sessionManager =
    options?.sessionManager ??
    createDevToolsSessionManager({
      ...(options?.onPeerTokenPaired !== undefined ? { onPeerTokenPaired: options.onPeerTokenPaired } : {}),
      ...(options?.blockAfterDelayedFailures !== undefined ? { blockAfterDelayedFailures: options.blockAfterDelayedFailures } : {}),
      ...(options?.blockAfterPermanentFailures !== undefined ? { blockAfterPermanentFailures: options.blockAfterPermanentFailures } : {}),
    });

  const httpSessions = new Map<string, HttpMcpSessionEntry>();
  const sessionIdleTtlMs = DEFAULT_HTTP_SESSION_IDLE_TTL_MS;
  let httpServer: http.Server | undefined;
  let idleSweepTimer: ReturnType<typeof setInterval> | undefined;
  let resolvedHttpUrl = "";
  let resolvedBridgeUrl: string | null = null;
  let resolvedPort = 0;

  const cleanupHttpSession = async (sessionId: string | undefined, entry: HttpMcpSessionEntry): Promise<void> => {
    if (sessionId !== undefined && httpSessions.get(sessionId) === entry) {
      httpSessions.delete(sessionId);
    }
    if (entry.closed) return;
    entry.closed = true;
    try {
      await entry.instance.close();
    } catch {
      // Ignore cleanup errors for individual HTTP MCP sessions.
    }
  };

  const evictIdleHttpSessions = async (now = Date.now(), forceOneIfFull = false): Promise<void> => {
    const expired: Array<[string, HttpMcpSessionEntry]> = [];
    for (const [sid, entry] of httpSessions.entries()) {
      if (now - entry.lastActivityAt >= sessionIdleTtlMs) {
        expired.push([sid, entry]);
      }
    }
    for (const [sid, entry] of expired) {
      await cleanupHttpSession(sid, entry);
    }
    if (forceOneIfFull && httpSessions.size >= maxHttpSessions) {
      let oldest: [string, HttpMcpSessionEntry] | undefined;
      for (const pair of httpSessions.entries()) {
        if (oldest === undefined || pair[1].lastActivityAt < oldest[1].lastActivityAt) {
          oldest = pair;
        }
      }
      if (oldest !== undefined && now - oldest[1].lastActivityAt >= MIN_EVICTABLE_IDLE_MS) {
        await cleanupHttpSession(oldest[0], oldest[1]);
      }
    }
  };

  const handleHttpRequest = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    let pathname = "/";
    try {
      pathname = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
    } catch {
      sendJson(res, 400, { ok: false, error: "Invalid request URL" });
      return;
    }

    const peerPairRoutes = ["/api/peer/pair/start", "/api/peer/pair/cancel", "/api/peer/pair/accept", "/api/peer/token"];
    if (
      pathname !== "/mcp" &&
      pathname !== "/api/peer/status" &&
      pathname !== "/api/peer/config" &&
      !peerPairRoutes.includes(pathname)
    ) {
      sendJson(res, 404, { ok: false, error: `Unknown route: ${pathname}` });
      return;
    }

    const method = (req.method ?? "GET").toUpperCase();
    if (method === "OPTIONS" || !isSameOriginBrowserRequest(req)) {
      sendJson(res, 403, { ok: false, error: "Cross-origin browser requests are not allowed" });
      return;
    }

    if (!apiTokenMatches(req, token)) {
      sendJson(
        res,
        401,
        {
          ok: false,
          error: "Missing or invalid DevTools MCP token. Supply Authorization: Bearer <token> or X-Behavon-Token.",
        },
        { "WWW-Authenticate": "Bearer" },
      );
      return;
    }

    if (pathname === "/api/peer/status") {
      if (method !== "GET") {
        sendJson(res, 405, { ok: false, error: `Method not allowed: ${method}` }, { Allow: "GET" });
        return;
      }
      sendJson(res, 200, { ok: true, result: sessionManager.getPeerStatus() });
      return;
    }

    if (peerPairRoutes.includes(pathname)) {
      const expected = pathname === "/api/peer/token" ? "GET" : "POST";
      if (method !== expected) {
        sendJson(res, 405, { ok: false, error: `Method not allowed: ${method}` }, { Allow: expected });
        return;
      }
      try {
        const body = (expected === "POST" ? await readJsonBody(req) : {}) as Record<string, unknown> | undefined;
        const result = await handlePeerPairRoute(sessionManager, pathname, body ?? {});
        sendJson(res, 200, { ok: true, result });
      } catch (err: unknown) {
        if (err instanceof PayloadTooLargeError) {
          sendJson(res, 413, { ok: false, error: err.message });
          return;
        }
        sendJson(res, 400, { ok: false, error: err instanceof Error ? err.message : String(err) });
      }
      return;
    }

    if (pathname === "/api/peer/config") {
      if (method !== "POST") {
        sendJson(res, 405, { ok: false, error: `Method not allowed: ${method}` }, { Allow: "POST" });
        return;
      }
      try {
        const body = (await readJsonBody(req)) as Partial<DevToolsPeerConfig>;
        if (typeof body?.mode !== "string") {
          sendJson(res, 400, { ok: false, error: "Peer config 'mode' is required" });
          return;
        }
        const status = await sessionManager.configurePeer(body as DevToolsPeerConfig);
        sendJson(res, 200, { ok: true, result: status });
      } catch (err: unknown) {
        if (err instanceof PayloadTooLargeError) {
          sendJson(res, 413, { ok: false, error: err.message });
          return;
        }
        const msg = err instanceof Error ? err.message : String(err);
        const statusCode = msg.includes("EADDRINUSE") ? 409 : 400;
        sendJson(res, statusCode, { ok: false, error: msg });
      }
      return;
    }

    const sessionId = getHeaderString(req.headers["mcp-session-id"]);

    try {
      if (method === "POST") {
        let parsedBody: unknown;
        try {
          parsedBody = await readJsonBody(req);
        } catch (err: unknown) {
          if (err instanceof PayloadTooLargeError) {
            sendJsonRpcError(res, 413, -32000, err.message);
            return;
          }
          sendJsonRpcError(res, 400, -32700, "Parse error: invalid JSON");
          return;
        }

        if (sessionId !== undefined) {
          const existing = httpSessions.get(sessionId);
          if (existing === undefined) {
            sendJsonRpcError(res, 404, -32001, `Unknown MCP session '${sessionId}'`);
            return;
          }
          existing.lastActivityAt = Date.now();
          await existing.transport.handleRequest(req, res, parsedBody);
          return;
        }

        if (!isInitializeRequest(parsedBody)) {
          sendJsonRpcError(res, 400, -32000, "Bad Request: No valid session ID provided");
          return;
        }

        if (httpSessions.size >= maxHttpSessions) {
          await evictIdleHttpSessions(Date.now(), true);
        }
        if (httpSessions.size >= maxHttpSessions) {
          sendJsonRpcError(res, 503, -32000, "Maximum concurrent MCP HTTP sessions reached");
          return;
        }

        const instance = createBehavonDevToolsMcpServer({
          sessionManager,
          ownsSessionManager: false,
          ...(options?.sessionDir !== undefined ? { sessionDir: options.sessionDir }
            : (["127.0.0.1", "::1", "localhost"].includes(host.toLowerCase()) &&
                ["127.0.0.1", "::1"].includes((httpServer?.address() as AddressInfo | null)?.address ?? ""))
              ? {} : { sessionDir: null }),
          ...(options?.name !== undefined ? { name: options.name } : {}),
          ...(options?.version !== undefined ? { version: options.version } : {}),
        });

        let entry!: HttpMcpSessionEntry;
        const transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: () => randomUUID(),
          onsessioninitialized: (sid) => {
            httpSessions.set(sid, entry);
          },
          onsessionclosed: (sid) => {
            void cleanupHttpSession(sid, entry);
          },
        });
        entry = { transport, instance, lastActivityAt: Date.now(), closed: false };
        transport.onclose = () => {
          void cleanupHttpSession(transport.sessionId, entry);
        };

        try {
          await instance.mcpServer.connect(transport);
          await transport.handleRequest(req, res, parsedBody);
        } catch (err) {
          await cleanupHttpSession(transport.sessionId, entry);
          throw err;
        }
        if (transport.sessionId === undefined && !entry.closed) {
          await cleanupHttpSession(undefined, entry);
        }
        return;
      }

      if (method === "GET" || method === "DELETE") {
        if (sessionId === undefined) {
          sendJsonRpcError(res, 400, -32000, "Bad Request: Missing mcp-session-id header");
          return;
        }
        const existing = httpSessions.get(sessionId);
        if (existing === undefined) {
          sendJsonRpcError(res, 404, -32001, `Unknown MCP session '${sessionId}'`);
          return;
        }
        existing.lastActivityAt = Date.now();
        await existing.transport.handleRequest(req, res);
        if (method === "DELETE") {
          await cleanupHttpSession(sessionId, existing);
        }
        return;
      }

      sendJson(res, 405, { ok: false, error: `Method not allowed: ${method}` }, { Allow: "GET, POST, DELETE" });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      sendJsonRpcError(res, 500, -32603, message);
    }
  };

  return {
    sessionManager,
    token,
    get httpUrl(): string {
      return resolvedHttpUrl;
    },
    get bridgeUrl(): string | null {
      return resolvedBridgeUrl;
    },
    get activeHttpSessionCount(): number {
      return httpSessions.size;
    },
    getPeerStatus(): DevToolsPeerStatus {
      return sessionManager.getPeerStatus();
    },
    async configurePeer(config: DevToolsPeerConfig): Promise<DevToolsPeerStatus> {
      return sessionManager.configurePeer(config);
    },
    startPeerPairing: (pairingOptions) => sessionManager.startPeerPairing(pairingOptions),
    cancelPeerPairing: () => sessionManager.cancelPeerPairing(),
    acceptPeerPairing: (input) => sessionManager.acceptPeerPairing(input),
    getPeerToken: () => sessionManager.getPeerToken(),
    async start(): Promise<DevToolsMcpHttpServerEndpoint> {
      if (httpServer !== undefined) {
        return Object.freeze({
          host,
          port: resolvedPort,
          httpUrl: resolvedHttpUrl,
          bridgeUrl: resolvedBridgeUrl,
          token,
        });
      }

      const srv = http.createServer((req, res) => {
        void handleHttpRequest(req, res);
      });

      await new Promise<void>((resolve, reject) => {
        srv.once("error", reject);
        srv.listen(requestedPort, host, () => {
          srv.off("error", reject);
          resolve();
        });
      });

      const addr = srv.address() as AddressInfo;
      const actualPort = addr.port;
      const urlHost = addr.address.includes(":") ? `[${addr.address}]` : addr.address;
      resolvedPort = actualPort;
      resolvedHttpUrl = `http://${urlHost}:${actualPort}/mcp`;
      httpServer = srv;

      if (enableBridge) {
        try {
          const endpoint = await sessionManager.startBridge({
            httpServer: srv,
            host: addr.address,
            port: actualPort,
            token,
          });
          resolvedBridgeUrl = endpoint.url;
        } catch (err) {
          httpServer = undefined;
          resolvedHttpUrl = "";
          resolvedBridgeUrl = null;
          resolvedPort = 0;
          await new Promise<void>((resolve) => srv.close(() => resolve()));
          throw err;
        }
      } else {
        resolvedBridgeUrl = null;
      }

      if (options?.peer !== undefined && options.peer.mode !== "off") {
        try {
          await sessionManager.configurePeer(options.peer);
        } catch (err) {
          await sessionManager.stopBridge();
          httpServer = undefined;
          resolvedHttpUrl = "";
          resolvedBridgeUrl = null;
          resolvedPort = 0;
          srv.closeAllConnections();
          await new Promise<void>((resolve) => srv.close(() => resolve()));
          throw err;
        }
      }

      idleSweepTimer = setInterval(() => {
        void evictIdleHttpSessions();
      }, 60_000);
      idleSweepTimer.unref?.();

      return Object.freeze({
        host: addr.address,
        port: actualPort,
        httpUrl: resolvedHttpUrl,
        bridgeUrl: resolvedBridgeUrl,
        token,
      });
    },
    async stop(): Promise<void> {
      if (idleSweepTimer !== undefined) {
        clearInterval(idleSweepTimer);
        idleSweepTimer = undefined;
      }
      const entries = [...httpSessions.entries()];
      httpSessions.clear();
      await Promise.all(
        entries.map(async ([sid, entry]) => {
          try {
            await entry.transport.close();
          } catch {
            // Ignore transport close error.
          }
          await cleanupHttpSession(sid, entry);
        }),
      );

      if (ownsSessionManager) {
        await sessionManager.closeAll();
      } else {
        await sessionManager.stopBridge();
      }

      if (httpServer !== undefined) {
        const srv = httpServer;
        httpServer = undefined;
        srv.closeAllConnections();
        await new Promise<void>((resolve) => srv.close(() => resolve()));
      }
      resolvedHttpUrl = "";
      resolvedBridgeUrl = null;
      resolvedPort = 0;
    },
  };
}
