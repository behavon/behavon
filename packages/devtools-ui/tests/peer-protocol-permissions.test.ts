// @vitest-environment node
// REVIEW-175 part 3: what a remote peer may do.
// Path: Behavon app -> DevTools host A == peer link ==> DevTools consumer B, for every pairing of the
// UI server and the MCP server. The rule under test is the host-side guard in the shared peer
// controller (src/internal/devtools-peer.ts, "peer-query-request" and "peer-close-session"):
// control, dispatchSignal and inspectObject with evaluateGetterKey need the app's allowPeerControl
// ("peer-control-v1" capability); every other query is answered; closeSession needs the same capability.
import { describe, expect, it } from "vitest";
import Behavon, { type Model, type ModelInstance, type Signal } from "behavon";
import {
  connectInspectionBridge,
  createInspectionCollector,
  prepareBridgeConnectUrl,
  runtimeInspector,
  type InspectionBridgeClient,
  type InspectionBridgeQueryMethod,
  type InspectionBridgeSocket,
  type InspectionCollector,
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
  readonly status?: { readonly recording?: { readonly state: string; readonly revision: number } };
}

/** The parts of the two servers this test uses, under one shape. */
interface Host {
  readonly kind: HostKind;
  start(): Promise<{ readonly bridgeUrl: string }>;
  peerListenUrl(): string;
  sessions(): readonly SessionRow[];
  query(method: InspectionBridgeQueryMethod, params: Readonly<Record<string, unknown>>, sessionId: string): Promise<unknown>;
  queryResult(method: InspectionBridgeQueryMethod, params: Readonly<Record<string, unknown>>, sessionId: string): Promise<{ readonly session: SessionRow; readonly data: unknown }>;
  refresh(sessionId: string): Promise<readonly SessionRow[]>;
  registerCollector(collector: InspectionCollector): string;
  closeSession(sessionId: string): boolean;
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
      queryResult: (method, params, sessionId) => server.query(method, params, sessionId),
      registerCollector: (collector) => server.registerCollectorSession(collector, { label: "in-process", allowPeerControl: true }).sessionId,
      refresh: async (sessionId) => {
        const response = await fetch(`${server.httpUrl}/api/sessions?sessionId=${encodeURIComponent(sessionId)}`, { headers: { Authorization: `Bearer ${token}` } });
        expect(response.status).toBe(200);
        return ((await response.json()) as { sessions: SessionRow[] }).sessions;
      },
      closeSession: (sessionId) => server.closeSession(sessionId),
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
    queryResult: (method, params, sessionId) => server.sessionManager.query(method, params, sessionId),
    registerCollector: (collector) => server.sessionManager.registerCollectorSession(collector, { label: "in-process", allowPeerControl: true }).sessionId,
    refresh: async (sessionId) => {
      await server.sessionManager.query("ping", {}, sessionId);
      return server.sessionManager.listSessions();
    },
    closeSession: (sessionId) => server.sessionManager.closeSession(sessionId),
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

const settle = async (): Promise<void> => {
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 30));
};

type Outcome = { readonly ok: true; readonly data: unknown } | { readonly ok: false; readonly error: string };

async function outcomeOf(run: () => Promise<unknown>): Promise<Outcome> {
  try {
    return { ok: true, data: await run() };
  } catch (error: unknown) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

const READ_ONLY_ERROR = "Remote peer is read-only. The application must enable allowPeerControl.";
const DISPATCH_DISABLED_ERROR = "Signal dispatch is disabled for this session (opt in with allowDispatch: true)";

interface PermissionPort {
  readonly inc: Signal<readonly []>;
}
const permissionPort = Behavon.createPort<PermissionPort>({ inc: Behavon.SignalType() });

/** Counts how often the inspector ran the probe getter. */
const getterRuns = { count: 0 };
/** Counts how often the model's inc signal ran. */
const incRuns = { count: 0 };

const PeerPermissionCounter: Model<number, { readonly count: number; readonly probe: { readonly hits: number } }, PermissionPort> = (start) => {
  const [count, setCount] = Behavon.useState(start);
  const inc = Behavon.useCallback(() => {
    incRuns.count += 1;
    setCount((prev) => prev + 1);
  }, [setCount]);
  Behavon.useSignal(permissionPort, "inc", inc);
  Behavon.useExport(permissionPort, "inc");
  const probe = Behavon.useMemo(() => ({
    get hits(): number {
      getterRuns.count += 1;
      return getterRuns.count;
    },
  }), []);
  return { count, probe };
};

const combos: ReadonlyArray<readonly [HostKind, HostKind]> = [
  ["ui", "ui"],
  ["ui", "mcp"],
  ["mcp", "ui"],
  ["mcp", "mcp"],
];

/** Every control action the bridge knows: the collector actions plus the manual-recording start and stop. */
const CONTROL_ACTIONS = [
  "start", "pause", "resume", "configure", "startLongTermStats", "stopLongTermStats",
  "resetLongTermStats", "clear", "stop",
] as const;
type ControlAction = (typeof CONTROL_ACTIONS)[number];

interface Pair {
  readonly hostA: Host;
  readonly hostB: Host;
  readonly bridge: InspectionBridgeClient;
  readonly unit: ModelInstance<number, { readonly count: number; readonly probe: { readonly hits: number } }, PermissionPort>;
  readonly localId: string;
  readonly remoteId: string;
  readonly label: string;
  close(): Promise<void>;
}

async function openPair(
  kindA: HostKind,
  kindB: HostKind,
  tag: string,
  app: { readonly allowPeerControl: boolean; readonly allowDispatch: boolean },
): Promise<Pair> {
  const peerToken = `perm-${tag}-${kindA}-${kindB}-secret`;
  const hostA = createHost(kindA, `perm-a-${kindA}-token`, {
    mode: "host-listen", listenHost: "127.0.0.1", listenPort: 0, peerToken, label: "perm-a",
  });
  const startedA = await hostA.start();
  const wireUrl = prepareBridgeConnectUrl(startedA.bridgeUrl).connectUrl;
  const label = `perm-app-${tag}-${kindA}-${kindB}`;
  const unit = Behavon.createModel(PeerPermissionCounter, 1);
  // Default recording mode (manual): recording starts only through control "start".
  const bridge = connectInspectionBridge({
    ...(kindA === "ui" ? { uiHostUrl: startedA.bridgeUrl } : { mcpHostUrl: startedA.bridgeUrl }),
    sessionLabel: label,
    allowPeerControl: app.allowPeerControl,
    allowDispatch: app.allowDispatch,
    createSocket: (url: string): InspectionBridgeSocket => {
      if (url !== wireUrl) throw new Error("The other host is not running");
      return new WebSocket(url) as unknown as InspectionBridgeSocket;
    },
  });
  const hostB = createHost(kindB, `perm-b-${kindB}-token`, {
    mode: "consumer-connect", remoteUrl: hostA.peerListenUrl(), peerToken, label: "perm-b",
  });
  await hostB.start();
  const localId = (await waitFor(() => hostA.sessions().find((s) => s.label === label && s.remote === undefined))).sessionId;
  const remoteId = (await waitFor(() => hostB.sessions().find((s) => s.label === label && s.remote !== undefined))).sessionId;
  return {
    hostA, hostB, bridge, unit, localId, remoteId, label,
    close: async () => {
      bridge.close();
      unit.dispose();
      await hostB.stop();
      await hostA.stop();
    },
  };
}

/** Parameters that would make each control action succeed in the app's current recording state. */
function controlParams(bridge: InspectionBridgeClient, action: ControlAction): Record<string, unknown> {
  return {
    action,
    expectedRevision: bridge.collector.recording?.revision,
    ...(action === "clear" ? { confirmClear: true } : {}),
    ...(action === "configure" ? { maxEvents: 777 } : {}),
  };
}

/** The app-side state a control action changes. */
function appState(bridge: InspectionBridgeClient) {
  const c = bridge.collector;
  return {
    connected: c.connected,
    paused: c.paused,
    maxEvents: c.getConfig().maxEvents,
    longTerm: c.getLongTermStatsStatus().active,
  };
}

/** Runs one control action and returns what it changed on the app side. */
function expectedEffect(action: ControlAction): Partial<ReturnType<typeof appState>> {
  switch (action) {
    case "start": return { connected: true };
    case "pause": return { paused: true };
    case "resume": return { paused: false };
    case "configure": return { maxEvents: 777 };
    case "startLongTermStats": return { longTerm: true };
    case "stopLongTermStats": return { longTerm: false };
    case "resetLongTermStats": return {};
    case "clear": return {};
    case "stop": return { connected: false };
  }
}

async function prepareData(pair: Pair): Promise<{ modelId: number; objectId: number; operationId: number }> {
  const { hostA, bridge, localId, unit } = pair;
  await hostA.query("control", controlParams(bridge, "start"), localId);
  expect(bridge.collector.connected).toBe(true);
  unit.inc();
  await settle();
  const modelId = runtimeInspector.getModelId(unit)!;
  const inspected = (await hostA.query("inspectModel", { modelId }, localId)) as { model?: { objectIds?: Record<string, number> } };
  const objectId = inspected.model?.objectIds?.["output.probe"];
  expect(objectId).toBeDefined();
  const events = (await hostA.query("getEvents", { limit: 500 }, localId)) as { events: Array<{ operationId?: number }> };
  const operationId = events.events.find((event) => event.operationId !== undefined)?.operationId;
  expect(operationId).toBeDefined();
  return { modelId, objectId: objectId!, operationId: operationId! };
}

/** One row per request a peer can send: the 23 methods, each control action, and inspectObject with a getter. */
function requestRows(
  bridge: InspectionBridgeClient,
  ids: { modelId: number; objectId: number; operationId: number },
): ReadonlyArray<readonly [string, InspectionBridgeQueryMethod, () => Record<string, unknown>]> {
  const { modelId, objectId, operationId } = ids;
  return [
    ["ping", "ping", () => ({})],
    ["listModels", "listModels", () => ({})],
    ["inspectModel", "inspectModel", () => ({ modelId })],
    ["getHookSites", "getHookSites", () => ({ modelId })],
    ["inspectObject", "inspectObject", () => ({ objectId })],
    ["inspectObject+evaluateGetterKey", "inspectObject", () => ({ objectId, evaluateGetterKey: "hits" })],
    ["getRelationshipGraph", "getRelationshipGraph", () => ({})],
    ["getEvents", "getEvents", () => ({ limit: 50 })],
    ["getViewDefaults", "getViewDefaults", () => ({})],
    ["getValueHistory", "getValueHistory", () => ({ modelId, path: "output.count" })],
    ["getEvaluationHistory", "getEvaluationHistory", () => ({ modelId })],
    ["getSignalHistory", "getSignalHistory", () => ({ modelId })],
    ["getTransactionHistory", "getTransactionHistory", () => ({})],
    ["getDiagnosticsSummary", "getDiagnosticsSummary", () => ({})],
    ["getAnomalies", "getAnomalies", () => ({})],
    ["getPendingOperations", "getPendingOperations", () => ({})],
    ["getFailureContext", "getFailureContext", () => ({})],
    ["getPerformanceProfile", "getPerformanceProfile", () => ({})],
    ["getLongTermStats", "getLongTermStats", () => ({ limit: 10 })],
    ["getCausalityNode", "getCausalityNode", () => ({ operationId })],
    ["traceBackward", "traceBackward", () => ({ operationId })],
    ["traceForward", "traceForward", () => ({ operationId })],
    ...CONTROL_ACTIONS.map((action) =>
      [`control:${action}`, "control", () => controlParams(bridge, action)] as const),
    ["dispatchSignal", "dispatchSignal", () => ({ modelId, signal: "inc", args: [] })],
    ["exportSession", "exportSession", () => ({})],
  ];
}

/** What the source says a read-only peer gets (src/internal/devtools-peer.ts:670-673). */
const REFUSED_FOR_READ_ONLY_PEER = new Set<string>([
  "inspectObject+evaluateGetterKey",
  ...CONTROL_ACTIONS.map((action) => `control:${action}`),
  "dispatchSignal",
]);

/** Outcome summary per row, collected across combos so the two server kinds can be compared. */
const readOnlyTables = new Map<string, Record<string, string>>();
const summarize = (o: Outcome): string => (o.ok ? "answered" : `refused: ${o.error}`);

describe("REVIEW-175: what a remote peer may do", () => {
  for (const [kindA, kindB] of combos) {
    it(`${kindA} host == peer ==> ${kindB} consumer, read-only peer (no allowPeerControl): table, app untouched, local control group`, async () => {
      const pair = await openPair(kindA, kindB, "ro", { allowPeerControl: false, allowDispatch: true });
      try {
        const { hostA, hostB, bridge, unit, localId, remoteId } = pair;
        expect(hostB.sessions().find((s) => s.sessionId === remoteId)?.capabilities?.includes("peer-control-v1")).toBe(false);
        const ids = await prepareData(pair);
        expect(await hostB.query("getViewDefaults", {}, remoteId)).toEqual({ viewDefaults: null });
        const rows = requestRows(bridge, ids);
        expect(rows.filter(([, method]) => method !== "control").length + 1).toBe(24 + 1);

        const before = appState(bridge);
        const countBefore = incRuns.count;
        const getterBefore = getterRuns.count;
        const table: Record<string, string> = {};
        for (const [row, method, params] of rows) {
          table[row] = summarize(await outcomeOf(() => hostB.query(method, params(), remoteId)));
        }
        readOnlyTables.set(`${kindA}-${kindB}`, table);
        console.log(JSON.stringify({ mode: "read-only", combo: `${kindA}-${kindB}`, table }));

        const expected = Object.fromEntries(rows.map(([row]) =>
          [row, REFUSED_FOR_READ_ONLY_PEER.has(row) ? `refused: ${READ_ONLY_ERROR}` : "answered"]));
        expect(table).toEqual(expected);

        // The refused requests changed nothing on the app side.
        expect(appState(bridge)).toEqual(before);
        expect(incRuns.count).toBe(countBefore);
        expect(getterRuns.count).toBe(getterBefore);

        // closeSession from B is refused on B itself and the app stays attached to A.
        expect(hostB.closeSession(remoteId)).toBe(false);
        await settle();
        expect(hostA.sessions().some((s) => s.sessionId === localId)).toBe(true);
        expect(hostB.sessions().some((s) => s.sessionId === remoteId)).toBe(true);
        expect(bridge.collector.connected).toBe(true);

        // Control group: the same refused requests succeed on host A's local session.
        for (const action of CONTROL_ACTIONS.filter((a) => a !== "start")) {
          const expectedChange = { ...appState(bridge), ...expectedEffect(action) };
          const local = await outcomeOf(() => hostA.query("control", controlParams(bridge, action), localId));
          expect({ action, local: local.ok ? "answered" : local.error }).toEqual({ action, local: "answered" });
          expect(appState(bridge)).toEqual(expectedChange);
        }
        const startLocal = await outcomeOf(() => hostA.query("control", controlParams(bridge, "start"), localId));
        expect(startLocal.ok).toBe(true);
        expect(bridge.collector.connected).toBe(true);
        const getter = await outcomeOf(() => hostA.query("inspectObject", { objectId: ids.objectId, evaluateGetterKey: "hits" }, localId));
        expect(getter.ok).toBe(true);
        expect(getterRuns.count).toBe(getterBefore + 1);
        const dispatched = await outcomeOf(() => hostA.query("dispatchSignal", { modelId: ids.modelId, signal: "inc", args: [] }, localId));
        expect(dispatched.ok && (dispatched.data as { ok: boolean }).ok).toBe(true);
        await settle();
        expect(incRuns.count).toBe(countBefore + 1);
      } finally {
        await pair.close();
      }
    }, 30_000);

    it(`${kindA} host == peer ==> ${kindB} consumer, allowPeerControl without allowDispatch: control works, dispatch refused`, async () => {
      const pair = await openPair(kindA, kindB, "ctl", { allowPeerControl: true, allowDispatch: false });
      try {
        const { hostA, hostB, bridge, unit, localId, remoteId } = pair;
        await waitFor(() => hostB.sessions().find((s) => s.sessionId === remoteId && s.capabilities?.includes("peer-control-v1") === true));
        expect(bridge.collector.connected).toBe(false);
        for (const action of CONTROL_ACTIONS) {
          const expectedChange = { ...appState(bridge), ...expectedEffect(action) };
          const remote = await outcomeOf(() => hostB.query("control", controlParams(bridge, action), remoteId));
          expect({ action, remote: remote.ok ? "answered" : remote.error }).toEqual({ action, remote: "answered" });
          expect(appState(bridge)).toEqual(expectedChange);
        }
        const ids = await prepareData(pair);
        const getterBefore = getterRuns.count;
        const getter = await outcomeOf(() => hostB.query("inspectObject", { objectId: ids.objectId, evaluateGetterKey: "hits" }, remoteId));
        expect(getter.ok).toBe(true);
        expect(getterRuns.count).toBe(getterBefore + 1);

        const countBefore = incRuns.count;
        const remote = await outcomeOf(() => hostB.query("dispatchSignal", { modelId: ids.modelId, signal: "inc", args: [] }, remoteId));
        const local = await outcomeOf(() => hostA.query("dispatchSignal", { modelId: ids.modelId, signal: "inc", args: [] }, localId));
        console.log(JSON.stringify({ mode: "control-no-dispatch", combo: `${kindA}-${kindB}`, remote, local }));
        expect(remote).toEqual({ ok: false, error: DISPATCH_DISABLED_ERROR });
        // The refusal comes from the app, so A's own session refuses it the same way.
        expect(local).toEqual({ ok: false, error: DISPATCH_DISABLED_ERROR });
        await settle();
        expect(incRuns.count).toBe(countBefore);

        // closeSession from B with peer control closes the app's session on A.
        expect(hostB.closeSession(remoteId)).toBe(true);
        await waitFor(() => (hostA.sessions().some((s) => s.sessionId === localId) ? undefined : true));
        await waitFor(() => (hostB.sessions().some((s) => s.sessionId === remoteId) ? undefined : true));
      } finally {
        await pair.close();
      }
    }, 30_000);

    it(`${kindA} host == peer ==> ${kindB} consumer, allowPeerControl and allowDispatch: dispatchSignal changes the model`, async () => {
      const pair = await openPair(kindA, kindB, "dsp", { allowPeerControl: true, allowDispatch: true });
      try {
        const { hostB, bridge, unit, remoteId } = pair;
        await waitFor(() => hostB.sessions().find((s) => s.sessionId === remoteId && s.capabilities?.includes("peer-control-v1") === true));
        const ids = await prepareData(pair);
        expect(bridge.collector.connected).toBe(true);
        const countBefore = incRuns.count;
        const remote = await outcomeOf(() => hostB.query("dispatchSignal", { modelId: ids.modelId, signal: "inc", args: [] }, remoteId));
        expect(remote.ok).toBe(true);
        expect((remote as { data: { ok: boolean; signal: string } }).data).toMatchObject({ ok: true, modelId: ids.modelId, signal: "inc" });
        await settle();
        expect(incRuns.count).toBe(countBefore + 1);
      } finally {
        await pair.close();
      }
    }, 30_000);

    it(`BUG-242: in-process control reaches the consumer (${kindA} host, ${kindB} consumer)`, async () => {
      const pair = await openPair(kindA, kindB, "inproc", { allowPeerControl: true, allowDispatch: false });
      const collector = createInspectionCollector();
      try {
        collector.connect();
        const id = pair.hostA.registerCollector(collector);
        const listed = () => pair.hostB.sessions().find((s) => s.label === "in-process")?.status?.recording;
        await waitFor(() => listed()?.state === "recording" ? true : undefined);
        await pair.hostA.query("control", { action: "pause", expectedRevision: collector.recording!.revision }, id);
        await waitFor(() => listed()?.state === "paused" ? true : undefined);
        expect(listed()?.revision).toBe(collector.recording!.revision);
      } finally {
        collector.disconnect();
        await pair.close();
      }
    }, 30_000);

    it(`BUG-242: external stop then Refresh unlocks control (${kindA} host, ${kindB} consumer)`, async () => {
      const pair = await openPair(kindA, kindB, "refresh", { allowPeerControl: true, allowDispatch: false });
      try {
        const { hostB, bridge, remoteId } = pair;
        await waitFor(() => hostB.sessions().find((s) => s.sessionId === remoteId && s.capabilities?.includes("peer-control-v1") === true));
        await hostB.query("control", controlParams(bridge, "start"), remoteId);
        bridge.collector.disconnect();
        const rows = await hostB.refresh(remoteId);
        const refreshed = rows.find((s) => s.sessionId === remoteId)!;
        expect(refreshed.status?.recording).toMatchObject({ state: "stopped", revision: bridge.collector.recording!.revision });
        const started = await hostB.queryResult("control", { action: "start", expectedRevision: refreshed.status!.recording!.revision }, remoteId);
        expect(started.session.status?.recording).toMatchObject({ state: "recording", revision: bridge.collector.recording!.revision });
        const ping = await hostB.queryResult("ping", {}, remoteId);
        expect(ping.session.status?.recording?.revision).toBe(bridge.collector.recording!.revision);
      } finally {
        await pair.close();
      }
    }, 30_000);

    it(`BUG-227: a control on either side updates the session status both sides list (${kindA} host, ${kindB} consumer)`, async () => {
      const pair = await openPair(kindA, kindB, "sync", { allowPeerControl: true, allowDispatch: false });
      try {
        const { hostA, hostB, bridge, localId, remoteId } = pair;
        const listedOnA = () => hostA.sessions().find((s) => s.sessionId === localId)?.status?.recording;
        const listedOnB = () => hostB.sessions().find((s) => s.sessionId === remoteId)?.status?.recording;
        /** The recording the consumer lists, once it is the one the app has. */
        const synced = (state: string) => waitFor(() => {
          const listed = listedOnB();
          return listed?.state === state && listed.revision === bridge.collector.recording?.revision ? listed : undefined;
        });
        await waitFor(() => hostB.sessions().find((s) => s.sessionId === remoteId && s.capabilities?.includes("peer-control-v1") === true));

        await hostB.query("control", { action: "start", expectedRevision: listedOnB()?.revision }, remoteId);
        const started = await synced("recording");
        expect(listedOnA()).toMatchObject({ state: "recording", revision: started.revision });

        // The listed revision is enough for the next control.
        await hostB.query("control", { action: "pause", expectedRevision: started.revision }, remoteId);
        const paused = await synced("paused");
        expect(listedOnA()).toMatchObject({ state: "paused", revision: paused.revision });

        await hostA.query("control", { action: "stop", expectedRevision: listedOnA()?.revision }, localId);
        const stopped = await synced("stopped");
        expect(listedOnA()).toMatchObject({ state: "stopped", revision: stopped.revision });
      } finally {
        await pair.close();
      }
    }, 30_000);
  }

  it("the two server kinds give the same read-only table for every A/B pairing", () => {
    expect([...readOnlyTables.keys()].sort()).toEqual(["mcp-mcp", "mcp-ui", "ui-mcp", "ui-ui"]);
    const reference = readOnlyTables.get("ui-ui");
    for (const [combo, table] of readOnlyTables) {
      expect({ combo, table }).toEqual({ combo, table: reference });
    }
  });
});
