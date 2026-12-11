import { existsSync, mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import net, { type Socket } from "node:net";
import { describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import type { DevToolsPeerSocketLike } from "behavon/inspector";
import { createConnectionGuard, type ConnectionGuard } from "../src/server/connection-guard.js";
import { createNodePeerTransportAdapter } from "../src/server/peer-transport.js";

const KEY = "dGhlIHNhbXBsZSBub25jZQ==";
const upgradeRequest = (firstLine: string, headers: readonly string[]): string =>
  [firstLine, "Host: x", ...headers, "", ""].join("\r\n");

const REJECTED_UPGRADES: ReadonlyArray<readonly [string, string, string]> = [
  [
    "an unsupported Sec-WebSocket-Version",
    upgradeRequest("GET /peer HTTP/1.1", [
      "Upgrade: websocket",
      "Connection: Upgrade",
      `Sec-WebSocket-Key: ${KEY}`,
      "Sec-WebSocket-Version: 7",
    ]),
    "400",
  ],
  [
    "a missing Sec-WebSocket-Key",
    upgradeRequest("GET /peer HTTP/1.1", ["Upgrade: websocket", "Connection: Upgrade", "Sec-WebSocket-Version: 13"]),
    "400",
  ],
  ["Upgrade: h2c", upgradeRequest("GET /peer HTTP/1.1", ["Upgrade: h2c", "Connection: Upgrade"]), "400"],
  [
    "a POST upgrade",
    upgradeRequest("POST /peer HTTP/1.1", [
      "Upgrade: websocket",
      "Connection: Upgrade",
      `Sec-WebSocket-Key: ${KEY}`,
      "Sec-WebSocket-Version: 13",
      "Content-Length: 0",
    ]),
    "405",
  ],
  [
    "a malformed Sec-WebSocket-Protocol",
    upgradeRequest("GET /peer HTTP/1.1", [
      "Upgrade: websocket",
      "Connection: Upgrade",
      `Sec-WebSocket-Key: ${KEY}`,
      "Sec-WebSocket-Version: 13",
      "Sec-WebSocket-Protocol: a,,b",
    ]),
    "400",
  ],
  [
    "an unsupported version on /peer-pair",
    upgradeRequest("GET /peer-pair HTTP/1.1", [
      "Upgrade: websocket",
      "Connection: Upgrade",
      `Sec-WebSocket-Key: ${KEY}`,
      "Sec-WebSocket-Version: 7",
    ]),
    "400",
  ],
];

function sendRawUpgrade(port: number, raw: string): Promise<string> {
  return new Promise((resolve) => {
    const socket = net.connect(port, "127.0.0.1", () => socket.write(raw));
    let buffer = "";
    socket.on("data", (chunk) => {
      buffer += chunk.toString();
    });
    socket.on("close", () => resolve(buffer.split("\r\n")[0] ?? ""));
    socket.on("error", () => resolve("ERR"));
  });
}

function dial(port: number): Promise<{ readonly result: string; readonly ws: WebSocket }> {
  return new Promise((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/peer`);
    ws.on("open", () => resolve({ result: "OPEN", ws }));
    ws.on("unexpected-response", (_req, res) => resolve({ result: `HTTP ${res.statusCode}`, ws }));
    ws.on("error", (error) => resolve({ result: `ERR ${error.message}`, ws }));
  });
}

async function listen(): Promise<{
  readonly port: number;
  readonly connections: () => number;
  readonly close: () => Promise<void>;
}> {
  let connections = 0;
  const handle = await createNodePeerTransportAdapter().listen({
    host: "127.0.0.1",
    port: 0,
    peerToken: "",
    onConnection: () => {
      connections += 1;
    },
  });
  return { port: handle.port, connections: () => connections, close: () => handle.close() };
}

describe("peer transport handshake pending slots", () => {
  it("BUG-116: releases the pending slot when ws rejects the upgrade", async () => {
    const listener = await listen();
    try {
      const replies = new Set<string>();
      for (let i = 0; i < 16; i += 1) {
        replies.add(await sendRawUpgrade(listener.port, REJECTED_UPGRADES[0]![1]));
      }
      expect([...replies]).toEqual(["HTTP/1.1 400 Bad Request"]);
      expect(listener.connections()).toBe(0);

      const legit = await dial(listener.port);
      legit.ws.terminate();
      expect(legit.result).toBe("OPEN");
    } finally {
      await listener.close();
    }
  });

  it.each(REJECTED_UPGRADES)("BUG-116: releases the slot for every rejection path: %s", async (_name, raw, status) => {
    const listener = await listen();
    try {
      for (let i = 0; i < 16; i += 1) {
        expect(await sendRawUpgrade(listener.port, raw)).toContain(` ${status} `);
      }
      expect(listener.connections()).toBe(0);

      const legit = await dial(listener.port);
      legit.ws.terminate();
      expect(legit.result).toBe("OPEN");
    } finally {
      await listener.close();
    }
  });

  it("keeps the pending limit for open unauthenticated sockets", async () => {
    const listener = await listen();
    const idle: WebSocket[] = [];
    try {
      for (let i = 0; i < 16; i += 1) {
        const opened = await dial(listener.port);
        expect(opened.result).toBe("OPEN");
        idle.push(opened.ws);
      }
      expect(listener.connections()).toBe(16);

      const refused = await dial(listener.port);
      refused.ws.terminate();
      expect(refused.result).toBe("HTTP 503");

      const first = idle.shift()!;
      await new Promise<void>((resolve) => {
        first.once("close", () => resolve());
        first.terminate();
      });
      const deadline = Date.now() + 2000;
      let admitted = await dial(listener.port);
      while (admitted.result !== "OPEN" && Date.now() < deadline) {
        admitted.ws.terminate();
        await new Promise((resolve) => setTimeout(resolve, 25));
        admitted = await dial(listener.port);
      }
      idle.push(admitted.ws);
      expect(admitted.result).toBe("OPEN");
    } finally {
      for (const ws of idle) ws.terminate();
      await listener.close();
    }
  });
});

describe("REVIEW-111: peer transport failure rate limit", () => {
  // The listener closes each accepted socket with `closeCode`, as the peer controller does with 1008
  // when authentication fails.
  async function listenClosing(
    closeCode: number,
    guard?: ConnectionGuard,
  ): Promise<{ readonly port: number; readonly close: () => Promise<void> }> {
    const handle = await createNodePeerTransportAdapter(guard !== undefined ? { guard } : undefined).listen({
      host: "127.0.0.1",
      port: 0,
      peerToken: "",
      onConnection: (socket) => {
        socket.close(closeCode, "rejected");
      },
    });
    return { port: handle.port, close: () => handle.close() };
  }

  // `answers`: wait for the server's close frame and let ws send it back. Otherwise drop the
  // connection as soon as it opens, without answering the close.
  function attempt(port: number, answers: boolean): Promise<string> {
    return new Promise((resolve) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/peer`);
      let result = "pending";
      ws.on("unexpected-response", (_req, res) => {
        result = `HTTP ${res.statusCode}`;
        resolve(result);
      });
      ws.on("open", () => {
        result = "OPEN";
        if (!answers) ws.terminate();
      });
      ws.on("error", () => undefined);
      ws.on("close", () => resolve(result));
    });
  }

  // FEAT-047: one failure of the delayed kind blocks the IP for a while.
  it("counts a client that drops the connection without answering the 1008 close", async () => {
    const listener = await listenClosing(1008);
    try {
      expect(await attempt(listener.port, false)).toBe("OPEN");
      expect(await attempt(listener.port, false)).toBe("HTTP 429");
    } finally {
      await listener.close();
    }
  });

  it("counts a client that answers the 1008 close once, not twice", async () => {
    // With two delayed failures to the block list, a failure counted twice would list the IP.
    const guard = createConnectionGuard({ blockAfterDelayedFailures: 2 });
    const listener = await listenClosing(1008, guard);
    try {
      expect(await attempt(listener.port, true)).toBe("OPEN");
      expect(await attempt(listener.port, true)).toBe("HTTP 429");
      expect(existsSync(guard.blockListPath)).toBe(false);
    } finally {
      await listener.close();
    }
  });

  it("does not count a close with another code", async () => {
    const listener = await listenClosing(1000);
    try {
      for (let i = 0; i < 25; i += 1) expect(await attempt(listener.port, i % 2 === 0)).toBe("OPEN");
    } finally {
      await listener.close();
    }
  });
});

describe("REVIEW-111: the one-connection slot follows the link", () => {
  it("a dead authenticated link closed by this side frees the slot at once, without waiting for the close handshake", async () => {
    const sockets: DevToolsPeerSocketLike[] = [];
    const handle = await createNodePeerTransportAdapter().listen({
      host: "127.0.0.1",
      port: 0,
      peerToken: "",
      onConnection: (socket) => {
        socket.markAuthenticated?.();
        sockets.push(socket);
      },
    });
    const clients: WebSocket[] = [];
    try {
      const first = await dial(handle.port);
      clients.push(first.ws);
      expect(first.result).toBe("OPEN");
      await waitFor(() => sockets.length === 1);
      // The remote side stops reading: it never answers the close, as a link that died without a FIN.
      (first.ws as unknown as { _socket: Socket })._socket.pause();
      expect((await dial(handle.port)).result).toBe("HTTP 503");
      // The peer controller's keepalive closes a dead link with 1001 and drops it.
      sockets[0]!.close(1001, "Peer keepalive timeout");
      const next = await dial(handle.port);
      clients.push(next.ws);
      expect(next.result).toBe("OPEN");
    } finally {
      for (const ws of clients) ws.terminate();
      await handle.close();
    }
  }, 15_000);
});

describe("REVIEW-111: a refused dial says why in lastError", () => {
  function connectError(url: string): Promise<string> {
    return new Promise((resolve) => {
      let message = "";
      createNodePeerTransportAdapter().connect({
        url,
        onOpen: (socket) => socket.close(1000, "unexpected"),
        onError: (err) => {
          message = err.message;
        },
        onClose: () => resolve(message),
      });
    });
  }

  async function listenWith(
    guard: ConnectionGuard,
    onConnection: (socket: DevToolsPeerSocketLike) => void,
  ): Promise<{ readonly url: string; readonly close: () => Promise<void> }> {
    const handle = await createNodePeerTransportAdapter({ guard }).listen({ host: "127.0.0.1", port: 0, peerToken: "", onConnection });
    return { url: `ws://127.0.0.1:${handle.port}/peer`, close: () => handle.close() };
  }

  const failOnce = (url: string): Promise<void> =>
    new Promise((resolve) => {
      const ws = new WebSocket(url);
      ws.on("error", () => undefined);
      ws.on("close", () => resolve());
    });

  it("HTTP 403: the address is on the peer's block list, and how to lift it", async () => {
    const guard = createConnectionGuard({ dir: mkdtempSync(path.join(os.tmpdir(), "peer-403-")), blockAfterDelayedFailures: 1 });
    const listener = await listenWith(guard, (socket) => socket.close(1008, "rejected"));
    try {
      await failOnce(listener.url);
      expect(await connectError(listener.url)).toBe(
        "The peer has this address on its block list (HTTP 403); delete its line from blocked-ips.txt on the peer's PC to connect again",
      );
    } finally {
      await listener.close();
    }
  });

  it("HTTP 429: the peer is blocking this address for a while", async () => {
    const guard = createConnectionGuard({ dir: mkdtempSync(path.join(os.tmpdir(), "peer-429-")) });
    const listener = await listenWith(guard, (socket) => socket.close(1008, "rejected"));
    try {
      await failOnce(listener.url);
      expect(await connectError(listener.url)).toBe(
        "The peer is blocking this address for a while after failed attempts (HTTP 429); this side connects once the block ends",
      );
    } finally {
      await listener.close();
    }
  });

  it("HTTP 503: the peer is already connected to another connection", async () => {
    const guard = createConnectionGuard({ dir: mkdtempSync(path.join(os.tmpdir(), "peer-503-")) });
    const listener = await listenWith(guard, (socket) => socket.markAuthenticated?.());
    const first = new WebSocket(listener.url);
    try {
      await new Promise((resolve) => first.once("open", resolve));
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(await connectError(listener.url)).toBe(
        "The peer is already connected to another connection (HTTP 503); this side connects once that connection ends",
      );
    } finally {
      first.terminate();
      await listener.close();
    }
  });
});

async function waitFor(predicate: () => boolean): Promise<void> {
  const deadline = Date.now() + 2000;
  while (!predicate() && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 10));
}
