import http, { type IncomingMessage } from "node:http";
import type { AddressInfo, Socket } from "node:net";
import type { Duplex } from "node:stream";
import { WebSocket, WebSocketServer } from "ws";
import {
  createBridgeHandshakeRateLimiter,
  inspectionBridgeHandshakeTimeoutMs,
  inspectionBridgeMaxFrameBytes,
  inspectionBridgePreAuthMaxFrameBytes,
  inspectionBridgePreAuthMaxTotalBytes,
  isInspectionBridgeProtocolString,
  isSafeBridgeUpgradeUrl,
  type DevToolsPeerConfig,
  type DevToolsPeerListenerHandle,
  type DevToolsPeerSocketLike,
  type DevToolsPeerTransportAdapter,
} from "behavon/inspector";
import { createConnectionGuard, type ConnectionFailureKind, type ConnectionGuard } from "./connection-guard.js";
import { guardPreAuthBytes } from "./pre-auth-guard.js";

/** Whether a frame is a JSON object carrying a Behavon protocol string of any version. */
export function isRecognizedFrame(text: string): boolean {
  try {
    const parsed: unknown = JSON.parse(text);
    return typeof parsed === "object" && parsed !== null &&
      isInspectionBridgeProtocolString((parsed as { protocol?: unknown }).protocol);
  } catch {
    return false;
  }
}

// `onPolicyClose` runs when this side closes the socket with 1008 (policy violation) or 1009 (a frame
// over the limit before authentication, REVIEW-174).
function wrapWsSocket(
  socket: WebSocket,
  onPolicyClose?: (code: number, reason: string) => void,
  onAuthenticated?: () => void,
  netSocket?: Socket,
  onLocalClose?: () => void,
): DevToolsPeerSocketLike {
  return {
    markAuthenticated(): void {
      onAuthenticated?.();
    },
    // TCP bytes received, so a frame still crossing the line counts as activity (REVIEW-176).
    bytesReceived(): number {
      return netSocket?.bytesRead ?? 0;
    },
    get readyState(): number {
      return socket.readyState;
    },
    send(data: string): void {
      socket.send(data);
    },
    close(code?: number, reason?: string): void {
      if (code === 1008 || code === 1009) onPolicyClose?.(code, reason ?? "");
      // The peer controller drops the link when it closes it, so its place is free from here on.
      onLocalClose?.();
      socket.close(code, reason);
    },
    onMessage(handler: (text: string, byteLength?: number) => void): void {
      socket.on("message", (rawData) => {
        const byteLength =
          typeof rawData === "string"
            ? Buffer.byteLength(rawData)
            : Array.isArray(rawData)
              ? rawData.reduce((sum, part) => sum + part.length, 0)
              : rawData.byteLength;
        const text =
          typeof rawData === "string"
            ? rawData
            : Buffer.isBuffer(rawData)
              ? rawData.toString("utf8")
              : Array.isArray(rawData)
                ? Buffer.concat(rawData).toString("utf8")
                : Buffer.from(rawData).toString("utf8");
        handler(text, byteLength);
      });
    },
    onClose(handler: (code?: number, reason?: string) => void): void {
      socket.on("close", (code: number, reason: Buffer) => {
        handler(code, reason.toString("utf8"));
      });
    },
    onError(handler: (err: Error) => void): void {
      socket.on("error", (err) => {
        handler(err instanceof Error ? err : new Error(String(err)));
      });
    },
  };
}

// The listener's refusals of an upgrade, in words for `lastError` (REVIEW-111). The dialer keeps dialing.
const UPGRADE_REFUSALS: Readonly<Record<string, string>> = {
  "403": "The peer has this address on its block list (HTTP 403); delete its line from blocked-ips.txt on the peer's PC to connect again",
  "429": "The peer is blocking this address for a while after failed attempts (HTTP 429); this side connects once the block ends",
  "503": "The peer is already connected to another connection (HTTP 503); this side connects once that connection ends",
};

function describeUpgradeRefusal(err: Error): Error {
  const status = /^Unexpected server response: (\d+)$/.exec(err.message)?.[1];
  const text = status !== undefined ? UPGRADE_REFUSALS[status] : undefined;
  return text !== undefined ? new Error(text) : err;
}

export interface NodePeerTransportAdapterOptions {
  /** Connection log and block list shared with the bridge port (FEAT-046, FEAT-047). */
  readonly guard?: ConnectionGuard;
}

export function createNodePeerTransportAdapter(options?: NodePeerTransportAdapterOptions): DevToolsPeerTransportAdapter {
  const guard = options?.guard ?? createConnectionGuard();
  return {
    async listen({ host, port, onConnection }): Promise<DevToolsPeerListenerHandle> {
      const srv = http.createServer((_req, res) => {
        res.writeHead(426, {
          "Content-Type": "application/json; charset=utf-8",
          Upgrade: "websocket",
          Connection: "Upgrade",
        });
        res.end(
          JSON.stringify({
            ok: false,
            error: "Peer port accepts only behavon-devtools-peer/v2 WebSocket upgrades on /peer and /peer-pair",
          }),
        );
      });

      // Only the cap on concurrent handshakes; failures and blocks go to the connection guard.
      const handshakeLimiter = createBridgeHandshakeRateLimiter();
      // The remote side of a peer port is one user: while an authenticated connection is open, no new
      // connection is taken (FEAT-047).
      let authenticatedCount = 0;
      // The smaller limit before authentication is checked per frame by the peer controller (REVIEW-174).
      const wss = new WebSocketServer({ noServer: true, maxPayload: inspectionBridgeMaxFrameBytes });
      const acceptPeerSocket = (ws: WebSocket, req: IncomingMessage, releasePendingOnce: () => void): void => {
        const remoteIp = req.socket.remoteAddress;
        const origin = typeof req.headers.origin === "string" ? req.headers.origin : undefined;
        let authenticated = false;
        // The first frame before authentication, for the log and to tell our format from anything else.
        let firstFrame: { readonly text: string; readonly length: number; readonly recognized: boolean } | undefined;
        ws.on("message", (rawData) => {
          if (authenticated || firstFrame !== undefined) return;
          const buf = Array.isArray(rawData) ? Buffer.concat(rawData) : Buffer.from(rawData as Buffer);
          firstFrame = {
            text: buf.toString("utf8", 0, Math.min(buf.length, 4096)),
            length: buf.length,
            // A frame over the pre-authentication limit is refused for its size alone.
            recognized: buf.length <= inspectionBridgePreAuthMaxFrameBytes && isRecognizedFrame(buf.toString("utf8")),
          };
        });
        // A failure is counted once per socket: when this side closes it with 1008 or 1009, or when the
        // close event carries one. The close event carries the code the client sent back, so a client
        // that drops the connection without answering would otherwise never be counted (REVIEW-111).
        let failureRecorded = false;
        const recordFailureOnce = (code: number, reason: string, tooMuch = false): void => {
          if (failureRecorded) return;
          failureRecorded = true;
          // Before authentication, something our apps never send is the permanent kind (FEAT-047).
          let kind: ConnectionFailureKind = "delayed";
          if (!authenticated && (tooMuch || code === 1009 || (firstFrame !== undefined && !firstFrame.recognized))) {
            kind = "permanent";
          }
          guard.fail(kind, {
            port: "peer",
            ip: remoteIp,
            origin,
            reason: reason.length > 0 ? reason : `Closed with ${String(code)}`,
            ...(firstFrame !== undefined ? { sample: firstFrame.text, length: firstFrame.length } : {}),
          });
        };
        // The one-connection place is freed once: when this side closes the socket (the peer controller
        // drops the link then, e.g. on a keepalive timeout over a link that died without a FIN) or when the
        // close event comes. ws waits up to 30 seconds for the other side to answer a close (REVIEW-111).
        let slotReleased = false;
        const releaseSlotOnce = (): void => {
          if (!authenticated || slotReleased) return;
          slotReleased = true;
          authenticatedCount -= 1;
        };
        ws.once("close", (code, reasonBuf) => {
          releasePendingOnce();
          releaseSlotOnce();
          if (code === 1008 || code === 1009) recordFailureOnce(code, reasonBuf.toString("utf8"));
        });
        // ws refuses a frame over `maxPayload` from its header alone and closes with 1009 itself.
        ws.on("error", (err: Error & { code?: string }) => {
          if (err.code === "WS_ERR_UNSUPPORTED_MESSAGE_LENGTH") recordFailureOnce(1009, "Frame too large", true);
        });
        let path = "/peer";
        try {
          path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
        } catch {
          // The upgrade handler already refused malformed URLs.
        }
        // Raw bytes before authentication, so a large frame is cut off before it is complete. A pairing
        // socket never authenticates in this sense and keeps the limit to its end.
        const stopPreAuthGuard = guardPreAuthBytes(req.socket, inspectionBridgePreAuthMaxTotalBytes, () => {
          recordFailureOnce(1009, "Too many bytes before authentication", true);
          ws.terminate();
        });
        ws.once("close", stopPreAuthGuard);
        const onAuthenticated = (): void => {
          stopPreAuthGuard();
          if (authenticated) return;
          authenticated = true;
          authenticatedCount += 1;
          guard.succeed(remoteIp);
        };
        onConnection(wrapWsSocket(ws, (code, reason) => recordFailureOnce(code, reason), onAuthenticated, req.socket as Socket, releaseSlotOnce), { path });
      };

      srv.on("upgrade", (req: IncomingMessage, socket: Duplex, head: Buffer) => {
        let pathname = "/";
        try {
          pathname = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
        } catch {
          socket.write("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
          socket.destroy();
          return;
        }
        if (pathname !== "/peer" && pathname !== "/peer-pair") {
          socket.write("HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n");
          socket.destroy();
          return;
        }
        if (!isSafeBridgeUpgradeUrl(req.url)) {
          socket.write("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
          socket.destroy();
          return;
        }
        const blocked = guard.check({
          port: "peer",
          ip: req.socket.remoteAddress,
          origin: typeof req.headers.origin === "string" ? req.headers.origin : undefined,
        });
        if (blocked !== undefined) {
          socket.write(
            blocked === "permanent"
              ? "HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n"
              : "HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\n\r\n",
          );
          socket.destroy();
          return;
        }
        if (authenticatedCount > 0) {
          socket.write("HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n");
          socket.destroy();
          return;
        }
        if (!handshakeLimiter.tryAcquirePending()) {
          socket.write("HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n");
          socket.destroy();
          return;
        }
        // The slot belongs to this upgrade request: ws can refuse the upgrade without calling back.
        let pendingReleased = false;
        const releaseTimer = setTimeout(() => releasePendingOnce(), inspectionBridgeHandshakeTimeoutMs);
        releaseTimer.unref?.();
        const releasePendingOnce = (): void => {
          clearTimeout(releaseTimer);
          if (!pendingReleased) {
            pendingReleased = true;
            handshakeLimiter.releasePending();
          }
        };
        socket.once("close", releasePendingOnce);
        try {
          wss.handleUpgrade(req, socket, head, (ws) => {
            acceptPeerSocket(ws, req, releasePendingOnce);
          });
        } catch {
          releasePendingOnce();
          socket.destroy();
        }
      });

      await new Promise<void>((resolve, reject) => {
        srv.once("error", reject);
        srv.listen(port, host, () => {
          srv.off("error", reject);
          resolve();
        });
      });

      const addr = srv.address() as AddressInfo;
      const urlHost = addr.address.includes(":") ? `[${addr.address}]` : addr.address;
      const listenUrl = `ws://${urlHost}:${addr.port}/peer`;

      return {
        port: addr.port,
        listenUrl,
        async close(): Promise<void> {
          guard.flush();
          for (const client of wss.clients) {
            try {
              client.close(1000, "Peer listener stopping");
            } catch {
              // Ignore.
            }
          }
          await new Promise<void>((resolve) => wss.close(() => resolve()));
          srv.closeAllConnections();
          await new Promise<void>((resolve) => srv.close(() => resolve()));
        },
      };
    },
    connect({ url, onOpen, onError, onClose }): { close(): void } {
      const ws = new WebSocket(url, { maxPayload: inspectionBridgeMaxFrameBytes });
      // The same raw-byte limit before authentication as the listening side; the listener's frames
      // before authentication are `pqc-server-init` and `pqc-server-finish` (or `pair-offer` and
      // `pair-complete` on a pairing socket). The TCP socket comes from the `upgrade` event, but the
      // counter starts on `open`: a `data` listener added before ws attaches its own would make the
      // socket flow and drop the bytes ws puts back with `unshift`. Bytes that came with the 101 response
      // are therefore not counted; the per-frame check in the peer controller still covers them.
      let netSocket: Socket | undefined;
      let stopPreAuthGuard = (): void => undefined;
      ws.once("upgrade", (res) => {
        netSocket = res.socket;
      });
      ws.once("close", () => stopPreAuthGuard());
      ws.once("open", () => {
        if (netSocket !== undefined) {
          stopPreAuthGuard = guardPreAuthBytes(netSocket, inspectionBridgePreAuthMaxTotalBytes, () => ws.terminate());
        }
        onOpen(wrapWsSocket(ws, undefined, () => stopPreAuthGuard(), netSocket));
      });
      ws.on("error", (err) => {
        onError(err instanceof Error ? describeUpgradeRefusal(err) : new Error(String(err)));
      });
      ws.once("close", (code: number, reason: Buffer) => {
        onClose(code, reason.toString("utf8"));
      });
      return {
        close(): void {
          try {
            ws.close(1000, "Peer connector stopping");
          } catch {
            // Ignore.
          }
        },
      };
    },
  };
}

export function resolvePeerConfigFromCli(input: {
  readonly role: string | undefined;
  readonly listen: string | undefined;
  readonly connect: string | undefined;
  readonly token: string | undefined;
  readonly label: string | undefined;
  readonly defaultListenPort: number;
}): DevToolsPeerConfig | undefined {
  const role = (input.role ?? "off").trim().toLowerCase();
  if (role === "off") {
    if (input.listen !== undefined || input.connect !== undefined) {
      throw new RangeError("--peer-listen and --peer-connect require --peer-role host or consumer");
    }
    return undefined;
  }
  if (role !== "host" && role !== "consumer") {
    throw new RangeError(`Invalid --peer-role value: ${role} (expected off, host, or consumer)`);
  }
  if (input.listen !== undefined && input.connect !== undefined) {
    throw new RangeError("Cannot specify both --peer-listen and --peer-connect");
  }
  const peerToken = (input.token ?? process.env.BEHAVON_DEVTOOLS_PEER_TOKEN ?? "").trim();
  if (peerToken.length < 8) {
    throw new RangeError("--peer-token (or BEHAVON_DEVTOOLS_PEER_TOKEN) must be at least 8 characters when peer mode is enabled");
  }

  if (input.connect !== undefined) {
    const mode = role === "host" ? "host-reverse" : "consumer-connect";
    return {
      mode,
      remoteUrl: input.connect.trim(),
      peerToken,
      ...(input.label !== undefined ? { label: input.label.trim() } : {}),
    };
  }

  // Listen mode
  let listenHost = "0.0.0.0";
  let listenPort = input.defaultListenPort;
  if (input.listen !== undefined) {
    const raw = input.listen.trim();
    const lastColon = raw.lastIndexOf(":");
    if (lastColon === -1) {
      if (!/^\d+$/.test(raw)) {
        throw new RangeError(`Invalid --peer-listen value: ${raw}`);
      }
      listenPort = Number(raw);
    } else {
      listenHost = raw.slice(0, lastColon).replace(/^\[|\]$/g, "") || "0.0.0.0";
      const portStr = raw.slice(lastColon + 1);
      if (!/^\d+$/.test(portStr)) {
        throw new RangeError(`Invalid --peer-listen port: ${raw}`);
      }
      listenPort = Number(portStr);
    }
  }
  if (!Number.isInteger(listenPort) || listenPort < 0 || listenPort > 65535) {
    throw new RangeError(`Invalid --peer-listen port: ${String(listenPort)}`);
  }

  const mode = role === "host" ? "host-listen" : "consumer-listen";
  return {
    mode,
    listenHost,
    listenPort,
    peerToken,
    ...(input.label !== undefined ? { label: input.label.trim() } : {}),
  };
}
