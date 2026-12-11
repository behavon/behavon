import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import Behavon from "behavon";
import {
  computePeerPairingSas,
  connectInspectionBridge,
  parsePeerPairingUri,
  prepareBridgeConnectUrl,
  preparePeerConnectUrl,
  type InspectionBridgeSocket,
} from "behavon/inspector";
import { createDevToolsMcpHttpServer, type DevToolsMcpHttpServer } from "../src/index.js";
import { forgetPeerKey, loadPeerKey, peerKeyId, peerKeyStorePath, planPeerFromCli, savePeerKey } from "../src/peer-keys.js";

async function waitForCondition(predicate: () => boolean, timeoutMs = 6000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error("Timed out waiting for condition");
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

const servers: DevToolsMcpHttpServer[] = [];
const disposers: Array<() => void> = [];
afterEach(async () => {
  for (const dispose of disposers.splice(0)) dispose();
  for (const server of servers.splice(0)) await server.stop().catch(() => undefined);
});

async function startListener(
  mode: "host-listen" | "consumer-listen",
  label: string,
  counts?: { readonly blockAfterDelayedFailures?: number },
) {
  const paired: string[] = [];
  const server = createDevToolsMcpHttpServer({
    host: "127.0.0.1",
    port: 0,
    token: `${label}-local-tok`,
    ...counts,
    onPeerTokenPaired: (token) => {
      paired.push(token);
    },
  });
  servers.push(server);
  const started = await server.start();
  // A listener may start without a token; it gets one by pairing.
  await server.configurePeer({ mode, listenHost: "127.0.0.1", listenPort: 0, peerToken: "", label });
  return { server, started, paired };
}

async function startPlain(label: string) {
  const server = createDevToolsMcpHttpServer({ host: "127.0.0.1", port: 0, token: `${label}-local-tok` });
  servers.push(server);
  const started = await server.start();
  return { server, started };
}

function attachApp(bridgeUrl: string, label: string): void {
  const wire = prepareBridgeConnectUrl(bridgeUrl).connectUrl;
  const model = Behavon.createModel(() => Behavon.useState(label)[0], undefined);
  const bridge = connectInspectionBridge({
    mcpHostUrl: bridgeUrl,
    uiHostUrl: undefined,
    sessionLabel: label,
    createSocket: (url: string): InspectionBridgeSocket => {
      if (url !== wire) throw new Error("UI host is not running");
      return new WebSocket(url) as unknown as InspectionBridgeSocket;
    },
  });
  disposers.push(() => {
    bridge.close();
    model.dispose();
  });
}

describe("FEAT-025: peer pairing (MCP)", () => {
  it("host-listen pairs with a consumer, which then connects with the issued key (consumer-connect)", async () => {
    const host = await startListener("host-listen", "host-a");
    attachApp(host.started.bridgeUrl!, "app-on-host");
    const offer = host.server.startPeerPairing();
    expect(offer.pairingUri).toMatch(/^behavon-peer-pair:/);
    expect(host.server.getPeerStatus().pairing?.state).toBe("waiting");

    const consumer = await startPlain("consumer-b");
    const accepted = await consumer.server.acceptPeerPairing({ pairingUri: offer.pairingUri, role: "consumer" });

    expect(accepted.status.mode).toBe("consumer-connect");
    expect(accepted.peerToken).toHaveLength(43); // 32 bytes, base64url
    expect(accepted.sas).toBe(computePeerPairingSas(accepted.peerToken));
    expect(host.paired).toEqual([accepted.peerToken]);
    expect(host.server.getPeerToken()).toBe(accepted.peerToken);
    expect(host.server.getPeerStatus().pairing).toMatchObject({ state: "paired", sas: accepted.sas });
    await waitForCondition(() =>
      consumer.server.sessionManager.listSessions().some((s) => s.label === "app-on-host" && s.remote !== undefined),
    );
  });

  it("consumer-listen pairs with a host, which then connects back with the issued key (host-reverse)", async () => {
    const consumer = await startListener("consumer-listen", "consumer-a");
    const offer = consumer.server.startPeerPairing();
    const host = await startPlain("host-b");
    attachApp(host.started.bridgeUrl!, "app-on-reverse-host");

    const accepted = await host.server.acceptPeerPairing({ pairingUri: offer.pairingUri, role: "host" });
    expect(accepted.status.mode).toBe("host-reverse");
    expect(consumer.paired).toEqual([accepted.peerToken]);
    await waitForCondition(() =>
      consumer.server.sessionManager
        .listSessions()
        .some((s) => s.label === "app-on-reverse-host" && s.remote !== undefined),
    );
  });

  it("an offer is used once; a second accept is refused and the key stays", async () => {
    const host = await startListener("host-listen", "host-once");
    const offer = host.server.startPeerPairing();
    const first = await startPlain("first");
    const accepted = await first.server.acceptPeerPairing({ pairingUri: offer.pairingUri, role: "consumer" });
    const second = await startPlain("second");
    await expect(second.server.acceptPeerPairing({ pairingUri: offer.pairingUri, role: "consumer" })).rejects.toThrow();
    expect(host.server.getPeerToken()).toBe(accepted.peerToken);
  });

  it("a wrong secret fails the handshake and issues no key", async () => {
    const host = await startListener("host-listen", "host-wrong");
    const offer = host.server.startPeerPairing();
    const parsed = parsePeerPairingUri(offer.pairingUri);
    const forged = offer.pairingUri.replace(parsed.secret, "A".repeat(parsed.secret.length));
    const other = await startPlain("forger");
    await expect(other.server.acceptPeerPairing({ pairingUri: forged, role: "consumer" })).rejects.toThrow();
    expect(host.paired).toEqual([]);
    expect(host.server.getPeerToken()).toBeUndefined();
  });

  it("revokes the offer after five failed handshakes", async () => {
    // Each failed pairing handshake also blocks the IP for a while, and the third one lists it (FEAT-047),
    // so five failures from one IP are reached only with a higher count and the delayed blocks waited out.
    const host = await startListener("host-listen", "host-revoke", { blockAfterDelayedFailures: 10 });
    // The offer must outlive the faked clock below.
    const offer = host.server.startPeerPairing({ ttlMs: 60 * 60 * 1000 });
    const parsed = parsePeerPairingUri(offer.pairingUri);
    const forged = offer.pairingUri.replace(parsed.secret, "B".repeat(parsed.secret.length));
    const other = await startPlain("guesser");
    let now = Date.now();
    vi.useFakeTimers({ toFake: ["Date"], now });
    try {
      for (let attempt = 0; attempt < 5; attempt += 1) {
        await expect(other.server.acceptPeerPairing({ pairingUri: forged, role: "consumer" })).rejects.toThrow();
        // Let the listener count the failure before the clock moves past its block.
        await new Promise((resolve) => setTimeout(resolve, 100));
        now += 601_000;
        vi.setSystemTime(now);
      }
    } finally {
      vi.useRealTimers();
    }
    await waitForCondition(() => host.server.getPeerStatus().pairing?.state === "revoked");
    // The right secret no longer works either.
    await expect(other.server.acceptPeerPairing({ pairingUri: offer.pairingUri, role: "consumer" })).rejects.toThrow();
    expect(host.paired).toEqual([]);
  });

  it("REVIEW-103: an idle unauthenticated connection does not block pairing", async () => {
    const host = await startListener("host-listen", "host-idle");
    const offer = host.server.startPeerPairing();
    const idle = new WebSocket(parsePeerPairingUri(offer.pairingUri).pairUrl);
    disposers.push(() => idle.close());
    const idleClose: number[] = [];
    idle.addEventListener("close", (event) => idleClose.push(event.code));
    // The listener's first handshake message shows it has taken the connection.
    await new Promise<void>((resolve, reject) => {
      idle.addEventListener("message", () => resolve(), { once: true });
      idle.addEventListener("error", () => reject(new Error("The idle pairing socket failed")), { once: true });
    });

    const consumer = await startPlain("consumer-idle");
    const accepted = await consumer.server.acceptPeerPairing({ pairingUri: offer.pairingUri, role: "consumer" });

    expect(host.paired).toEqual([accepted.peerToken]);
    expect(host.server.getPeerStatus().pairing).toMatchObject({ state: "paired", sas: accepted.sas });
    expect(idleClose).toEqual([]);
  });

  it("REVIEW-103: only one authenticated dialer commits", async () => {
    const host = await startListener("host-listen", "host-race");
    const offer = host.server.startPeerPairing();
    const first = await startPlain("race-a");
    const second = await startPlain("race-b");

    const results = await Promise.allSettled([
      first.server.acceptPeerPairing({ pairingUri: offer.pairingUri, role: "consumer" }),
      second.server.acceptPeerPairing({ pairingUri: offer.pairingUri, role: "consumer" }),
    ]);

    expect(results.map((result) => result.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(host.paired).toHaveLength(1);
    const won = results.find((result) => result.status === "fulfilled") as PromiseFulfilledResult<{ peerToken: string }>;
    expect(won.value.peerToken).toBe(host.paired[0]);
    expect(host.server.getPeerToken()).toBe(host.paired[0]);
  });

  it("an expired offer is refused", async () => {
    const host = await startListener("host-listen", "host-expire");
    const offer = host.server.startPeerPairing({ ttlMs: 1000 });
    await new Promise((resolve) => setTimeout(resolve, 1100));
    const other = await startPlain("late");
    await expect(other.server.acceptPeerPairing({ pairingUri: offer.pairingUri, role: "consumer" })).rejects.toThrow();
    expect(host.server.getPeerStatus().pairing?.state).toBe("expired");
    expect(host.paired).toEqual([]);
  });

  it("serves the pairing routes over the authenticated HTTP API", async () => {
    const host = await startListener("host-listen", "host-http");
    const base = host.started.httpUrl.replace(/\/mcp$/, "");
    const auth = { Authorization: `Bearer ${host.started.token}`, "Content-Type": "application/json" };

    expect((await fetch(`${base}/api/peer/pair/start`, { method: "POST", body: "{}" })).status).toBe(401);
    const start = (await (await fetch(`${base}/api/peer/pair/start`, { method: "POST", headers: auth, body: "{}" })).json()) as {
      result: { pairingUri: string };
    };
    const consumer = await startPlain("consumer-http");
    const cBase = consumer.started.httpUrl.replace(/\/mcp$/, "");
    const accept = await fetch(`${cBase}/api/peer/pair/accept`, {
      method: "POST",
      headers: { Authorization: `Bearer ${consumer.started.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ pairingUri: start.result.pairingUri, role: "consumer" }),
    });
    expect(accept.status).toBe(200);
    const token = (await (await fetch(`${base}/api/peer/token`, { headers: auth })).json()) as {
      result: { peerToken: string | null };
    };
    expect(token.result.peerToken).toBe(host.paired[0]);
    expect((await fetch(`${base}/api/peer/token`, { method: "POST", headers: auth, body: "{}" })).status).toBe(405);
  });
});

describe("FEAT-025: CLI key store", () => {
  let dir: string;
  const previous = process.env.BEHAVON_DEVTOOLS_CONFIG_DIR;
  afterEach(async () => {
    if (previous === undefined) delete process.env.BEHAVON_DEVTOOLS_CONFIG_DIR;
    else process.env.BEHAVON_DEVTOOLS_CONFIG_DIR = previous;
    await rm(dir, { recursive: true, force: true });
  });

  const base = {
    connect: undefined,
    token: undefined,
    label: undefined,
    defaultListenPort: 9230,
    pair: false,
    pairUri: undefined,
    advertise: undefined,
    forget: false,
  } as const;

  it("stores keys privately, reuses them on the next start, and forgets them", async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "behavon-peer-keys-"));
    process.env.BEHAVON_DEVTOOLS_CONFIG_DIR = dir;
    const id = peerKeyId({ mode: "host-listen", listenHost: "127.0.0.1", listenPort: 9300 });
    await savePeerKey(id, "stored-key-0123456789");
    expect(await loadPeerKey(id)).toBe("stored-key-0123456789");
    expect(JSON.parse(await readFile(peerKeyStorePath(), "utf8"))).toEqual({ [id]: "stored-key-0123456789" });
    if (process.platform !== "win32") {
      expect((await stat(peerKeyStorePath())).mode & 0o777).toBe(0o600);
    }

    const plan = await planPeerFromCli({ ...base, role: "host", listen: "127.0.0.1:9300" });
    expect(plan.config?.peerToken).toBe("stored-key-0123456789");
    const explicit = await planPeerFromCli({ ...base, role: "host", listen: "127.0.0.1:9300", token: "explicit-token-99" });
    expect(explicit.config?.peerToken).toBe("explicit-token-99");

    expect(await forgetPeerKey(id)).toBe(true);
    expect(await loadPeerKey(id)).toBeUndefined();
    await expect(planPeerFromCli({ ...base, role: "host", listen: "127.0.0.1:9300" })).rejects.toThrow(
      "No stored peer key for listen 127.0.0.1:9300. Pass --peer-token, or --peer-pair to pair.",
    );
    const pairing = await planPeerFromCli({ ...base, role: "host", listen: "127.0.0.1:9300", pair: true });
    expect(pairing.config?.peerToken).toBe("");
    expect(pairing.startPairing).toEqual({});
  });

  it("BUG-146: the key id follows the dial URL rule (preparePeerConnectUrl)", async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "behavon-peer-keys-"));
    for (const remoteUrl of [
      "ws://h:9300",
      "ws://h:9300/",
      "ws://h:9300/peer",
      "ws://h:9300/peer?token=x",
      "ws://h:9300/peer?tokenId=y&token=x",
      "ws://h:9300/peer/",
      "wss://h:9300/a?b=1&token=x",
    ]) {
      expect(peerKeyId({ mode: "consumer-connect", remoteUrl })).toBe(
        `connect ${preparePeerConnectUrl(remoteUrl, "placeholder-token")}`,
      );
    }
    expect(peerKeyId({ mode: "consumer-connect", remoteUrl: "ws://h:9300/peer?token=x" })).toBe("connect ws://h:9300/peer");
    expect(peerKeyId({ mode: "consumer-connect", remoteUrl: "ws://h:9300/peer/" })).toBe("connect ws://h:9300/peer/");
  });

  it("BUG-146: without a stored key the error names the key id; a short --peer-token keeps the length error", async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "behavon-peer-keys-"));
    process.env.BEHAVON_DEVTOOLS_CONFIG_DIR = dir;
    await savePeerKey("connect ws://192.168.0.10:9300/peer", "stored-key-0123456789");
    await expect(
      planPeerFromCli({ ...base, role: "consumer", listen: undefined, connect: "ws://192.168.0.10:9300/peer/" }),
    ).rejects.toThrow("No stored peer key for connect ws://192.168.0.10:9300/peer/. Pass --peer-token or pair again.");
    await expect(
      planPeerFromCli({ ...base, role: "consumer", listen: undefined, connect: "ws://192.168.0.10:9300", token: "short" }),
    ).rejects.toThrow(/--peer-token \(or BEHAVON_DEVTOOLS_PEER_TOKEN\) must be at least 8 characters/);
    const forgotten = await planPeerFromCli({ ...base, role: "consumer", listen: undefined, connect: "ws://192.168.0.10:9300/peer/", forget: true });
    expect(forgotten.keyId).toBe("connect ws://192.168.0.10:9300/peer/");
    expect(await forgetPeerKey(forgotten.keyId!)).toBe(false);
    expect(await loadPeerKey("connect ws://192.168.0.10:9300/peer")).toBe("stored-key-0123456789");
  });

  it("BUG-146: a connect address without a path finds and forgets the key stored for /peer", async () => {
    for (const connect of [
      "ws://192.168.0.10:9300/peer",
      "ws://192.168.0.10:9300",
      "ws://192.168.0.10:9300/",
      "ws://192.168.0.10:9300/peer?token=x",
    ]) {
      dir = await mkdtemp(path.join(os.tmpdir(), "behavon-peer-keys-"));
      process.env.BEHAVON_DEVTOOLS_CONFIG_DIR = dir;
      const stored = peerKeyId({ mode: "consumer-connect", remoteUrl: "ws://192.168.0.10:9300/peer" });
      await savePeerKey(stored, "stored-key-0123456789");
      const plan = await planPeerFromCli({ ...base, role: "consumer", listen: undefined, connect });
      expect(plan.keyId).toBe("connect ws://192.168.0.10:9300/peer");
      expect(plan.config?.peerToken).toBe("stored-key-0123456789");
      const forget = await planPeerFromCli({ ...base, role: "consumer", listen: undefined, connect, forget: true });
      expect(await forgetPeerKey(forget.keyId!)).toBe(true);
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("the app's await-pairing mode starts without a token and never reads the key store", async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "behavon-peer-keys-"));
    process.env.BEHAVON_DEVTOOLS_CONFIG_DIR = dir;
    await savePeerKey(peerKeyId({ mode: "host-listen", listenHost: "127.0.0.1", listenPort: 9301 }), "cli-key-0123456789");
    const plan = await planPeerFromCli({ ...base, role: "host", listen: "127.0.0.1:9301", awaitPairing: true });
    expect(plan.config?.peerToken).toBe("");
    expect(plan.useKeyStore).toBe(false);
    expect(plan.startPairing).toBeUndefined();
  });
});
