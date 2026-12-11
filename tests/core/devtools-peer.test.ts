import { describe, expect, it, vi } from "vitest";
import {
  createBridgePqcClientHandshake,
  createDevToolsPeerController,
  parsePeerPairingUri,
  type DevToolsPeerSocketLike,
  type DevToolsPeerTransportAdapter,
} from "../../src/inspector.js";

const PEER_TOKEN = "peer-token-123456";
const utf8Length = (text: string): number => new TextEncoder().encode(text).length;

// Like `ws`: a close reason over 123 UTF-8 bytes throws and leaves the socket open.
class WsLikePeerSocket implements DevToolsPeerSocketLike {
  readyState = 1;
  readonly sent: string[] = [];
  readonly closeCalls: Array<{ readonly code: number | undefined; readonly reason: string | undefined }> = [];
  private messageHandler: ((text: string) => void) | undefined;
  private closeHandler: (() => void) | undefined;

  send(data: string): void {
    this.sent.push(data);
  }
  close(code?: number, reason?: string): void {
    if (reason !== undefined && utf8Length(reason) > 123) {
      throw new RangeError("The message must not be greater than 123 bytes");
    }
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.closeCalls.push({ code, reason });
    this.closeHandler?.();
  }
  onMessage(handler: (text: string) => void): void {
    this.messageHandler = handler;
  }
  onClose(handler: () => void): void {
    this.closeHandler = handler;
  }
  onError(): void {}
  receive(payload: unknown): void {
    this.messageHandler?.(JSON.stringify(payload));
  }
  sentKind(kind: string): Record<string, unknown> | undefined {
    for (const text of this.sent) {
      const parsed = JSON.parse(text) as Record<string, unknown>;
      if (parsed.kind === kind) return parsed;
    }
    return undefined;
  }
}

async function waitFor(predicate: () => boolean, timeoutMs = 5000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error("Timed out waiting for condition");
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 20));

async function startListeningPeer() {
  let accept: ((socket: DevToolsPeerSocketLike, info?: { readonly path?: string }) => void) | undefined;
  const adapter: DevToolsPeerTransportAdapter = {
    async listen({ onConnection }) {
      accept = onConnection;
      return { port: 9230, listenUrl: "ws://127.0.0.1:9230/peer", async close() {} };
    },
    connect() {
      return { close() {} };
    },
  };
  const controller = createDevToolsPeerController({
    adapter,
    callbacks: {
      listLocalSessions: () => [],
      queryLocalSession: async () => null,
      closeLocalSession: () => false,
    },
  });
  await controller.reconfigure({ mode: "host-listen", listenHost: "127.0.0.1", listenPort: 0, peerToken: PEER_TOKEN });
  return {
    controller,
    connect(): WsLikePeerSocket {
      const socket = new WsLikePeerSocket();
      accept!(socket, { path: "/peer" });
      return socket;
    },
  };
}

// One end of an in-memory connection; delivery is asynchronous, as on a real socket.
class LoopbackPeerSocket implements DevToolsPeerSocketLike {
  readyState = 1;
  other: LoopbackPeerSocket | undefined;
  private messageHandler: ((text: string) => void) | undefined;
  private closeHandler: (() => void) | undefined;

  send(data: string): void {
    if (this.readyState !== 1) throw new Error("Socket is closed");
    const target = this.other;
    queueMicrotask(() => target?.messageHandler?.(data));
  }
  close(): void {
    if (this.readyState === 3) return;
    this.readyState = 3;
    const target = this.other;
    // The close event comes after close() returns, and after any message already sent, which the
    // receiver handles on a promise chain.
    setTimeout(() => {
      this.closeHandler?.();
      target?.close();
    }, 0);
  }
  onMessage(handler: (text: string) => void): void {
    this.messageHandler = handler;
  }
  onClose(handler: () => void): void {
    this.closeHandler = handler;
  }
  onError(): void {}
}

async function startPairingListener() {
  let accept: ((socket: DevToolsPeerSocketLike, info?: { readonly path?: string }) => void) | undefined;
  const paired: string[] = [];
  const adapter: DevToolsPeerTransportAdapter = {
    async listen({ onConnection }) {
      accept = onConnection;
      return { port: 9230, listenUrl: "ws://127.0.0.1:9230/peer", async close() {} };
    },
    connect({ url, onOpen }) {
      const client = new LoopbackPeerSocket();
      const server = new LoopbackPeerSocket();
      client.other = server;
      server.other = client;
      queueMicrotask(() => {
        onOpen(client);
        accept!(server, { path: new URL(url).pathname });
      });
      return { close: () => client.close() };
    },
  };
  const controller = createDevToolsPeerController({
    adapter,
    callbacks: {
      listLocalSessions: () => [],
      queryLocalSession: async () => null,
      closeLocalSession: () => false,
      onPeerTokenPaired: (token) => {
        paired.push(token);
      },
    },
  });
  await controller.reconfigure({ mode: "host-listen", listenHost: "127.0.0.1", listenPort: 0, peerToken: "" });
  return {
    controller,
    paired,
    connectIdle(): WsLikePeerSocket {
      const socket = new WsLikePeerSocket();
      accept!(socket, { path: "/peer-pair" });
      return socket;
    },
  };
}

describe("devtools peer pairing connections", () => {
  it("REVIEW-103: an idle unauthenticated connection does not block pairing", async () => {
    const peer = await startPairingListener();
    const idle: WsLikePeerSocket[] = [];
    try {
      const offer = peer.controller.startPairing();
      idle.push(peer.connectIdle(), peer.connectIdle(), peer.connectIdle());
      for (const socket of idle) expect(socket.sentKind("pqc-server-init")).toBeDefined();

      const result = await peer.controller.pairWith(offer.pairingUri);

      expect(peer.paired).toEqual([result.peerToken]);
      expect(peer.controller.getStatus().pairing).toMatchObject({ state: "paired", sas: result.sas });
      for (const socket of idle) expect(socket.closeCalls).toEqual([]);
    } finally {
      for (const socket of idle) socket.close();
      await peer.controller.stop();
    }
  });

  it("REVIEW-103: a connection that sends a malformed message does not block pairing or count as a failure", async () => {
    const peer = await startPairingListener();
    try {
      const offer = peer.controller.startPairing();
      for (let attempt = 0; attempt < 6; attempt += 1) {
        const socket = peer.connectIdle();
        socket.receive({ protocol: "not-the-bridge" });
        await settle();
        expect(socket.closeCalls).toEqual([{ code: 1008, reason: "Peer pairing protocol mismatch" }]);
      }
      expect(peer.controller.getStatus().pairing?.state).toBe("waiting");
      await expect(peer.controller.pairWith(offer.pairingUri)).resolves.toMatchObject({ peerToken: expect.any(String) });
    } finally {
      await peer.controller.stop();
    }
  });

  it("REVIEW-103: only one authenticated dialer commits", async () => {
    const peer = await startPairingListener();
    try {
      const offer = peer.controller.startPairing();
      const results = await Promise.allSettled([
        peer.controller.pairWith(offer.pairingUri),
        peer.controller.pairWith(offer.pairingUri),
      ]);

      expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
      expect(peer.paired).toHaveLength(1);
      const won = results.find((r) => r.status === "fulfilled") as PromiseFulfilledResult<{ peerToken: string }>;
      expect(won.value.peerToken).toBe(peer.paired[0]);
      expect(peer.controller.getConfig().peerToken).toBe(peer.paired[0]);
      expect(peer.controller.getStatus().pairing?.state).toBe("paired");
    } finally {
      await peer.controller.stop();
    }
  });

  it("REVIEW-103: five wrong secrets revoke the offer for a connection that was already open", async () => {
    const peer = await startPairingListener();
    try {
      const offer = peer.controller.startPairing();
      const held = peer.connectIdle();
      const parsed = parsePeerPairingUri(offer.pairingUri);
      const forged = offer.pairingUri.replace(parsed.secret, "B".repeat(parsed.secret.length));
      for (let attempt = 0; attempt < 5; attempt += 1) {
        await expect(peer.controller.pairWith(forged)).rejects.toThrow();
      }
      await waitFor(() => peer.controller.getStatus().pairing?.state === "revoked");

      const pending = await createBridgePqcClientHandshake(parsed.secret).processServerInit(
        held.sentKind("pqc-server-init") as never,
      );
      held.receive(pending.clientFinish);
      await waitFor(() => held.readyState === 3);
      pending.destroy();

      expect(held.closeCalls[0]!.code).toBe(1008);
      expect(held.sentKind("pqc-server-finish")).toBeUndefined();
      expect(peer.paired).toEqual([]);
      expect(peer.controller.getStatus().pairing?.state).toBe("revoked");
    } finally {
      await peer.controller.stop();
    }
  });
});

describe("devtools peer pairing frame limit (REVIEW-174)", () => {
  it("a pairing socket reads a frame of exactly 64 KiB and closes one byte larger with 1009", async () => {
    const peer = await startPairingListener();
    try {
      peer.controller.startPairing();
      const padded = (bytes: number): Record<string, string> => {
        const base = JSON.stringify({ protocol: "behavon-devtools-bridge/v2", kind: "x", pad: "" }).length;
        return { protocol: "behavon-devtools-bridge/v2", kind: "x", pad: "p".repeat(bytes - base) };
      };
      const atLimit = peer.connectIdle();
      atLimit.receive(padded(64 * 1024));
      await settle();
      expect(atLimit.closeCalls).toEqual([{ code: 1008, reason: "PQC handshake required" }]);
      const over = peer.connectIdle();
      over.receive(padded(64 * 1024 + 1));
      await settle();
      expect(over.closeCalls).toEqual([{ code: 1009, reason: "Peer pairing frame too large" }]);
    } finally {
      await peer.controller.stop();
    }
  });
});

// A network between two controllers that can go silent: frames and close events stop crossing it,
// as when a remote line drops, while each end still sees its own close().
class SeverableNetwork {
  severed = false;
  dials = 0;
}

class SeverablePeerSocket implements DevToolsPeerSocketLike {
  readyState = 1;
  other: SeverablePeerSocket | undefined;
  private messageHandler: ((text: string) => void) | undefined;
  private closeHandler: (() => void) | undefined;

  constructor(private readonly network: SeverableNetwork) {}

  send(data: string): void {
    if (this.readyState !== 1) throw new Error("Socket is closed");
    if (this.network.severed) return;
    const target = this.other;
    queueMicrotask(() => target?.messageHandler?.(data));
  }
  close(): void {
    if (this.readyState === 3) return;
    this.readyState = 3;
    const target = this.other;
    const crosses = !this.network.severed;
    setTimeout(() => {
      this.closeHandler?.();
      if (crosses) target?.close();
    }, 0);
  }
  onMessage(handler: (text: string) => void): void {
    this.messageHandler = handler;
  }
  onClose(handler: () => void): void {
    this.closeHandler = handler;
  }
  onError(): void {}
}

const REMOTE_SESSION = {
  sessionId: "s1",
  kind: "live",
  runtimeId: "runtime-1",
  connected: true,
  createdAt: 1,
} as const;

async function startSeverablePeers(keepaliveIntervalMs: number) {
  const network = new SeverableNetwork();
  let accept: ((socket: DevToolsPeerSocketLike, info?: { readonly path?: string }) => void) | undefined;
  const host = createDevToolsPeerController({
    keepaliveIntervalMs,
    adapter: {
      async listen({ onConnection }) {
        accept = onConnection;
        return { port: 9230, listenUrl: "ws://127.0.0.1:9230/peer", async close() {} };
      },
      connect() {
        return { close() {} };
      },
    },
    callbacks: {
      listLocalSessions: () => [REMOTE_SESSION],
      queryLocalSession: async () => ({ answered: true }),
      closeLocalSession: () => false,
    },
  });
  await host.reconfigure({ mode: "host-listen", listenHost: "127.0.0.1", listenPort: 0, peerToken: PEER_TOKEN });

  const consumer = createDevToolsPeerController({
    keepaliveIntervalMs,
    requestTimeoutMs: 60_000,
    reconnectBaseMs: 10,
    reconnectMaxMs: 10,
    adapter: {
      async listen() {
        throw new Error("not used");
      },
      connect({ url, onOpen }) {
        network.dials += 1;
        const client = new SeverablePeerSocket(network);
        const server = new SeverablePeerSocket(network);
        client.other = server;
        server.other = client;
        queueMicrotask(() => {
          onOpen(client);
          accept!(server, { path: new URL(url).pathname });
        });
        return { close: () => client.close() };
      },
    },
    callbacks: {
      listLocalSessions: () => [],
      queryLocalSession: async () => null,
      closeLocalSession: () => false,
    },
  });
  await consumer.reconfigure({ mode: "consumer-connect", remoteUrl: "ws://127.0.0.1:9230/peer", peerToken: PEER_TOKEN });
  return { network, host, consumer };
}

describe("devtools peer keepalive (REVIEW-175)", () => {
  it("a link that goes silent without a close frame is dropped, its sessions and pending query end, and the consumer dials again", async () => {
    const { network, host, consumer } = await startSeverablePeers(50);
    try {
      await waitFor(() => consumer.listRemoteSessions().length === 1);
      const localSessionId = consumer.listRemoteSessions()[0]!.localSessionId;
      await expect(consumer.queryRemoteSession(localSessionId, "listModels", {})).resolves.toEqual({ answered: true });
      // Several keepalive rounds pass while the line is up: pongs keep the link.
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(consumer.listRemoteSessions()).toHaveLength(1);
      expect(network.dials).toBe(1);

      network.severed = true;
      const pending = consumer.queryRemoteSession(localSessionId, "listModels", {});
      await expect(pending).rejects.toThrow("Peer keepalive timed out");
      expect(consumer.listRemoteSessions()).toEqual([]);
      await expect(consumer.queryRemoteSession(localSessionId, "listModels", {})).rejects.toThrow();

      network.severed = false;
      await waitFor(() => consumer.listRemoteSessions().length === 1);
      expect(network.dials).toBeGreaterThan(1);
      const again = consumer.listRemoteSessions()[0]!.localSessionId;
      await expect(consumer.queryRemoteSession(again, "listModels", {})).resolves.toEqual({ answered: true });
    } finally {
      await consumer.stop();
      await host.stop();
    }
  });
});

// A line where a large frame takes `slowMs` to cross: its bytes arrive bit by bit (seen through
// `bytesReceived`) and the message is handed over only at the end. Frames keep their order per
// direction, so anything sent after a large frame waits behind it, as on one TCP connection.
const SLOW_FRAME_BYTES = 50_000;

class SlowLineSocket implements DevToolsPeerSocketLike {
  readyState = 1;
  other: SlowLineSocket | undefined;
  received = 0;
  private line: Promise<void> = Promise.resolve();
  private messageHandler: ((text: string) => void) | undefined;
  private closeHandler: (() => void) | undefined;

  constructor(private readonly slowMs: number) {}

  bytesReceived(): number {
    return this.received;
  }
  send(data: string): void {
    if (this.readyState !== 1) throw new Error("Socket is closed");
    const target = this.other!;
    this.line = this.line.then(async () => {
      if (data.length >= SLOW_FRAME_BYTES) {
        const steps = Math.ceil(this.slowMs / 10);
        for (let i = 0; i < steps; i += 1) {
          await new Promise((resolve) => setTimeout(resolve, 10));
          if (target.readyState !== 1) return;
          target.received += Math.floor(data.length / steps);
        }
      } else {
        target.received += data.length;
      }
      if (target.readyState === 1) target.messageHandler?.(data);
    });
  }
  close(): void {
    if (this.readyState === 3) return;
    this.readyState = 3;
    const target = this.other;
    setTimeout(() => {
      this.closeHandler?.();
      target?.close();
    }, 0);
  }
  onMessage(handler: (text: string) => void): void {
    this.messageHandler = handler;
  }
  onClose(handler: () => void): void {
    this.closeHandler = handler;
  }
  onError(): void {}
}

// Real read-only query methods stand in for the roles these tests need; the host stub decides the answer by method.
const HANG_METHOD = "getEvents" as const; // answer never comes
const BIG_METHOD = "inspectModel" as const; // 200 KB answer
const SMALL_METHOD = "listModels" as const; // small answer

async function startSlowLinePeers(options: {
  readonly slowMs: number;
  readonly keepaliveIntervalMs: number;
  readonly requestTimeoutMs: number;
}) {
  let accept: ((socket: DevToolsPeerSocketLike, info?: { readonly path?: string }) => void) | undefined;
  const closes: string[] = [];
  let dials = 0;
  const host = createDevToolsPeerController({
    keepaliveIntervalMs: options.keepaliveIntervalMs,
    adapter: {
      async listen({ onConnection }) {
        accept = onConnection;
        return { port: 9230, listenUrl: "ws://127.0.0.1:9230/peer", async close() {} };
      },
      connect() {
        return { close() {} };
      },
    },
    callbacks: {
      listLocalSessions: () => [REMOTE_SESSION],
      queryLocalSession: async (_sessionId, method) => {
        if (method === HANG_METHOD) return new Promise(() => undefined);
        if (method === BIG_METHOD) return { blob: "x".repeat(200_000) };
        return { answered: true };
      },
      closeLocalSession: () => false,
    },
  });
  await host.reconfigure({ mode: "host-listen", listenHost: "127.0.0.1", listenPort: 0, peerToken: PEER_TOKEN });
  const consumer = createDevToolsPeerController({
    keepaliveIntervalMs: options.keepaliveIntervalMs,
    requestTimeoutMs: options.requestTimeoutMs,
    reconnectBaseMs: 10,
    reconnectMaxMs: 10,
    adapter: {
      async listen() {
        throw new Error("not used");
      },
      connect({ url, onOpen }) {
        dials += 1;
        const client = new SlowLineSocket(options.slowMs);
        const server = new SlowLineSocket(options.slowMs);
        client.other = server;
        server.other = client;
        for (const [side, socket] of [["consumer", client], ["host", server]] as const) {
          const close = socket.close.bind(socket);
          socket.close = (code?: number, reason?: string) => {
            if (socket.readyState === 1) closes.push(`${side}:${String(code)}:${String(reason)}`);
            close();
          };
        }
        queueMicrotask(() => {
          onOpen(client);
          accept!(server, { path: new URL(url).pathname });
        });
        return { close: () => client.close() };
      },
    },
    callbacks: {
      listLocalSessions: () => [],
      queryLocalSession: async () => null,
      closeLocalSession: () => false,
    },
  });
  await consumer.reconfigure({ mode: "consumer-connect", remoteUrl: "ws://127.0.0.1:9230/peer", peerToken: PEER_TOKEN });
  return { host, consumer, closes, dials: () => dials };
}

describe("devtools peer limits count activity, not total time (REVIEW-176)", () => {
  it("an answer that takes far longer than the RPC limit and many keepalive intervals to cross arrives, and the link stays", async () => {
    // 1500 ms on the line: over 10 times requestTimeoutMs plus its margin's share and 30 keepalive intervals.
    const peers = await startSlowLinePeers({ slowMs: 1500, keepaliveIntervalMs: 50, requestTimeoutMs: 100 });
    try {
      await waitFor(() => peers.consumer.listRemoteSessions().length === 1);
      const localSessionId = peers.consumer.listRemoteSessions()[0]!.localSessionId;
      const started = Date.now();
      const result = await peers.consumer.queryRemoteSession(localSessionId, BIG_METHOD, {}) as { blob: string };
      expect(Date.now() - started).toBeGreaterThanOrEqual(1400);
      expect(result.blob).toHaveLength(200_000);
      expect(peers.closes).toEqual([]);
      expect(peers.dials()).toBe(1);
      await expect(peers.consumer.queryRemoteSession(localSessionId, SMALL_METHOD, {})).resolves.toEqual({ answered: true });
    } finally {
      await peers.consumer.stop();
      await peers.host.stop();
    }
  }, 10_000);

  it("a query whose answer never comes fails once nothing has arrived for the limit", async () => {
    const peers = await startSlowLinePeers({ slowMs: 0, keepaliveIntervalMs: 0, requestTimeoutMs: 100 });
    try {
      await waitFor(() => peers.consumer.listRemoteSessions().length === 1);
      const localSessionId = peers.consumer.listRemoteSessions()[0]!.localSessionId;
      const started = Date.now();
      await expect(peers.consumer.queryRemoteSession(localSessionId, HANG_METHOD, {}))
        .rejects.toThrow(/Timed out waiting for remote peer RPC/);
      const elapsed = Date.now() - started;
      expect(elapsed).toBeGreaterThanOrEqual(100);
      expect(elapsed).toBeLessThan(3000);
      expect(peers.closes).toEqual([]);
    } finally {
      await peers.consumer.stop();
      await peers.host.stop();
    }
  }, 10_000);
});

describe("devtools peer close reasons", () => {
  it("BUG-117/REVIEW-113: closes an unauthenticated socket whose protocol string is 200 characters without quoting it", async () => {
    const peer = await startListeningPeer();
    try {
      const socket = peer.connect();
      socket.receive({ protocol: "x".repeat(200) });
      await settle();

      expect(socket.readyState).toBe(3);
      expect(socket.closeCalls).toHaveLength(1);
      expect(socket.closeCalls[0]!.code).toBe(1008);
      expect(utf8Length(socket.closeCalls[0]!.reason!)).toBeLessThanOrEqual(123);
      // Not the form of a Behavon protocol string: the value is neither quoted nor kept.
      expect(socket.closeCalls[0]!.reason).toBe("Peer protocol not recognized");
      expect(peer.controller.getStatus().lastError).toBe("Peer protocol not recognized");
    } finally {
      await peer.controller.stop();
    }
  });

  it("REVIEW-113: quotes a well-formed other version in the close reason", async () => {
    const peer = await startListeningPeer();
    try {
      const socket = peer.connect();
      socket.receive({ protocol: "behavon-devtools-bridge/v999" });
      await settle();

      expect(socket.readyState).toBe(3);
      expect(socket.closeCalls[0]!.code).toBe(1008);
      expect(socket.closeCalls[0]!.reason).toBe(
        "Peer protocol mismatch: expected 'behavon-devtools-bridge/v2', got 'behavon-devtools-bridge/v999'",
      );
    } finally {
      await peer.controller.stop();
    }
  });

  it.each<readonly [string, unknown]>([
    ["three-byte characters", "가".repeat(42)],
    ["surrogate pairs", "😀".repeat(40)],
    ["lone surrogates", "\uD83D".repeat(100)],
    ["a number", 7],
    ["null", null],
    ["an object", { a: 1 }],
    ["a large array", Array.from({ length: 200 }, (_, index) => index)],
  ])("BUG-117: closes a socket whose protocol is %s", async (_name, protocol) => {
    const peer = await startListeningPeer();
    try {
      const socket = peer.connect();
      socket.receive({ protocol });
      await settle();

      expect(socket.readyState).toBe(3);
      expect(socket.closeCalls[0]!.code).toBe(1008);
      expect(socket.closeCalls[0]!.reason).toBe("Peer protocol not recognized");
    } finally {
      await peer.controller.stop();
    }
  });

  it("BUG-117: closes an authenticated socket whose inner protocol string is 200 characters", async () => {
    const peer = await startListeningPeer();
    try {
      const socket = peer.connect();
      const pending = await createBridgePqcClientHandshake(PEER_TOKEN).processServerInit(
        socket.sentKind("pqc-server-init") as never,
      );
      socket.receive(pending.clientFinish);
      await waitFor(() => socket.sentKind("pqc-server-finish") !== undefined);
      const channel = pending.verifyServerFinish(socket.sentKind("pqc-server-finish") as never);
      expect(socket.readyState).toBe(1);

      socket.receive(channel.encrypt(JSON.stringify({ protocol: "y".repeat(200), kind: "peer-hello" })));
      await settle();

      expect(socket.readyState).toBe(3);
      expect(socket.closeCalls).toHaveLength(1);
      expect(socket.closeCalls[0]!.code).toBe(1008);
      expect(utf8Length(socket.closeCalls[0]!.reason!)).toBeLessThanOrEqual(123);
      expect(socket.closeCalls[0]!.reason).toMatch(/^Unexpected inner peer protocol: y+$/);
      expect(peer.controller.getStatus().lastError).toHaveLength(232);
      channel.destroy();
    } finally {
      await peer.controller.stop();
    }
  });
});

describe("devtools peer-sessions payload (BUG-196)", () => {
  async function helloConsumer() {
    let accept: ((socket: DevToolsPeerSocketLike, info?: { readonly path?: string }) => void) | undefined;
    const adapter: DevToolsPeerTransportAdapter = {
      async listen({ onConnection }) {
        accept = onConnection;
        return { port: 9230, listenUrl: "ws://127.0.0.1:9230/peer", async close() {} };
      },
      connect() {
        return { close() {} };
      },
    };
    const controller = createDevToolsPeerController({
      adapter,
      callbacks: {
        listLocalSessions: () => [],
        queryLocalSession: async () => null,
        closeLocalSession: () => false,
      },
    });
    await controller.reconfigure({ mode: "consumer-listen", listenHost: "127.0.0.1", listenPort: 0, peerToken: PEER_TOKEN });
    const socket = new WsLikePeerSocket();
    accept!(socket, { path: "/peer" });
    const pending = await createBridgePqcClientHandshake(PEER_TOKEN).processServerInit(
      socket.sentKind("pqc-server-init") as never,
    );
    socket.receive(pending.clientFinish);
    await waitFor(() => socket.sentKind("pqc-server-finish") !== undefined);
    const channel = pending.verifyServerFinish(socket.sentKind("pqc-server-finish") as never);
    const send = (message: Record<string, unknown>): void => {
      socket.receive(channel.encrypt(JSON.stringify({ protocol: "behavon-devtools-peer/v2", ...message })));
    };
    send({ kind: "peer-hello", nodeId: "remote-host", role: "host" });
    await settle();
    expect(socket.closeCalls).toEqual([]);
    return { controller, socket, channel, send };
  }

  const good = { sessionId: "s1", kind: "live", runtimeId: "r1", label: "app", connected: true, createdAt: 1, capabilities: ["query"] };

  it("keeps well-formed sessions", async () => {
    const peer = await helloConsumer();
    try {
      peer.send({ kind: "peer-sessions", sessions: [good] });
      await settle();
      expect(peer.socket.readyState).toBe(1);
      expect(peer.controller.listRemoteSessions()).toHaveLength(1);
    } finally {
      peer.channel.destroy();
      await peer.controller.stop();
    }
  });

  it.each<readonly [string, unknown]>([
    ["capabilities is a number", [good, { ...good, sessionId: "s2", capabilities: 5 }]],
    ["kind is a number", [good, { ...good, sessionId: "s2", kind: 7 }]],
    ["sessions is not an array", { s1: good }],
  ])("closes the link with 1008 when %s", async (_name, sessions) => {
    const peer = await helloConsumer();
    try {
      peer.send({ kind: "peer-sessions", sessions });
      await settle();
      expect(peer.socket.readyState).toBe(3);
      expect(peer.socket.closeCalls).toEqual([{ code: 1008, reason: "Invalid peer-sessions payload" }]);
      expect(peer.controller.listRemoteSessions()).toEqual([]);
    } finally {
      peer.channel.destroy();
      await peer.controller.stop();
    }
  });
});

// BUG-207: a dialer whose connection the listener refuses before authentication.
class DialPeerSocket implements DevToolsPeerSocketLike {
  readyState = 1;
  private closeHandler: ((code?: number, reason?: string) => void) | undefined;
  /** `echoClose`: the listener answers this side's close with the same code and reason, as ws does. */
  constructor(private readonly echoClose = false) {}
  send(): void {}
  close(code?: number, reason?: string): void {
    if (this.readyState === 3) return;
    this.readyState = 3;
    if (this.echoClose) this.closeHandler?.(code, reason);
  }
  onMessage(): void {}
  onClose(handler: (code?: number, reason?: string) => void): void {
    this.closeHandler = handler;
  }
  onError(): void {}
  /** The listener closes the connection with `code` and `reason`. */
  remoteClose(code: number, reason: string): void {
    this.readyState = 3;
    this.closeHandler?.(code, reason);
  }
}

async function startDialingPeer(options?: { readonly echoClose?: boolean }) {
  const dials: DialPeerSocket[] = [];
  const adapter: DevToolsPeerTransportAdapter = {
    async listen() {
      throw new Error("not used");
    },
    connect({ onOpen }) {
      const socket = new DialPeerSocket(options?.echoClose ?? false);
      dials.push(socket);
      onOpen(socket);
      return { close() {} };
    },
  };
  const controller = createDevToolsPeerController({
    adapter,
    reconnectBaseMs: 1000,
    reconnectMaxMs: 15_000,
    keepaliveIntervalMs: 0,
    callbacks: {
      listLocalSessions: () => [],
      queryLocalSession: async () => null,
      closeLocalSession: () => false,
    },
  });
  const config = { mode: "consumer-connect", remoteUrl: "ws://127.0.0.1:9230/peer", peerToken: PEER_TOKEN } as const;
  await controller.reconfigure(config);
  return { controller, dials, config };
}

describe("devtools peer dial refused before authentication (BUG-207)", () => {
  it("keeps the listener's 1008 reason in lastError and does not dial again", async () => {
    vi.useFakeTimers();
    try {
      const peer = await startDialingPeer();
      expect(peer.dials).toHaveLength(1);
      peer.dials[0]!.remoteClose(1008, "Peer PQC handshake authentication failed");
      await vi.advanceTimersByTimeAsync(60_000);
      expect(peer.dials).toHaveLength(1);
      expect(peer.controller.getStatus()).toMatchObject({ state: "error", lastError: "Peer PQC handshake authentication failed" });
      // Applying the configuration again dials again.
      await peer.controller.reconfigure(peer.config);
      expect(peer.dials).toHaveLength(2);
      expect(peer.controller.getStatus().lastError).toBeUndefined();
      await peer.controller.stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it("REVIEW-111: a handshake timed out on this side keeps the reason and dials again", async () => {
    vi.useFakeTimers();
    try {
      const peer = await startDialingPeer({ echoClose: true });
      // The listener sends nothing; this side's handshake timer closes with 1008 and the listener echoes it.
      await vi.advanceTimersByTimeAsync(5_500);
      expect(peer.dials).toHaveLength(1);
      expect(peer.controller.getStatus()).toMatchObject({ state: "reconnecting", lastError: "Peer PQC handshake timed out" });
      await vi.advanceTimersByTimeAsync(1_000);
      expect(peer.dials).toHaveLength(2);
      await peer.controller.stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it("REVIEW-111: the listener's 1008 handshake timeout keeps the reason and dials again", async () => {
    vi.useFakeTimers();
    try {
      const peer = await startDialingPeer();
      peer.dials[0]!.remoteClose(1008, "Peer PQC handshake timed out");
      expect(peer.controller.getStatus()).toMatchObject({ state: "reconnecting", lastError: "Peer PQC handshake timed out" });
      await vi.advanceTimersByTimeAsync(1_000);
      expect(peer.dials).toHaveLength(2);
      await peer.controller.stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it("control: a listener that closes with 1000 is dialed again", async () => {
    vi.useFakeTimers();
    try {
      const peer = await startDialingPeer();
      peer.dials[0]!.remoteClose(1000, "Peer listener stopping");
      await vi.advanceTimersByTimeAsync(60_000);
      expect(peer.dials.length).toBeGreaterThan(1);
      await peer.controller.stop();
    } finally {
      vi.useRealTimers();
    }
  });
});
