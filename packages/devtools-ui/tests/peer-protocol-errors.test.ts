// @vitest-environment node
// REVIEW-175 part 4: errors and edge conditions on the path
// app -> DevTools host A == peer link ==> DevTools consumer B, for the UI server and the MCP server on each side.
import { describe, expect, it } from "vitest";
import Behavon, { type Model, type Signal } from "behavon";
import {
  connectInspectionBridge,
  prepareBridgeConnectUrl,
  runtimeInspector,
  type InspectionBridgeQueryMethod,
  type InspectionBridgeSocket,
} from "behavon/inspector";
import { createDevToolsMcpHttpServer } from "../../devtools-mcp/src/index.js";
import { createDevToolsUiServer } from "../src/server/bridge-server.js";

type HostKind = "ui" | "mcp";

interface PeerOptions {
  readonly mode: "host-listen" | "consumer-connect";
  readonly listenHost?: string;
  readonly listenPort?: number;
  readonly remoteUrl?: string;
  readonly peerToken: string;
  readonly label: string;
}

interface SessionRow {
  readonly sessionId: string;
  readonly label?: string;
  readonly remote?: unknown;
  readonly capabilities?: readonly string[];
}

interface PeerStatusView {
  readonly state: string;
  readonly lastError?: string;
  readonly connectedPeerCount: number;
  readonly remoteSessionCount: number;
  readonly listenUrl?: string;
  readonly listenPort?: number;
}

interface Started {
  readonly bridgeUrl: string;
  readonly apiBase: string;
  readonly token: string;
}

/** The parts of the two servers this test uses, under one shape. */
interface Host {
  readonly kind: HostKind;
  start(): Promise<Started>;
  peerStatus(): PeerStatusView;
  sessions(): readonly SessionRow[];
  query(method: InspectionBridgeQueryMethod, params: Readonly<Record<string, unknown>>, sessionId: string): Promise<unknown>;
  stop(): Promise<void>;
}

function createHost(kind: HostKind, token: string, peer: PeerOptions): Host {
  if (kind === "ui") {
    const server = createDevToolsUiServer({ host: "127.0.0.1", port: 0, serveStatic: false, token, peer });
    return {
      kind,
      start: async () => {
        const started = await server.start();
        return { bridgeUrl: started.bridgeUrls[0]!, apiBase: started.httpUrl, token: server.token };
      },
      peerStatus: () => server.getPeerStatus(),
      sessions: () => server.listSessions().sessions,
      query: async (method, params, sessionId) => (await server.query(method, params, sessionId)).data,
      stop: () => server.stop(),
    };
  }
  const server = createDevToolsMcpHttpServer({ host: "127.0.0.1", port: 0, token, peer });
  return {
    kind,
    start: async () => {
      const started = await server.start();
      return { bridgeUrl: started.bridgeUrl!, apiBase: `http://127.0.0.1:${started.port}`, token: started.token };
    },
    peerStatus: () => server.getPeerStatus(),
    sessions: () => server.sessionManager.listSessions(),
    query: async (method, params, sessionId) => (await server.sessionManager.query(method, params, sessionId)).data,
    stop: () => server.stop(),
  };
}

/** Polls `read` until it returns something other than undefined or false, failing after `timeoutMs`. */
async function waitFor<T>(read: () => T | undefined | false, timeoutMs: number, what: string): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = read();
    if (value !== undefined && value !== false) return value;
    if (Date.now() > deadline) throw new Error(`Timed out after ${timeoutMs}ms waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

type Settled =
  | { readonly status: "resolved"; readonly value: unknown }
  | { readonly status: "rejected"; readonly message: string }
  | { readonly status: "pending" };

/** Settles `promise`, or reports it still pending after `ms`: a pending answer is a hang. */
async function settleWithin(promise: Promise<unknown>, ms: number): Promise<Settled> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<Settled>((resolve) => {
    timer = setTimeout(() => resolve({ status: "pending" }), ms);
  });
  try {
    return await Promise.race([
      promise.then(
        (value): Settled => ({ status: "resolved", value }),
        (err: unknown): Settled => ({ status: "rejected", message: err instanceof Error ? err.message : String(err) }),
      ),
      timeout,
    ]);
  } finally {
    clearTimeout(timer);
  }
}

const toJson = (value: unknown): string => JSON.stringify(value);
/** JSON with the clock readings each answer takes when it is made (`exportedAt`, `generatedAt`) set to 0. */
const toJsonWithoutClock = (value: unknown): string =>
  JSON.stringify(value, (key, inner: unknown) => (key === "exportedAt" || key === "generatedAt" ? 0 : inner));

async function postPeerConfig(started: Started, body: Record<string, unknown>): Promise<number> {
  const res = await fetch(`${started.apiBase}/api/peer/config`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${started.token}` },
    body: JSON.stringify(body),
  });
  await res.text();
  return res.status;
}

interface AppOptions {
  readonly allowPeerControl?: boolean;
  readonly allowDispatch?: boolean;
}

/** Connects the app to host A only, and records the close codes its sockets see. */
function connectApp(kindA: HostKind, bridgeUrl: string, label: string, app: AppOptions = {}) {
  const wireUrl = prepareBridgeConnectUrl(bridgeUrl).connectUrl;
  const closeCodes: number[] = [];
  const bridge = connectInspectionBridge({
    ...(kindA === "ui" ? { uiHostUrl: bridgeUrl } : { mcpHostUrl: bridgeUrl }),
    sessionLabel: label,
    ...app,
    createSocket: (url: string): InspectionBridgeSocket => {
      if (url !== wireUrl) throw new Error("The other host is not running");
      const socket = new WebSocket(url);
      socket.addEventListener("close", (event) => closeCodes.push(event.code));
      return socket as unknown as InspectionBridgeSocket;
    },
  });
  return { bridge, closeCodes };
}

interface Link {
  readonly hostA: Host;
  readonly hostB: Host;
  readonly startedA: Started;
  readonly startedB: Started;
  readonly bridge: ReturnType<typeof connectInspectionBridge>;
  readonly closeCodes: readonly number[];
  readonly peerToken: string;
  readonly label: string;
  readonly localId: string;
  readonly remoteId: string;
  close(): Promise<void>;
}

async function openLink(kindA: HostKind, kindB: HostKind, name: string, app: AppOptions = {}): Promise<Link> {
  const peerToken = `${name}-${kindA}-${kindB}-secret`;
  const hostA = createHost(kindA, `${name}-a-${kindA}-token`, {
    mode: "host-listen", listenHost: "127.0.0.1", listenPort: 0, peerToken, label: `${name}-a`,
  });
  const startedA = await hostA.start();
  const label = `${name}-app-${kindA}-${kindB}`;
  const { bridge, closeCodes } = connectApp(kindA, startedA.bridgeUrl, label, app);
  const hostB = createHost(kindB, `${name}-b-${kindB}-token`, {
    mode: "consumer-connect", remoteUrl: hostA.peerStatus().listenUrl!, peerToken, label: `${name}-b`,
  });
  const startedB = await hostB.start();
  let closed = false;
  const close = async (): Promise<void> => {
    if (closed) return;
    closed = true;
    bridge.close();
    await hostB.stop();
    await hostA.stop();
  };
  try {
    const wantControl = app.allowPeerControl === true;
    const localId = (await waitFor(
      () => hostA.sessions().find((s) => s.label === label && s.remote === undefined), 8000, "the local session on A",
    )).sessionId;
    const remoteId = (await waitFor(
      () => hostB.sessions().find((s) => s.label === label && s.remote !== undefined &&
        (!wantControl || s.capabilities?.includes("peer-control-v1") === true)),
      8000,
      "the remote session on B",
    )).sessionId;
    return { hostA, hostB, startedA, startedB, bridge, closeCodes, peerToken, label, localId, remoteId, close };
  } catch (err) {
    await close();
    throw err;
  }
}

const combos: ReadonlyArray<readonly [HostKind, HostKind]> = [
  ["ui", "ui"],
  ["ui", "mcp"],
  ["mcp", "ui"],
  ["mcp", "mcp"],
];

/** The message a server gives for a session id it does not know (bridge-server.ts resolveAnySession, bridge-host.ts resolveAnySession). */
function notFoundMessage(kind: HostKind, id: string, available: readonly string[]): string {
  return kind === "ui"
    ? `Session '${id}' not found`
    : `Session '${id}' was not found. Available sessions: ${available.length > 0 ? available.join(", ") : "(none)"}`;
}

const Labelled: Model<string, string> = (value) => {
  const [text] = Behavon.useState(value);
  return text;
};

interface FailPort {
  readonly fail: Signal<readonly []>;
}
const failPort = Behavon.createPort<FailPort>({ fail: Behavon.SignalType() });
const Failing: Model<undefined, number, FailPort> = () => {
  const [n] = Behavon.useState(0);
  const fail = Behavon.useCallback(() => {
    throw new Error("peer-errors-signal-failure");
  }, []);
  Behavon.useSignal(failPort, "fail", fail);
  Behavon.useExport(failPort, "fail");
  return n;
};

const Big: Model<readonly string[], number> = (items) => {
  const [list] = Behavon.useState(items);
  return list.length;
};

const bigItems = (count: number): readonly string[] =>
  Array.from({ length: count }, (_, i) => `${i}:`.padEnd(65536, "x"));

// The app bridge WebSocket server on host A accepts frames up to 32 MiB
// (bridge-server.ts:1417 and bridge-host.ts:902, `maxPayload: 32 * 1024 * 1024`).
const BRIDGE_MAX_PAYLOAD = 32 * 1024 * 1024;
/** The least size of the encrypted frame that carries an answer of `answerBytes` (base64 of the ciphertext). */
const minFrameBytes = (answerBytes: number): number => Math.ceil(answerBytes / 3) * 4;
const LARGE_OPTIONS = { maxStringLength: 65536, maxEntries: 1000 } as const;

describe("REVIEW-175: peer link errors and edge conditions", () => {
  for (const [kindA, kindB] of combos) {
    describe(`app -> ${kindA} host A == peer ==> ${kindB} consumer B`, () => {
      it("case 1: an app that disconnects leaves B's list in bounded time and B's query for it fails at once", async () => {
        const link = await openLink(kindA, kindB, "gone");
        try {
          link.bridge.close();
          const closedAt = Date.now();
          await waitFor(() => !link.hostB.sessions().some((s) => s.sessionId === link.remoteId), 3000, "the remote session to leave B");
          expect(Date.now() - closedAt).toBeLessThan(3000);
          expect(link.hostA.sessions().some((s) => s.sessionId === link.localId)).toBe(false);
          const result = await settleWithin(link.hostB.query("listModels", {}, link.remoteId), 2000);
          const available = link.hostB.sessions().map((s) => s.sessionId);
          expect(result).toEqual({ status: "rejected", message: notFoundMessage(kindB, link.remoteId, available) });
        } finally {
          await link.close();
        }
      }, 20000);

      it("case 2: host A stops; B drops its sessions, reports reconnecting, rejects queries, reconnects by itself and follows a reconfiguration", async () => {
        const link = await openLink(kindA, kindB, "stop");
        const extra: Array<{ readonly host: Host; readonly close: () => void }> = [];
        try {
          const oldPort = link.hostA.peerStatus().listenPort!;
          // A query is in flight when A stops: the peer link closes and cleanupLink rejects it
          // with "Peer connection closed" (devtools-peer.ts:520, :928).
          const inflight = settleWithin(link.hostB.query("listModels", {}, link.remoteId), 3000);
          await link.hostA.stop();
          expect(await inflight).toEqual({ status: "rejected", message: "Peer connection closed" });

          await waitFor(() => link.hostB.sessions().length === 0, 2000, "B to drop the remote sessions");
          const dropped = link.hostB.peerStatus();
          expect(dropped.state).toBe("reconnecting");
          expect(dropped.connectedPeerCount).toBe(0);
          expect(dropped.remoteSessionCount).toBe(0);
          // The first redial runs after reconnectBaseMs = 1000 (devtools-peer.ts:371, :976) and is refused.
          const refused = await waitFor(() => link.hostB.peerStatus().lastError, 3000, "B to report the refused redial");
          expect(refused).toBe(`connect ECONNREFUSED 127.0.0.1:${oldPort}`);
          expect(link.hostB.peerStatus().state).toBe("reconnecting");

          const after = await settleWithin(link.hostB.query("listModels", {}, link.remoteId), 2000);
          expect(after).toEqual({ status: "rejected", message: notFoundMessage(kindB, link.remoteId, []) });

          // Automatic reconnect: a host listening again on the same URL is found by B's backoff redial
          // (1 s, 2 s, 4 s, ... capped at reconnectMaxMs = 15 s).
          const hostA2 = createHost(kindA, `stop-a2-${kindA}-token`, {
            mode: "host-listen", listenHost: "127.0.0.1", listenPort: oldPort, peerToken: link.peerToken, label: "stop-a2",
          });
          const startedA2 = await hostA2.start();
          const app2 = connectApp(kindA, startedA2.bridgeUrl, `stop-app2-${kindA}-${kindB}`);
          extra.push({ host: hostA2, close: () => app2.bridge.close() });
          const remote2 = await waitFor(
            () => link.hostB.sessions().find((s) => s.label === `stop-app2-${kindA}-${kindB}` && s.remote !== undefined),
            10000,
            "B to reconnect to the restarted host",
          );
          expect(link.hostB.peerStatus()).toMatchObject({ state: "connected", connectedPeerCount: 1, remoteSessionCount: 1 });
          expect(link.hostB.peerStatus().lastError).toBeUndefined();
          const models2 = await settleWithin(link.hostB.query("ping", {}, remote2.sessionId), 3000);
          expect(models2.status).toBe("resolved");

          // Reconfiguration: B is pointed at a new host on a new port through POST /api/peer/config.
          const hostA3 = createHost(kindA, `stop-a3-${kindA}-token`, {
            mode: "host-listen", listenHost: "127.0.0.1", listenPort: 0, peerToken: link.peerToken, label: "stop-a3",
          });
          const startedA3 = await hostA3.start();
          expect(hostA3.peerStatus().listenPort).not.toBe(oldPort);
          const app3 = connectApp(kindA, startedA3.bridgeUrl, `stop-app3-${kindA}-${kindB}`);
          extra.push({ host: hostA3, close: () => app3.bridge.close() });
          expect(await postPeerConfig(link.startedB, {
            mode: "consumer-connect", remoteUrl: hostA3.peerStatus().listenUrl!, peerToken: link.peerToken, label: "stop-b",
          })).toBe(200);
          const remote3 = await waitFor(
            () => link.hostB.sessions().find((s) => s.label === `stop-app3-${kindA}-${kindB}` && s.remote !== undefined),
            8000,
            "B to reach the new host",
          );
          expect(link.hostB.sessions().some((s) => s.label === `stop-app2-${kindA}-${kindB}`)).toBe(false);
          expect(link.hostB.peerStatus()).toMatchObject({ state: "connected", connectedPeerCount: 1, remoteSessionCount: 1 });
          const pinged = await settleWithin(link.hostB.query("ping", {}, remote3.sessionId), 3000);
          expect(pinged.status).toBe("resolved");
        } finally {
          for (const item of extra) item.close();
          await link.close();
          for (const item of extra) await item.host.stop();
        }
      }, 30000);

      it("case 3: an unknown session id fails on B; a missing or invalid model id answers on B as on A", async () => {
        const link = await openLink(kindA, kindB, "unknown");
        try {
          const unknown = await settleWithin(link.hostB.query("listModels", {}, "remote:no-such-node:live-1"), 2000);
          expect(unknown).toEqual({
            status: "rejected",
            message: notFoundMessage(kindB, "remote:no-such-node:live-1", link.hostB.sessions().map((s) => s.sessionId)),
          });

          // A model id no Model has: inspectModel answers { found: false } instead of failing.
          const huge = { modelId: 2 ** 31 };
          const localHuge = await settleWithin(link.hostA.query("inspectModel", huge, link.localId), 3000);
          const remoteHuge = await settleWithin(link.hostB.query("inspectModel", huge, link.remoteId), 3000);
          expect(localHuge).toEqual({ status: "resolved", value: { found: false, modelId: 2 ** 31 } });
          expect(remoteHuge).toEqual(localHuge);

          // An invalid model id throws in the app (inspection-bridge.ts:412); the same text reaches B.
          const invalid = { modelId: -1 };
          const localInvalid = await settleWithin(link.hostA.query("inspectModel", invalid, link.localId), 3000);
          const remoteInvalid = await settleWithin(link.hostB.query("inspectModel", invalid, link.remoteId), 3000);
          expect(localInvalid).toEqual({ status: "rejected", message: "inspectModel requires a positive integer modelId" });
          expect(remoteInvalid).toEqual(localInvalid);
        } finally {
          await link.close();
        }
      }, 20000);

      it("case 4a: megabyte answers of listModels, inspectModel and exportSession for 300 Models cross the peer intact", async () => {
        const link = await openLink(kindA, kindB, "many");
        const models = Array.from({ length: 300 }, (_, i) => Behavon.createModel(Labelled, `many-${i}-`.padEnd(4096, "y")));
        try {
          const firstId = runtimeInspector.getModelId(models[0]!)!;
          const lastId = runtimeInspector.getModelId(models[299]!)!;
          const reads: ReadonlyArray<readonly [InspectionBridgeQueryMethod, Readonly<Record<string, unknown>>, number]> = [
            ["listModels", { limit: 5000 }, 50_000],
            ["inspectModel", { modelId: firstId }, 4096],
            ["inspectModel", { modelId: lastId }, 4096],
            ["exportSession", {}, 1_000_000],
          ];
          for (const [method, params, minBytes] of reads) {
            // exportSession stamps `exportedAt` each time it answers; that is the only part allowed to differ.
            const local = toJsonWithoutClock(await link.hostA.query(method, params, link.localId));
            const across = toJsonWithoutClock(await link.hostB.query(method, params, link.remoteId));
            expect(local.length, `${method} answer size`).toBeGreaterThan(minBytes);
            expect(across.length, `${method} size across the peer`).toBe(local.length);
            expect(across === local, `${method} answer equals A's`).toBe(true);
          }
        } finally {
          for (const model of models) model.dispose();
          await link.close();
        }
      }, 30000);

      it("case 4b: an inspectModel answer just under the 32 MiB bridge frame limit crosses the peer intact", async () => {
        const link = await openLink(kindA, kindB, "under");
        const big = Behavon.createModel(Big, bigItems(180));
        try {
          const params = { modelId: runtimeInspector.getModelId(big)!, ...LARGE_OPTIONS };
          const local = toJson(await link.hostA.query("inspectModel", params, link.localId));
          expect(minFrameBytes(local.length)).toBeGreaterThan(30 * 1024 * 1024);
          expect(minFrameBytes(local.length)).toBeLessThan(BRIDGE_MAX_PAYLOAD);
          const across = toJson(await link.hostB.query("inspectModel", params, link.remoteId));
          expect(across.length).toBe(local.length);
          expect(across === local).toBe(true);
          // The link and the session stay usable.
          expect((await settleWithin(link.hostB.query("ping", {}, link.remoteId), 3000)).status).toBe("resolved");
        } finally {
          big.dispose();
          await link.close();
        }
      }, 30000);

      it("case 4c: an answer over the 32 MiB bridge frame limit fails only that query with a size error; the session stays (BUG-208)", async () => {
        const link = await openLink(kindA, kindB, "over");
        // Each item appears twice in the answer, so the answer is at least 2 * 200 * 65536 bytes.
        const big = Behavon.createModel(Big, bigItems(200));
        try {
          expect(minFrameBytes(2 * 200 * 65536)).toBeGreaterThan(BRIDGE_MAX_PAYLOAD);
          const params = { modelId: runtimeInspector.getModelId(big)!, ...LARGE_OPTIONS };
          const result = await settleWithin(link.hostB.query("inspectModel", params, link.remoteId), 8000);
          // The app bridge measures the frame before sending and answers with an error instead.
          expect(result.status).toBe("rejected");
          const message = (result as { message: string }).message;
          expect(message).toMatch(/over the 33554432-byte bridge frame limit/);
          expect(message).toMatch(/maxEntries, maxStringLength, or maxDepth/);
          expect(link.closeCodes).toEqual([]);
          expect(link.hostB.sessions().some((s) => s.sessionId === link.remoteId)).toBe(true);
          expect(link.hostA.sessions().some((s) => s.sessionId === link.localId)).toBe(true);
          // A smaller query on the same session still answers.
          expect((await settleWithin(link.hostB.query("ping", {}, link.remoteId), 3000)).status).toBe("resolved");
        } finally {
          big.dispose();
          await link.close();
        }
      }, 30000);

      it("case 5: a signal that throws in the app reports the same error on B as on A, and the link stays usable", async () => {
        const link = await openLink(kindA, kindB, "throw", { allowPeerControl: true, allowDispatch: true });
        const failing = Behavon.createModel(Failing, undefined);
        try {
          const modelId = runtimeInspector.getModelId(failing)!;
          const params = { modelId, signal: "fail" };
          const local = (await link.hostA.query("dispatchSignal", params, link.localId)) as Record<string, unknown>;
          const across = (await link.hostB.query("dispatchSignal", params, link.remoteId)) as Record<string, unknown>;
          expect(local).toMatchObject({ ok: false, modelId, signal: "fail", error: { name: "Error", message: "peer-errors-signal-failure" } });
          // Each dispatch is its own operation; everything else is the same.
          const { operationId: _localOp, ...localRest } = local;
          const { operationId: _acrossOp, ...acrossRest } = across;
          expect(toJson(acrossRest)).toBe(toJson(localRest));

          // A signal the Model does not export throws in the app; the same text reaches B.
          const missing = { modelId, signal: "nope" };
          const localMissing = await settleWithin(link.hostA.query("dispatchSignal", missing, link.localId), 3000);
          const remoteMissing = await settleWithin(link.hostB.query("dispatchSignal", missing, link.remoteId), 3000);
          expect(localMissing).toEqual({ status: "rejected", message: `Signal 'nope' is not exported by Model #${modelId}` });
          expect(remoteMissing).toEqual(localMissing);

          const next = await settleWithin(link.hostB.query("inspectModel", { modelId }, link.remoteId), 3000);
          expect(next).toMatchObject({ status: "resolved", value: { found: true, live: true } });
          expect(link.hostB.sessions().some((s) => s.sessionId === link.remoteId)).toBe(true);
          expect(link.hostB.peerStatus().state).toBe("connected");
        } finally {
          failing.dispose();
          await link.close();
        }
      }, 20000);

      it("case 6: a wrong peer token on B: B never lists A's sessions, both report the failed handshake, B stops dialing, A serves locally", async () => {
        const hostA = createHost(kindA, `token-a-${kindA}-token`, {
          mode: "host-listen", listenHost: "127.0.0.1", listenPort: 0, peerToken: "right-peer-token-1234", label: "token-a",
        });
        const startedA = await hostA.start();
        const label = `token-app-${kindA}-${kindB}`;
        const app = connectApp(kindA, startedA.bridgeUrl, label);
        const hostB = createHost(kindB, `token-b-${kindB}-token`, {
          mode: "consumer-connect", remoteUrl: hostA.peerStatus().listenUrl!, peerToken: "wrong-peer-token-9999", label: "token-b",
        });
        await hostB.start();
        try {
          const localId = (await waitFor(() => hostA.sessions().find((s) => s.label === label), 8000, "the local session on A")).sessionId;
          await waitFor(() => hostA.peerStatus().lastError, 5000, "A to report the failed handshake");
          // Watch B through its first redials (1 s, then 2 s later).
          const deadline = Date.now() + 3500;
          while (Date.now() < deadline) {
            expect(hostB.sessions()).toEqual([]);
            await new Promise((resolve) => setTimeout(resolve, 50));
          }
          expect(hostA.peerStatus()).toMatchObject({
            state: "listening", connectedPeerCount: 0, lastError: "Peer PQC handshake authentication failed",
          });
          // BUG-207: B keeps the reason A gave with its 1008 close and does not dial again; a redial would
          // also have been refused by A's block (FEAT-047) and replaced the reason with an HTTP 429 error.
          expect(hostB.peerStatus()).toMatchObject({
            state: "error", connectedPeerCount: 0, remoteSessionCount: 0, lastError: "Peer PQC handshake authentication failed",
          });
          expect((await settleWithin(hostA.query("ping", {}, localId), 3000)).status).toBe("resolved");
        } finally {
          app.bridge.close();
          await hostB.stop();
          await hostA.stop();
        }
      }, 20000);

      it("case 7: two concurrent bursts of 50 queries each get their own answers", async () => {
        const link = await openLink(kindA, kindB, "burst");
        const models = Array.from({ length: 50 }, (_, i) => Behavon.createModel(Labelled, `burst-value-${i}-end`));
        try {
          const ids = models.map((model) => runtimeInspector.getModelId(model)!);
          const expected = new Map<number, string>();
          for (const id of ids) expected.set(id, toJson(await link.hostA.query("inspectModel", { modelId: id }, link.localId)));
          const burstOne = ids.map((id) => link.hostB.query("inspectModel", { modelId: id }, link.remoteId));
          const burstTwo = [...ids].reverse().map((id) => link.hostB.query("inspectModel", { modelId: id }, link.remoteId));
          const settled = await settleWithin(Promise.all([Promise.all(burstOne), Promise.all(burstTwo)]), 10000);
          expect(settled.status).toBe("resolved");
          const [one, two] = (settled as { value: [unknown[], unknown[]] }).value;
          ids.forEach((id, i) => {
            expect(toJson(one[i]), `burst one #${i}`).toBe(expected.get(id));
            expect(toJson(one[i])).toContain(`burst-value-${i}-end`);
          });
          [...ids].reverse().forEach((id, i) => {
            expect(toJson(two[i]), `burst two #${i}`).toBe(expected.get(id));
          });
        } finally {
          for (const model of models) model.dispose();
          await link.close();
        }
      }, 30000);
    });
  }
});
