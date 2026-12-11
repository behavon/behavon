import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";
import Behavon from "behavon";
import {
  createBridgePqcClientHandshake,
  inspectionBridgeHandshakeTimeoutMs,
  inspectionBridgeProtocol,
  prepareBridgeConnectUrl,
  type PqcServerFinishMessage,
  type PqcServerInitMessage,
} from "behavon/inspector";
import { InspectorApp } from "../src/client/App.js";
import { createDevToolsClientAdapter } from "../src/client/api/devtools-client.js";
import { InspectorAppModel } from "../src/client/models/inspector-model.js";
import { createDevToolsUiServer, type DevToolsUiServer } from "../src/server/index.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const otherVersion = "behavon-devtools-bridge/v999";

describe("DevTools UI server protocol mismatch", () => {
  let server: DevToolsUiServer;
  let httpUrl = "";
  let bridgeUrl = "";

  // A server per test: each failed handshake below blocks 127.0.0.1 for a while (FEAT-047).
  beforeEach(async () => {
    server = createDevToolsUiServer({ port: 0 });
    const started = await server.start();
    httpUrl = started.httpUrl;
    bridgeUrl = started.bridgeUrls[0]!;
  });

  afterEach(async () => {
    await server.stop();
  });

  it("lists the session with both versions, answers with a mismatch notice, and fails its queries", async () => {
    const received: unknown[] = [];
    const socket = await new Promise<WebSocket>((resolve, reject) => {
      const s = new WebSocket(prepareBridgeConnectUrl(bridgeUrl).connectUrl);
      s.on("message", (data) => received.push(JSON.parse(String(data))));
      s.once("open", () => resolve(s));
      s.once("error", reject);
    });
    try {
      socket.send(JSON.stringify({ protocol: otherVersion, kind: "hello", runtimeId: "rt-old" }));
      socket.send(JSON.stringify({ protocol: otherVersion, kind: "hello", runtimeId: "rt-old" }));
      for (
        let i = 0;
        i < 100 && !received.some((m) => (m as { kind?: string }).kind === "protocol-mismatch");
        i += 1
      ) {
        await new Promise((r) => setTimeout(r, 10));
      }
      await new Promise((r) => setTimeout(r, 50));
      const mismatchNotices = received.filter((m) => (m as { kind?: string }).kind === "protocol-mismatch");
      expect(mismatchNotices).toEqual([
        { protocol: inspectionBridgeProtocol, kind: "protocol-mismatch", received: otherVersion },
      ]);

      const list = await (await fetch(`${httpUrl}/api/sessions`, {
        headers: { Authorization: `Bearer ${server.token}` },
      })).json() as {
        sessions: { sessionId: string; protocolMismatch?: unknown }[];
      };
      expect(list.sessions[0]?.protocolMismatch).toEqual({ received: otherVersion, expected: inspectionBridgeProtocol });

      const query = await (await fetch(`${httpUrl}/api/query`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${server.token}` },
        body: JSON.stringify({ sessionId: list.sessions[0]?.sessionId, method: "ping" }),
      })).json() as { ok: boolean; error?: string };
      expect(query.ok).toBe(false);
      expect(query.error).toContain(`uses bridge protocol '${otherVersion}' and behavon-devtools-ui uses '${inspectionBridgeProtocol}'`);

      const adapter = createDevToolsClientAdapter({ apiBaseUrl: httpUrl, token: server.token });
      const appModel = Behavon.createModel(InspectorAppModel, { adapter, defaultAutoRefresh: false });
      const container = document.createElement("div");
      const root = createRoot(container);
      try {
        await act(async () => {
          root.render(<InspectorApp appModel={appModel} adapter={adapter} />);
        });
        for (let i = 0; i < 100 && container.querySelector('[data-testid="protocol-mismatch"]') === null; i += 1) {
          await act(async () => {
            await new Promise((r) => setTimeout(r, 20));
          });
        }
        expect(container.querySelector('[data-testid="protocol-mismatch"]')?.textContent).toContain(
          `This Behavon speaks bridge protocol '${otherVersion}' and this DevTools UI speaks '${inspectionBridgeProtocol}'`,
        );
        expect(container.querySelector("select.select-session")?.textContent).toContain("protocol mismatch");
      } finally {
        await act(async () => root.unmount());
        appModel.dispose();
      }
    } finally {
      socket.close();
    }
  });

  it("BUG-153: a label that matches several sessions is reported as ambiguous, not as missing", async () => {
    const offline = { schemaVersion: 2, runtimeId: "rt-dup", exportedAt: 100, models: [], relations: [], events: [], drops: [] } as const;
    const first = server.loadOfflineSession({ ...offline, runtimeId: "rt-dup-1" }, "dup.json");
    const second = server.loadOfflineSession({ ...offline, runtimeId: "rt-dup-2" }, "dup.json");
    try {
      const error = await server.query("ping", {}, "dup.json").then(
        () => undefined,
        (err: unknown) => err as Error,
      );
      expect(error?.message).toMatch(/ambiguous/);
      expect(error?.message).not.toMatch(/not found/);
      expect(error?.message).toContain(first.sessionId);
      expect(error?.message).toContain(second.sessionId);
      await expect(server.query("ping", {}, "no-such-session")).rejects.toThrow("Session 'no-such-session' not found");
      expect((await server.query("ping", {}, second.sessionId)).session.sessionId).toBe(second.sessionId);
    } finally {
      server.closeSession(first.sessionId);
      server.closeSession(second.sessionId);
    }
  });

  it("closes with 1008 when client sends plaintext before PQC handshake completes", async () => {
    const received: unknown[] = [];
    const socket = await new Promise<WebSocket>((resolve, reject) => {
      const s = new WebSocket(prepareBridgeConnectUrl(bridgeUrl).connectUrl);
      s.on("message", (data) => received.push(JSON.parse(String(data))));
      s.once("open", () => resolve(s));
      s.once("error", reject);
    });
    for (
      let i = 0;
      i < 100 && !received.some((m) => (m as { kind?: string }).kind === "pqc-server-init");
      i += 1
    ) {
      await new Promise((r) => setTimeout(r, 10));
    }

    const closed = new Promise<{ code: number; reason: string }>((resolve) => {
      socket.once("close", (code, reason) => resolve({ code, reason: reason.toString("utf8") }));
    });
    socket.send(JSON.stringify({ protocol: inspectionBridgeProtocol, kind: "hello", runtimeId: "rt-plain" }));

    const closeInfo = await closed;
    expect(closeInfo.code).toBe(1008);
    expect(closeInfo.reason).toMatch(/PQC handshake required/i);
  });

  it("closes with 1008 when client sends a tampered pqc-frame after handshake", async () => {
    const received: unknown[] = [];
    const socket = await new Promise<WebSocket>((resolve, reject) => {
      const s = new WebSocket(prepareBridgeConnectUrl(bridgeUrl).connectUrl);
      s.on("message", (data) => received.push(JSON.parse(String(data))));
      s.once("open", () => resolve(s));
      s.once("error", reject);
    });
    for (
      let i = 0;
      i < 100 && !received.some((m) => (m as { kind?: string }).kind === "pqc-server-init");
      i += 1
    ) {
      await new Promise((r) => setTimeout(r, 10));
    }

    const serverInit = received.find(
      (m) => (m as { kind?: string }).kind === "pqc-server-init",
    ) as PqcServerInitMessage;
    const clientHandshake = createBridgePqcClientHandshake(server.token);
    const pending = await clientHandshake.processServerInit(serverInit);
    socket.send(JSON.stringify(pending.clientFinish));

    for (
      let i = 0;
      i < 100 && !received.some((m) => (m as { kind?: string }).kind === "pqc-server-finish");
      i += 1
    ) {
      await new Promise((r) => setTimeout(r, 10));
    }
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
  });

  it("closes with 1008 when client does not complete PQC handshake within timeout", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const received: unknown[] = [];
      const socket = await new Promise<WebSocket>((resolve, reject) => {
        const s = new WebSocket(prepareBridgeConnectUrl(bridgeUrl).connectUrl);
        s.on("message", (data) => received.push(JSON.parse(String(data))));
        s.once("open", () => resolve(s));
        s.once("error", reject);
      });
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
    }
  });

  it("REVIEW-092 & REVIEW-095: rejects cross-origin browser WS upgrades, keeps mismatch sockets from blocking a valid client's connection, and does not stall GET /api/sessions on a paused background session", async () => {
    const isolated = createDevToolsUiServer({ port: 0, serveStatic: false, token: "isolated-ui-token-123" });
    const started = await isolated.start();
    const wireUrl = prepareBridgeConnectUrl(started.bridgeUrls[0]!).connectUrl;
    const sockets: WebSocket[] = [];
    try {
      // Cross-origin browser WS upgrade is rejected with 403
      await expect(
        new Promise<void>((resolve, reject) => {
          const evil = new WebSocket(wireUrl, { headers: { Origin: "https://attacker.example" } });
          evil.once("open", () => {
            evil.close();
            resolve();
          });
          evil.once("unexpected-response", (_req, res) => reject(new Error(`HTTP ${res.statusCode}`)));
          evil.once("error", reject);
        }),
      ).rejects.toThrow(/403/);

      // Connect a paused background live session (completes handshake & hello, then stops answering ping RPCs)
      const connectAuth = async (label: string, answerPing: boolean): Promise<WebSocket> => {
        const received: unknown[] = [];
        const ws = await new Promise<WebSocket>((resolve, reject) => {
          const s = new WebSocket(wireUrl);
          s.on("message", (d) => received.push(JSON.parse(String(d))));
          s.once("open", () => resolve(s));
          s.once("error", reject);
        });
        sockets.push(ws);
        for (let i = 0; i < 100 && !received.some((m) => (m as { kind?: string }).kind === "pqc-server-init"); i += 1) {
          await new Promise((r) => setTimeout(r, 10));
        }
        const serverInit = received.find((m) => (m as { kind?: string }).kind === "pqc-server-init") as PqcServerInitMessage;
        const hs = createBridgePqcClientHandshake(isolated.token);
        const pending = await hs.processServerInit(serverInit);
        ws.send(JSON.stringify(pending.clientFinish));
        for (let i = 0; i < 100 && !received.some((m) => (m as { kind?: string }).kind === "pqc-server-finish"); i += 1) {
          await new Promise((r) => setTimeout(r, 10));
        }
        const serverFinish = received.find((m) => (m as { kind?: string }).kind === "pqc-server-finish") as PqcServerFinishMessage;
        const channel = pending.verifyServerFinish(serverFinish);
        if (answerPing) {
          ws.on("message", (raw) => {
            const outer = JSON.parse(String(raw)) as { kind?: string };
            if (outer.kind !== "pqc-frame") return;
            const req = JSON.parse(channel.decrypt(outer as Parameters<typeof channel.decrypt>[0])) as {
              kind?: string;
              requestId?: number;
              method?: string;
            };
            if (req.kind === "request" && req.method === "ping" && typeof req.requestId === "number") {
              ws.send(
                JSON.stringify(
                  channel.encrypt(
                    JSON.stringify({
                      protocol: inspectionBridgeProtocol,
                      kind: "response",
                      requestId: req.requestId,
                      ok: true,
                      result: {
                        runtimeId: label,
                        connected: true,
                        paused: false,
                        activeModelCount: 1,
                        totalRecordedModelCount: 1,
                        bufferedEventCount: 0,
                        droppedRangeCount: 0,
                      },
                    }),
                  ),
                ),
              );
            }
          });
        }
        ws.send(
          JSON.stringify(
            channel.encrypt(
              JSON.stringify({
                protocol: inspectionBridgeProtocol,
                kind: "hello",
                runtimeId: label,
                sessionLabel: label,
              }),
            ),
          ),
        );
        return ws;
      };

      await connectAuth("paused-tab", false);
      await connectAuth("active-tab", true);
      await new Promise((r) => setTimeout(r, 40));

      // Open 15 mismatch sockets -> must NOT overwrite activeSessionId ("active-tab"). The first
      // mismatch blocks 127.0.0.1 for a while (FEAT-047), so the later ones are refused at the upgrade.
      for (let i = 0; i < 15; i += 1) {
        const s = await new Promise<WebSocket | undefined>((resolve, reject) => {
          const w = new WebSocket(wireUrl);
          w.once("open", () => resolve(w));
          w.once("unexpected-response", (_req, res) => {
            expect(res.statusCode).toBe(429);
            w.terminate();
            resolve(undefined);
          });
          w.once("error", reject);
        });
        if (s === undefined) continue;
        sockets.push(s);
        s.send(JSON.stringify({ protocol: otherVersion, kind: "hello" }));
      }
      await new Promise((r) => setTimeout(r, 30));

      const t0 = Date.now();
      const sessionsRes = (await (
        await fetch(`${started.httpUrl}/api/sessions`, {
          headers: { Authorization: `Bearer ${isolated.token}` },
        })
      ).json()) as { activeSessionId: string; sessions: Array<{ sessionId: string; runtimeId: string }> };
      const elapsed = Date.now() - t0;

      // Active session remained "active-tab" and did NOT wait 500ms for "paused-tab"
      const activeEntry = sessionsRes.sessions.find((s) => s.sessionId === sessionsRes.activeSessionId);
      expect(activeEntry?.runtimeId).toBe("active-tab");
      expect(elapsed).toBeLessThan(350);
    } finally {
      for (const s of sockets) {
        try {
          s.close();
        } catch {
          // Ignore.
        }
      }
      await isolated.stop();
    }
  });
});

describe("DevTools UI server: sockets that have not authenticated (REVIEW-104)", () => {
  type Dialed = {
    readonly socket: WebSocket;
    readonly received: unknown[];
    /** "OPEN", "HTTP <status>", "ERR <message>", and after `app` "AUTH" or what stopped it. */
    result: string;
    closed?: number;
  };
  const hasKind = (received: unknown[], kind: string): boolean =>
    received.some((m) => (m as { kind?: string }).kind === kind);
  const until = async (check: () => boolean): Promise<void> => {
    for (let i = 0; i < 300 && !check(); i += 1) await new Promise((r) => setTimeout(r, 10));
  };

  async function start() {
    const server = createDevToolsUiServer({ port: 0, serveStatic: false, token: "review-104-ui-token-123" });
    const started = await server.start();
    const wireUrl = prepareBridgeConnectUrl(started.bridgeUrls[0]!).connectUrl;
    const opened: WebSocket[] = [];
    const sessions = () => server.listSessions().sessions;
    const dial = (headers?: Record<string, string>): Promise<Dialed> =>
      new Promise((resolve) => {
        const socket = new WebSocket(wireUrl, headers !== undefined ? { headers } : undefined);
        opened.push(socket);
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
    return {
      server,
      silent: dial,
      pendingCount: (): number => sessions().filter((s) => s.runtimeId === "pending-handshake").length,
      activeRuntimeId: (): string | undefined => {
        const list = server.listSessions();
        return list.sessions.find((s) => s.sessionId === list.activeSessionId)?.runtimeId;
      },
      async app(runtimeId: string, headers?: Record<string, string>): Promise<Dialed> {
        const dialed = await dial(headers);
        if (dialed.result !== "OPEN") return dialed;
        const got = async (kind: string): Promise<boolean> => {
          await until(() => hasKind(dialed.received, kind) || dialed.closed !== undefined);
          if (hasKind(dialed.received, kind)) return true;
          dialed.result = `CLOSED ${dialed.closed}`;
          return false;
        };
        if (!(await got("pqc-server-init"))) return dialed;
        const pending = await createBridgePqcClientHandshake(server.token).processServerInit(
          dialed.received.find((m) => (m as { kind?: string }).kind === "pqc-server-init") as PqcServerInitMessage,
        );
        dialed.socket.send(JSON.stringify(pending.clientFinish));
        if (!(await got("pqc-server-finish"))) return dialed;
        const channel = pending.verifyServerFinish(
          dialed.received.find((m) => (m as { kind?: string }).kind === "pqc-server-finish") as PqcServerFinishMessage,
        );
        dialed.socket.send(
          JSON.stringify(channel.encrypt(JSON.stringify({ protocol: inspectionBridgeProtocol, kind: "hello", runtimeId }))),
        );
        await until(() => sessions().some((s) => s.runtimeId === runtimeId));
        channel.destroy();
        dialed.result = sessions().some((s) => s.runtimeId === runtimeId) ? "AUTH" : "NOT-LISTED";
        return dialed;
      },
      async stop(): Promise<void> {
        for (const socket of opened) socket.terminate();
        await server.stop();
      },
    };
  }

  it("rejects value history and view defaults before sending an RPC to an older live bridge", async () => {
    const host = await start();
    try {
      expect((await host.app("legacy")).result).toBe("AUTH");
      await expect(host.server.query("getValueHistory", { modelId: 1, path: "output.count" }))
        .rejects.toThrow("no 'value-history-v1' capability");
      await expect(host.server.query("getViewDefaults", {}))
        .rejects.toThrow("no 'view-defaults-v1' capability");
    } finally {
      await host.stop();
    }
  });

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
      expect(host.activeRuntimeId()).toBe("app-A");
      // Once the delayed block is over there is room for another app.
      vi.setSystemTime(Date.now() + 61_000);
      expect((await host.app("app-B")).result).toBe("AUTH");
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
      expect((await host.silent({ Origin: "http://localhost:3003" })).result).toBe("HTTP 403");
      expect((await host.app("app-no-origin")).result).toBe("HTTP 403");
    } finally {
      vi.useRealTimers();
      await host.stop();
    }
  });

  /** Completes the PQC handshake on a fresh socket and leaves the channel with the caller. */
  async function handshake(host: Awaited<ReturnType<typeof start>>) {
    const dialed = await host.silent();
    await until(() => hasKind(dialed.received, "pqc-server-init"));
    const pending = await createBridgePqcClientHandshake(host.server.token).processServerInit(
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
      // Skipping frame 0 breaks the sequence at the first frame; the other 29 are already sent when the server closes.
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
      await until(() => !host.server.listSessions().sessions.some((s) => s.runtimeId === "cap-0"));
      expect((await host.app("app-after-cap")).result).toBe("AUTH");
    } finally {
      await host.stop();
    }
  }, 30_000);

  it("REVIEW-104: an unauthenticated socket never becomes the active session", async () => {
    const host = await start();
    try {
      await host.silent();
      await until(() => host.pendingCount() === 1);
      expect(host.pendingCount()).toBe(1);
      expect(host.server.listSessions().activeSessionId).toBeNull();
    } finally {
      await host.stop();
    }
  });

  it("REVIEW-104: a default query does not go to an unauthenticated socket", async () => {
    const host = await start();
    try {
      await host.silent();
      await until(() => host.pendingCount() === 1);
      await expect(host.server.query("ping")).rejects.toThrow("No active Behavon inspection sessions connected");
    } finally {
      await host.stop();
    }
  });

  it("REVIEW-104: closing the active app does not hand the active slot to an unauthenticated socket", async () => {
    const host = await start();
    try {
      await host.silent();
      const appA = await host.app("app-A");
      expect(appA.result).toBe("AUTH");
      await host.silent();
      expect(host.activeRuntimeId()).toBe("app-A");

      appA.socket.close();
      await until(() => !host.server.listSessions().sessions.some((s) => s.runtimeId === "app-A"));
      expect(host.pendingCount()).toBeGreaterThan(0);
      expect(host.server.listSessions().activeSessionId).toBeNull();
      await expect(host.server.query("ping")).rejects.toThrow("No active Behavon inspection sessions connected");

      // The same when the active session is an offline one closed through the API.
      const offline = host.server.loadOfflineSession({
        schemaVersion: 2,
        runtimeId: "rt-offline",
        exportedAt: 100,
        models: [],
        relations: [],
        events: [],
        drops: [],
      });
      expect(host.server.listSessions().activeSessionId).toBe(offline.sessionId);
      expect(host.server.closeSession(offline.sessionId)).toBe(true);
      expect(host.pendingCount()).toBeGreaterThan(0);
      expect(host.server.listSessions().activeSessionId).toBeNull();
    } finally {
      await host.stop();
    }
  });
});
