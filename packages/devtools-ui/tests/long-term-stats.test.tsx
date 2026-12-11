// @vitest-environment jsdom
import { appendFile, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WebSocket as NodeWebSocket } from "ws";
import Behavon, { type Model, type Signal } from "behavon";
import {
  connectInspectionBridge,
  createInspectionCollector,
  recordExternalEvent,
  type DiagnosticsSummary,
  type InspectionBridgeSocket,
  type LongTermStatsReport,
} from "behavon/inspector";
import { DiagnosticsPanel } from "../src/client/components/DiagnosticsPanel.js";
import {
  createDevToolsUiServer,
  createLongTermStatsStore,
  sanitizeStatsStorageKey,
} from "../src/server/index.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface WorkPort {
  readonly step: Signal<readonly []>;
}
const workPort = Behavon.createPort<WorkPort>({ step: Behavon.SignalType() });

const CounterUnitModel: Model<undefined, number, WorkPort> = () => {
  const [count, setCount] = Behavon.useState(0);
  const step = Behavon.useCallback(() => setCount((v) => v + 1), [setCount]);
  Behavon.useSignal(workPort, "step", step);
  Behavon.useExport(workPort, "step");
  return count;
};

async function settle(): Promise<void> {
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
}

function minimalReport(runId: string, totalEventCount: number): LongTermStatsReport {
  return {
    runtimeId: "rt",
    status: { runId, totalEventCount, active: false },
    phases: [],
    models: [],
    signals: [],
    slots: [],
    effects: [],
    io: [],
    resourceTrend: [],
  } as unknown as LongTermStatsReport;
}

interface CheckpointRun {
  readonly runId: string;
  readonly report: LongTermStatsReport;
}

async function readCheckpointRuns(dir: string, key: string): Promise<readonly CheckpointRun[]> {
  const raw = await readFile(path.join(dir, `${key}.checkpoint.json`), "utf8");
  return (JSON.parse(raw) as { runs: readonly CheckpointRun[] }).runs;
}

async function checkpointRunIds(dir: string, key: string): Promise<string[]> {
  return (await readCheckpointRuns(dir, key)).map((run) => run.runId);
}

async function checkpointEventCounts(dir: string, key: string): Promise<number[]> {
  return (await readCheckpointRuns(dir, key)).map((run) => run.report.status.totalEventCount);
}

async function waitForCondition(predicate: () => boolean, timeoutMs = 6000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) {
      throw new Error("Timed out waiting for condition");
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

const emptySummary: DiagnosticsSummary = {
  generatedAt: 1000,
  windowed: true,
  truncated: false,
  droppedEventCount: 0,
  totalEvaluations: 0,
  totalWastedCommits: 0,
  totalRetries: 0,
  totalErrors: 0,
  totalSignalInvocations: 0,
  slowModels: [],
  wastedModels: [],
  errorModels: [],
  retryModels: [],
  duplicateConnections: [],
  topSignals: [],
};

let mountedRoot: ReturnType<typeof createRoot> | null = null;
let mountedContainer: HTMLDivElement | null = null;

afterEach(() => {
  if (mountedRoot !== null) {
    act(() => mountedRoot!.unmount());
    mountedRoot = null;
  }
  mountedContainer?.remove();
  mountedContainer = null;
});

describe("LongTermStatsStore & DevToolsUiServer persistence (FEAT-031)", () => {
  it("persists across runs, recovers from a truncated JSONL crash line, and resets cleanly", async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), "behavon-lt-ui-"));
    try {
      const store = createLongTermStatsStore({ statsDir: tmpDir, minPersistIntervalMs: 0 });
      const c1 = createInspectionCollector();
      c1.startLongTermStats();
      recordExternalEvent({
        source: "api",
        externalId: "r1",
        eventKind: "http",
        label: "GET /orders",
        status: "completed",
        durationMs: 12,
      });
      const r1 = c1.getLongTermStats();
      c1.disconnect();

      await store.recordLiveSnapshot("checkout-app", r1);
      await store.flushAll();

      // Simulate an abrupt process crash leaving a corrupted partial line in the JSONL journal
      await appendFile(path.join(tmpDir, "checkout-app.jsonl"), '{"kind":"run-snapshot","truncated":\n', "utf8");

      // Re-open store (simulating server restart) and merge a second run
      const storeAfterCrash = createLongTermStatsStore({ statsDir: tmpDir, minPersistIntervalMs: 0 });
      const c2 = createInspectionCollector();
      c2.startLongTermStats();
      recordExternalEvent({
        source: "api",
        externalId: "r2",
        eventKind: "http",
        label: "GET /orders",
        status: "completed",
        durationMs: 88,
      });
      const r2 = c2.getLongTermStats();
      c2.disconnect();

      const merged = await storeAfterCrash.recordLiveSnapshot("checkout-app", r2, { force: true });
      expect(merged.mergedRunCount).toBe(2);
      expect(merged.persisted?.archivedRunCount).toBe(1);
      expect(merged.persisted?.corruptLineCount).toBe(1);
      const orders = merged.io.find((i) => i.targetLabel === "[api] GET /orders")!;
      expect(orders.waitMs.count).toBe(2);
      expect(orders.waitMs.maxMs).toBe(88);

      await storeAfterCrash.resetStorageKey("checkout-app");
      expect(await storeAfterCrash.readMergedReport("checkout-app")).toBeUndefined();
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("merges persisted runs through DevToolsUiServer query and /api/long-term-stats", async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), "behavon-lt-srv-"));
    const server = createDevToolsUiServer({ port: 0, serveStatic: false, statsDir: tmpDir });
    const collector1 = createInspectionCollector();
    try {
      const { httpUrl } = await server.start();
      const s1 = server.registerCollectorSession(collector1, { label: "prod-like" });
      await server.query("control", { action: "startLongTermStats" }, s1.sessionId);

      const unit = Behavon.createModel(CounterUnitModel, undefined);
      await settle();
      unit.step();
      await settle();

      await server.query("control", { action: "stopLongTermStats" }, s1.sessionId);
      const firstQuery = await server.query("getLongTermStats", {}, s1.sessionId);
      const firstReport = firstQuery.data as LongTermStatsReport;
      expect(firstReport.models.some((m) => m.key === "CounterUnitModel")).toBe(true);
      unit.dispose();
      server.closeSession(s1.sessionId);
      collector1.disconnect();

      // Persisted endpoint still serves the archived report when no live session is active
      const apiRes = await fetch(`${httpUrl}/api/long-term-stats?label=prod-like`, {
        headers: { Authorization: `Bearer ${server.token}` },
      });
      expect(apiRes.status).toBe(200);
      const apiBody = (await apiRes.json()) as { ok: true; result: { report: LongTermStatsReport | null } };
      expect(apiBody.result.report?.models.some((m) => m.key === "CounterUnitModel")).toBe(true);
    } finally {
      collector1.disconnect();
      await server.stop();
      await rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("BUG-135: labels that differ only in case keep every run, also on a case-insensitive disk", async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), "behavon-lt-case-"));
    try {
      const store = createLongTermStatsStore({ statsDir: tmpDir });
      await store.recordLiveSnapshot("App", minimalReport("case-r1", 3), { force: true });
      await store.recordLiveSnapshot("app", minimalReport("case-r2", 4), { force: true });
      await store.recordLiveSnapshot("App", minimalReport("case-r3", 5), { force: true });
      await store.flushAll();

      const runIds = new Set([
        ...(await checkpointRunIds(tmpDir, "App")),
        ...(await checkpointRunIds(tmpDir, "app")),
      ]);
      expect([...runIds].sort()).toEqual(["case-r1", "case-r2", "case-r3"]);
      expect((await readdir(tmpDir)).filter((name) => name.endsWith(".tmp"))).toEqual([]);
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("BUG-123: keeps both runs when two first forced snapshots for one key overlap", async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), "behavon-lt-race2-"));
    try {
      const store = createLongTermStatsStore({ statsDir: tmpDir });
      await Promise.all([
        store.recordLiveSnapshot("app", minimalReport("race2-r1", 3), { force: true }),
        store.recordLiveSnapshot("app", minimalReport("race2-r2", 4), { force: true }),
      ]);
      await store.flushAll();

      expect((await checkpointRunIds(tmpDir, "app")).sort()).toEqual(["race2-r1", "race2-r2"]);
      expect(await readFile(path.join(tmpDir, "app.jsonl"), "utf8")).toBe("");
      expect((await readdir(tmpDir)).filter((name) => name.endsWith(".tmp"))).toEqual([]);
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("BUG-123: keeps all runs for five overlapping first snapshots", async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), "behavon-lt-race5-"));
    try {
      const store = createLongTermStatsStore({ statsDir: tmpDir });
      const runIds = [1, 2, 3, 4, 5].map((i) => `race5-r${i}`);
      await Promise.all(
        runIds.map((runId, i) => store.recordLiveSnapshot("app", minimalReport(runId, i + 1), { force: true })),
      );
      await store.flushAll();

      expect((await checkpointRunIds(tmpDir, "app")).sort()).toEqual(runIds);
      expect((await readdir(tmpDir)).filter((name) => name.endsWith(".tmp"))).toEqual([]);
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("BUG-123: overlapping first non-forced snapshots share one in-memory state", async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), "behavon-lt-shared-"));
    try {
      const store = createLongTermStatsStore({ statsDir: tmpDir, minPersistIntervalMs: 0 });
      await Promise.all(
        [1, 2, 3, 4, 5].map((i) => store.recordLiveSnapshot("app", minimalReport(`shared-r${i}`, i))),
      );

      const merged = await store.readMergedReport("app");
      expect(merged?.persisted?.archivedRunCount).toBe(5);
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("BUG-123: a read overlapping the first record does not hide that run from later compaction", async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), "behavon-lt-read-"));
    try {
      const store = createLongTermStatsStore({ statsDir: tmpDir });
      await Promise.all([
        store.recordLiveSnapshot("app", minimalReport("read-r1", 3), { force: true }),
        store.readMergedReport("app"),
      ]);
      await store.recordLiveSnapshot("app", minimalReport("read-r2", 4), { force: true });

      expect((await checkpointRunIds(tmpDir, "app")).sort()).toEqual(["read-r1", "read-r2"]);
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("BUG-123: sanitized-equal labels overlap safely", async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), "behavon-lt-label-"));
    try {
      const store = createLongTermStatsStore({ statsDir: tmpDir });
      await Promise.all([
        // Surrounding spaces are not part of a label, so these two share the key `a_b`.
        store.recordLiveSnapshot(" a_b ", minimalReport("label-r1", 3), { force: true }),
        store.recordLiveSnapshot("a_b", minimalReport("label-r2", 4), { force: true }),
      ]);
      await store.flushAll();

      expect((await checkpointRunIds(tmpDir, "a_b")).sort()).toEqual(["label-r1", "label-r2"]);
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("BUG-134: labels whose characters are replaced keep separate files, and resetting one leaves the other", async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), "behavon-lt-nonascii-"));
    try {
      const store = createLongTermStatsStore({ statsDir: tmpDir });
      await store.recordLiveSnapshot("주문 서비스", minimalReport("order-r1", 3), { force: true });
      await store.recordLiveSnapshot("결제 서비스", minimalReport("pay-r1", 4), { force: true });
      await store.recordLiveSnapshot("a b", minimalReport("space-r1", 5), { force: true });
      await store.recordLiveSnapshot("a_b", minimalReport("under-r1", 6), { force: true });
      await store.recordLiveSnapshot(undefined, minimalReport("none-r1", 7), { force: true });
      await store.flushAll();

      const orderKey = sanitizeStatsStorageKey("주문 서비스");
      const payKey = sanitizeStatsStorageKey("결제 서비스");
      expect(orderKey).not.toBe(payKey);
      expect(await checkpointRunIds(tmpDir, orderKey)).toEqual(["order-r1"]);
      expect(await checkpointRunIds(tmpDir, payKey)).toEqual(["pay-r1"]);
      expect(await checkpointRunIds(tmpDir, sanitizeStatsStorageKey("a b"))).toEqual(["space-r1"]);
      expect(await checkpointRunIds(tmpDir, "a_b")).toEqual(["under-r1"]);
      expect(await checkpointRunIds(tmpDir, "default")).toEqual(["none-r1"]);
      expect((await store.readMergedReport("주문 서비스"))?.persisted?.archivedRunCount).toBe(1);

      await store.resetStorageKey("결제 서비스");
      await store.flushAll();
      expect(await store.readMergedReport("결제 서비스")).toBeUndefined();
      expect((await store.readMergedReport("주문 서비스"))?.status.runId).toBe("order-r1");
      expect((await store.readMergedReport(undefined))?.status.runId).toBe("none-r1");
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("BUG-134: an unchanged ASCII label is its own key, any other label gets a digest, and the MCP copy agrees", async () => {
    const mcp = await import("../../devtools-mcp/src/stats-reader.js");
    const long = "x".repeat(80);
    const labels = [
      undefined, "", "   ", "default", "my-app", "App_1.2", " my-app ", "주문 서비스", "결제 서비스", "管理画面",
      "app-주문", "app-결제", "app", "a b", "a_b", "a/b", "---", "-app-", ".hidden", long, `${long}y`, "x".repeat(64),
    ];
    for (const label of labels) {
      expect(mcp.sanitizeStatsStorageKey(label)).toBe(sanitizeStatsStorageKey(label));
    }
    // Keys of file-name characters only, at most 64 long.
    for (const label of labels) expect(sanitizeStatsStorageKey(label)).toMatch(/^[a-zA-Z0-9._-]{1,64}$/);
    // Unchanged ASCII labels keep the file names they had.
    for (const label of ["default", "my-app", "App_1.2", "app", "a_b", "x".repeat(64)]) {
      expect(sanitizeStatsStorageKey(label)).toBe(label);
    }
    expect(sanitizeStatsStorageKey(undefined)).toBe("default");
    expect(sanitizeStatsStorageKey("   ")).toBe("default");
    expect(sanitizeStatsStorageKey(" my-app ")).toBe("my-app");
    expect(sanitizeStatsStorageKey("app-주문")).toMatch(/^app-[0-9a-f]{12}$/);
    expect(sanitizeStatsStorageKey("주문 서비스")).toMatch(/^label-[0-9a-f]{12}$/);
    expect(sanitizeStatsStorageKey("a b")).toMatch(/^a_b-[0-9a-f]{12}$/);
    // Labels that differ give different keys.
    const distinct = ["default", "my-app", "주문 서비스", "결제 서비스", "管理画面", "app-주문", "app-결제", "app", "a b", "a_b", "a/b", "---", "-app-", ".hidden", long, `${long}y`];
    expect(new Set(distinct.map((label) => sanitizeStatsStorageKey(label))).size).toBe(distinct.length);
  });

  it("BUG-124: flushAll waits for a forced snapshot started without await (cached key)", async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), "behavon-lt-flush-"));
    try {
      const store = createLongTermStatsStore({ statsDir: tmpDir });
      await store.recordLiveSnapshot("app", minimalReport("flush-r1", 1));
      void store.recordLiveSnapshot("app", minimalReport("flush-r1", 4), { force: true });
      await store.flushAll();

      expect(await checkpointEventCounts(tmpDir, "app")).toEqual([4]);
      expect(await readFile(path.join(tmpDir, "app.jsonl"), "utf8")).toBe("");
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("BUG-124: flushAll waits for a forced snapshot on an uncached key", async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), "behavon-lt-flush-new-"));
    try {
      const store = createLongTermStatsStore({ statsDir: tmpDir });
      void store.recordLiveSnapshot("app", minimalReport("flush-new-r1", 2), { force: true });
      await store.flushAll();

      expect(await checkpointRunIds(tmpDir, "app")).toEqual(["flush-new-r1"]);
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("BUG-124: flushAll waits for a reset started without await", async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), "behavon-lt-flush-reset-"));
    try {
      const store = createLongTermStatsStore({ statsDir: tmpDir });
      await store.recordLiveSnapshot("app", minimalReport("flush-reset-r1", 2), { force: true });
      expect((await readdir(tmpDir)).sort()).toEqual(["app.checkpoint.json", "app.jsonl"]);

      void store.resetStorageKey("app");
      await store.flushAll();

      expect(await readdir(tmpDir)).toEqual([]);
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("BUG-124: server.stop() persists the last throttled report of a live session", async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), "behavon-lt-stop-"));
    const server = createDevToolsUiServer({ port: 0, serveStatic: false, statsDir: tmpDir });
    let stopped = false;
    let bridge: ReturnType<typeof connectInspectionBridge> | undefined;
    try {
      const started = await server.start();
      bridge = connectInspectionBridge({
        uiHostUrl: started.bridgeUrls[0]!,
        mcpHostUrl: undefined,
        sessionLabel: "stop-app",
        collectorOptions: { autoConnect: true },
        createSocket: (url) => new NodeWebSocket(url) as unknown as InspectionBridgeSocket,
      });
      const findLive = () =>
        server
          .listSessions()
          .sessions.find((s) => s.kind === "live" && s.label === "stop-app" && s.connected === true);
      await waitForCondition(() => findLive() !== undefined);
      const sessionId = findLive()!.sessionId;

      await server.query("control", { action: "startLongTermStats" }, sessionId);
      const record = (id: string): void => {
        recordExternalEvent({
          source: "api",
          externalId: id,
          eventKind: "http",
          label: "GET /stop",
          status: "completed",
          durationMs: 5,
        });
      };
      record("stop-a");
      const first = (await server.query("getLongTermStats", {}, sessionId)).data as LongTermStatsReport;
      record("stop-b");
      record("stop-c");
      // Inside the persist interval: this report reaches the disk only through the forced snapshot on stop.
      const second = (await server.query("getLongTermStats", {}, sessionId)).data as LongTermStatsReport;
      expect(second.status.totalEventCount).toBeGreaterThan(first.status.totalEventCount);

      await server.stop();
      stopped = true;

      expect(await checkpointEventCounts(tmpDir, "stop-app")).toEqual([second.status.totalEventCount]);
    } finally {
      bridge?.close();
      if (!stopped) await server.stop();
      await rm(tmpDir, { recursive: true, force: true });
    }
  });

  it.each([false, true])(
    "BUG-219: server.stop() persists the last throttled report of an in-process session (closeSession first: %s)",
    async (closeFirst) => {
      const tmpDir = await mkdtemp(path.join(os.tmpdir(), "behavon-lt-stop-inproc-"));
      const server = createDevToolsUiServer({ port: 0, serveStatic: false, statsDir: tmpDir });
      const collector = createInspectionCollector();
      try {
        collector.startLongTermStats();
        const { sessionId } = server.registerCollectorSession(collector, { label: "stop-inproc" });
        const record = (id: string): void => {
          recordExternalEvent({
            source: "api",
            externalId: id,
            eventKind: "http",
            label: "GET /stop",
            status: "completed",
            durationMs: 5,
          });
        };
        record("inproc-a");
        await server.query("getLongTermStats", {}, sessionId);
        record("inproc-b");
        // Inside the persist interval: this report reaches the disk only through a forced snapshot.
        const second = (await server.query("getLongTermStats", {}, sessionId)).data as LongTermStatsReport;
        expect(second.status.totalEventCount).toBe(2);

        if (closeFirst) server.closeSession(sessionId);
        await server.stop();

        const reopened = createDevToolsUiServer({ port: 0, serveStatic: false, statsDir: tmpDir });
        const persisted = await reopened.readPersistedLongTermStats("stop-inproc");
        expect(persisted?.status.totalEventCount).toBe(2);
      } finally {
        collector.disconnect();
        await server.stop();
        await rm(tmpDir, { recursive: true, force: true });
      }
    },
  );

  it("BUG-219: server.stop() writes nothing for an offline session", async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), "behavon-lt-stop-offline-"));
    const server = createDevToolsUiServer({ port: 0, serveStatic: false, statsDir: tmpDir });
    const collector = createInspectionCollector();
    try {
      collector.startLongTermStats();
      recordExternalEvent({
        source: "api",
        externalId: "offline-a",
        eventKind: "http",
        label: "GET /stop",
        status: "completed",
        durationMs: 5,
      });
      const { sessionId } = server.loadOfflineSession(collector.exportSession(), "stop-offline");
      const report = (await server.query("getLongTermStats", {}, sessionId)).data as LongTermStatsReport;
      expect(report.status.totalEventCount).toBe(1);
      await server.stop();
      expect(await readdir(tmpDir)).toEqual([]);
    } finally {
      collector.disconnect();
      await server.stop();
      await rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("BUG-219: server.stop() does not reject when an in-process report cannot be written", async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), "behavon-lt-stop-fail-"));
    const statsDir = path.join(tmpDir, "stats");
    const server = createDevToolsUiServer({ port: 0, serveStatic: false, statsDir });
    const collector = createInspectionCollector();
    try {
      collector.startLongTermStats();
      const { sessionId } = server.registerCollectorSession(collector, { label: "stop-fail" });
      await server.query("getLongTermStats", {}, sessionId);
      await rm(statsDir, { recursive: true, force: true });
      await writeFile(statsDir, "x", "utf8");
      await expect(server.stop()).resolves.toBeUndefined();
    } finally {
      collector.disconnect();
      await server.stop();
      await rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("BUG-124: flushAll does not reject when the stats directory cannot be written", async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), "behavon-lt-flush-fail-"));
    try {
      const blocked = path.join(tmpDir, "not-a-directory");
      await writeFile(blocked, "x", "utf8");
      const store = createLongTermStatsStore({ statsDir: blocked });
      void store.recordLiveSnapshot("app", minimalReport("flush-fail-r1", 2), { force: true });
      await expect(store.flushAll()).resolves.toBeUndefined();
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  });
});

describe("DiagnosticsPanel Long-Term Analysis UI (FEAT-031)", () => {
  it("renders p50/p90/mean/stdDev/max, overhead & persisted badges, leak trends, controls, and spike trace jump", () => {
    const collector = createInspectionCollector();
    collector.startLongTermStats({ lightweightCapture: true });
    const unit = Behavon.createModel(CounterUnitModel, undefined);
    const leaked = Behavon.createModel(CounterUnitModel, undefined);
    recordExternalEvent({
      source: "storage",
      externalId: "io-1",
      eventKind: "read",
      label: "read snapshot",
      status: "completed",
      durationMs: 35.5,
    });
    const baseReport = collector.getLongTermStats();
    const report: LongTermStatsReport = {
      ...baseReport,
      persisted: {
        storageKey: "demo-app",
        filePath: "/tmp/demo-app.checkpoint.json",
        archivedRunCount: 3,
        corruptLineCount: 0,
      },
      resourceTrendSummary: {
        sampleCount: 2,
        firstWallTimeMs: 1000,
        lastWallTimeMs: 5000,
        baseline: {
          wallTimeMs: 1000,
          liveModels: 1,
          activeConnections: 0,
          snapshotSubscribers: 0,
          pendingFutures: 0,
          openResources: 0,
          openTransactions: 0,
        },
        current: {
          wallTimeMs: 5000,
          liveModels: 3,
          activeConnections: 0,
          snapshotSubscribers: 0,
          pendingFutures: 0,
          openResources: 0,
          openTransactions: 0,
        },
        peak: {
          wallTimeMs: 5000,
          liveModels: 3,
          activeConnections: 0,
          snapshotSubscribers: 0,
          pendingFutures: 0,
          openResources: 0,
          openTransactions: 0,
        },
        netDelta: {
          liveModels: 2,
          activeConnections: 0,
          snapshotSubscribers: 0,
          pendingFutures: 0,
          openResources: 0,
          openTransactions: 0,
        },
      },
    };

    const onControl = vi.fn();
    const onTrace = vi.fn();
    const onSelectModel = vi.fn();

    try {
      const container = document.createElement("div");
      document.body.appendChild(container);
      mountedContainer = container;
      mountedRoot = createRoot(container);
      act(() => {
        mountedRoot!.render(
          <DiagnosticsPanel
            summary={emptySummary}
            onSelectModel={onSelectModel}
            onTraceOperation={onTrace}
            longTermStats={report}
            onControlLongTermStats={onControl}
          />,
        );
      });

      const section = container.querySelector('[data-testid="diagnostics-long-term"]')!;
      expect(section).not.toBeNull();
      expect(container.querySelector('[data-testid="long-term-status-badge"]')?.textContent).toBe("recording");
      expect(container.querySelector('[data-testid="long-term-overhead-badge"]')?.textContent).toContain(
        "lightweight timing-only",
      );
      expect(container.querySelector('[data-testid="long-term-persisted-badge"]')?.textContent).toContain(
        "demo-app · 3 archived",
      );
      expect(container.querySelector('[data-testid="long-term-io"]')?.textContent).toContain("p90");
      expect(container.querySelector('[data-testid="long-term-io"]')?.textContent).toContain("σ");
      expect(container.querySelector('[data-testid="long-term-io"]')?.textContent).toContain("p50");
      expect(container.querySelector('[data-testid="long-term-io"]')?.textContent).toContain("mean");
      expect(container.querySelector('[data-testid="long-term-leak-trend"]')?.textContent).toContain("Δ +2");

      const stopBtn = container.querySelector<HTMLButtonElement>('[data-testid="long-term-stop-btn"]')!;
      act(() => stopBtn.click());
      expect(onControl).toHaveBeenCalledWith("stopLongTermStats");

      const resetBtn = container.querySelector<HTMLButtonElement>('[data-testid="long-term-reset-btn"]')!;
      act(() => resetBtn.click());
      expect(onControl).toHaveBeenCalledWith("resetLongTermStats");

      const ioSpikeBtn = container.querySelector<HTMLButtonElement>('[data-testid="long-term-io"] .trace-btn')!;
      act(() => ioSpikeBtn.click());
      expect(onTrace).toHaveBeenCalledTimes(1);
    } finally {
      leaked.dispose();
      unit.dispose();
      collector.disconnect();
    }
  });

  it("BUG-160: the disabled lightweight checkbox follows status.lightweightCapture while recording", () => {
    const collector = createInspectionCollector();
    try {
      collector.startLongTermStats({ lightweightCapture: false });
      const report = collector.getLongTermStats();
      expect(report.status.active).toBe(true);
      expect(report.status.lightweightCapture).toBe(false);
      const onControl = vi.fn();
      const container = document.createElement("div");
      document.body.appendChild(container);
      mountedContainer = container;
      mountedRoot = createRoot(container);
      const renderWith = (stats: LongTermStatsReport | undefined): void => {
        act(() => {
          mountedRoot!.render(
            <DiagnosticsPanel
              summary={emptySummary}
              onSelectModel={vi.fn()}
              onTraceOperation={vi.fn()}
              longTermStats={stats}
              onControlLongTermStats={onControl}
            />,
          );
        });
      };
      renderWith(undefined);
      renderWith(report);
      const toggle = container.querySelector<HTMLInputElement>('[data-testid="long-term-lightweight-toggle"]')!;
      expect(toggle.disabled).toBe(true);
      expect(toggle.checked).toBe(false);

      collector.stopLongTermStats();
      renderWith(collector.getLongTermStats());
      const stoppedToggle = container.querySelector<HTMLInputElement>('[data-testid="long-term-lightweight-toggle"]')!;
      expect(stoppedToggle.disabled).toBe(false);
      act(() => stoppedToggle.click());
      const startBtn = container.querySelector<HTMLButtonElement>('[data-testid="long-term-start-btn"]')!;
      act(() => startBtn.click());
      expect(onControl.mock.calls.at(-1)?.[0]).toBe("startLongTermStats");
      expect(onControl.mock.calls.at(-1)?.[1]).toEqual({ lightweightCapture: stoppedToggle.checked });
    } finally {
      collector.disconnect();
    }
  });

  it("BUG-109: preserves full untruncated long-term stats on disk when queried with limit=1 and respects limit on single-run reports", async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), "behavon-lt-limit-"));
    const server = createDevToolsUiServer({ port: 0, serveStatic: false, statsDir: tmpDir });
    const collector = createInspectionCollector();
    try {
      await server.start();
      const s = server.registerCollectorSession(collector, { label: "limit-app" });
      await server.query("control", { action: "startLongTermStats" }, s.sessionId);

      for (const id of ["a", "b", "c"]) {
        recordExternalEvent({
          source: "api",
          externalId: id,
          eventKind: "http",
          label: `GET /${id}`,
          status: "completed",
          durationMs: 10,
        });
      }

      // First query asks for limit: 1 -> single-run response MUST be truncated to 1 entry,
      // while disk persistence MUST keep all 3 IO series untruncated!
      const limitedRes = await server.query("getLongTermStats", { limit: 1 }, s.sessionId);
      const limitedReport = limitedRes.data as LongTermStatsReport;
      expect(limitedReport.io).toHaveLength(1);

      await server.query("control", { action: "stopLongTermStats" }, s.sessionId);
      const fullPersisted = await server.readPersistedLongTermStats("limit-app");
      expect(fullPersisted?.io).toHaveLength(3);

      const persistedLimited1 = await (
        await import("../../devtools-mcp/src/stats-reader.js")
      ).readPersistedLongTermStatsReadOnly({
        label: "limit-app",
        statsDir: tmpDir,
        queryOptions: { limit: 2 },
      });
      expect(persistedLimited1?.io).toHaveLength(2);
    } finally {
      collector.disconnect();
      await server.stop();
      await rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("BUG-136: a session with 60 series is persisted whole, for a live query and for stop alike", async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), "behavon-lt-full-"));
    const server = createDevToolsUiServer({ port: 0, serveStatic: false, statsDir: tmpDir });
    const collector = createInspectionCollector();
    const mcp = await import("../../devtools-mcp/src/stats-reader.js");
    try {
      await server.start();
      const s = server.registerCollectorSession(collector, { label: "full-app" });
      await server.query("control", { action: "startLongTermStats" }, s.sessionId);
      for (let i = 0; i < 60; i += 1) {
        recordExternalEvent({
          source: "api",
          externalId: `e${i}`,
          eventKind: "http",
          label: `GET /${i}`,
          status: "completed",
          durationMs: 10,
        });
      }

      // The answer follows the caller's limit, and its default of 50.
      const defaultRes = (await server.query("getLongTermStats", {}, s.sessionId)).data as LongTermStatsReport;
      expect(defaultRes.io).toHaveLength(50);
      // What that query wrote to the journal is the whole report, not the 50 it answered with.
      const journal = (await readFile(path.join(tmpDir, "full-app.jsonl"), "utf8")).trim().split("\n");
      expect((JSON.parse(journal.at(-1)!) as { report: LongTermStatsReport }).report.io).toHaveLength(60);
      const fullRes = (await server.query("getLongTermStats", { limit: 513 }, s.sessionId)).data as LongTermStatsReport;
      expect(fullRes.io).toHaveLength(60);

      await server.query("control", { action: "stopLongTermStats" }, s.sessionId);
      const runs = await readCheckpointRuns(tmpDir, "full-app");
      expect(runs).toHaveLength(1);
      expect(runs[0]!.report.io).toHaveLength(60);

      const read = async (limit?: number): Promise<number | undefined> =>
        (
          await mcp.readPersistedLongTermStatsReadOnly({
            label: "full-app",
            statsDir: tmpDir,
            ...(limit !== undefined ? { queryOptions: { limit } } : {}),
          })
        )?.io.length;
      expect(await read()).toBe(50);
      expect(await read(513)).toBe(60);
    } finally {
      collector.disconnect();
      await server.stop();
      await rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("BUG-136: a live bridge session with 60 series is persisted whole by a query and by stopLongTermStats", async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), "behavon-lt-live-full-"));
    const server = createDevToolsUiServer({ port: 0, serveStatic: false, statsDir: tmpDir });
    let bridge: ReturnType<typeof connectInspectionBridge> | undefined;
    try {
      const started = await server.start();
      bridge = connectInspectionBridge({
        uiHostUrl: started.bridgeUrls[0]!,
        mcpHostUrl: undefined,
        sessionLabel: "live-full-app",
        collectorOptions: { autoConnect: true },
        createSocket: (url) => new NodeWebSocket(url) as unknown as InspectionBridgeSocket,
      });
      const findLive = () =>
        server
          .listSessions()
          .sessions.find((s) => s.kind === "live" && s.label === "live-full-app" && s.connected === true);
      await waitForCondition(() => findLive() !== undefined);
      const sessionId = findLive()!.sessionId;
      await server.query("control", { action: "startLongTermStats" }, sessionId);
      for (let i = 0; i < 60; i += 1) {
        recordExternalEvent({
          source: "api",
          externalId: `live${i}`,
          eventKind: "http",
          label: `GET /live/${i}`,
          status: "completed",
          durationMs: 10,
        });
      }

      const answered = (await server.query("getLongTermStats", { limit: 1 }, sessionId)).data as LongTermStatsReport;
      expect(answered.io).toHaveLength(1);
      const journal = (await readFile(path.join(tmpDir, "live-full-app.jsonl"), "utf8")).trim().split("\n");
      expect((JSON.parse(journal.at(-1)!) as { report: LongTermStatsReport }).report.io).toHaveLength(60);

      recordExternalEvent({ source: "api", externalId: "live60", eventKind: "http", label: "GET /live/60", status: "completed", durationMs: 10 });
      await server.query("control", { action: "stopLongTermStats" }, sessionId);
      const runs = await readCheckpointRuns(tmpDir, "live-full-app");
      expect(runs.at(-1)!.report.io).toHaveLength(61);
    } finally {
      bridge?.close();
      await server.stop();
      await rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("BUG-136: merging two persisted runs under a small limit still adds a series that is outside the limit in one of them", async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), "behavon-lt-merge-"));
    const mcp = await import("../../devtools-mcp/src/stats-reader.js");
    try {
      const withIo = (runId: string, waits: Readonly<Record<string, number>>): LongTermStatsReport => {
        const collector = createInspectionCollector();
        try {
          collector.startLongTermStats();
          for (const [label, durationMs] of Object.entries(waits)) {
            recordExternalEvent({ source: "api", externalId: `${runId}-${label}`, eventKind: "http", label, status: "completed", durationMs });
          }
          const report = collector.getLongTermStats();
          return { ...report, status: { ...report.status, runId, active: false } };
        } finally {
          collector.disconnect();
        }
      };
      // "x" falls outside a limit of 1 after the first two runs and is first once the third is added.
      const store = createLongTermStatsStore({ statsDir: tmpDir });
      await store.recordLiveSnapshot("merge-app", withIo("r1", { a: 100, x: 10 }), { force: true });
      await store.recordLiveSnapshot("merge-app", withIo("r2", { a: 100, x: 10 }), { force: true });
      await store.recordLiveSnapshot("merge-app", withIo("r3", { x: 500 }), { force: true });
      await store.flushAll();

      const fromStore = await store.readMergedReport("merge-app", undefined, { limit: 1 });
      expect(fromStore?.io).toHaveLength(1);
      expect(fromStore?.io[0]?.waitMs.totalMs).toBe(520);
      const fromMcp = await mcp.readPersistedLongTermStatsReadOnly({ label: "merge-app", statsDir: tmpDir, queryOptions: { limit: 1 } });
      expect(fromMcp?.io).toHaveLength(1);
      expect(fromMcp?.io[0]?.waitMs.totalMs).toBe(520);
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  });
});
