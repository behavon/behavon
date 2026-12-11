import { describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";
import {
  createBridgePqcClientHandshake,
  inspectionBridgeHandshakeTimeoutMs,
  inspectionBridgeProtocol,
  prepareBridgeConnectUrl,
  type PqcServerFinishMessage,
  type PqcServerInitMessage,
} from "behavon/inspector";
import { createDevToolsSessionManager } from "../src/index.js";

const otherVersion = "behavon-devtools-bridge/v999";

function connect(url: string): Promise<{ socket: WebSocket; received: unknown[] }> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    const received: unknown[] = [];
    socket.on("message", (data) => received.push(JSON.parse(String(data))));
    socket.once("open", () => resolve({ socket, received }));
    socket.once("error", reject);
  });
}

async function until(check: () => boolean): Promise<void> {
  for (let i = 0; i < 100 && !check(); i += 1) await new Promise((r) => setTimeout(r, 10));
}

describe("MCP bridge protocol mismatch", () => {
  it("marks the session, answers with a mismatch notice once, and fails its queries with both versions", async () => {
    const manager = createDevToolsSessionManager();
    try {
      const endpoint = await manager.startBridge({ host: "127.0.0.1", port: 0 });
      const { socket, received } = await connect(prepareBridgeConnectUrl(endpoint.url).connectUrl);
      socket.send(JSON.stringify({ protocol: otherVersion, kind: "hello", runtimeId: "rt-old" }));
      socket.send(JSON.stringify({ protocol: otherVersion, kind: "hello", runtimeId: "rt-old" }));
      await until(
        () =>
          manager.listSessions()[0]?.protocolMismatch !== undefined &&
          received.some((m) => (m as { kind?: string }).kind === "protocol-mismatch"),
      );
      await new Promise((r) => setTimeout(r, 50));

      const mismatchNotices = received.filter((m) => (m as { kind?: string }).kind === "protocol-mismatch");
      expect(mismatchNotices).toEqual([
        { protocol: inspectionBridgeProtocol, kind: "protocol-mismatch", received: otherVersion },
      ]);
      const [session] = manager.listSessions();
      expect(session?.protocolMismatch).toEqual({ received: otherVersion, expected: inspectionBridgeProtocol });
      expect(session?.runtimeId).toBe("pending-handshake");
      await expect(manager.query("ping", {}, session?.sessionId)).rejects.toThrow(
        `uses bridge protocol '${otherVersion}' and behavon-devtools-mcp uses '${inspectionBridgeProtocol}'`,
      );
      socket.close();
    } finally {
      await manager.stopBridge();
    }
  });

  it("REVIEW-092: keeps unauthenticated/mismatch sockets from blocking a valid client's connection, rejects cross-origin browser upgrades, and prevents activeSessionId hijack", async () => {
    const manager = createDevToolsSessionManager();
    const openSockets: WebSocket[] = [];
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const endpoint = await manager.startBridge({ host: "127.0.0.1", port: 0 });
      const wireUrl = prepareBridgeConnectUrl(endpoint.url).connectUrl;

      // Cross-origin browser Origin header on loopback bridge must be rejected with 403
      await expect(
        new Promise<void>((resolve, reject) => {
          const evil = new WebSocket(wireUrl, { headers: { Origin: "https://evil.example" } });
          evil.once("open", () => {
            evil.close();
            resolve();
          });
          evil.once("unexpected-response", (_req, res) => {
            reject(new Error(`HTTP ${res.statusCode}`));
          });
          evil.once("error", reject);
        }),
      ).rejects.toThrow(/403/);

      // Localhost dev app Origin header IS allowed
      const devOriginSocket = await new Promise<WebSocket>((resolve, reject) => {
        const s = new WebSocket(wireUrl, { headers: { Origin: "http://localhost:5173" } });
        s.once("open", () => resolve(s));
        s.once("error", reject);
      });
      devOriginSocket.close();

      // Pre-load a valid offline session as active
      const offline = manager.loadOfflineSession({
        schemaVersion: 2,
        runtimeId: "rt-valid",
        exportedAt: 100,
        models: [],
        relations: [],
        events: [],
        drops: [],
      });

      // Open 19 protocol-mismatch sockets -> must NOT exhaust the 64 live-session limit or hijack implicit active queries.
      // The first mismatch blocks 127.0.0.1 for a while (FEAT-047); the later ones are refused at the upgrade.
      for (let i = 0; i < 19; i += 1) {
        const opened = await connect(wireUrl).catch((err: Error) => {
          expect(err.message).toMatch(/429/);
          return undefined;
        });
        if (opened === undefined) continue;
        openSockets.push(opened.socket);
        opened.socket.send(JSON.stringify({ protocol: otherVersion, kind: "hello", runtimeId: `mismatch-${i}` }));
      }
      await new Promise((r) => setTimeout(r, 50));

      // Implicit query still resolves to the valid offline session, not a mismatch socket!
      const pingRes = await manager.query("ping");
      expect(pingRes.session.sessionId).toBe(offline.sessionId);

      // And a real PQC-authenticated client can still connect cleanly once the delayed block is over
      vi.setSystemTime(Date.now() + 61_000);
      const { socket: realSocket, received } = await connect(wireUrl);
      openSockets.push(realSocket);
      await until(() => received.some((m) => (m as { kind?: string }).kind === "pqc-server-init"));
      const serverInit = received.find((m) => (m as { kind?: string }).kind === "pqc-server-init") as PqcServerInitMessage;
      const clientHs = createBridgePqcClientHandshake(endpoint.token);
      const pending = await clientHs.processServerInit(serverInit);
      realSocket.send(JSON.stringify(pending.clientFinish));
      await until(() => received.some((m) => (m as { kind?: string }).kind === "pqc-server-finish"));
      const serverFinish = received.find((m) => (m as { kind?: string }).kind === "pqc-server-finish") as PqcServerFinishMessage;
      const channel = pending.verifyServerFinish(serverFinish);
      realSocket.send(
        JSON.stringify(
          channel.encrypt(JSON.stringify({ protocol: inspectionBridgeProtocol, kind: "hello", runtimeId: "rt-real-app" })),
        ),
      );
      await until(() => manager.listSessions().some((s) => s.runtimeId === "rt-real-app"));
      expect(manager.listSessions().map((s) => s.runtimeId)).toContain("rt-real-app");
      channel.destroy();
    } finally {
      vi.useRealTimers();
      for (const s of openSockets) {
        try {
          s.close();
        } catch {
          // Ignore.
        }
      }
      await manager.stopBridge();
    }
  });
});

type Dialed = {
  readonly socket: WebSocket;
  readonly received: unknown[];
  /** "OPEN", "HTTP <status>", "ERR <message>", and after `authenticate` "AUTH" or what stopped it. */
  result: string;
  closed?: number;
};

function dial(url: string, headers?: Record<string, string>): Promise<Dialed> {
  return new Promise((resolve) => {
    const socket = new WebSocket(url, headers !== undefined ? { headers } : undefined);
    const dialed: Dialed = { socket, received: [], result: "" };
    const done = (result: string): void => {
      if (dialed.result !== "") return;
      dialed.result = result;
      resolve(dialed);
    };
    socket.on("message", (data) => dialed.received.push(JSON.parse(String(data))));
    socket.on("close", (code) => {
      dialed.closed = code;
    });
    socket.once("open", () => done("OPEN"));
    socket.once("unexpected-response", (_req, res) => done(`HTTP ${res.statusCode}`));
    socket.on("error", (err) => done(`ERR ${err.message}`));
  });
}

const hasKind = (received: unknown[], kind: string): boolean =>
  received.some((m) => (m as { kind?: string }).kind === kind);

/** Completes the PQC handshake and sends `hello`; resolves to "AUTH" or to what stopped it. */
async function authenticate(
  url: string,
  token: string,
  runtimeId: string,
  listed: () => boolean,
  headers?: Record<string, string>,
): Promise<Dialed> {
  const dialed = await dial(url, headers);
  if (dialed.result !== "OPEN") return dialed;
  await until(() => hasKind(dialed.received, "pqc-server-init") || dialed.closed !== undefined);
  if (!hasKind(dialed.received, "pqc-server-init")) {
    dialed.result = `CLOSED ${dialed.closed}`;
    return dialed;
  }
  const serverInit = dialed.received.find((m) => (m as { kind?: string }).kind === "pqc-server-init") as PqcServerInitMessage;
  const pending = await createBridgePqcClientHandshake(token).processServerInit(serverInit);
  dialed.socket.send(JSON.stringify(pending.clientFinish));
  await until(() => hasKind(dialed.received, "pqc-server-finish") || dialed.closed !== undefined);
  if (!hasKind(dialed.received, "pqc-server-finish")) {
    dialed.result = `CLOSED ${dialed.closed}`;
    return dialed;
  }
  const channel = pending.verifyServerFinish(
    dialed.received.find((m) => (m as { kind?: string }).kind === "pqc-server-finish") as PqcServerFinishMessage,
  );
  dialed.socket.send(
    JSON.stringify(channel.encrypt(JSON.stringify({ protocol: inspectionBridgeProtocol, kind: "hello", runtimeId }))),
  );
  await until(listed);
  channel.destroy();
  dialed.result = listed() ? "AUTH" : "NOT-LISTED";
  return dialed;
}

describe("MCP bridge: sockets that have not authenticated (REVIEW-104)", () => {
  async function start() {
    const manager = createDevToolsSessionManager({ requestTimeoutMs: 200 });
    const endpoint = await manager.startBridge({ host: "127.0.0.1", port: 0 });
    const wireUrl = prepareBridgeConnectUrl(endpoint.url).connectUrl;
    const opened: WebSocket[] = [];
    const listedAs = (runtimeId: string) => () => manager.listSessions().some((s) => s.runtimeId === runtimeId);
    const pendingCount = (): number => manager.listSessions().filter((s) => s.runtimeId === "pending-handshake").length;
    return {
      manager,
      wireUrl,
      pendingCount,
      token: endpoint.token,
      async silent(headers?: Record<string, string>): Promise<Dialed> {
        const dialed = await dial(wireUrl, headers);
        opened.push(dialed.socket);
        return dialed;
      },
      async app(runtimeId: string, headers?: Record<string, string>): Promise<Dialed> {
        const dialed = await authenticate(wireUrl, endpoint.token, runtimeId, listedAs(runtimeId), headers);
        opened.push(dialed.socket);
        return dialed;
      },
      async stop(): Promise<void> {
        for (const socket of opened) socket.terminate();
        await manager.stopBridge();
      },
    };
  }

  it("REVIEW-104: 100 silent and 100 mismatched sockets leave room for an authenticated app", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const host = await start();
    try {
      expect((await host.app("app-A")).result).toBe("AUTH");
      await Promise.all(Array.from({ length: 100 }, () => host.silent()));
      await until(() => host.pendingCount() <= 8);
      expect(host.pendingCount()).toBeLessThanOrEqual(8);
      // The first mismatch blocks 127.0.0.1 for a while (FEAT-047); the others are refused at the upgrade.
      const outcomes = new Set<string>();
      for (let i = 0; i < 100; i += 1) {
        const dialed = await host.silent({ Origin: "http://localhost:3000" });
        outcomes.add(dialed.result);
        if (dialed.result === "OPEN") {
          dialed.socket.send(JSON.stringify({ protocol: otherVersion, kind: "hello", runtimeId: `mm-${i}` }));
          await until(() => hasKind(dialed.received, "protocol-mismatch"));
        }
      }
      expect([...outcomes].sort()).toEqual(["HTTP 429", "OPEN"]);
      expect(host.pendingCount()).toBeLessThanOrEqual(8);
      // Once the delayed block is over there is room for another app.
      vi.setSystemTime(Date.now() + 61_000);
      expect((await host.app("app-B")).result).toBe("AUTH");
      expect(host.manager.listSessions().filter((s) => s.runtimeId !== "pending-handshake").map((s) => s.runtimeId)).toEqual([
        "app-A",
        "app-B",
      ]);
    } finally {
      vi.useRealTimers();
      await host.stop();
    }
  });

  it("REVIEW-112: failures under different Origins count together for the IP", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const host = await start();
    try {
      const dialed = await host.silent({ Origin: "http://localhost:3000" });
      dialed.socket.send(JSON.stringify({ protocol: inspectionBridgeProtocol, kind: "request", requestId: 1, method: "ping" }));
      await until(() => dialed.closed !== undefined);
      expect(dialed.closed).toBe(1008);
      expect((await host.silent({ Origin: "http://localhost:5173" })).result).toBe("HTTP 429");
      expect((await host.app("app-no-origin")).result).toBe("HTTP 429");
      // A wrong client-finish under a new Origin port each time: the third failure lists the IP.
      for (const originPort of [3001, 3002]) {
        vi.setSystemTime(Date.now() + 601_000);
        const wrong = await host.silent({ Origin: `http://localhost:${originPort}` });
        await until(() => hasKind(wrong.received, "pqc-server-init"));
        const pending = await createBridgePqcClientHandshake("not-the-review-104-token").processServerInit(
          wrong.received.find((m) => (m as { kind?: string }).kind === "pqc-server-init") as PqcServerInitMessage,
        );
        wrong.socket.send(JSON.stringify(pending.clientFinish));
        await until(() => wrong.closed !== undefined);
        pending.destroy();
        expect(wrong.closed).toBe(1008);
      }
      vi.setSystemTime(Date.now() + 601_000);
      expect((await host.silent({ Origin: "http://localhost:3003" })).result).toMatch(/^HTTP 403/);
      expect((await host.app("app-no-origin")).result).toMatch(/^HTTP 403/);
    } finally {
      vi.useRealTimers();
      await host.stop();
    }
  });

  /** Completes the PQC handshake on a fresh socket and leaves the channel with the caller. */
  async function handshake(host: Awaited<ReturnType<typeof start>>) {
    const dialed = await host.silent();
    await until(() => hasKind(dialed.received, "pqc-server-init"));
    const pending = await createBridgePqcClientHandshake(host.token).processServerInit(
      dialed.received.find((m) => (m as { kind?: string }).kind === "pqc-server-init") as PqcServerInitMessage,
    );
    return { dialed, pending };
  }

  it("BUG-194: frames that trail a frame error on an authenticated socket are not counted as handshake failures", async () => {
    const host = await start();
    try {
      const { dialed, pending } = await handshake(host);
      dialed.socket.send(JSON.stringify(pending.clientFinish));
      await until(() => hasKind(dialed.received, "pqc-server-finish"));
      const channel = pending.verifyServerFinish(
        dialed.received.find((m) => (m as { kind?: string }).kind === "pqc-server-finish") as PqcServerFinishMessage,
      );
      const frames = Array.from({ length: 31 }, () =>
        JSON.stringify(channel.encrypt(JSON.stringify({ protocol: inspectionBridgeProtocol, kind: "hello", runtimeId: "app-frames" }))),
      );
      channel.destroy();
      // Skipping frame 0 breaks the sequence at the first frame; the other 29 are already sent when the host closes.
      for (const frame of frames.slice(1)) dialed.socket.send(frame);
      await until(() => dialed.closed !== undefined);
      expect(dialed.closed).toBe(1008);
      expect((await host.app("app-after-frame-error")).result).toBe("AUTH");
    } finally {
      await host.stop();
    }
  });

  it("BUG-194: frames that trail a client-finish refused by the live-session cap are not counted as handshake failures", async () => {
    const host = await start();
    try {
      const apps: Dialed[] = [];
      for (let i = 0; i < 63; i += 1) apps.push(await host.app(`cap-${i}`));
      expect(apps.every((app) => app.result === "AUTH")).toBe(true);
      // Both sockets pass the upgrade check at 63; the first to finish takes the last slot.
      const last = await handshake(host);
      const { dialed, pending } = await handshake(host);
      last.dialed.socket.send(JSON.stringify(last.pending.clientFinish));
      await until(() => hasKind(last.dialed.received, "pqc-server-finish"));
      expect(hasKind(last.dialed.received, "pqc-server-finish")).toBe(true);
      dialed.socket.send(JSON.stringify(pending.clientFinish));
      for (let i = 0; i < 29; i += 1) {
        dialed.socket.send(JSON.stringify({ protocol: inspectionBridgeProtocol, kind: "pqc-frame" }));
      }
      await until(() => dialed.closed !== undefined);
      expect(dialed.closed).toBe(1013);
      apps[0]!.socket.close();
      await until(() => !host.manager.listSessions().some((s) => s.runtimeId === "cap-0"));
      expect((await host.app("app-after-cap")).result).toBe("AUTH");
    } finally {
      await host.stop();
    }
  }, 30_000);

  it("REVIEW-104: a default query does not go to an unauthenticated socket", async () => {
    const host = await start();
    try {
      await host.silent();
      await until(() => host.pendingCount() === 1);
      expect(host.pendingCount()).toBe(1);
      await expect(host.manager.query("ping")).rejects.toThrow(/No Behavon inspection session is currently connected/);
    } finally {
      await host.stop();
    }
  });

  it("REVIEW-104: an unauthenticated socket never becomes the active session", async () => {
    const host = await start();
    try {
      // A socket that connected first, while there was no session at all.
      await host.silent();
      await until(() => host.pendingCount() === 1);
      const appA = await host.app("app-A");
      expect(appA.result).toBe("AUTH");
      for (let i = 0; i < 5; i += 1) await host.silent();
      // The default query reaches app-A, which this test never lets answer.
      await expect(host.manager.query("ping")).rejects.toThrow("Timed out waiting for 'ping' response from live session");

      // The only authenticated app leaves; the unauthenticated sockets stay.
      appA.socket.close();
      await until(() => !host.manager.listSessions().some((s) => s.runtimeId === "app-A"));
      expect(host.pendingCount()).toBeGreaterThan(0);
      await expect(host.manager.query("ping")).rejects.toThrow(/No Behavon inspection session is currently connected/);
    } finally {
      await host.stop();
    }
  });
});

describe("MCP bridge PQC-v2 server security branches (REVIEW-036)", () => {
  it("closes with 1008 when client sends plaintext before PQC handshake completes", async () => {
    const manager = createDevToolsSessionManager();
    try {
      const endpoint = await manager.startBridge({ host: "127.0.0.1", port: 0 });
      const { socket, received } = await connect(prepareBridgeConnectUrl(endpoint.url).connectUrl);
      await until(() => received.some((m) => (m as { kind?: string }).kind === "pqc-server-init"));

      const closed = new Promise<{ code: number; reason: string }>((resolve) => {
        socket.once("close", (code, reason) => resolve({ code, reason: reason.toString("utf8") }));
      });
      socket.send(JSON.stringify({ protocol: inspectionBridgeProtocol, kind: "hello", runtimeId: "rt-plain" }));

      const closeInfo = await closed;
      expect(closeInfo.code).toBe(1008);
      expect(closeInfo.reason).toMatch(/PQC handshake required/i);
    } finally {
      await manager.stopBridge();
    }
  });

  it("closes with 1008 when client sends a tampered pqc-frame after handshake", async () => {
    const manager = createDevToolsSessionManager();
    try {
      const endpoint = await manager.startBridge({ host: "127.0.0.1", port: 0 });
      const { socket, received } = await connect(prepareBridgeConnectUrl(endpoint.url).connectUrl);
      await until(() => received.some((m) => (m as { kind?: string }).kind === "pqc-server-init"));

      const serverInit = received.find(
        (m) => (m as { kind?: string }).kind === "pqc-server-init",
      ) as PqcServerInitMessage;
      const clientHandshake = createBridgePqcClientHandshake(endpoint.token);
      const pending = await clientHandshake.processServerInit(serverInit);
      socket.send(JSON.stringify(pending.clientFinish));

      await until(() => received.some((m) => (m as { kind?: string }).kind === "pqc-server-finish"));
      const serverFinish = received.find(
        (m) => (m as { kind?: string }).kind === "pqc-server-finish",
      ) as PqcServerFinishMessage;
      const channel = pending.verifyServerFinish(serverFinish);

      const closed = new Promise<{ code: number; reason: string }>((resolve) => {
        socket.once("close", (code, reason) => resolve({ code, reason: reason.toString("utf8") }));
      });
      const validFrame = channel.encrypt(
        JSON.stringify({ protocol: inspectionBridgeProtocol, kind: "hello", runtimeId: "rt-tamper" }),
      );
      const tamperedCiphertext =
        (validFrame.ciphertext[0] === "A" ? "B" : "A") + validFrame.ciphertext.slice(1);
      socket.send(JSON.stringify({ ...validFrame, ciphertext: tamperedCiphertext }));

      const closeInfo = await closed;
      expect(closeInfo.code).toBe(1008);
      expect(closeInfo.reason).toMatch(/decryption or sequence/i);
      channel.destroy();
    } finally {
      await manager.stopBridge();
    }
  });

  it("closes with 1008 when client does not complete PQC handshake within timeout", async () => {
    const manager = createDevToolsSessionManager();
    try {
      const endpoint = await manager.startBridge({ host: "127.0.0.1", port: 0 });
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      const { socket, received } = await connect(prepareBridgeConnectUrl(endpoint.url).connectUrl);
      await new Promise<void>((resolve) => {
        if (received.some((m) => (m as { kind?: string }).kind === "pqc-server-init")) {
          resolve();
          return;
        }
        socket.once("message", () => resolve());
      });

      const closed = new Promise<{ code: number; reason: string }>((resolve) => {
        socket.once("close", (code, reason) => resolve({ code, reason: reason.toString("utf8") }));
      });
      vi.advanceTimersByTime(inspectionBridgeHandshakeTimeoutMs + 50);

      const closeInfo = await closed;
      expect(closeInfo.code).toBe(1008);
      expect(closeInfo.reason).toMatch(/timed out/i);
    } finally {
      vi.useRealTimers();
      await manager.stopBridge();
    }
  });
});
