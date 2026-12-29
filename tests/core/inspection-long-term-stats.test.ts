import { describe, expect, it } from "vitest";
import Behavon, { type Model, type ModelInstance, type Signal } from "behavon";
import {
  createInspectionCollector,
  createOfflineInspectionCollector,
  executeInspectionQuery,
  inspectionQueryCapabilities,
  longTermHistogramBoundsMs,
  mergeLongTermStatsReports,
  recordExternalEvent,
  runtimeInspector,
  type LongTermStatsReport,
  type ResourceTransitionEvent,
  type FutureTransitionEvent,
} from "behavon/inspector";
import { inspectModelInstanceForTests } from "../../src/internal/model-inspection";
import { createLongTermStatsTracker } from "../../src/internal/inspection-long-term-stats";

interface ChildPort {
  readonly work: Signal<readonly [payload: { readonly big: string }]>;
}
const childPort = Behavon.createPort<ChildPort>({ work: Behavon.SignalType() });

const ChildWorkerModel: Model<number, number, ChildPort> = (base) => {
  const [n, setN] = Behavon.useState(0);
  const work = Behavon.useCallback((_payload: { readonly big: string }) => {
    setN((prev) => prev + 1);
  }, [setN]);
  Behavon.useSignal(childPort, "work", work);
  Behavon.useExport(childPort, "work");
  Behavon.useEffect(() => undefined, [n]);
  return base + n;
};

interface ParentPort {
  readonly runChild: Signal<readonly [text: string]>;
}
const parentPort = Behavon.createPort<ParentPort>({ runChild: Behavon.SignalType() });

const ParentAppModel: Model<ModelInstance<number, number, ChildPort>, number, ParentPort> = (childInstance) => {
  const [childOut] = Behavon.useModel(childInstance);
  const child = Behavon.usePort(childInstance);
  const runChild = Behavon.useCallback((text: string) => {
    child.work({ big: text });
  }, [child]);
  Behavon.useSignal(parentPort, "runChild", runChild);
  Behavon.useExport(parentPort, "runChild");
  return childOut;
};

interface AsyncPort {
  readonly trigger: Signal<readonly [id: number]>;
}
const asyncPort = Behavon.createPort<AsyncPort>({ trigger: Behavon.SignalType() });

let pendingResolvers = new Map<number, (val: string) => void>();

const AsyncIoModel: Model<undefined, string, AsyncPort> = () => {
  const future = Behavon.useFuture(
    (id: number) =>
      new Promise<string>((resolve) => {
        pendingResolvers.set(id, resolve);
      }),
    { concurrency: "latest" },
  );
  const trigger = Behavon.useCallback((id: number) => {
    void future.start(id);
  }, [future]);
  Behavon.useSignal(asyncPort, "trigger", trigger);
  Behavon.useExport(asyncPort, "trigger");
  const snap = future.snapshot();
  return snap.status === "fulfilled" ? snap.value : snap.status;
};

async function settle(): Promise<void> {
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
}

describe("Inspector long-term streaming statistics (FEAT-031)", () => {
  it.each([true, false])("BUG-240: resource progress preserves open lifetime until terminal close (excluded=%s)", (excluded) => {
    const tracker = createLongTermStatsTracker({ runtimeId: "resource-lifetime", getModels: () => [], getRelations: () => [], getFullCaptureActive: () => false });
    tracker.start();
    const event: ResourceTransitionEvent = {
      type: "resource-transition", sequence: 1, timestamp: 1, runtimeId: "resource-lifetime",
      operationId: 1, causes: [], modelId: 1, hookIndex: 0, transition: "opened", phase: "open",
    };
    tracker.recordEvent(event);
    const before = tracker.buildReport().io;
    const record = (next: ResourceTransitionEvent) => excluded ? tracker.recordExcluded("paused", next) : tracker.recordEvent(next);
    for (const transition of ["action-invoked", "close-requested", "closing"] as const) {
      record({ ...event, transition });
      tracker.sampleTrendNow();
      expect(tracker.buildReport().resourceTrend.at(-1)?.openResources).toBe(1);
    }
    record({ ...event, transition: "close-failed", phase: "closed" });
    tracker.sampleTrendNow();
    expect(tracker.buildReport().resourceTrend.at(-1)?.openResources).toBe(0);
    if (excluded) expect(tracker.buildReport().io).toEqual(before);
  });

  it("BUG-240: excluded late rejection cannot settle the newer Future run", () => {
    const tracker = createLongTermStatsTracker({ runtimeId: "future-lifetime", getModels: () => [], getRelations: () => [], getFullCaptureActive: () => false });
    tracker.start();
    const event: FutureTransitionEvent = {
      type: "future-transition", sequence: 1, timestamp: 1, runtimeId: "future-lifetime",
      operationId: 1, causes: [], modelId: 1, hookIndex: 0, runKey: 1, concurrency: "latest", input: undefined, transition: "started",
    };
    tracker.recordEvent(event);
    const before = tracker.buildReport().io;
    tracker.recordExcluded("filtered", { ...event, transition: "cancelled" });
    tracker.recordExcluded("filtered", { ...event, transition: "started", runKey: 2 });
    tracker.recordExcluded("filtered", { ...event, transition: "late-rejection" });
    tracker.sampleTrendNow();
    expect(tracker.buildReport().resourceTrend.at(-1)?.pendingFutures).toBe(1);
    tracker.recordExcluded("filtered", { ...event, transition: "fulfilled", runKey: 2 });
    tracker.sampleTrendNow();
    expect(tracker.buildReport().resourceTrend.at(-1)?.pendingFutures).toBe(0);
    expect(tracker.buildReport().io).toEqual(before);
  });

  it.each([
    { commit: true, excluded: false }, { commit: false, excluded: false },
    { commit: true, excluded: true }, { commit: false, excluded: true },
  ])("BUG-240: joined transactions do not outlive their root ($commit, excluded=$excluded)", ({ commit, excluded }) => {
    const collector = createInspectionCollector();
    const ids = Behavon.createId({ a: Behavon.StateType<number>(), b: Behavon.StateType<number>() });
    const port = Behavon.createPort<{ go: Signal<readonly []> }>({ go: Behavon.SignalType() });
    const counts: number[] = [];
    const Model: Model<undefined, number, { go: Signal<readonly []> }> = () => {
      const [a] = Behavon.useLabelState(ids.a, 0);
      const [b] = Behavon.useLabelState(ids.b, 0);
      const go = Behavon.useCallback(() => {
        const independent = Behavon.createId();
        Behavon.transaction.start(independent, [ids.b]);
        for (let i = 0; i < 2; i++) {
          const root = Behavon.createId();
          Behavon.transaction.start(root, [ids.a]);
          Behavon.transaction.run(root, () => {
            const joined = Behavon.createId();
            Behavon.transaction.start(joined, [ids.a]);
            Behavon.transaction.commit(joined);
          });
          if (excluded) collector.pause();
          if (commit) Behavon.transaction.commit(root);
          else Behavon.transaction.rollback(root);
          collector.resume();
          counts.push(collector.getLongTermStats().resourceTrend.at(-1)!.openTransactions);
        }
        if (excluded) collector.pause();
        Behavon.transaction.rollback(independent);
        collector.resume();
        counts.push(collector.getLongTermStats().resourceTrend.at(-1)!.openTransactions);
      }, []);
      Behavon.useSignal(port, "go", go);
      Behavon.useExport(port, "go");
      return a + b;
    };
    const model = Behavon.createModel(Model, undefined);
    try {
      collector.startLongTermStats();
      model.go();
      expect(counts).toEqual([1, 1, 0]);
      if (excluded) expect(collector.getLongTermStats().phases.find((phase) => phase.phase === "transaction-lock")?.durationMs.count).toBe(0);
    } finally {
      model.dispose();
      collector.disconnect();
    }
  });

  it.each(["paused", "filtered"] as const)("BUG-240: %s disposal closes only its owner's resources and futures without execution samples", async (mode) => {
    let exclude = false;
    const collector = createInspectionCollector({ filter: () => !exclude });
    const resource = Behavon.createResource({ open: () => ({}), close: () => undefined, abort: () => undefined });
    const Model = () => {
      const [, control] = Behavon.useResource(resource, undefined);
      const future = Behavon.useFuture(() => new Promise<void>(() => undefined), { concurrency: "latest" });
      Behavon.useEffect(() => { control.open(); void future.start(undefined).catch(() => undefined); }, []);
      return null;
    };
    collector.startLongTermStats();
    const first = Behavon.createModel(Model, undefined);
    const second = Behavon.createModel(Model, undefined);
    try {
      await settle();
      const before = collector.getLongTermStats();
      expect(before.resourceTrend.at(-1)).toMatchObject({ openResources: 2, pendingFutures: 2 });
      if (mode === "paused") collector.pause();
      else exclude = true;
      first.dispose();
      await settle();
      const after = collector.getLongTermStats();
      expect(after.resourceTrend.at(-1)).toMatchObject({ liveModels: 1, openResources: 1, pendingFutures: 1 });
      expect(after.io).toEqual(before.io);
      second.dispose();
      await settle();
      expect(collector.getLongTermStats().resourceTrend.at(-1)).toMatchObject({ liveModels: 0, openResources: 0, pendingFutures: 0 });
    } finally {
      if (runtimeInspector.getModels().some((m) => m.id === runtimeInspector.getModelId(first))) first.dispose();
      if (runtimeInspector.getModels().some((m) => m.id === runtimeInspector.getModelId(second))) second.dispose();
      collector.disconnect();
    }
  });

  it("advertises long-term-stats-v1 capability and handles 0-sample and 1-sample edge cases", () => {
    expect(inspectionQueryCapabilities).toContain("long-term-stats-v1");
    expect(longTermHistogramBoundsMs[0]).toBe(0);
    expect(longTermHistogramBoundsMs[1]).toBe(0.1);

    const collector = createInspectionCollector();
    try {
      const inactive = collector.getLongTermStats();
      expect(inactive.status.active).toBe(false);
      const flushPhase = inactive.phases.find((p) => p.phase === "flush")!;
      expect(flushPhase.durationMs.count).toBe(0);
      expect(flushPhase.durationMs.meanMs).toBeUndefined();
      expect(flushPhase.durationMs.stdDevMs).toBeUndefined();
      expect(flushPhase.durationMs.p50Ms).toBeUndefined();
      expect(flushPhase.durationMs.p90Ms).toBeUndefined();

      collector.startLongTermStats();
      recordExternalEvent({
        source: "http",
        externalId: "req-single",
        eventKind: "request",
        label: "GET /health",
        status: "completed",
        durationMs: 0,
      });

      const oneSample = collector.getLongTermStats();
      expect(oneSample.io).toHaveLength(1);
      const health = oneSample.io[0]!;
      expect(health.waitMs.count).toBe(1);
      expect(health.waitMs.meanMs).toBe(0);
      expect(health.waitMs.stdDevMs).toBe(0);
      expect(health.waitMs.p50Ms).toBe(0);
      expect(health.waitMs.p90Ms).toBe(0);
      expect(health.waitMs.maxMs).toBe(0);
      expect(health.waitMs.subResolutionCount).toBe(1);
      expect(health.waitMs.subMillisecondCount).toBe(1);
    } finally {
      collector.disconnect();
    }
  });

  it("accumulates across ring-buffer eviction, survives clear(), respects pause(), and omits values in lightweight mode", async () => {
    const collector = createInspectionCollector({ maxEvents: 6 });
    const child = Behavon.createModel(ChildWorkerModel, 10);
    const app = Behavon.createModel(ParentAppModel, child);
    try {
      await settle();
      const status = collector.startLongTermStats({ lightweightCapture: true });
      expect(status.active).toBe(true);
      expect(status.lightweightCapture).toBe(true);
      expect(status.valueCaptureIncludedInOverhead).toBe(false);

      for (let i = 0; i < 25; i += 1) {
        app.runChild(`secret-payload-${i}`);
        await settle();
      }

      // Ring buffer only holds 6 events, and user values were omitted while lightweight recording was active
      const retainedEvents = collector.getEvents();
      expect(retainedEvents.length).toBeLessThanOrEqual(6);
      const sigInvoke = retainedEvents.find((e) => e.type === "signal-invoked");
      if (sigInvoke && sigInvoke.type === "signal-invoked") {
        expect(sigInvoke.args[0]).toEqual({ __behavonInspect__: "Omitted" });
      }
      expect(collector.recording?.includeValues).toBe(false);
      const committed = retainedEvents.find((e) => e.type === "model-committed");
      expect(committed).toBeDefined();
      if (committed?.type !== "model-committed") throw new Error("expected a retained model-committed event");
      const omitted = { __behavonInspect__: "Omitted" };
      expect(committed.input).toEqual(omitted);
      expect(committed.previousOutput).toEqual(omitted);
      expect(committed.output).toEqual(omitted);

      // Pausing excludes events from both timeline and long-term stats
      collector.pause();
      app.runChild("while-paused");
      await settle();
      collector.resume();

      // clear() wipes timeline events, but MUST NOT wipe long-term stats
      collector.clear();
      expect(collector.getEvents()).toHaveLength(0);

      const report = collector.getLongTermStats();
      expect(report.status.excludedPausedCount).toBeGreaterThan(0);

      // Hierarchical lineage keys ParentAppModel > ChildWorkerModel
      const childModelSeries = report.models.find((m) => m.key === "ParentAppModel > ChildWorkerModel");
      expect(childModelSeries).toBeDefined();
      expect(childModelSeries!.evaluations).toBe(25);
      expect(childModelSeries!.commits).toBe(25);
      expect(childModelSeries!.evaluationMs.count).toBe(25);
      expect(childModelSeries!.evaluationMs.spikes.length).toBeGreaterThan(0);

      const childSignalSeries = report.signals.find(
        (s) => s.key === "ParentAppModel > ChildWorkerModel :: Signal:work",
      );
      expect(childSignalSeries).toBeDefined();
      expect(childSignalSeries!.invocations).toBe(25);

      // Stopping restores normal value capture
      collector.setConfig({ maxEvents: 50 });
      collector.stopLongTermStats();
      app.runChild("captured-again");
      await settle();
      const afterStopInvoke = collector.getEvents().find(
        (e) => e.type === "signal-invoked" && e.signal === "runChild",
      );
      expect(afterStopInvoke && afterStopInvoke.type === "signal-invoked" ? afterStopInvoke.args[0] : undefined).toBe(
        "captured-again",
      );

      // Explicit reset clears accumulated stats
      collector.resetLongTermStats();
      expect(collector.getLongTermStats().models).toHaveLength(0);
    } finally {
      app.dispose();
      child.dispose();
      collector.disconnect();
    }
  });

  it("tracks long async Future/External IO waits even after start events evict from the ring buffer", async () => {
    pendingResolvers = new Map();
    const collector = createInspectionCollector({ maxEvents: 4 });
    const ioModel = Behavon.createModel(AsyncIoModel, undefined);
    try {
      await settle();
      collector.startLongTermStats();

      ioModel.trigger(1);
      await settle();
      recordExternalEvent({
        source: "db",
        externalId: "q-1",
        eventKind: "query",
        label: "SELECT * FROM orders",
        status: "started",
      });

      // Push dozens of unrelated events so the Future `started` and External `started` events evict from maxEvents=4
      for (let i = 0; i < 15; i += 1) {
        recordExternalEvent({
          source: "cache",
          externalId: `hit-${i}`,
          eventKind: "lookup",
          label: "GET cache",
          status: "completed",
          durationMs: 0.25,
        });
      }
      expect(collector.getDrops().some((d) => d.kind === "evicted")).toBe(true);

      pendingResolvers.get(1)?.("done-1");
      await settle();
      recordExternalEvent({
        source: "db",
        externalId: "q-1",
        eventKind: "query",
        label: "SELECT * FROM orders",
        status: "completed",
        durationMs: 42.5,
      });

      const report = collector.getLongTermStats();
      const futureIo = report.io.find((item) => item.kind === "future");
      expect(futureIo).toBeDefined();
      expect(futureIo!.started).toBe(1);
      expect(futureIo!.succeeded).toBe(1);
      expect(futureIo!.waitMs.count).toBe(1);

      const dbIo = report.io.find((item) => item.targetLabel === "[db] SELECT * FROM orders");
      expect(dbIo).toBeDefined();
      expect(dbIo!.waitMs.count).toBe(1);
      expect(dbIo!.waitMs.maxMs).toBe(42.5);
      expect(dbIo!.waitMs.spikes[0]?.durationMs).toBe(42.5);
    } finally {
      ioModel.dispose();
      collector.disconnect();
    }
  });

  it("counts a cancelled useFuture run once as cancelled, not also as failed (BUG-164)", async () => {
    const collector = createInspectionCollector();
    collector.startLongTermStats();
    type Handle = { start(input: number): Promise<number>; abort(reason?: unknown): void };
    type Handles = { readonly explicit: Handle; readonly latest: Handle; readonly failing: Handle };
    const resolvers: ((value: number) => void)[] = [];
    let rejectFailing!: (error: unknown) => void;
    const Futures: Model<undefined, Handles> = () => {
      const explicit = Behavon.useFuture((_: number) => new Promise<number>(() => undefined), { concurrency: "serial" }) as unknown as Handle;
      const latest = Behavon.useFuture((_: number) => new Promise<number>((resolve) => { resolvers.push(resolve); }), { concurrency: "latest" }) as unknown as Handle;
      const failing = Behavon.useFuture((_: number) => new Promise<number>((_resolve, reject) => { rejectFailing = reject; }), { concurrency: "serial" }) as unknown as Handle;
      return { explicit, latest, failing };
    };
    const instance = Behavon.createModel(Futures, undefined);
    const { explicit, latest, failing } = inspectModelInstanceForTests(instance).output as Handles;
    try {
      explicit.start(1).catch(() => undefined);
      await settle();
      explicit.abort();
      await settle();
      latest.start(1).catch(() => undefined);
      await settle();
      latest.start(2).catch(() => undefined);
      await settle();
      resolvers[1]?.(2);
      await settle();
      failing.start(1).catch(() => undefined);
      await settle();
      rejectFailing(new Error("boom"));
      await settle();
      const io = collector.getLongTermStats().io.filter((item) => item.kind === "future");
      const byHook = (hookIndex: number) => io.find((item) => item.hookIndex === hookIndex);
      expect(byHook(0)).toMatchObject({ started: 1, succeeded: 0, failed: 0, cancelled: 1 });
      expect(byHook(1)).toMatchObject({ started: 2, succeeded: 1, failed: 0, cancelled: 1 });
      expect(byHook(2)).toMatchObject({ started: 1, succeeded: 0, failed: 1, cancelled: 0 });
      const profile = collector.getPerformanceProfile().async.filter((item) => item.kind === "future");
      expect(profile.find((item) => item.hookIndex === 0)).toMatchObject({ started: 1, failed: 0, cancelled: 1 });
      expect(profile.find((item) => item.hookIndex === 1)).toMatchObject({ started: 2, succeeded: 1, failed: 0, cancelled: 1 });
      expect(profile.find((item) => item.hookIndex === 2)).toMatchObject({ started: 1, failed: 1, cancelled: 0 });
    } finally {
      instance.dispose();
      collector.disconnect();
    }
  });

  it("reports a late rejection of a disposed Model's useFuture under its real Hook index without a stats row (BUG-177)", async () => {
    const collector = createInspectionCollector();
    collector.startLongTermStats();
    type Handle = { start(input: number): Promise<number> };
    let rejectRun!: (error: unknown) => void;
    const LateM: Model<undefined, Handle> = () => {
      const future = Behavon.useFuture((_: number) => new Promise<number>((_resolve, reject) => { rejectRun = reject; }), { concurrency: "serial" }) as unknown as Handle;
      return future;
    };
    const instance = Behavon.createModel(LateM, undefined);
    const future = inspectModelInstanceForTests(instance).output as Handle;
    try {
      future.start(1).catch(() => undefined);
      await settle();
      instance.dispose();
      await settle();
      rejectRun(new Error("late boom"));
      await settle();
      const late = collector.getEvents().filter((event) => event.type === "future-transition" && event.transition === "late-rejection");
      expect(late).toHaveLength(1);
      expect(late[0]).toMatchObject({ hookIndex: 0 });
      const pending = collector.getPendingOperations() as unknown as { lateRejections: { hookIndex: number }[] };
      expect(pending.lateRejections[0]?.hookIndex).toBe(0);
      expect(collector.getPerformanceProfile().async.filter((item) => item.kind === "future")).toHaveLength(1);
      expect(collector.getLongTermStats().io.filter((item) => item.kind === "future")).toHaveLength(1);
      const titles = collector.getAnomalies().incidents.map((incident) => incident.title);
      expect(titles.some((title) => title.includes("useFuture #0 rejected after it was cancelled"))).toBe(true);
      expect(titles.some((title) => title.includes("#-1"))).toBe(false);
    } finally {
      collector.disconnect();
    }
  });

  it("BUG-206: exportSession and getLongTermStats({ limit: 515 }) keep every io overflow series per kind", async () => {
    const collector = createInspectionCollector();
    collector.startLongTermStats();
    const units: ModelInstance<undefined, undefined>[] = [];
    try {
      for (let i = 0; i < 520; i += 1) {
        recordExternalEvent({ source: "db", externalId: `q-${i}`, eventKind: "query", label: `SELECT ${i}`, status: "completed", durationMs: 1 });
      }
      for (let i = 0; i < 20; i += 1) {
        const FutureModel = () => {
          const future = Behavon.useFuture((_: number) => new Promise<string>(() => undefined), { concurrency: "latest" });
          Behavon.useEffect(() => { future.start(0).catch(() => undefined); }, []);
          return undefined;
        };
        Object.defineProperty(FutureModel, "name", { value: `F${i}` });
        units.push(Behavon.createModel(FutureModel as Model<undefined, undefined>, undefined));
      }
      await settle();
      const startedSum = (report: LongTermStatsReport) => report.io.reduce((total, item) => total + item.started, 0);
      const overflowKinds = (report: LongTermStatsReport) =>
        report.io.filter((item) => item.key.endsWith("(overflow)")).map((item) => item.kind).sort();
      const exported = collector.exportSession().longTermStats!;
      const queried = collector.getLongTermStats({ limit: 515 });
      for (const report of [exported, queried]) {
        expect(startedSum(report)).toBe(540);
        expect(overflowKinds(report)).toEqual(["external", "future"]);
      }
      const merged = mergeLongTermStatsReports(exported, exported, { limit: 515 });
      expect(startedSum(merged)).toBe(1080);
      expect(overflowKinds(merged)).toEqual(["external", "future"]);
    } finally {
      for (const unit of units) unit.dispose();
      collector.disconnect();
    }
  });

  it("does not count progress external events with durationMs as completed operations (BUG-140)", () => {
    const collector = createInspectionCollector();
    try {
      collector.startLongTermStats();
      const base = { source: "q", eventKind: "http", label: "GET /a" } as const;
      recordExternalEvent({ ...base, externalId: "a", status: "started" });
      recordExternalEvent({ ...base, externalId: "a", status: "progress", durationMs: 10 });
      recordExternalEvent({ ...base, externalId: "a", status: "progress", durationMs: 20 });
      recordExternalEvent({ ...base, externalId: "a", status: "completed", durationMs: 30 });
      const a = collector.getLongTermStats().io.find((item) => item.targetLabel === "[q] GET /a");
      expect(a?.started).toBe(1);
      expect(a?.succeeded).toBe(1);
      expect(a?.waitMs.count).toBe(1);
      expect(a?.waitMs.totalMs).toBe(30);

      const b2 = { source: "q", eventKind: "http", label: "GET /b" } as const;
      recordExternalEvent({ ...b2, externalId: "b", status: "progress", durationMs: 10 });
      recordExternalEvent({ ...b2, externalId: "b", status: "completed" });
      const b = collector.getLongTermStats().io.find((item) => item.targetLabel === "[q] GET /b");
      expect(b?.started).toBe(1);
      expect(b?.succeeded).toBe(1);
    } finally {
      collector.disconnect();
    }
  });

  it("does not count external events without a status as completed operations (BUG-140)", () => {
    const collector = createInspectionCollector();
    try {
      collector.startLongTermStats();
      const c3 = { source: "q", eventKind: "http", label: "GET /c" } as const;
      recordExternalEvent({ ...c3, externalId: "c", status: "started" });
      recordExternalEvent({ ...c3, externalId: "c", durationMs: 10 });
      recordExternalEvent({ ...c3, externalId: "c", status: "completed", durationMs: 30 });
      const c = collector.getLongTermStats().io.find((item) => item.targetLabel === "[q] GET /c");
      expect(c).toMatchObject({ started: 1, succeeded: 1 });
      expect(c?.waitMs.count).toBe(1);
      expect(c?.waitMs.totalMs).toBe(30);

      const d4 = { source: "q", eventKind: "http", label: "GET /d" } as const;
      recordExternalEvent({ ...d4, externalId: "d", durationMs: 10 });
      const d = collector.getLongTermStats().io.find((item) => item.targetLabel === "[q] GET /d");
      expect(d?.started ?? 0).toBe(0);
      expect(d?.succeeded ?? 0).toBe(0);
      expect(d?.waitMs.count ?? 0).toBe(0);
    } finally {
      collector.disconnect();
    }
  });

  it("BUG-136: exportSession keeps every series while getLongTermStats keeps its default of 50", async () => {
    const collector = createInspectionCollector();
    const units: ModelInstance<unknown, unknown>[] = [];
    try {
      collector.startLongTermStats();
      for (let i = 0; i < 60; i += 1) {
        const model = ((value: number) => value) as Model<number, number>;
        Object.defineProperty(model, "name", { value: `Series${i}` });
        units.push(Behavon.createModel(model, i) as unknown as ModelInstance<unknown, unknown>);
      }
      for (let i = 0; i < 8; i += 1) await Promise.resolve();

      expect(collector.getLongTermStats().models).toHaveLength(50);
      expect(collector.getLongTermStats({ limit: 500 }).models).toHaveLength(60);
      const exported = collector.exportSession();
      expect(exported.longTermStats?.models).toHaveLength(60);

      const offline = createOfflineInspectionCollector(JSON.parse(JSON.stringify(exported)));
      expect(offline.getLongTermStats().models).toHaveLength(50);
      expect(offline.getLongTermStats({ limit: 500 }).models).toHaveLength(60);
    } finally {
      for (const unit of units) unit.dispose();
      collector.disconnect();
    }
  });

  it("BUG-136: 520 series come back as 512 keys and the overflow bucket, with every evaluation counted", async () => {
    const collector = createInspectionCollector();
    const units: ModelInstance<unknown, unknown>[] = [];
    try {
      collector.startLongTermStats();
      for (let i = 0; i < 520; i += 1) {
        const model = ((value: number) => value) as Model<number, number>;
        Object.defineProperty(model, "name", { value: `Wide${i}` });
        units.push(Behavon.createModel(model, i) as unknown as ModelInstance<unknown, unknown>);
      }
      for (let i = 0; i < 8; i += 1) await Promise.resolve();

      const sum = (models: readonly { readonly evaluations: number }[]): number =>
        models.reduce((total, item) => total + item.evaluations, 0);
      const full = collector.getLongTermStats({ limit: 100_000 });
      expect(full.models).toHaveLength(513);
      expect(sum(full.models)).toBe(520);
      expect(full.status.seriesOverflow).toBe(true);

      const exported = collector.exportSession().longTermStats!;
      expect(exported.models).toHaveLength(513);
      expect(sum(exported.models)).toBe(520);

      const merged = mergeLongTermStatsReports(exported, exported, { limit: 100_000 });
      expect(merged.models).toHaveLength(513);
      expect(sum(merged.models)).toBe(1040);
    } finally {
      for (const unit of units) unit.dispose();
      collector.disconnect();
    }
  });

  it("merges reports across runs, supports bridge control/query, and round-trips through exportSession()", async () => {
    const collectorA = createInspectionCollector();
    const collectorB = createInspectionCollector({ autoConnect: false });
    try {
      executeInspectionQuery(collectorA, "control", {
        action: "startLongTermStats",
        lightweightCapture: false,
      });
      const pingActive = executeInspectionQuery(collectorA, "ping") as {
        longTermStatsActive?: boolean;
        longTermStatsLightweightCapture?: boolean;
      };
      expect(pingActive.longTermStatsActive).toBe(true);
      expect(pingActive.longTermStatsLightweightCapture).toBe(false);

      for (const dur of [2, 4, 8, 16, 120]) {
        recordExternalEvent({
          source: "rpc",
          externalId: `a-${dur}`,
          eventKind: "call",
          label: "POST /sync",
          status: "completed",
          durationMs: dur,
        });
      }
      executeInspectionQuery(collectorA, "control", { action: "stopLongTermStats" });
      const reportA = executeInspectionQuery(collectorA, "getLongTermStats") as ReturnType<
        typeof collectorA.getLongTermStats
      >;
      expect(reportA.status.valueCaptureIncludedInOverhead).toBe(true);

      // Export & replay offline
      const exported = collectorA.exportSession();
      expect(exported.longTermStats).toBeDefined();
      const offline = createOfflineInspectionCollector(exported);
      const offlineReport = offline.getLongTermStats();
      expect(offlineReport.live).toBe(false);
      expect(offlineReport.io[0]?.waitMs.count).toBe(5);
      expect(() => offline.startLongTermStats()).toThrow(/offline/i);

      // Second simulated run in collectorB
      collectorA.disconnect();
      collectorB.connect();
      collectorB.startLongTermStats();
      const leakedModels = [
        Behavon.createModel(ChildWorkerModel, 1),
        Behavon.createModel(ChildWorkerModel, 2),
      ];
      await settle();
      for (const dur of [3, 6, 12, 24, 250]) {
        recordExternalEvent({
          source: "rpc",
          externalId: `b-${dur}`,
          eventKind: "call",
          label: "POST /sync",
          status: "completed",
          durationMs: dur,
        });
      }
      const reportB = collectorB.getLongTermStats();

      const merged = mergeLongTermStatsReports(reportA, reportB);
      expect(merged.mergedRunCount).toBe(2);
      const mergedRpc = merged.io.find((item) => item.targetLabel === "[rpc] POST /sync")!;
      expect(mergedRpc.waitMs.count).toBe(10);
      expect(mergedRpc.waitMs.minMs).toBe(2);
      expect(mergedRpc.waitMs.maxMs).toBe(250);
      expect(mergedRpc.waitMs.meanMs).toBeCloseTo(44.5, 6);
      expect(mergedRpc.waitMs.p90Ms).toBeGreaterThanOrEqual(100);
      expect(mergedRpc.waitMs.spikes[0]?.durationMs).toBe(250);
      expect(mergedRpc.waitMs.spikes[1]?.durationMs).toBe(120);
      expect(merged.resourceTrendSummary).toBeDefined();
      expect(runtimeInspector.getModels().length).toBeGreaterThanOrEqual(2);

      for (const m of leakedModels) m.dispose();
    } finally {
      collectorA.disconnect();
      collectorB.disconnect();
    }
  });

  it("BUG-139: reports the current snapshot subscriber count after unsubscribe and after a dispose while paused", async () => {
    const weather = Behavon.createId({ $: Behavon.SnapshotType<number>() });
    let publish: ((value: number) => void) | undefined;
    const WeatherModel: Model<undefined, undefined> = () => {
      const [, publishWeather] = Behavon.useSnapshot(weather);
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe captures the publish function
      publish = publishWeather;
      return undefined;
    };
    const subscriberCounts = (): number[] =>
      runtimeInspector.getRelations().flatMap((r) => (r.kind === "snapshot-channel" ? [r.subscriberCount] : []));

    const collector = createInspectionCollector();
    const model = Behavon.createModel(WeatherModel, undefined);
    let disposed = false;
    try {
      await settle();
      collector.startLongTermStats();
      const unsubscribe = Behavon.subscribe(weather)(() => undefined);
      publish!(1);
      await settle();
      expect(subscriberCounts()).toEqual([1]);
      expect(collector.getLongTermStats().resourceTrend.at(-1)!.snapshotSubscribers).toBe(1);

      unsubscribe();
      expect(subscriberCounts()).toEqual([0]);
      const afterUnsubscribe = collector.getLongTermStats();
      expect(afterUnsubscribe.resourceTrend.at(-1)!.snapshotSubscribers).toBe(0);
      expect(afterUnsubscribe.resourceTrendSummary!.netDelta.snapshotSubscribers).toBe(0);

      const unsubscribeAgain = Behavon.subscribe(weather)(() => undefined);
      publish!(2);
      await settle();
      expect(collector.getLongTermStats().resourceTrend.at(-1)!.snapshotSubscribers).toBe(1);
      collector.pause();
      model.dispose();
      disposed = true;
      await settle();
      collector.resume();
      expect(subscriberCounts()).toEqual([]);
      expect(collector.getLongTermStats().resourceTrend.at(-1)!.snapshotSubscribers).toBe(0);
      unsubscribeAgain();
    } finally {
      if (!disposed) model.dispose();
      collector.disconnect();
    }
  });
});

describe("BUG-204: merged long-term reports fold series beyond capacity into the overflow series", () => {
  async function runOf(prefix: string, count: number): Promise<LongTermStatsReport> {
    const collector = createInspectionCollector();
    collector.startLongTermStats();
    const units: { dispose(): void }[] = [];
    try {
      for (let i = 0; i < count; i += 1) {
        const model = (value: number) => value;
        Object.defineProperty(model, "name", { value: `${prefix}${i}` });
        units.push(Behavon.createModel(model as never, i as never) as never);
        recordExternalEvent({
          source: "http",
          externalId: `${prefix}-${i}`,
          eventKind: "request",
          label: `GET /${prefix}/${i}`,
          status: "completed",
          durationMs: 1,
        });
      }
      for (let i = 0; i < 8; i += 1) await Promise.resolve();
      return collector.getLongTermStats({ limit: 513 });
    } finally {
      for (const unit of units) unit.dispose();
      collector.disconnect();
    }
  }
  const isOverflow = (key: string) => key.endsWith("(overflow)");
  const totals = (r: LongTermStatsReport) => ({
    evaluations: r.models.reduce((t, m) => t + m.evaluations, 0),
    evaluationSamples: r.models.reduce((t, m) => t + m.evaluationMs.count, 0),
    ioSamples: r.io.reduce((t, a) => t + a.waitMs.count, 0),
    ioTotalMs: r.io.reduce((t, a) => t + a.waitMs.totalMs, 0),
  });

  it("BUG-204: 300+300 distinct models and io keep 512 named series plus one overflow series and conserve totals", async () => {
    const a = await runOf("A", 300);
    const b = await runOf("B", 300);
    expect(a.models).toHaveLength(300);
    expect(a.io).toHaveLength(300);
    const merged = mergeLongTermStatsReports(a, b, { limit: 100_000 });
    expect(merged.models).toHaveLength(513);
    expect(merged.models.filter((m) => isOverflow(m.key))).toHaveLength(1);
    expect(merged.io).toHaveLength(513);
    expect(merged.io.filter((x) => isOverflow(x.key))).toHaveLength(1);
    const t = totals(merged);
    expect(t.evaluations).toBe(600);
    expect(t.ioSamples).toBe(600);
    expect(t.ioTotalMs).toBeCloseTo(600, 6);
    const overflowModel = merged.models.find((m) => isOverflow(m.key))!;
    expect(overflowModel.evaluations).toBe(88);
    expect(overflowModel.evaluationMs.count).toBe(overflowModel.evaluationMs.bins.reduce((s, c) => s + c, 0));
    expect(merged.status.seriesOverflow).toBe(true);
  });

  it("BUG-204: merge is associative for per-category totals when the union exceeds capacity", async () => {
    const a = await runOf("A", 300);
    const b = await runOf("B", 300);
    const c = await runOf("C", 300);
    const left = mergeLongTermStatsReports(mergeLongTermStatsReports(a, b, { limit: 513 }), c, { limit: 513 });
    const right = mergeLongTermStatsReports(a, mergeLongTermStatsReports(b, c, { limit: 513 }), { limit: 513 });
    expect(totals(left)).toEqual(totals(right));
    expect(totals(left).evaluations).toBe(900);
    expect(totals(left).ioSamples).toBe(900);
    for (const r of [left, right]) {
      expect(r.models).toHaveLength(513);
      expect(r.models.filter((m) => isOverflow(m.key))).toHaveLength(1);
      expect(r.io.filter((x) => isOverflow(x.key))).toHaveLength(1);
      expect(r.status.seriesOverflow).toBe(true);
    }
  });

  it("BUG-204 control: a union below capacity has no overflow series", async () => {
    const a = await runOf("A", 200);
    const b = await runOf("B", 200);
    const merged = mergeLongTermStatsReports(a, b, { limit: 513 });
    expect(merged.models).toHaveLength(400);
    expect(merged.io).toHaveLength(400);
    expect(merged.models.some((m) => isOverflow(m.key))).toBe(false);
    expect(merged.io.some((x) => isOverflow(x.key))).toBe(false);
    expect(totals(merged).evaluations).toBe(400);
    expect(merged.status.seriesOverflow).toBe(false);
  });

  it("BUG-204 control: a small caller limit returns that many series and invents no overflow series", async () => {
    const a = await runOf("A", 200);
    const b = await runOf("B", 200);
    const merged = mergeLongTermStatsReports(a, b, { limit: 50 });
    expect(merged.models).toHaveLength(50);
    expect(merged.io).toHaveLength(50);
    expect(merged.models.some((m) => isOverflow(m.key))).toBe(false);
    expect(merged.io.some((x) => isOverflow(x.key))).toBe(false);
    expect(merged.status.seriesOverflow).toBe(false);
  });
});

describe("REVIEW-120: lineage stays incremental while Models are created", () => {
  const named = <F extends (...args: never[]) => unknown>(name: string, fn: F): F => {
    Object.defineProperty(fn, "name", { value: name });
    return fn;
  };
  const Leaf = named("Leaf", (x: number) => x);

  function countingInspector() {
    const counts = { getModels: 0, getRelations: 0 };
    const inspector = {
      ...runtimeInspector,
      runtimeId: runtimeInspector.runtimeId,
      enabled: true,
      getModels: () => {
        counts.getModels += 1;
        return runtimeInspector.getModels();
      },
      getModel: (id: number) => runtimeInspector.getModel(id),
      getRelations: (id?: number) => {
        if (id === undefined) counts.getRelations += 1;
        return runtimeInspector.getRelations(id);
      },
      getModelId: (o: object) => runtimeInspector.getModelId(o),
      subscribe: (listener: Parameters<typeof runtimeInspector.subscribe>[0]) => runtimeInspector.subscribe(listener),
    } as typeof runtimeInspector;
    return { counts, inspector };
  }

  it("REVIEW-120: creating 200 Models reads the whole Model and relation sets a constant number of times", async () => {
    const { counts, inspector } = countingInspector();
    const collector = createInspectionCollector({ inspector });
    const units: ModelInstance<number, number>[] = [];
    try {
      collector.startLongTermStats();
      const base = { ...counts };
      for (let i = 0; i < 200; i += 1) units.push(Behavon.createModel(Leaf, i));
      await settle();
      expect(counts.getModels - base.getModels).toBeLessThanOrEqual(4);
      expect(counts.getRelations - base.getRelations).toBeLessThanOrEqual(4);
      const report = collector.getLongTermStats({ limit: 500 });
      expect(report.models.find((m) => m.key === "Leaf")?.evaluations).toBe(200);
    } finally {
      for (const unit of units) unit.dispose();
      collector.disconnect();
    }
  });

  it("REVIEW-120: a parent and child created after start get the key Parent > Child", async () => {
    const Child = named("Child", ((base: number) => ChildWorkerModel(base)) as Model<number, number, ChildPort>);
    const Parent = named("Parent", (child: ModelInstance<number, number, ChildPort>) => {
      const [out] = Behavon.useModel(child);
      return out;
    });
    const collector = createInspectionCollector();
    collector.startLongTermStats();
    const child = Behavon.createModel(Child, 1);
    const parent = Behavon.createModel(Parent, child);
    try {
      await settle();
      child.work({ big: "after-parent" });
      await settle();
      const report = collector.getLongTermStats();
      expect(report.models.map((m) => m.key).sort()).toEqual(["Child", "Parent", "Parent > Child"]);
      expect(report.models.find((m) => m.key === "Parent > Child")?.evaluations).toBe(1);
      expect(report.signals.map((x) => x.key)).toEqual(["Parent > Child :: Signal:work"]);
    } finally {
      parent.dispose();
      child.dispose();
      collector.disconnect();
    }
  });

  interface PickPort {
    readonly pick: Signal<readonly []>;
  }
  const pickPort = Behavon.createPort<PickPort>({ pick: Behavon.SignalType() });
  type Pair = { readonly a: ModelInstance<number, number, ChildPort>; readonly b: ModelInstance<number, number, ChildPort> };
  const SwitcherModel: Model<Pair, number, PickPort> = (pair) => {
    const [useB, setUseB] = Behavon.useState(false);
    const [out] = Behavon.useModel(useB ? pair.b : pair.a);
    const pick = Behavon.useCallback(() => setUseB(true), [setUseB]);
    Behavon.useSignal(pickPort, "pick", pick);
    Behavon.useExport(pickPort, "pick");
    return out;
  };
  const LateObserverModel: Model<ModelInstance<number, number, ChildPort>, number> = (target) => {
    const [out] = Behavon.useModel(target);
    return out;
  };

  async function scenario(): Promise<Record<string, readonly string[]>> {
    const collector = createInspectionCollector();
    const live: { dispose(): void }[] = [];
    try {
      collector.startLongTermStats();
      const c1 = Behavon.createModel(ChildWorkerModel, 1);
      const p1 = Behavon.createModel(ParentAppModel, c1);
      const c2 = Behavon.createModel(ChildWorkerModel, 2);
      const p2 = Behavon.createModel(ParentAppModel, c2);
      const a = Behavon.createModel(ChildWorkerModel, 3);
      const b = Behavon.createModel(ChildWorkerModel, 4);
      const sw = Behavon.createModel(SwitcherModel, { a, b });
      const lone = Behavon.createModel(ChildWorkerModel, 5);
      live.push(sw, p1, p2, a, b, c1, c2, lone);
      await settle();
      for (let i = 0; i < 3; i += 1) {
        p1.runChild(`a${i}`);
        await settle();
      }
      p2.runChild("b0");
      await settle();
      lone.work({ big: "x" });
      b.work({ big: "before-pick" });
      await settle();
      sw.pick();
      await settle();
      a.work({ big: "after-pick" });
      b.work({ big: "after-pick" });
      await settle();
      const late = Behavon.createModel(LateObserverModel, lone);
      live.unshift(late);
      await settle();
      lone.work({ big: "observed-late" });
      await settle();
      collector.pause();
      const hiddenChild = Behavon.createModel(ChildWorkerModel, 6);
      const hiddenParent = Behavon.createModel(LateObserverModel, hiddenChild);
      live.unshift(hiddenParent, hiddenChild);
      await settle();
      collector.resume();
      hiddenChild.work({ big: "after-resume" });
      await settle();
      live.push(Behavon.createModel(Leaf, 7));
      await settle();
      hiddenChild.work({ big: "after-create" });
      await settle();
      p2.dispose();
      live.splice(live.indexOf(p2), 1);
      await settle();
      c2.work({ big: "orphan" });
      await settle();
      live.push(Behavon.createModel(Leaf, 8));
      await settle();
      c2.work({ big: "orphan-after-create" });
      await settle();
      recordExternalEvent({ source: "db", externalId: "q", eventKind: "query", label: "SELECT 1", status: "completed", durationMs: 1 });
      const r = collector.getLongTermStats({ limit: 500 });
      const norm = (key: string) => key.replace(/Model#\d+/g, "Model#N");
      return {
        models: r.models.map((m) => `${norm(m.key)} e${m.evaluations} c${m.commits} w${m.wastedCommits}`).sort(),
        signals: r.signals.map((s) => `${norm(s.key)} i${s.invocations} d${s.deliveries}`).sort(),
        slots: r.slots.map((s) => `${norm(s.key)} d${s.deliveries}`).sort(),
        effects: r.effects.map((e) => `${norm(e.key)} n${e.effectMs.count}`).sort(),
        io: r.io.map((x) => `${norm(x.key)} s${x.started} ok${x.succeeded}`).sort(),
      };
    } finally {
      for (const unit of live) unit.dispose();
      collector.disconnect();
    }
  }

  // Captured by running scenario() against the code before REVIEW-120 (full re-seed on every creation).
  const EXPECTED_SCENARIO = {
    models: [
      "ChildWorkerModel e9 c9 w0",
      "LateObserverModel > ChildWorkerModel e2 c2 w0",
      "LateObserverModel e4 c4 w0",
      "Leaf e2 c2 w0",
      "Model#N e1 c1 w0",
      "ParentAppModel > ChildWorkerModel e5 c5 w0",
      "ParentAppModel e6 c6 w0",
      "SwitcherModel > ChildWorkerModel e1 c1 w0",
      "SwitcherModel e3 c3 w0",
    ],
    signals: [
      "ChildWorkerModel :: Signal:work i4 d0",
      "LateObserverModel > ChildWorkerModel :: Signal:work i2 d0",
      "Model#N :: Signal:work i1 d0",
      "ParentAppModel :: Signal:runChild i4 d0",
      "ParentAppModel > ChildWorkerModel :: Signal:work i5 d0",
      "SwitcherModel :: Signal:pick i1 d0",
      "SwitcherModel > ChildWorkerModel :: Signal:work i1 d0",
    ],
    slots: [],
    effects: [
      "ChildWorkerModel :: useEffect[4]:setup n9",
      "LateObserverModel > ChildWorkerModel :: useEffect[4]:setup n2",
      "Model#N :: useEffect[4]:setup n1",
      "ParentAppModel > ChildWorkerModel :: useEffect[4]:setup n5",
      "SwitcherModel > ChildWorkerModel :: useEffect[4]:setup n1",
    ],
    io: [
      "external :: [db] SELECT 1 s1 ok1",
    ],
  };

  it("REVIEW-120: a scripted scenario gives the same report as the full re-seed did", async () => {
    expect(await scenario()).toEqual(EXPECTED_SCENARIO);
  });
});
