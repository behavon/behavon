// @vitest-environment node
// REVIEW-175: every bridge query crosses the peer link (app -> DevTools A == peer ==> DevTools B)
// and returns what DevTools A itself answers, for each pairing of the UI server and the MCP server.
import { describe, expect, it } from "vitest";
import Behavon, { type Model, type Signal } from "behavon";
import {
  connectInspectionBridge,
  prepareBridgeConnectUrl,
  recordExternalEvent,
  runtimeInspector,
  type InspectionBridgeQueryMethod,
  type InspectionBridgeSocket,
} from "behavon/inspector";
import { createDevToolsMcpHttpServer } from "../../devtools-mcp/src/index.js";
import { createDevToolsUiServer } from "../src/server/bridge-server.js";

type HostKind = "ui" | "mcp";

interface PeerOptions {
  readonly mode: "host-listen" | "consumer-connect" | "host-reverse" | "consumer-listen";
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

/** The parts of the two servers this test uses, under one shape. */
interface Host {
  readonly kind: HostKind;
  start(): Promise<{ readonly bridgeUrl: string }>;
  peerListenUrl(): string;
  sessions(): readonly SessionRow[];
  query(method: InspectionBridgeQueryMethod, params: Readonly<Record<string, unknown>>, sessionId: string): Promise<unknown>;
  stop(): Promise<void>;
}

function createHost(kind: HostKind, token: string, peer: PeerOptions): Host {
  if (kind === "ui") {
    const server = createDevToolsUiServer({ host: "127.0.0.1", port: 0, serveStatic: false, token, peer });
    return {
      kind,
      start: async () => ({ bridgeUrl: (await server.start()).bridgeUrls[0]! }),
      peerListenUrl: () => server.getPeerStatus().listenUrl!,
      sessions: () => server.listSessions().sessions,
      query: async (method, params, sessionId) => (await server.query(method, params, sessionId)).data,
      stop: () => server.stop(),
    };
  }
  const server = createDevToolsMcpHttpServer({ host: "127.0.0.1", port: 0, token, peer });
  return {
    kind,
    start: async () => ({ bridgeUrl: (await server.start()).bridgeUrl! }),
    peerListenUrl: () => server.getPeerStatus().listenUrl!,
    sessions: () => server.sessionManager.listSessions(),
    query: async (method, params, sessionId) => (await server.sessionManager.query(method, params, sessionId)).data,
    stop: () => server.stop(),
  };
}

async function waitFor<T>(read: () => T | undefined, timeoutMs = 8000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = read();
    if (value !== undefined) return value;
    if (Date.now() > deadline) throw new Error("Timed out waiting for condition");
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

interface CounterPort {
  readonly inc: Signal<readonly []>;
  readonly fail: Signal<readonly []>;
  readonly bump: Signal<readonly []>;
  readonly wait: Signal<readonly []>;
}
const counterPort = Behavon.createPort<CounterPort>({
  inc: Behavon.SignalType(), fail: Behavon.SignalType(), bump: Behavon.SignalType(), wait: Behavon.SignalType(),
});
const txStates = Behavon.createId({ total: Behavon.StateType<number>() });

const matrixRules = Behavon.createRules({
  signals: { inc: true },
  rules: { counted: {
    facts: { calls: Behavon.Fact.take("inc", { count: 1, max: 4 }) },
    verdict: ({ facts }) => facts.calls.length as number,
  } },
});

const PeerMatrixCounter: Model<number, { readonly count: number; readonly total: number; readonly tags: Map<string, number> }, CounterPort> = (start) => {
  const [count, setCount] = Behavon.useState(start);
  const inc = Behavon.useCallback(() => setCount((prev) => prev + 1), [setCount]);
  const fail = Behavon.useCallback(() => {
    throw new Error("peer-matrix-failure");
  }, []);
  // A committed transaction for getTransactionHistory.
  const [total] = Behavon.useLabelState(txStates.total, 0);
  const bump = Behavon.useCallback(() => {
    const tx = Behavon.createId();
    Behavon.transaction.start(tx, [txStates.total]);
    Behavon.transaction.run(tx, ({ get, set }) => set(txStates.total, get(txStates.total) + 100));
    Behavon.transaction.commit(tx);
  }, []);
  // A Future that stays in flight until disposal, for getPendingOperations.
  const hang = Behavon.useFuture(async (_vars: undefined, { signal }) => {
    await new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve()));
  }, { concurrency: "serial" });
  const wait = Behavon.useCallback(() => {
    void hang.start(undefined).catch(() => undefined);
  }, [hang]);
  const incSignal = Behavon.useSignal(counterPort, "inc", inc);
  Behavon.useSignal(counterPort, "fail", fail);
  Behavon.useSignal(counterPort, "bump", bump);
  Behavon.useSignal(counterPort, "wait", wait);
  Behavon.useExport(counterPort, "inc");
  Behavon.useExport(counterPort, "fail");
  Behavon.useExport(counterPort, "bump");
  Behavon.useExport(counterPort, "wait");
  Behavon.useEffect(() => undefined, [count]);
  const rules = Behavon.useRules(matrixRules, { signals: { inc: incSignal } });
  const askCounted = Behavon.useCallback(function askCounted() { rules.ask("counted"); }, [rules]);
  Behavon.useListen(incSignal, askCounted);
  return { count, total, tags: new Map([["count", count]]) };
};

const settle = async (): Promise<void> => {
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 30));
};

type Json = Record<string, unknown>;
const toJson = (value: unknown): Json => JSON.parse(JSON.stringify(value)) as Json;

function readPath(root: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((node, key) => (node as Json | undefined)?.[key], root);
}

function deletePath(root: Json, path: string): void {
  const keys = path.split(".");
  const last = keys.pop()!;
  const parent = keys.length === 0 ? root : readPath(root, keys.join(".")) as Json | undefined;
  if (parent !== undefined) delete parent[last];
}

/** Long-term stats fields that move between two reads of the same report. */
const longTermVolatile = [
  "generatedAt", // monotonic clock at report build time
  "generatedAtWallMs", // wall clock at report build time
  "resourceTrend", // buildReport forces one new sample per call (checked separately as a prefix)
  "resourceTrendSummary.sampleCount", // grows with that sample
  "resourceTrendSummary.lastWallTimeMs", // time of that sample
  "resourceTrendSummary.current.wallTimeMs", // time of that sample
  "resourceTrendSummary.peak.wallTimeMs", // time of that sample when it ties the peak
];

/** Per query, the only fields excluded from the comparison. */
const volatileFields: Partial<Record<InspectionBridgeQueryMethod, readonly string[]>> = {
  inspectObject: ["evaluatedAt"], // wall clock at capture time
  getDiagnosticsSummary: ["generatedAt"], // clock at summary build time
  getPerformanceProfile: ["generatedAt"], // cached per clock bucket, rebuilt with a new clock when one passes
  getFailureContext: ["generatedAt"], // live report cached per clock bucket (BUG-137), rebuilt with a new clock when one passes
  getLongTermStats: longTermVolatile,
  exportSession: [
    "exportedAt", // clock at export time
    ...longTermVolatile.map((field) => `longTermStats.${field}`),
  ],
};

const trendPaths: Partial<Record<InspectionBridgeQueryMethod, string>> = {
  getLongTermStats: "resourceTrend",
  exportSession: "longTermStats.resourceTrend",
};

function stripVolatile(method: InspectionBridgeQueryMethod, answer: Json): Json {
  const copy = toJson(answer);
  for (const field of volatileFields[method] ?? []) deletePath(copy, field);
  return copy;
}

const nonEmpty = (value: unknown): boolean => Array.isArray(value) && value.length > 0;
const has = (value: unknown, text: string): boolean => JSON.stringify(value).includes(text);

/** What each answer must contain so that equality is not two empty answers. */
const nonTrivial: Record<string, (answer: Json) => boolean> = {
  ping: (a) => a.connected === true && a.activeModelCount === 1 && (a.bufferedEventCount as number) > 0,
  listModels: (a) => a.totalCount === 1 && has(a.models, "PeerMatrixCounter"),
  inspectModel: (a) => a.found === true && (a.model as Json).name === "PeerMatrixCounter" && has(a.model, "\"kind\":\"rules\""),
  getHookSites: (a) => a.found === true && (nonEmpty(a.names) || nonEmpty(a.stacks)),
  inspectObject: (a) => a.found === true && a.kind === "Map" && nonEmpty(a.entries),
  getRelationshipGraph: (a) => has(a.models, "PeerMatrixCounter") && has(a.relations, "rule-input") && has(a.relations, "listener"),
  getEvents: (a) => nonEmpty(a.events) &&
    ["signal-thrown", "rule-facts-loaded", "rule-asked", "listener-returned"].every((type) => has(a.events, type)),
  getViewDefaults: (a) => {
    expect(a).toEqual({
      viewDefaults: {
        watch: [{ model: "PeerMatrixCounter", path: "output.count" }],
        watchSignal: { model: "PeerMatrixCounter", signal: "inc" },
      },
    });
    return true;
  },
  getValueHistory: (a) => nonEmpty(a.rows) && (a.firstMatch as Json | undefined)?.value === 2,
  getEvaluationHistory: (a) => nonEmpty(a.evaluations),
  getSignalHistory: (a) => has(a.signals, "\"inc\"") && has(a.signals, "\"thrown\""),
  getTransactionHistory: (a) => has(a.transactions, "committed"),
  getDiagnosticsSummary: (a) => nonEmpty(a.slowModels) && nonEmpty(a.topSignals),
  getAnomalies: (a) => has(a.incidents, "signal-storm"),
  getPendingOperations: (a) => nonEmpty(a.operations),
  getFailureContext: (a) => a.totalFailures === 1 && has(a.contexts, "signal-thrown"),
  getPerformanceProfile: (a) => has(a, "PeerMatrixCounter"),
  getLongTermStats: (a) => nonEmpty(a.models) && nonEmpty(a.signals),
  getCausalityNode: (a) => typeof a.operationId === "number",
  traceBackward: (a) => nonEmpty(a.nodes),
  traceForward: (a) => nonEmpty(a.nodes),
  exportSession: (a) => nonEmpty(a.events) && has(a, "signal-thrown"),
};

const combos: ReadonlyArray<readonly [HostKind, HostKind]> = [
  ["ui", "ui"],
  ["ui", "mcp"],
  ["mcp", "ui"],
  ["mcp", "mcp"],
];

/** Forward: A listens and B dials. Reverse: B listens and A dials (A behind NAT or a firewall). */
type Direction = "forward" | "reverse";
const directions: readonly Direction[] = ["forward", "reverse"];

describe("REVIEW-175: bridge queries across the peer link", () => {
  for (const direction of directions) for (const [kindA, kindB] of combos) {
    it(`${direction}: app -> ${kindA} host == peer ==> ${kindB} consumer: all 23 queries answer as the host does`, async () => {
      const peerToken = `matrix-${direction}-${kindA}-${kindB}-secret`;
      let hostB: Host | undefined;
      if (direction === "reverse") {
        hostB = createHost(kindB, `local-b-${kindB}-token`, {
          mode: "consumer-listen", listenHost: "127.0.0.1", listenPort: 0, peerToken, label: "matrix-b",
        });
        await hostB.start();
      }
      const hostA = createHost(kindA, `local-a-${kindA}-token`, direction === "forward"
        ? { mode: "host-listen", listenHost: "127.0.0.1", listenPort: 0, peerToken, label: "matrix-a" }
        : { mode: "host-reverse", remoteUrl: hostB!.peerListenUrl(), peerToken, label: "matrix-a" });
      const startedA = await hostA.start();
      const wireUrl = prepareBridgeConnectUrl(startedA.bridgeUrl).connectUrl;
      const label = `matrix-app-${direction}-${kindA}-${kindB}`;
      const unit = Behavon.createModel(PeerMatrixCounter, 1);
      const bridge = connectInspectionBridge({
        ...(kindA === "ui" ? { uiHostUrl: startedA.bridgeUrl } : { mcpHostUrl: startedA.bridgeUrl }),
        sessionLabel: label,
        viewDefaults: {
          watch: [{ model: PeerMatrixCounter, path: "output.count" }],
          watchSignal: { model: PeerMatrixCounter, signal: "inc" },
        },
        recordingMode: "on-connect",
        allowPeerControl: true,
        allowDispatch: true,
        createSocket: (url: string): InspectionBridgeSocket => {
          if (url !== wireUrl) throw new Error("The other host is not running");
          return new WebSocket(url) as unknown as InspectionBridgeSocket;
        },
      });
      if (hostB === undefined) {
        hostB = createHost(kindB, `local-b-${kindB}-token`, {
          mode: "consumer-connect", remoteUrl: hostA.peerListenUrl(), peerToken, label: "matrix-b",
        });
        await hostB.start();
      }
      const consumerB: Host = hostB;
      try {
        const localId = (await waitFor(() => hostA.sessions().find((s) => s.label === label && s.remote === undefined))).sessionId;
        const remoteId = (await waitFor(() =>
          consumerB.sessions().find((s) => s.label === label && s.remote !== undefined && s.capabilities?.includes("peer-control-v1") === true),
        )).sessionId;

        // Something for every query to report.
        for (const host of [hostA, consumerB]) {
          expect(host.sessions().find((s) => s.label === label)?.capabilities).toContain("view-defaults-v1");
        }
        await hostA.query("control", { action: "startLongTermStats", lightweightCapture: false }, localId);
        unit.inc();
        await settle();
        try {
          unit.fail();
        } catch {
          // The failure is what getFailureContext reports.
        }
        unit.bump();
        unit.wait();
        recordExternalEvent({ source: "matrix", externalId: "m1", eventKind: "http", label: "GET /matrix", status: "completed", durationMs: 5 });
        await settle();

        const modelId = runtimeInspector.getModelId(unit)!;
        const events = (await hostA.query("getEvents", { limit: 500 }, localId)) as { events: Array<{ operationId?: string | number; type: string }> };
        const operationId = events.events.find((event) => event.operationId !== undefined)?.operationId;
        expect(operationId).toBeDefined();
        // inspectModel answers { found, live, model }; object handles are under model.objectIds keyed by path.
        const inspected = (await hostA.query("inspectModel", { modelId }, localId)) as { model?: { objectIds?: Record<string, number> } };
        const objectId = inspected.model?.objectIds?.["output.tags"];
        expect(objectId).toBeDefined();

        // The app runs in this process, so this is the app's inspection clock.
        const referenceTimestamp = performance.now();
        const reads: ReadonlyArray<readonly [InspectionBridgeQueryMethod, Readonly<Record<string, unknown>>]> = [
          ["ping", {}],
          ["listModels", {}],
          ["inspectModel", { modelId }],
          ["getHookSites", { modelId }],
          ["inspectObject", { objectId }],
          ["getRelationshipGraph", {}],
          ["getEvents", { limit: 500 }],
          ["getViewDefaults", {}],
          ["getValueHistory", { modelId, path: "output.count", where: { op: "==", value: 2 } }],
          ["getEvaluationHistory", { modelId, includeDiff: true }],
          ["getSignalHistory", { modelId }],
          ["getTransactionHistory", {}],
          ["getDiagnosticsSummary", {}],
          // A one-call threshold turns the inc and fail Signals into signal-storm incidents.
          // A fixed reference time keeps the windowed analysis of both reads on the same clock.
          ["getAnomalies", { thresholds: { signalStormCount: 1 }, referenceTimestamp }],
          ["getPendingOperations", { referenceTimestamp }],
          ["getFailureContext", {}],
          ["getPerformanceProfile", {}],
          ["getLongTermStats", { limit: 513 }],
          ["getCausalityNode", { operationId }],
          ["traceBackward", { operationId }],
          ["traceForward", { operationId }],
          ["exportSession", {}],
        ];
        for (const [method, params] of reads) {
          const local = toJson(await hostA.query(method, params, localId));
          const across = toJson(await consumerB.query(method, params, remoteId));
          expect(nonTrivial[method]!(local), `${method} answer is non-trivial`).toBe(true);
          const trendPath = trendPaths[method];
          if (trendPath !== undefined) {
            // Each report appends one trend sample, so the local trend must be a prefix of the remote one.
            const localTrend = readPath(local, trendPath) as unknown[];
            const remoteTrend = readPath(across, trendPath) as unknown[];
            expect(localTrend.length).toBeGreaterThan(0);
            expect(remoteTrend.slice(0, localTrend.length), `${method} trend prefix`).toEqual(localTrend);
          }
          if (method === "getFailureContext") {
            expect(typeof local.generatedAt, `${method} generatedAt (local)`).toBe("number");
            expect(typeof across.generatedAt, `${method} generatedAt (across)`).toBe("number");
          }
          expect(stripVolatile(method, across), `${method} across the peer`).toEqual(stripVolatile(method, local));
        }

        // dispatchSignal through B runs the exported inc on the app; A sees the new count.
        const countOf = async (): Promise<unknown> =>
          ((await hostA.query("inspectModel", { modelId }, localId)) as { model: { output: { count: number } } }).model.output.count;
        expect(await countOf()).toBe(2);
        await consumerB.query("dispatchSignal", { modelId, signal: "inc", args: [] }, remoteId);
        await settle();
        expect(await countOf()).toBe(3);

        // control through B changes the recorder state that A reports.
        const pausedOf = async (): Promise<unknown> => ((await hostA.query("ping", {}, localId)) as { paused: boolean }).paused;
        expect(await pausedOf()).toBe(false);
        await consumerB.query("control", { action: "pause" }, remoteId);
        expect(await pausedOf()).toBe(true);
        await consumerB.query("control", { action: "resume" }, remoteId);
        expect(await pausedOf()).toBe(false);
      } finally {
        bridge.close();
        unit.dispose();
        await consumerB.stop();
        await hostA.stop();
      }
    }, 30_000);
  }
});
