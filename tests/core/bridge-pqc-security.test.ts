import { describe, expect, it, vi } from "vitest";
import {
  connectInspectionBridge,
  createBridgeHandshakeRateLimiter,
  createBridgePqcClientHandshake,
  createBridgePqcServerHandshake,
  createInspectionCollector,
  inspectionBridgeProtocol,
  isSafeBridgeUpgradeUrl,
  prepareBridgeConnectUrl,
  preparePeerConnectUrl,
  validatePeerConfig,
  type InspectionBridgeSocket,
  type PqcClientFinishMessage,
  type PqcEncryptedFrameMessage,
  type PqcTransportChannel,
} from "../../src/inspector.js";

const TEST_TOKEN = "behavon-test-secret-token-1234";

class MockBridgeSocket implements InspectionBridgeSocket {
  readyState = 1; // OPEN
  readonly sent: string[] = [];
  readonly closeCalls: Array<{ readonly code?: number; readonly reason?: string }> = [];
  private readonly listeners = new Map<string, Set<(event: { readonly data?: unknown }) => void>>();

  constructor(readonly url: string) {}

  send(data: string): void {
    this.sent.push(data);
  }

  close(code?: number, reason?: string): void {
    this.closeCalls.push({ code, reason });
    if (this.readyState === 3) return;
    this.readyState = 3; // CLOSED
    this.emit("close", {});
  }

  addEventListener(
    type: "open" | "message" | "close" | "error",
    listener: (event: { readonly data?: unknown }) => void,
  ): void {
    let set = this.listeners.get(type);
    if (set === undefined) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(listener);
  }

  removeEventListener(
    type: "open" | "message" | "close" | "error",
    listener: (event: { readonly data?: unknown }) => void,
  ): void {
    this.listeners.get(type)?.delete(listener);
  }

  emit(type: string, event: { readonly data?: unknown }): void {
    for (const listener of [...(this.listeners.get(type) ?? [])]) {
      listener(event);
    }
  }

  receiveJson(payload: unknown): void {
    this.emit("message", { data: JSON.stringify(payload) });
  }
}

/** Hands the close code and reason back in the close event, as a real socket does. */
class CodeEchoBridgeSocket extends MockBridgeSocket {
  override close(code?: number, reason?: string): void {
    this.closeCalls.push({ code, reason });
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.emit("close", { code, reason } as { readonly data?: unknown });
  }
}

/** Like the standard WebSocket: close() throws unless the code is 1000 or 3000-4999. */
class StrictCloseSocket extends CodeEchoBridgeSocket {
  readonly rejectedCloseCodes: number[] = [];

  override close(code?: number, reason?: string): void {
    if (code !== undefined && code !== 1000 && (code < 3000 || code > 4999)) {
      this.rejectedCloseCodes.push(code);
      throw new Error("InvalidAccessError: invalid code");
    }
    super.close(code, reason);
  }
}

const MCP_HOST_PORT = ":19228";

/** A bridge with `reconnect: true`; `mcpSockets()` lists the sockets dialed to the MCP host only. */
function connectReconnectingBridge<T extends MockBridgeSocket>(
  SocketClass: new (url: string) => T,
  reconnectIntervalMs = 30,
): { readonly bridge: ReturnType<typeof connectInspectionBridge>; readonly mcpSockets: () => T[] } {
  const sockets: T[] = [];
  const bridge = connectInspectionBridge({
    mcpHostUrl: `ws://127.0.0.1:19228/?token=${TEST_TOKEN}`,
    uiHostUrl: `ws://127.0.0.1:19229/?token=${TEST_TOKEN}`,
    reconnect: true,
    reconnectIntervalMs,
    createSocket: (url) => {
      const s = new SocketClass(url);
      sockets.push(s);
      return s;
    },
  });
  return { bridge, mcpSockets: () => sockets.filter((s) => s.url.includes(MCP_HOST_PORT)) };
}

function tamper<T extends { readonly ciphertext: string }>(frame: T): T {
  return { ...frame, ciphertext: (frame.ciphertext[0] === "A" ? "B" : "A") + frame.ciphertext.slice(1) };
}

const pingRequest = (requestId: number): string =>
  JSON.stringify({ protocol: inspectionBridgeProtocol, kind: "request", requestId, method: "ping", params: {} });

async function waitFor(predicate: () => boolean, timeoutMs = 4000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) {
      throw new Error("Timed out waiting for condition");
    }
    await new Promise((r) => setTimeout(r, 10));
  }
}

/** Completes the full PQC-v2 handshake on a MockBridgeSocket from the server side. */
async function completeServerHandshake(
  socket: MockBridgeSocket,
  token: string,
): Promise<PqcTransportChannel> {
  const serverHandshake = createBridgePqcServerHandshake(token);
  const sentBefore = socket.sent.length;
  socket.receiveJson(serverHandshake.serverInit);
  await waitFor(() => socket.sent.length > sentBefore);
  const clientFinish = JSON.parse(socket.sent[sentBefore]!) as PqcClientFinishMessage;
  expect(clientFinish.kind).toBe("pqc-client-finish");

  const { serverFinish, channel } = await serverHandshake.processClientFinish(clientFinish);
  const sentBeforeFinish = socket.sent.length;
  socket.receiveJson(serverFinish);
  // Wait for encrypted hello from client
  await waitFor(() => socket.sent.length > sentBeforeFinish);
  const helloFrame = JSON.parse(socket.sent[sentBeforeFinish]!) as PqcEncryptedFrameMessage;
  const hello = JSON.parse(channel.decrypt(helloFrame)) as { kind: string };
  expect(hello.kind).toBe("hello");
  return channel;
}

describe("Bridge collector lifecycle (REVIEW-036)", () => {
  it("default manual mode remains detached after a successful host handshake", async () => {
    const sockets: MockBridgeSocket[] = [];
    const bridge = connectInspectionBridge({
      mcpHostUrl: `ws://127.0.0.1:19228/?token=${TEST_TOKEN}`,
      uiHostUrl: `ws://127.0.0.1:19229/?token=${TEST_TOKEN}`,
      createSocket: (url) => {
        const s = new MockBridgeSocket(url);
        sockets.push(s);
        return s;
      },
    });

    try {
      expect(sockets).toHaveLength(2);
      expect(bridge.connected).toBe(false);
      expect(bridge.collector.connected).toBe(false);

      const channel = await completeServerHandshake(sockets[0]!, TEST_TOKEN);
      expect(bridge.connected).toBe(true);
      expect(bridge.collector.connected).toBe(false);
      expect(bridge.collector.recording?.state).toBe("off");
      sockets[0]!.close(1000, "host shutdown");
      expect(bridge.connected).toBe(false);
      expect(bridge.collector.connected).toBe(false);
      channel.destroy();
    } finally {
      bridge.close();
    }
  });

  it("dual-host reference counting: closing one of two connected hosts keeps collector attached; closing both disconnects", async () => {
    const sockets: MockBridgeSocket[] = [];
    const bridge = connectInspectionBridge({
      recordingMode: "on-connect",
      mcpHostUrl: `ws://127.0.0.1:19228/?token=${TEST_TOKEN}`,
      uiHostUrl: `ws://127.0.0.1:19229/?token=${TEST_TOKEN}`,
      createSocket: (url) => {
        const s = new MockBridgeSocket(url);
        sockets.push(s);
        return s;
      },
    });

    try {
      const mcpChannel = await completeServerHandshake(sockets[0]!, TEST_TOKEN);
      const uiChannel = await completeServerHandshake(sockets[1]!, TEST_TOKEN);
      expect(bridge.connected).toBe(true);
      expect(bridge.collector.connected).toBe(true);

      // Close first host -> second host still active, collector must stay connected
      sockets[0]!.close(1000, "mcp closed");
      expect(bridge.connected).toBe(true);
      expect(bridge.collector.connected).toBe(true);

      // Close second host -> activeHostCount drops to 0, collector disconnects
      sockets[1]!.close(1000, "ui closed");
      expect(bridge.connected).toBe(false);
      expect(bridge.collector.connected).toBe(false);

      mcpChannel.destroy();
      uiChannel.destroy();
    } finally {
      bridge.close();
    }
  });

  it("eager mode (autoConnect: true): connected immediately before handshake and stays connected after hosts close", async () => {
    const sockets: MockBridgeSocket[] = [];
    const bridge = connectInspectionBridge({
      mcpHostUrl: `ws://127.0.0.1:19228/?token=${TEST_TOKEN}`,
      uiHostUrl: `ws://127.0.0.1:19229/?token=${TEST_TOKEN}`,
      collectorOptions: { autoConnect: true },
      createSocket: (url) => {
        const s = new MockBridgeSocket(url);
        sockets.push(s);
        return s;
      },
    });

    try {
      // Immediately connected before any handshake
      expect(bridge.connected).toBe(false);
      expect(bridge.collector.connected).toBe(true);

      const channel = await completeServerHandshake(sockets[0]!, TEST_TOKEN);
      expect(bridge.connected).toBe(true);
      expect(bridge.collector.connected).toBe(true);

      // Closing host does NOT disconnect eager collector
      sockets[0]!.close(1000, "host closed");
      expect(bridge.connected).toBe(false);
      expect(bridge.collector.connected).toBe(true);
      channel.destroy();
    } finally {
      bridge.close();
    }
    // bridge.close() disconnects the owned collector
    expect(bridge.collector.connected).toBe(false);
  });

  it("externally injected options.collector is NOT auto-disconnected when hosts or bridge close", async () => {
    const externalCollector = createInspectionCollector({ autoConnect: true });
    const sockets: MockBridgeSocket[] = [];
    const bridge = connectInspectionBridge({
      collector: externalCollector,
      mcpHostUrl: `ws://127.0.0.1:19228/?token=${TEST_TOKEN}`,
      uiHostUrl: `ws://127.0.0.1:19229/?token=${TEST_TOKEN}`,
      createSocket: (url) => {
        const s = new MockBridgeSocket(url);
        sockets.push(s);
        return s;
      },
    });

    try {
      const channel = await completeServerHandshake(sockets[0]!, TEST_TOKEN);
      expect(externalCollector.connected).toBe(true);

      sockets[0]!.close(1000, "host closed");
      expect(externalCollector.connected).toBe(true);

      bridge.close();
      expect(externalCollector.connected).toBe(true);
      channel.destroy();
    } finally {
      bridge.close();
      externalCollector.disconnect();
    }
  });
});

describe("PQC-v2 handshake & transport security branches (REVIEW-036)", () => {
  it("verifyServerFinish rejects forged serverMac (MITM / server impersonation)", async () => {
    const server = createBridgePqcServerHandshake(TEST_TOKEN);
    const client = createBridgePqcClientHandshake(TEST_TOKEN);
    const pending = await client.processServerInit(server.serverInit);
    const { serverFinish, channel: serverChannel } = await server.processClientFinish(pending.clientFinish);

    const forgedMac = btoa(String.fromCharCode(...new Uint8Array(32).fill(0xaa)));
    expect(() =>
      pending.verifyServerFinish({
        ...serverFinish,
        serverMac: forgedMac,
      }),
    ).toThrow(/server authentication failed/i);

    // Subsequent call after failure must also fail (finalized/destroyed)
    expect(() => pending.verifyServerFinish(serverFinish)).toThrow(/already finalized or destroyed/i);
    serverChannel.destroy();
  });

  it("rejects scryptParams downgrade and invalid serverInit fields", async () => {
    const server = createBridgePqcServerHandshake(TEST_TOKEN);
    const client = createBridgePqcClientHandshake(TEST_TOKEN);

    await expect(
      client.processServerInit({
        ...server.serverInit,
        scryptParams: { N: 1024, r: 8, p: 1 },
      }),
    ).rejects.toThrow(/Unsupported or invalid PQC server init/i);

    await expect(
      client.processServerInit({
        ...server.serverInit,
        scryptParams: { N: 16384, r: 4, p: 1 },
      }),
    ).rejects.toThrow(/Unsupported or invalid PQC server init/i);

    await expect(
      client.processServerInit({
        ...server.serverInit,
        scryptParams: { N: 16384, r: 8, p: 2 },
      }),
    ).rejects.toThrow(/Unsupported or invalid PQC server init/i);

    server.destroy();
  });

  it("rejects handshake reuse and calling after destroy()", async () => {
    // Server handshake reuse after consumption
    const server1 = createBridgePqcServerHandshake(TEST_TOKEN);
    const client1 = createBridgePqcClientHandshake(TEST_TOKEN);
    const pending1 = await client1.processServerInit(server1.serverInit);
    const { serverFinish, channel: serverChan1 } = await server1.processClientFinish(pending1.clientFinish);
    await expect(server1.processClientFinish(pending1.clientFinish)).rejects.toThrow(
      /already consumed or destroyed/i,
    );

    // Client handshake reuse after verification
    const clientChan1 = pending1.verifyServerFinish(serverFinish);
    expect(() => pending1.verifyServerFinish(serverFinish)).toThrow(/already finalized or destroyed/i);

    // Transport channel rejects encrypt/decrypt after destroy()
    const validFrame = serverChan1.encrypt("hello");
    clientChan1.destroy();
    expect(clientChan1.established).toBe(false);
    expect(() => clientChan1.encrypt("nope")).toThrow(/destroyed/i);
    expect(() => clientChan1.decrypt(validFrame)).toThrow(/destroyed/i);
    serverChan1.destroy();

    // Server handshake after explicit destroy()
    const server2 = createBridgePqcServerHandshake(TEST_TOKEN);
    const client2 = createBridgePqcClientHandshake(TEST_TOKEN);
    const pending2 = await client2.processServerInit(server2.serverInit);
    server2.destroy();
    await expect(server2.processClientFinish(pending2.clientFinish)).rejects.toThrow(
      /already consumed or destroyed/i,
    );

    // Client pending handshake after explicit destroy()
    pending2.destroy();
    expect(() =>
      pending2.verifyServerFinish({
        protocol: inspectionBridgeProtocol,
        kind: "pqc-server-finish",
        serverMac: btoa("x".repeat(32)),
      }),
    ).toThrow(/already finalized or destroyed/i);
  });

  it("strips ?token= and ?tokenId= from bridge/peer URLs, allows optional wss://, and enforces handshake rate limits (BUG-087)", () => {
    const prepWs = prepareBridgeConnectUrl(`ws://127.0.0.1:9229/?token=${encodeURIComponent(TEST_TOKEN)}&foo=1`);
    expect(prepWs.token).toBe(TEST_TOKEN);
    expect(prepWs.connectUrl).toBe("ws://127.0.0.1:9229/?foo=1");
    expect(prepWs.connectUrl).not.toContain("token=");
    expect(prepWs.connectUrl).not.toContain("tokenId=");

    const prepWss = prepareBridgeConnectUrl(`wss://devtools.example.com:9229/?token=${encodeURIComponent(TEST_TOKEN)}`);
    expect(prepWss.token).toBe(TEST_TOKEN);
    expect(prepWss.connectUrl).toBe("wss://devtools.example.com:9229/");

    const peerWss = preparePeerConnectUrl("wss://peer.example.com:9231", TEST_TOKEN);
    expect(peerWss).toBe("wss://peer.example.com:9231/peer");
    expect(() => validatePeerConfig({ mode: "consumer-connect", remoteUrl: "wss://peer.example.com:9231/peer", peerToken: TEST_TOKEN })).not.toThrow();
    expect(() => validatePeerConfig({ mode: "consumer-connect", remoteUrl: "https://peer.example.com:9231/peer", peerToken: TEST_TOKEN })).toThrow(/ws:\/\/ or wss:\/\//);

    // Upgrade URL guard rejects raw ?token= and accepts clean URLs
    expect(isSafeBridgeUpgradeUrl("/")).toBe(true);
    expect(isSafeBridgeUpgradeUrl("/peer")).toBe(true);
    expect(isSafeBridgeUpgradeUrl("/?tokenId=legacy")).toBe(true);
    expect(isSafeBridgeUpgradeUrl(`/?token=${encodeURIComponent(TEST_TOKEN)}`)).toBe(false);
    expect(isSafeBridgeUpgradeUrl("/?token=")).toBe(false);

    // Handshake rate limiter: pending cap + sliding window failure block + IPv4-mapped IPv6 normalization
    const limiter = createBridgeHandshakeRateLimiter({ maxPending: 2, maxFailuresPerWindow: 3, windowMs: 10_000, blockMs: 5_000 });
    expect(limiter.tryAcquirePending()).toBe(true);
    expect(limiter.tryAcquirePending()).toBe(true);
    expect(limiter.tryAcquirePending()).toBe(false);
    limiter.releasePending();
    expect(limiter.tryAcquirePending()).toBe(true);

    expect(limiter.isBlocked("::ffff:127.0.0.1", 1000)).toBe(false);
    limiter.recordFailure("::ffff:127.0.0.1", 1000);
    limiter.recordFailure("127.0.0.1", 2000);
    expect(limiter.isBlocked("127.0.0.1", 2500)).toBe(false);
    limiter.recordFailure("127.0.0.1", 3000);
    expect(limiter.isBlocked("127.0.0.1", 3001)).toBe(true);
    expect(limiter.isBlocked("::ffff:127.0.0.1", 7999)).toBe(true);
    expect(limiter.isBlocked("127.0.0.1", 8000)).toBe(false);
    limiter.recordFailure("127.0.0.1", 9000);
    limiter.recordSuccess("127.0.0.1");
    expect(limiter.isBlocked("127.0.0.1", 9001)).toBe(false);
  });

  it("bridge client rejects short ?token= without dialing socket and closes with 4008 on missing token or pre-handshake plaintext", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      // 1. Short ?token= (< 8 chars) refuses to open sockets at all
      const shortSockets: MockBridgeSocket[] = [];
      const shortBridge = connectInspectionBridge({
        mcpHostUrl: "ws://127.0.0.1:19228/?token=short",
        uiHostUrl: "ws://127.0.0.1:19229/?token=short",
        createSocket: (url) => {
          const s = new MockBridgeSocket(url);
          shortSockets.push(s);
          return s;
        },
      });
      expect(shortSockets).toHaveLength(0);
      expect(shortBridge.connected).toBe(false);
      shortBridge.close();

      // 2. Missing ?token= closes socket with 4008 when server sends pqc-server-init
      const missingTokenSockets: MockBridgeSocket[] = [];
      const missingTokenBridge = connectInspectionBridge({
        mcpHostUrl: "ws://127.0.0.1:19228/",
        uiHostUrl: "ws://127.0.0.1:19229/",
        createSocket: (url) => {
          const s = new MockBridgeSocket(url);
          missingTokenSockets.push(s);
          return s;
        },
      });
      const serverInit = createBridgePqcServerHandshake(TEST_TOKEN).serverInit;
      missingTokenSockets[0]!.receiveJson(serverInit);
      await waitFor(() => missingTokenSockets[0]!.closeCalls.length > 0);
      expect(missingTokenSockets[0]!.closeCalls[0]?.code).toBe(4008);
      expect(missingTokenSockets[0]!.closeCalls[0]?.reason).toMatch(/Missing bridge token/i);
      missingTokenBridge.close();

      // 3. Plaintext application frame before handshake closes socket with 4008
      const preHandshakeSockets: MockBridgeSocket[] = [];
      const preHandshakeBridge = connectInspectionBridge({
        mcpHostUrl: `ws://127.0.0.1:19228/?token=${TEST_TOKEN}`,
        uiHostUrl: `ws://127.0.0.1:19229/?token=${TEST_TOKEN}`,
        createSocket: (url) => {
          const s = new MockBridgeSocket(url);
          preHandshakeSockets.push(s);
          return s;
        },
      });
      preHandshakeSockets[0]!.receiveJson({
        protocol: inspectionBridgeProtocol,
        kind: "request",
        requestId: 1,
        method: "ping",
        params: {},
      });
      await waitFor(() => preHandshakeSockets[0]!.closeCalls.length > 0);
      expect(preHandshakeSockets[0]!.closeCalls[0]?.code).toBe(4008);
      expect(preHandshakeSockets[0]!.closeCalls[0]?.reason).toMatch(/PQC handshake required/i);
      preHandshakeBridge.close();
    } finally {
      warnSpy.mockRestore();
    }
  });

  it("bridge client closes with 4008 on tampered ciphertext and out-of-order frames after handshake", async () => {
    // 1. Tampered ciphertext
    const tamperedSockets: MockBridgeSocket[] = [];
    const bridge1 = connectInspectionBridge({
      mcpHostUrl: `ws://127.0.0.1:19228/?token=${TEST_TOKEN}`,
      uiHostUrl: `ws://127.0.0.1:19229/?token=${TEST_TOKEN}`,
      createSocket: (url) => {
        const s = new MockBridgeSocket(url);
        tamperedSockets.push(s);
        return s;
      },
    });
    try {
      const serverChan = await completeServerHandshake(tamperedSockets[0]!, TEST_TOKEN);
      const validFrame = serverChan.encrypt(
        JSON.stringify({ protocol: inspectionBridgeProtocol, kind: "request", requestId: 1, method: "ping", params: {} }),
      );
      // Flip first character of base64 ciphertext
      const flipped =
        (validFrame.ciphertext[0] === "A" ? "B" : "A") + validFrame.ciphertext.slice(1);
      tamperedSockets[0]!.receiveJson({ ...validFrame, ciphertext: flipped });
      await waitFor(() => tamperedSockets[0]!.closeCalls.length > 0);
      expect(tamperedSockets[0]!.closeCalls[0]?.code).toBe(4008);
      expect(tamperedSockets[0]!.closeCalls[0]?.reason).toMatch(/decryption or sequence/i);
      serverChan.destroy();
    } finally {
      bridge1.close();
    }

    // 2. Out-of-order frame (seq skipped from 0 to 1)
    const oooSockets: MockBridgeSocket[] = [];
    const bridge2 = connectInspectionBridge({
      mcpHostUrl: `ws://127.0.0.1:19228/?token=${TEST_TOKEN}`,
      uiHostUrl: `ws://127.0.0.1:19229/?token=${TEST_TOKEN}`,
      createSocket: (url) => {
        const s = new MockBridgeSocket(url);
        oooSockets.push(s);
        return s;
      },
    });
    try {
      const serverChan = await completeServerHandshake(oooSockets[0]!, TEST_TOKEN);
      // Encrypt seq 0 (drop it) and send seq 1 first
      serverChan.encrypt(
        JSON.stringify({ protocol: inspectionBridgeProtocol, kind: "request", requestId: 1, method: "ping", params: {} }),
      );
      const frameSeq1 = serverChan.encrypt(
        JSON.stringify({ protocol: inspectionBridgeProtocol, kind: "request", requestId: 2, method: "ping", params: {} }),
      );
      expect(frameSeq1.seq).toBe(1);
      oooSockets[0]!.receiveJson(frameSeq1);
      await waitFor(() => oooSockets[0]!.closeCalls.length > 0);
      expect(oooSockets[0]!.closeCalls[0]?.code).toBe(4008);
      expect(oooSockets[0]!.closeCalls[0]?.reason).toMatch(/decryption or sequence/i);
      serverChan.destroy();
    } finally {
      bridge2.close();
    }
  });

  it("BUG-069 client-side handshake timeout aborts silent host socket cleanly", async () => {
    vi.useFakeTimers();
    const sockets: MockBridgeSocket[] = [];
    const bridge = connectInspectionBridge({
      mcpHostUrl: `ws://127.0.0.1:19228/?token=${TEST_TOKEN}`,
      uiHostUrl: `ws://127.0.0.1:19229/?token=${TEST_TOKEN}`,
      createSocket: (url) => {
        const s = new MockBridgeSocket(url);
        sockets.push(s);
        return s;
      },
    });
    try {
      expect(sockets).toHaveLength(2);
      expect(sockets[0]!.closeCalls).toHaveLength(0);
      await vi.advanceTimersByTimeAsync(5000);
      expect(sockets[0]!.closeCalls).toHaveLength(1);
      expect(sockets[0]!.closeCalls[0]?.code).toBe(4008);
      expect(sockets[0]!.closeCalls[0]?.reason).toMatch(/timed out/i);
    } finally {
      bridge.close();
      vi.useRealTimers();
    }
  });

  it("BUG-069 missing token on pqc-server-init marks tokenInvalid and stops reconnect loop", async () => {
    vi.useFakeTimers();
    const sockets: MockBridgeSocket[] = [];
    const bridge = connectInspectionBridge({
      mcpHostUrl: "ws://127.0.0.1:19228",
      uiHostUrl: "ws://127.0.0.1:19229",
      reconnect: true,
      reconnectIntervalMs: 50,
      createSocket: (url) => {
        const s = new MockBridgeSocket(url);
        sockets.push(s);
        return s;
      },
    });
    try {
      expect(sockets).toHaveLength(2);
      const server = createBridgePqcServerHandshake(TEST_TOKEN);
      sockets[0]!.receiveJson(server.serverInit);
      await Promise.resolve();
      await Promise.resolve();
      expect(sockets[0]!.closeCalls).toHaveLength(1);
      expect(sockets[0]!.closeCalls[0]?.code).toBe(4008);
      expect(sockets[0]!.closeCalls[0]?.reason).toMatch(/Missing bridge token/i);

      // Advance well past reconnectIntervalMs: mcpHost must NOT reconnect
      const countBefore = sockets.length;
      await vi.advanceTimersByTimeAsync(500);
      expect(sockets.length).toBe(countBefore);
    } finally {
      bridge.close();
      vi.useRealTimers();
    }
  });

  it("BUG-069 verifyServerFinish destroys pending keys on malformed base64 or empty serverMac", async () => {
    // 1. Malformed base64
    const server1 = createBridgePqcServerHandshake(TEST_TOKEN);
    const client1 = createBridgePqcClientHandshake(TEST_TOKEN);
    const pending1 = await client1.processServerInit(server1.serverInit);
    const { serverFinish: validFinish1, channel: serverChan1 } = await server1.processClientFinish(pending1.clientFinish);

    expect(() =>
      pending1.verifyServerFinish({
        ...validFinish1,
        serverMac: "!!!not-valid-base64!!!",
      }),
    ).toThrow();
    expect(() => pending1.verifyServerFinish(validFinish1)).toThrow(/already finalized or destroyed/i);
    serverChan1.destroy();

    // 2. Empty serverMac
    const server2 = createBridgePqcServerHandshake(TEST_TOKEN);
    const client2 = createBridgePqcClientHandshake(TEST_TOKEN);
    const pending2 = await client2.processServerInit(server2.serverInit);
    const { serverFinish: validFinish2, channel: serverChan2 } = await server2.processClientFinish(pending2.clientFinish);

    expect(() =>
      pending2.verifyServerFinish({
        ...validFinish2,
        serverMac: "",
      }),
    ).toThrow(/Invalid base64 payload/i);
    expect(() => pending2.verifyServerFinish(validFinish2)).toThrow(/already finalized or destroyed/i);
    serverChan2.destroy();
  });

  it("REVIEW-054 duplicate pqc-server-init aborts connection with 4008", async () => {
    const sockets: MockBridgeSocket[] = [];
    const bridge = connectInspectionBridge({
      mcpHostUrl: `ws://127.0.0.1:19228/?token=${TEST_TOKEN}`,
      uiHostUrl: `ws://127.0.0.1:19229/?token=${TEST_TOKEN}`,
      createSocket: (url) => {
        const s = new MockBridgeSocket(url);
        sockets.push(s);
        return s;
      },
    });
    try {
      const server1 = createBridgePqcServerHandshake(TEST_TOKEN);
      const server2 = createBridgePqcServerHandshake(TEST_TOKEN);
      sockets[0]!.receiveJson(server1.serverInit);
      await waitFor(() => sockets[0]!.sent.length === 1);
      // Send a second pqc-server-init while handshake is still pending
      sockets[0]!.receiveJson(server2.serverInit);
      await waitFor(() => sockets[0]!.closeCalls.length > 0);
      expect(sockets[0]!.closeCalls[0]?.code).toBe(4008);
      expect(sockets[0]!.closeCalls[0]?.reason).toMatch(/duplicate/i);
    } finally {
      bridge.close();
    }
  });
});

describe("Bridge client aborts and reconnection (BUG-119)", () => {
  const settle = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

  it("BUG-119: reconnects after a corrupted frame on an authenticated connection", async () => {
    const { bridge, mcpSockets } = connectReconnectingBridge(CodeEchoBridgeSocket);
    try {
      const first = mcpSockets()[0]!;
      const serverChan = await completeServerHandshake(first, TEST_TOKEN);
      expect(mcpSockets()).toHaveLength(1);

      first.receiveJson(tamper(serverChan.encrypt(pingRequest(1))));
      await waitFor(() => mcpSockets().length >= 2, 1000);

      expect(first.closeCalls).toHaveLength(1);
      expect(first.closeCalls[0]?.reason).toMatch(/decryption or sequence/i);
      // The new connection authenticates again.
      const secondChan = await completeServerHandshake(mcpSockets()[1]!, TEST_TOKEN);
      expect(bridge.connected).toBe(true);
      serverChan.destroy();
      secondChan.destroy();
    } finally {
      bridge.close();
    }
  });

  it("BUG-119: closes with a code the standard WebSocket accepts and reconnects", async () => {
    const { bridge, mcpSockets } = connectReconnectingBridge(StrictCloseSocket);
    try {
      const first = mcpSockets()[0]!;
      const serverChan = await completeServerHandshake(first, TEST_TOKEN);

      first.receiveJson(tamper(serverChan.encrypt(pingRequest(1))));
      await waitFor(() => mcpSockets().length >= 2, 1000);

      expect(first.rejectedCloseCodes).toEqual([]);
      expect(first.readyState).toBe(3);
      expect(first.closeCalls[0]?.code).toBe(4008);
      serverChan.destroy();
    } finally {
      bridge.close();
    }
  });

  it("BUG-119: a handshake timeout reconnects on a standard-range socket", async () => {
    vi.useFakeTimers();
    const { bridge, mcpSockets } = connectReconnectingBridge(StrictCloseSocket, 50);
    try {
      const first = mcpSockets()[0]!;
      await vi.advanceTimersByTimeAsync(5000);
      expect(first.rejectedCloseCodes).toEqual([]);
      expect(first.readyState).toBe(3);
      expect(first.closeCalls[0]?.reason).toMatch(/timed out/i);

      await vi.advanceTimersByTimeAsync(60);
      expect(mcpSockets()).toHaveLength(2);
    } finally {
      bridge.close();
      vi.useRealTimers();
    }
  });

  it("BUG-119: an out-of-order frame after authentication reconnects", async () => {
    const { bridge, mcpSockets } = connectReconnectingBridge(CodeEchoBridgeSocket);
    try {
      const first = mcpSockets()[0]!;
      const serverChan = await completeServerHandshake(first, TEST_TOKEN);
      serverChan.encrypt(pingRequest(1));
      const frameSeq1 = serverChan.encrypt(pingRequest(2));
      expect(frameSeq1.seq).toBe(1);

      first.receiveJson(frameSeq1);
      await waitFor(() => mcpSockets().length >= 2, 1000);
      expect(first.closeCalls[0]?.reason).toMatch(/decryption or sequence/i);
      serverChan.destroy();
    } finally {
      bridge.close();
    }
  });

  it("BUG-119: a plaintext frame after authentication reconnects", async () => {
    const { bridge, mcpSockets } = connectReconnectingBridge(CodeEchoBridgeSocket);
    try {
      const first = mcpSockets()[0]!;
      const serverChan = await completeServerHandshake(first, TEST_TOKEN);

      first.receiveJson(JSON.parse(pingRequest(1)));
      await waitFor(() => mcpSockets().length >= 2, 1000);
      expect(first.closeCalls[0]?.reason).toMatch(/Expected encrypted PQC frame/i);
      serverChan.destroy();
    } finally {
      bridge.close();
    }
  });

  it("BUG-119: of the pre-auth client aborts only a server authentication failure stops reconnecting", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      // 1. Duplicate pqc-server-init: reconnects.
      {
        const { bridge, mcpSockets } = connectReconnectingBridge(CodeEchoBridgeSocket);
        try {
          const first = mcpSockets()[0]!;
          first.receiveJson(createBridgePqcServerHandshake(TEST_TOKEN).serverInit);
          await waitFor(() => first.sent.length === 1);
          first.receiveJson(createBridgePqcServerHandshake(TEST_TOKEN).serverInit);
          await waitFor(() => first.closeCalls.length > 0);
          expect(first.closeCalls[0]?.reason).toMatch(/duplicate/i);
          await waitFor(() => mcpSockets().length >= 2, 1000);
        } finally {
          bridge.close();
        }
      }

      // 2. Malformed pqc-server-init: reconnects.
      {
        const { bridge, mcpSockets } = connectReconnectingBridge(CodeEchoBridgeSocket);
        try {
          const first = mcpSockets()[0]!;
          first.receiveJson({ protocol: inspectionBridgeProtocol, kind: "pqc-server-init" });
          await waitFor(() => first.closeCalls.length > 0);
          expect(first.closeCalls[0]?.reason).toBe("PQC handshake failed");
          await waitFor(() => mcpSockets().length >= 2, 1000);
        } finally {
          bridge.close();
        }
      }

      // 3. An application message before the handshake: reconnects.
      {
        const { bridge, mcpSockets } = connectReconnectingBridge(CodeEchoBridgeSocket);
        try {
          const first = mcpSockets()[0]!;
          first.receiveJson({ protocol: inspectionBridgeProtocol, kind: "hello" });
          await waitFor(() => first.closeCalls.length > 0);
          expect(first.closeCalls[0]?.reason).toBe("PQC handshake required");
          await waitFor(() => mcpSockets().length >= 2, 1000);
        } finally {
          bridge.close();
        }
      }

      // 4. pqc-server-finish with a wrong MAC: the host does not hold this token, so it stops.
      {
        const { bridge, mcpSockets } = connectReconnectingBridge(CodeEchoBridgeSocket);
        try {
          const first = mcpSockets()[0]!;
          const serverHandshake = createBridgePqcServerHandshake(TEST_TOKEN);
          first.receiveJson(serverHandshake.serverInit);
          await waitFor(() => first.sent.length === 1);
          const { serverFinish, channel } = await serverHandshake.processClientFinish(
            JSON.parse(first.sent[0]!) as PqcClientFinishMessage,
          );
          const forgedMac = (serverFinish.serverMac[0] === "A" ? "B" : "A") + serverFinish.serverMac.slice(1);
          first.receiveJson({ ...serverFinish, serverMac: forgedMac });
          await waitFor(() => first.closeCalls.length > 0);
          expect(first.closeCalls[0]?.code).toBe(4008);
          expect(first.closeCalls[0]?.reason).toBe("PQC server authentication failed");
          await settle(200);
          expect(mcpSockets()).toHaveLength(1);
          channel.destroy();
        } finally {
          bridge.close();
        }
      }
    } finally {
      warnSpy.mockRestore();
    }
  });

  it("BUG-119: a 1008 close from the host stops reconnecting only before authentication", async () => {
    // Before authentication: the host refused the token.
    {
      const { bridge, mcpSockets } = connectReconnectingBridge(CodeEchoBridgeSocket);
      try {
        const first = mcpSockets()[0]!;
        first.readyState = 3;
        first.emit("close", { code: 1008, reason: "PQC handshake authentication failed" } as { readonly data?: unknown });
        await settle(200);
        expect(mcpSockets()).toHaveLength(1);
      } finally {
        bridge.close();
      }
    }

    // Before authentication: the host's handshake timer fired.
    {
      const { bridge, mcpSockets } = connectReconnectingBridge(CodeEchoBridgeSocket);
      try {
        const first = mcpSockets()[0]!;
        first.readyState = 3;
        first.emit("close", { code: 1008, reason: "PQC handshake timed out" } as { readonly data?: unknown });
        await waitFor(() => mcpSockets().length >= 2, 1000);
      } finally {
        bridge.close();
      }
    }

    // After authentication.
    {
      const { bridge, mcpSockets } = connectReconnectingBridge(CodeEchoBridgeSocket);
      try {
        const first = mcpSockets()[0]!;
        const serverChan = await completeServerHandshake(first, TEST_TOKEN);
        first.readyState = 3;
        first.emit("close", { code: 1008, reason: "Evicted" } as { readonly data?: unknown });
        await waitFor(() => mcpSockets().length >= 2, 1000);
        serverChan.destroy();
      } finally {
        bridge.close();
      }
    }
  });

  it("BUG-119: closing the bridge right after an abort cancels the pending reconnect", async () => {
    const { bridge, mcpSockets } = connectReconnectingBridge(CodeEchoBridgeSocket);
    const first = mcpSockets()[0]!;
    const serverChan = await completeServerHandshake(first, TEST_TOKEN);
    first.receiveJson(tamper(serverChan.encrypt(pingRequest(1))));
    await waitFor(() => first.closeCalls.length > 0);
    bridge.close();
    await settle(150);
    expect(mcpSockets()).toHaveLength(1);
    expect(first.closeCalls).toHaveLength(1);
    serverChan.destroy();
  });
});

describe("Bridge URLs that cannot be parsed (REVIEW-108)", () => {
  const RELATIVE_TOKEN = "abcdefgh12345";
  const settle = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

  it.each([
    `/bridge?token=${RELATIVE_TOKEN}`,
    `//host:9229/?token=${RELATIVE_TOKEN}`,
    `?token=${RELATIVE_TOKEN}`,
    `./x?token=${RELATIVE_TOKEN}`,
    "/bridge?token=short",
    "/bridge?tokenId=legacy",
    "/bridge",
    "",
    `localhost:9229/?token=${RELATIVE_TOKEN}`,
    `http://127.0.0.1:9229/?token=${RELATIVE_TOKEN}`,
    `ws://127.0.0.1:9229/?token=${RELATIVE_TOKEN}`,
  ])("REVIEW-108: never returns a connect URL that still carries ?token= (%j)", (input) => {
    let connectUrl: string | undefined;
    let thrown: unknown;
    try {
      connectUrl = prepareBridgeConnectUrl(input).connectUrl;
    } catch (error: unknown) {
      thrown = error;
    }
    if (connectUrl === undefined) {
      expect(thrown).toBeInstanceOf(RangeError);
      expect((thrown as Error).message).not.toContain(RELATIVE_TOKEN);
    } else {
      expect(connectUrl).not.toContain("token=");
      expect(connectUrl).not.toContain("tokenId=");
    }
    // A URL with no scheme has no base to resolve against, so it is refused.
    const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(input);
    expect(connectUrl === undefined).toBe(!hasScheme);
  });

  it("REVIEW-108: connectInspectionBridge does not dial a relative URL with a token", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      const dialed: string[] = [];
      const bridge = connectInspectionBridge({
        mcpHostUrl: `/bridge?token=${RELATIVE_TOKEN}`,
        uiHostUrl: `//host:9229/?token=${RELATIVE_TOKEN}`,
        reconnect: true,
        reconnectIntervalMs: 20,
        createSocket: (url) => {
          dialed.push(url);
          return new MockBridgeSocket(url);
        },
      });
      await settle(100);
      expect(dialed).toEqual([]);
      expect(bridge.connected).toBe(false);
      expect(warnSpy).toHaveBeenCalledTimes(2);
      bridge.close();
    } finally {
      warnSpy.mockRestore();
    }
  });

  it("REVIEW-108: warnings never print the token", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      const sockets: MockBridgeSocket[] = [];
      const bridge = connectInspectionBridge({
        mcpHostUrl: `/bridge?token=${RELATIVE_TOKEN}`,
        uiHostUrl: `ws://127.0.0.1:19229/?token=${RELATIVE_TOKEN}`,
        createSocket: (url) => {
          const s = new MockBridgeSocket(url);
          sockets.push(s);
          return s;
        },
      });
      // A host on another protocol version makes the client print the address it dialed.
      for (const socket of sockets) {
        socket.receiveJson({ protocol: "behavon-devtools-bridge/v999", kind: "hello" });
      }
      await settle(50);
      const printed = warnSpy.mock.calls.map((args) => args.map(String).join(" ")).join("\n");
      expect(printed).toMatch(/speaks bridge protocol/);
      expect(printed).toMatch(/absolute ws:\/\/ or wss:\/\/ URL/);
      expect(printed).not.toContain(RELATIVE_TOKEN);
      bridge.close();
    } finally {
      warnSpy.mockRestore();
    }
  });
});
