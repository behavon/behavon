import { describe, expect, it, vi } from "vitest";
import Behavon, { type Signal } from "behavon";
import {
  createInspectionCollector,
  createOfflineInspectionCollector,
  executeInspectionQuery,
  inspectionQueryCapabilities,
  runtimeInspector,
  type AnomalyIncident,
  type DroppedEventRange,
  type ExportedInspectionSession,
  type InspectionEvent,
  type ModelRelation,
  type RecordedModelSummary,
} from "behavon/inspector";
import {
  analyzeAnomaliesInternal,
  DEFAULT_ANOMALY_THRESHOLDS,
  type AnomalyAnalysisSource,
  type IncidentIdMemo,
} from "../../src/internal/inspection-anomalies";
import {
  DEFAULT_STALLED_EXTERNAL_MS,
  DEFAULT_STALLED_FUTURE_MS,
  DEFAULT_STALLED_RESOURCE_MS,
  DEFAULT_STALLED_TRANSACTION_MS,
} from "../../src/internal/inspection-pending";
import { inspectAnalysisCacheSizeForTests } from "../../src/internal/inspection-collector";

type EventInput = { readonly type: InspectionEvent["type"]; readonly timestamp: number } & Record<string, unknown>;

/** Builds frozen sessions with consecutive sequences and operation ids, one per event. */
function sessionOf(
  inputs: readonly EventInput[],
  extra: {
    readonly exportedAt?: number;
    readonly models?: readonly RecordedModelSummary[];
    readonly relations?: readonly ModelRelation[];
    readonly drops?: readonly DroppedEventRange[];
    readonly firstSequence?: number;
  } = {},
): ExportedInspectionSession {
  const first = extra.firstSequence ?? 1;
  const events = inputs.map((input, index) => ({
    runtimeId: "test-runtime",
    causes: [],
    operationId: first + index,
    sequence: first + index,
    ...input,
  })) as unknown as InspectionEvent[];
  return {
    schemaVersion: 2,
    valuesTransformed: false,
    runtimeId: "test-runtime",
    exportedAt: extra.exportedAt ?? (inputs.length > 0 ? inputs[inputs.length - 1]!.timestamp : 0),
    models: extra.models ?? [model(1, "Counter")],
    relations: extra.relations ?? [],
    events,
    drops: extra.drops ?? [],
  };
}

function model(id: number, name: string, status: RecordedModelSummary["status"] = "active"): RecordedModelSummary {
  return {
    id,
    name,
    status,
    createdAt: 0,
    evaluationCount: 0,
    commitCount: 0,
    scheduled: false,
    evaluating: false,
    hasTerminalError: false,
    discoveredBeforeAttach: false,
  };
}

function evaluations(modelId: number, count: number, start: number, spacing: number): EventInput[] {
  return Array.from({ length: count }, (_, index) => ({
    type: "evaluation-started" as const,
    timestamp: start + index * spacing,
    modelId,
    modelName: "Counter",
    attempt: 1,
    input: null,
  }));
}

function commit(modelId: number, timestamp: number, outputChanged: boolean, previousOutput: unknown, output: unknown): EventInput {
  return {
    type: "model-committed",
    timestamp,
    modelId,
    modelName: "Counter",
    evaluationOperationId: 1,
    input: null,
    previousOutput,
    output,
    outputChanged,
  };
}

function incidentsOf(session: ExportedInspectionSession, ruleId?: AnomalyIncident["ruleId"]): readonly AnomalyIncident[] {
  const report = createOfflineInspectionCollector(session).getAnomalies(ruleId === undefined ? undefined : { ruleIds: [ruleId] });
  return report.incidents;
}

describe("anomaly rules", () => {
  it("reports an evaluation storm from the threshold count and not below it", () => {
    expect(incidentsOf(sessionOf(evaluations(1, 24, 0, 10)), "evaluation-storm")).toEqual([]);
    const [storm] = incidentsOf(sessionOf(evaluations(1, 25, 0, 10)), "evaluation-storm");
    expect(storm).toMatchObject({
      ruleId: "evaluation-storm",
      severity: "warning",
      targetKey: "Model#1",
      modelId: 1,
      modelName: "Counter",
      peakValue: 25,
      thresholdValue: 25,
      unit: "count/window",
      firstSequence: 1,
      lastSequence: 25,
      completeness: "exact",
    });
    expect(storm!.sampleOperationIds.length).toBeGreaterThan(0);
    const [critical] = incidentsOf(sessionOf(evaluations(1, 60, 0, 1)), "evaluation-storm");
    expect(critical!.severity).toBe("critical");
  });

  it("counts only events inside the sliding window, including one exactly at its edge", () => {
    // 25 evaluations spread so that the first and the last are exactly 1000 ms apart.
    const atEdge = evaluations(1, 25, 0, 1000 / 24);
    expect(incidentsOf(sessionOf(atEdge), "evaluation-storm")).toHaveLength(1);
    const pastEdge = evaluations(1, 25, 0, 1001 / 24);
    expect(incidentsOf(sessionOf(pastEdge), "evaluation-storm")).toEqual([]);
  });

  it("merges bursts closer than the cooldown into one incident and keeps distant bursts apart", () => {
    const close = [...evaluations(1, 30, 0, 5), ...evaluations(1, 30, 1600, 5)];
    const merged = incidentsOf(sessionOf(close), "evaluation-storm");
    expect(merged).toHaveLength(1);
    expect(merged[0]!.occurrenceCount).toBe(12);
    const far = [...evaluations(1, 30, 0, 5), ...evaluations(1, 30, 5000, 5)];
    expect(incidentsOf(sessionOf(far), "evaluation-storm")).toHaveLength(2);
  });

  it("reports flush, Signal and snapshot storms with their targets", () => {
    const flushes = Array.from({ length: 45 }, (_, index) => ({ type: "flush-started" as const, timestamp: index, scheduledCount: 1 }));
    expect(incidentsOf(sessionOf(flushes), "flush-storm")[0]).toMatchObject({ targetKey: "scheduler", peakValue: 45 });

    const signals = Array.from({ length: 25 }, (_, index) => ({
      type: "signal-invoked" as const,
      timestamp: index,
      modelId: 1,
      signal: "increment",
      args: [],
      parentOperationId: 999,
    }));
    expect(incidentsOf(sessionOf(signals), "signal-storm")[0]).toMatchObject({
      targetKey: "Model#1:increment",
      title: "Counter.increment invoked 25 times in 1000 ms",
    });

    const publishes = Array.from({ length: 25 }, (_, index) => ({
      type: "snapshot-published" as const,
      timestamp: index,
      modelId: 1,
      familyLabel: "status",
      path: "",
      previousValue: index,
      value: index + 1,
      subscriberCount: index < 5 ? 1 : 0,
    }));
    const [churn] = incidentsOf(sessionOf(publishes), "snapshot-churn");
    expect(churn!.targetKey).toBe("Model#1:status");
    expect(churn!.summary).toContain("20 of 25 publications in the buffer had no subscriber");
  });

  it("reports a streak of commits without an output change", () => {
    const streak = Array.from({ length: 8 }, (_, index) => commit(1, index, false, 1, 1));
    expect(incidentsOf(sessionOf(streak), "wasted-evaluation-streak")[0]).toMatchObject({ severity: "info", peakValue: 8 });
    const broken = [...streak.slice(0, 7), commit(1, 10, true, 1, 2)];
    expect(incidentsOf(sessionOf(broken), "wasted-evaluation-streak")).toEqual([]);
    const long = Array.from({ length: 32 }, (_, index) => commit(1, index, false, 1, 1));
    expect(incidentsOf(sessionOf(long), "wasted-evaluation-streak")[0]!.severity).toBe("warning");
  });

  it("reports outputs that change only by reference, and never when values were omitted or cut", () => {
    const unstable = Array.from({ length: 3 }, (_, index) => commit(1, index, true, { items: [1, 2] }, { items: [1, 2] }));
    expect(incidentsOf(sessionOf(unstable), "unstable-reference-churn")[0]).toMatchObject({ peakValue: 3 });
    for (const marker of ["Unreadable", "Symbol"]) {
      const output = { value: { __behavonInspect__: marker, description: "same" } };
      const events = Array.from({ length: 3 }, (_, index) => commit(1, index, true, output, output));
      expect(incidentsOf(sessionOf(events), "unstable-reference-churn")).toEqual([]);
    }
    const session = sessionOf(unstable);
    expect(incidentsOf({ ...session, valuesTransformed: true }, "unstable-reference-churn")).toEqual([]);
    const { valuesTransformed: _transformed, ...legacy } = session;
    expect(incidentsOf(legacy, "unstable-reference-churn")).toEqual([]);

    const mapOutput = (): unknown => ({ __behavonInspect__: "Map", size: 1, entries: [["k", 1]] });
    const sameMap = Array.from({ length: 3 }, (_, index) => commit(1, index, true, mapOutput(), mapOutput()));
    expect(incidentsOf(sessionOf(sameMap), "unstable-reference-churn")[0]).toMatchObject({ peakValue: 3 });
    const setOutput = (value: number): unknown => ({ held: { __behavonInspect__: "Set", size: 1, values: [value] } });
    const sameSet = Array.from({ length: 3 }, (_, index) => commit(1, index, true, setOutput(1), setOutput(1)));
    expect(incidentsOf(sessionOf(sameSet), "unstable-reference-churn")[0]).toMatchObject({ peakValue: 3 });
    const changingSet = Array.from({ length: 3 }, (_, index) => commit(1, index, true, setOutput(index), setOutput(index + 1)));
    expect(incidentsOf(sessionOf(changingSet), "unstable-reference-churn")).toEqual([]);

    const changing = Array.from({ length: 3 }, (_, index) => commit(1, index, true, { n: index }, { n: index + 1 }));
    expect(incidentsOf(sessionOf(changing), "unstable-reference-churn")).toEqual([]);

    const omitted = { __behavonInspect__: "Omitted" };
    const hidden = Array.from({ length: 3 }, (_, index) => commit(1, index, true, omitted, omitted));
    expect(incidentsOf(sessionOf(hidden), "unstable-reference-churn")).toEqual([]);

    const cut = { __behavonInspect__: "Object", tag: "[object Object]", truncated: true };
    const truncated = Array.from({ length: 3 }, (_, index) => commit(1, index, true, { deep: cut }, { deep: cut }));
    expect(incidentsOf(sessionOf(truncated), "unstable-reference-churn")).toEqual([]);
  });

  it("BUG-141: counts only outputs whose equality the serialized form proves, and compares functions by identity", async () => {
    const settle = async (): Promise<void> => {
      for (let i = 0; i < 8; i += 1) await Promise.resolve();
    };
    class Money {
      #cents: number;
      constructor(cents: number) {
        this.#cents = cents;
      }
      get cents(): number {
        return this.#cents;
      }
    }
    const sameFn = (): number => 1;
    const port = Behavon.createPort<{ inc: Signal<[]> }>({ inc: Behavon.SignalType() });
    const churnOf = async (out: (n: number) => unknown, options?: Parameters<typeof createInspectionCollector>[0]): Promise<number> => {
      const Churner = (): unknown => {
        const [n, setN] = Behavon.useState(0);
        const inc = Behavon.useCallback(() => setN((p: number) => p + 1), [setN]);
        Behavon.useSignal(port, "inc", inc);
        Behavon.useExport(port, "inc");
        return out(n);
      };
      const collector = createInspectionCollector(options);
      const instance = Behavon.createModel(Churner as never, undefined) as unknown as { inc: () => void; dispose: () => void };
      await settle();
      for (let i = 0; i < 5; i += 1) {
        instance.inc();
        await settle();
      }
      const count = collector.getAnomalies({ ruleIds: ["unstable-reference-churn"] }).incidents.length;
      const offline = createOfflineInspectionCollector(JSON.parse(JSON.stringify(collector.exportSession())));
      expect(offline.getAnomalies({ ruleIds: ["unstable-reference-churn"] }).incidents.length).toBe(count);
      instance.dispose();
      collector.disconnect();
      return count;
    };
    expect(await churnOf((n) => new Money(n))).toBe(0);
    expect(await churnOf((n) => ({ [Symbol.for("k")]: n }))).toBe(0);
    expect(await churnOf((n) => Object.defineProperty({}, "v", { get: () => n, enumerable: true }))).toBe(0);
    expect(await churnOf((n) => ({ read: () => n }))).toBe(0);
    expect(await churnOf(() => ({}))).toBe(0);
    expect(await churnOf((n) => ({ v: n }))).toBe(0);
    expect(await churnOf(() => ({ v: 1 }))).toBe(1);
    expect(await churnOf(() => ({ run: sameFn, v: 1 }))).toBe(1);
    expect(await churnOf(() => ({ value: Symbol("same") }))).toBe(0);
    expect(await churnOf(() => new Proxy({}, { ownKeys() { throw new Error("unreadable"); } }))).toBe(0);
    expect(await churnOf(n => ({ password: n }), { captureValues: { mask: (key, value) => key === "password" ? "hidden" : value } })).toBe(0);
    expect(await churnOf(n => ({ password: n }), { captureValues: () => ({ password: "hidden" }) })).toBe(0);
    expect(await churnOf(n => ({ password: n }), { captureValues: { mask: () => { throw new Error("mask"); } } })).toBe(0);
  });

  it("reports slow evaluations, flushes and Effects", () => {
    const slow = [
      { type: "evaluation-completed" as const, timestamp: 0, modelId: 1, modelName: "Counter", attempt: 1, outcome: "commit", durationMs: 20 },
      { type: "evaluation-completed" as const, timestamp: 10_000, modelId: 1, modelName: "Counter", attempt: 1, outcome: "commit", durationMs: 60 },
      { type: "flush-completed" as const, timestamp: 1, durationMs: 17 },
      { type: "effect-executed" as const, timestamp: 2, modelId: 1, hookIndex: 3, phase: "cleanup", durationMs: 40 },
      { type: "evaluation-completed" as const, timestamp: 3, modelId: 1, modelName: "Counter", attempt: 1, outcome: "commit", durationMs: 15.9 },
    ];
    const evaluationsReported = incidentsOf(sessionOf(slow), "slow-evaluation");
    expect(evaluationsReported.map((incident) => incident.severity).sort()).toEqual(["critical", "warning"]);
    const flushAndEffect = incidentsOf(sessionOf(slow), "slow-flush-or-effect");
    expect(flushAndEffect.map((incident) => incident.targetKey).sort()).toEqual(["Model#1:effect#3:cleanup", "flush"]);
    expect(flushAndEffect.find((incident) => incident.hookIndex === 3)!.title).toContain("useEffect #3 cleanup took 40 ms");
  });

  it("reports a causal chain deeper than the threshold", () => {
    const chain = Array.from({ length: 13 }, (_, index) => ({
      type: "signal-invoked" as const,
      timestamp: index,
      modelId: 1,
      signal: index === 0 ? "start" : `step${index}`,
      args: [],
      ...(index === 0 ? {} : { parentOperationId: index }),
    }));
    const [cascade] = incidentsOf(sessionOf(chain), "propagation-cascade");
    expect(cascade).toMatchObject({ unit: "depth", peakValue: 12, sampleOperationIds: [1] });
    expect(incidentsOf(sessionOf(chain.slice(0, 12)), "propagation-cascade")).toEqual([]);
  });

  it("reports instance growth by Model name and duplicate or growing connections", () => {
    const created = Array.from({ length: 60 }, (_, index) => ({
      type: "model-created" as const,
      timestamp: index,
      modelId: 10 + index,
      modelName: "ItemRow",
      initialInput: null,
    }));
    const growth = incidentsOf(sessionOf(created), "instance-growth");
    expect(growth[0]).toMatchObject({ targetKey: "ModelName:ItemRow", peakValue: 60 });
    const withDisposals = [
      ...created,
      ...Array.from({ length: 6 }, (_, index) => ({
        type: "model-disposed" as const,
        timestamp: 100 + index,
        modelId: 10 + index,
        modelName: "ItemRow",
        reason: "explicit",
        lifetimeMs: 1,
        evaluationCount: 1,
        commitCount: 1,
      })),
    ];
    expect(incidentsOf(sessionOf(withDisposals), "instance-growth")).toEqual([]);

    const connection = (connectionId: number): ModelRelation => ({
      kind: "connection",
      connectionId,
      order: connectionId,
      ownerModelId: 1,
      sourceModelId: 1,
      signal: "changed",
      destinationModelId: 2,
      slot: "update",
      status: "active",
    });
    const duplicates = incidentsOf(
      sessionOf([], { models: [model(1, "Source"), model(2, "Target")], relations: [connection(1), connection(2)] }),
      "connection-growth",
    );
    expect(duplicates[0]).toMatchObject({ targetKey: "duplicate:1:changed->2:update", peakValue: 2, completeness: "lower-bound" });
  });
});

describe("anomaly completeness and identity", () => {
  it("marks an incident whose window may have lost evicted events as a lower bound", () => {
    const storm = evaluations(1, 30, 0, 5);
    const exact = incidentsOf(sessionOf(storm), "evaluation-storm")[0]!;
    expect(exact.completeness).toBe("exact");
    const evicted = sessionOf(storm, { firstSequence: 6, drops: [{ kind: "evicted", fromSequence: 1, toSequence: 5, count: 5 }] });
    expect(incidentsOf(evicted, "evaluation-storm")[0]!.completeness).toBe("lower-bound");
  });

  it("marks an incident spanning a paused gap as a lower bound instead of treating the gap as quiet", () => {
    const inputs = [...evaluations(1, 30, 0, 5), ...evaluations(1, 30, 200, 5)];
    const session = sessionOf(inputs);
    const withGap: ExportedInspectionSession = {
      ...session,
      events: session.events.map((event, index) => (index >= 30 ? { ...event, sequence: event.sequence + 10 } : event)),
      drops: [{ kind: "paused", fromSequence: 31, toSequence: 40, count: 10 }],
    };
    const [incident] = incidentsOf(withGap, "evaluation-storm");
    expect(incident!.completeness).toBe("lower-bound");
  });

  it("keeps the incident id of a running incident after its first events are evicted", () => {
    const session = sessionOf(evaluations(1, 40, 0, 5));
    const memo: IncidentIdMemo = new Map();
    const source = (events: readonly InspectionEvent[], drops: readonly DroppedEventRange[]): AnomalyAnalysisSource => ({
      events,
      drops,
      models: [model(1, "Counter")],
      getModel: () => undefined,
      live: true,
      referenceTimestamp: 200,
      relations: [],
      traceForward: (operationId) => ({ rootOperationId: operationId, direction: "forward", nodes: [], edges: [], unobservedBoundaries: [] }),
    });
    const before = analyzeAnomaliesInternal(source(session.events, []), { ruleIds: ["evaluation-storm"] }, memo)[0]!;
    expect(before.incidentId).toBe("evaluation-storm:Model#1:1");
    const after = analyzeAnomaliesInternal(
      source(session.events.slice(10), [{ kind: "evicted", fromSequence: 1, toSequence: 10, count: 10 }]),
      { ruleIds: ["evaluation-storm"] },
      memo,
    )[0]!;
    expect(after.firstSequence).toBe(11);
    expect(after.incidentId).toBe(before.incidentId);
    expect(after.completeness).toBe("lower-bound");
  });

  it("measures an offline session against its export time, however late it is opened", () => {
    const session = sessionOf(
      [{ type: "future-transition", timestamp: 100, modelId: 1, hookIndex: 0, runKey: 1, concurrency: "serial", transition: "started", input: null }],
      { exportedAt: 10_100 },
    );
    const pending = createOfflineInspectionCollector(session).getPendingOperations();
    expect(pending.referenceTimestamp).toBe(10_100);
    expect(pending.live).toBe(false);
    expect(pending.operations[0]).toMatchObject({ kind: "future", elapsedMs: 10_000, stalled: true, completeness: "lower-bound" });
  });

  it("filters by severity, Model and rule, and reports counts by severity", () => {
    const session = sessionOf([...evaluations(1, 70, 0, 1), ...Array.from({ length: 8 }, (_, index) => commit(1, 100 + index, false, 1, 1))]);
    const collector = createOfflineInspectionCollector(session);
    const all = collector.getAnomalies();
    expect(all.countsBySeverity).toEqual({ info: 1, warning: 0, critical: 1 });
    expect(collector.getAnomalies({ minSeverity: "warning" }).incidents.map((incident) => incident.ruleId)).toEqual(["evaluation-storm"]);
    expect(collector.getAnomalies({ modelId: 2 }).incidents).toEqual([]);
    expect(collector.getAnomalies({ thresholds: { evaluationStormCount: 100 } }).incidents.map((incident) => incident.ruleId)).toEqual([
      "wasted-evaluation-streak",
    ]);
  });
});

describe("pending operations", () => {
  it("lists unfinished transactions, external operations and late rejections, and skips disposed Models", () => {
    const session = sessionOf(
      [
        { type: "transaction-started", timestamp: 0, modelId: 1, transactionKey: 7, rootTransactionKey: 7, nested: false, lockedStates: [] },
        { type: "state-enqueued", timestamp: 1, modelId: 1, hookIndex: 0, hookKind: "labelState", payload: 1, disposition: "deferred-transaction", deferredByTransactionKey: 7 },
        { type: "external-operation", timestamp: 2, source: "query", externalId: "a", eventKind: "fetch", label: "load", status: "started" },
        { type: "external-operation", timestamp: 3, source: "query", externalId: "b", eventKind: "note", label: "info" },
        { type: "future-transition", timestamp: 4, modelId: 1, hookIndex: 1, runKey: 1, concurrency: "latest", transition: "late-rejection", input: null, error: "boom" },
        { type: "future-transition", timestamp: 5, modelId: 2, hookIndex: 0, runKey: 1, concurrency: "latest", transition: "started", input: null },
      ],
      { exportedAt: 2000, models: [model(1, "Owner"), model(2, "Gone", "disposed")] },
    );
    const report = createOfflineInspectionCollector(session).getPendingOperations();
    expect(report.operations.map((operation) => operation.kind).sort()).toEqual(["external", "transaction"]);
    expect(report.operations.find((operation) => operation.kind === "transaction")).toMatchObject({
      deferredUpdateCount: 1,
      elapsedMs: 2000,
      stalled: true,
    });
    expect(report.operations.find((operation) => operation.kind === "external")).toMatchObject({ externalId: "a", stalled: false });
    expect(report.lateRejections).toEqual([expect.objectContaining({ modelId: 1, hookIndex: 1, error: "boom" })]);
    expect(createOfflineInspectionCollector(session).getPendingOperations({ onlyStalled: true }).operations.map((operation) => operation.kind)).toEqual([
      "transaction",
    ]);
    const anomalies = createOfflineInspectionCollector(session).getAnomalies().incidents.map((incident) => incident.ruleId).sort();
    expect(anomalies).toEqual(["late-future-rejection", "stalled-transaction"]);
  });

  it.each([100, 2399.8656])("uses the live Hook as the source of truth: a running Future is exact, a finished one is never reported (start %s)", async (timestamp) => {
    const clock = vi.spyOn(performance, "now").mockReturnValue(timestamp);
    let release!: (value: number) => void;
    let outcome!: Promise<unknown>;
    function Loader(): string {
      const future = Behavon.useFuture(() => new Promise<number>((resolve) => { release = resolve; }), { concurrency: "serial" });
      Behavon.useEffect(() => {
        // Observe cancellation even if an assertion exits before release().
        outcome = future.start(undefined).catch((error: unknown) => error);
      }, [future]);
      return future.snapshot().status;
    }
    // The filter drops completion events, so only the live Hook can tell that the run finished.
    const collector = createInspectionCollector({
      filter: (event) => !(event.type === "future-transition" && event.transition === "fulfilled"),
    });
    const loader = Behavon.createModel(Loader, undefined);
    try {
      const modelId = runtimeInspector.getModelId(loader) as number;
      await new Promise((resolve) => setTimeout(resolve, 0));
      const started = collector.getEvents().find((event) => event.type === "future-transition" && event.transition === "started")!;
      const running = collector.getPendingOperations({ referenceTimestamp: started.timestamp + 6000 });
      expect(running.operations).toEqual([
        expect.objectContaining({ kind: "future", modelId, hookIndex: 0, stalled: true, completeness: "exact", queuedRunCount: 0 }),
      ]);
      const elapsed = running.operations[0]!.elapsedMs!;
      if (Number.isInteger(timestamp)) expect(elapsed).toBe(6000);
      else expect(elapsed).toBeCloseTo(6000, 6);
      expect(elapsed).not.toBeCloseTo(5999, 6);
      expect(elapsed).not.toBeCloseTo(6001, 6);
      for (const [elapsedMs, stalled] of [[4999, false], [5000, true]] as const) {
        expect(collector.getPendingOperations({ referenceTimestamp: started.timestamp + elapsedMs }).operations[0]?.stalled).toBe(stalled);
      }
      release(1);
      expect(await outcome).toBe(1);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(collector.getPendingOperations({ referenceTimestamp: started.timestamp + 7000 }).operations).toEqual([]);
    } finally {
      loader.dispose();
      await outcome;
      collector.disconnect();
      clock.mockRestore();
    }
  });
});

describe("anomaly bridge queries", () => {
  it("advertises the query capabilities and validates parameters", () => {
    expect(inspectionQueryCapabilities).toEqual(expect.arrayContaining(["anomalies-v1", "pending-ops-v1"]));
    const collector = createOfflineInspectionCollector(sessionOf(evaluations(1, 25, 0, 10)));
    const report = executeInspectionQuery(collector, "getAnomalies", { ruleIds: ["evaluation-storm"], minSeverity: "warning" }, { allowControl: false }) as {
      readonly incidents: readonly AnomalyIncident[];
    };
    expect(report.incidents).toHaveLength(1);
    expect(() => executeInspectionQuery(collector, "getAnomalies", { minSeverity: "loud" }, { allowControl: false })).toThrow(/minSeverity/);
    const pending = executeInspectionQuery(collector, "getPendingOperations", { onlyStalled: true }, { allowControl: false }) as {
      readonly operations: readonly unknown[];
    };
    expect(pending.operations).toEqual([]);
    expect(JSON.parse(JSON.stringify(report))).toEqual(report);
  });

  it("returns the cached report while the buffer and the reference bucket do not change", () => {
    const collector = createOfflineInspectionCollector(sessionOf(evaluations(1, 25, 0, 10)));
    expect(collector.getAnomalies()).toBe(collector.getAnomalies());
    expect(collector.getAnomalies({ minSeverity: "critical" })).not.toBe(collector.getAnomalies());
  });
});

describe("analysis cache keeps only the current reference bucket (REVIEW-119)", () => {
  const failingSession = (): ExportedInspectionSession => sessionOf([
    ...evaluations(1, 25, 0, 10),
    { type: "evaluation-completed", timestamp: 300, modelId: 1, modelName: "Counter", attempt: 1, outcome: "error", error: { name: "Error", message: "boom" } },
  ]);

  it("does not grow on an idle live buffer while the default bucket advances, and recomputes a past bucket", () => {
    vi.useFakeTimers({ toFake: ["performance", "Date"] });
    const collector = createInspectionCollector();
    try {
      const firstPending = collector.getPendingOperations();
      const firstAnomalies = collector.getAnomalies();
      const firstProfile = collector.getPerformanceProfile();
      const firstReference = firstPending.referenceTimestamp;
      expect(inspectAnalysisCacheSizeForTests(collector)).toBe(3);
      for (let step = 0; step < 2000; step += 1) {
        vi.advanceTimersByTime(100);
        collector.getPendingOperations();
        collector.getAnomalies();
        collector.getPerformanceProfile();
        expect(inspectAnalysisCacheSizeForTests(collector)).toBe(3);
      }
      expect(collector.getPendingOperations({ referenceTimestamp: firstReference })).not.toBe(firstPending);
      expect(collector.getAnomalies({ referenceTimestamp: firstReference })).not.toBe(firstAnomalies);
      // getPerformanceProfile has no reference option; its bucket follows the clock only.
      expect(collector.getPerformanceProfile()).not.toBe(firstProfile);
    } finally {
      collector.disconnect();
      vi.useRealTimers();
    }
  });

  it("does not grow on an offline collector asked for 2,000 buckets, and recomputes a past bucket", () => {
    const collector = createOfflineInspectionCollector(sessionOf(evaluations(1, 25, 0, 10)));
    const firstPending = collector.getPendingOperations({ referenceTimestamp: 0 });
    const firstAnomalies = collector.getAnomalies({ referenceTimestamp: 0 });
    for (let bucket = 1; bucket <= 2000; bucket += 1) {
      collector.getPendingOperations({ referenceTimestamp: bucket * 100 });
      collector.getAnomalies({ referenceTimestamp: bucket * 100 });
      expect(inspectAnalysisCacheSizeForTests(collector)).toBe(2);
    }
    expect(collector.getPendingOperations({ referenceTimestamp: 0 })).not.toBe(firstPending);
    expect(collector.getAnomalies({ referenceTimestamp: 0 })).not.toBe(firstAnomalies);
  });

  it("keeps the result for the same bucket, buffer and options, and keeps different queries and options of one bucket together", () => {
    const collector = createOfflineInspectionCollector(sessionOf(evaluations(1, 25, 0, 10)));
    const all = collector.getAnomalies();
    const critical = collector.getAnomalies({ minSeverity: "critical" });
    const pending = collector.getPendingOperations();
    const stalled = collector.getPendingOperations({ onlyStalled: true });
    const profile = collector.getPerformanceProfile();
    expect(inspectAnalysisCacheSizeForTests(collector)).toBe(5);
    expect(collector.getAnomalies()).toBe(all);
    expect(collector.getAnomalies({ minSeverity: "critical" })).toBe(critical);
    expect(collector.getPendingOperations()).toBe(pending);
    expect(collector.getPendingOperations({ onlyStalled: true })).toBe(stalled);
    expect(collector.getPerformanceProfile()).toBe(profile);
  });

  it("keeps the failure context across bucket changes while the buffer is unchanged, with the nested anomalies entry", () => {
    const collector = createOfflineInspectionCollector(failingSession());
    const failure = collector.getFailureContext();
    expect(failure.totalFailures).toBe(1);
    // The failure context asked for anomalies of the default bucket while it was computed.
    const nested = collector.getAnomalies({ limit: 1000 });
    expect(inspectAnalysisCacheSizeForTests(collector)).toBe(2);
    expect(collector.getFailureContext()).toBe(failure);
    collector.getAnomalies({ referenceTimestamp: 1_000_000 });
    expect(collector.getFailureContext()).toBe(failure);
    expect(collector.getAnomalies({ limit: 1000 })).not.toBe(nested);
  });
});

describe("business-domain threshold calibration (FEAT-026)", () => {
  it("shares a single source of truth for stalled thresholds with getPendingOperations", () => {
    expect(DEFAULT_ANOMALY_THRESHOLDS.stalledFutureMs).toBe(DEFAULT_STALLED_FUTURE_MS);
    expect(DEFAULT_ANOMALY_THRESHOLDS.stalledResourceMs).toBe(DEFAULT_STALLED_RESOURCE_MS);
    expect(DEFAULT_ANOMALY_THRESHOLDS.stalledTransactionMs).toBe(DEFAULT_STALLED_TRANSACTION_MS);
    expect(DEFAULT_ANOMALY_THRESHOLDS.stalledExternalMs).toBe(DEFAULT_STALLED_EXTERNAL_MS);
  });

  it("keeps normal business scenarios (20Hz key-repeat typing, 12-Model dashboard, 50-row paginated grid) warning-free while catching unthrottled 60Hz leaks", () => {
    // 1. 28-char email typing + 20Hz Backspace hold + boolean guard observer (27 unchanged commits)
    const typingEvents: EventInput[] = [
      ...evaluations(1, 20, 0, 52),
      ...Array.from({ length: 20 }, (_, i) => ({
        type: "snapshot-published" as const,
        timestamp: i * 52,
        modelId: 1,
        familyLabel: "draft",
        path: "",
        previousValue: i,
        value: i + 1,
        subscriberCount: 1,
      })),
      ...Array.from({ length: 27 }, (_, i) => commit(2, i * 80, false, false, false)),
      commit(2, 27 * 80, true, false, true),
    ];
    expect(
      createOfflineInspectionCollector(sessionOf(typingEvents, { models: [model(1, "EmailForm"), model(2, "SubmitGuard")] }))
        .getAnomalies({ minSeverity: "warning" }).incidents,
    ).toEqual([]);

    // 2. 12-Model business dashboard (3 flushes/s per Model = 36 flushes/s total)
    const dashboardFlushes: EventInput[] = Array.from({ length: 36 }, (_, i) => ({
      type: "flush-started" as const,
      timestamp: Math.round((i * 1000) / 36),
      scheduledCount: 1,
    }));
    expect(createOfflineInspectionCollector(sessionOf(dashboardFlushes)).getAnomalies({ minSeverity: "warning" }).incidents).toEqual([]);

    // 3. 50-row paginated enterprise table (50 RowModels + 50 row->controller connections)
    const rowModels = [model(1, "GridController"), ...Array.from({ length: 50 }, (_, i) => model(10 + i, "OrderRow"))];
    const rowCreates: EventInput[] = Array.from({ length: 50 }, (_, i) => ({
      type: "model-created" as const,
      timestamp: i,
      modelId: 10 + i,
      modelName: "OrderRow",
      initialInput: null,
    }));
    const rowConnections: ModelRelation[] = Array.from({ length: 50 }, (_, i) => ({
      kind: "connection" as const,
      connectionId: i + 1,
      order: i + 1,
      ownerModelId: 1,
      sourceModelId: 10 + i,
      signal: "select",
      destinationModelId: 1,
      slot: "onSelect",
      status: "active" as const,
    }));
    expect(
      createOfflineInspectionCollector(sessionOf(rowCreates, { models: rowModels, relations: rowConnections }))
        .getAnomalies({ minSeverity: "warning" }).incidents,
    ).toEqual([]);

    // 4. Unthrottled 60Hz pointermove/rAF leaking into a business Model IS caught as critical/warning
    const pointerLeak60Hz: EventInput[] = [
      ...evaluations(1, 60, 0, 1000 / 60),
      ...Array.from({ length: 60 }, (_, i) => ({
        type: "flush-started" as const,
        timestamp: i * (1000 / 60),
        scheduledCount: 1,
      })),
    ];
    const detected = createOfflineInspectionCollector(sessionOf(pointerLeak60Hz)).getAnomalies({ minSeverity: "warning" }).incidents;
    expect(detected.find((inc) => inc.ruleId === "evaluation-storm")?.severity).toBe("critical");
    expect(detected.find((inc) => inc.ruleId === "flush-storm")?.severity).toBe("warning");
  });
});
