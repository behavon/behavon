import { describe, expect, it } from "vitest";
import Behavon, { type Model, type Signal } from "behavon";
import {
  createInspectionCollector,
  createOfflineInspectionCollector,
  executeInspectionQuery,
  inspectionQueryCapabilities,
  runtimeInspector,
  serializeInspectionValue,
  type InspectionCollector,
  type InspectionCollectorOptions,
  type ModelCommittedEvent,
  type ModelCreatedEvent,
  type ValueHistoryResult,
} from "behavon/inspector";
import { createTestDriver } from "behavon/testing";

function history(collector: InspectionCollector, params: Record<string, unknown> = {}) {
  return executeInspectionQuery(collector, "getValueHistory", {
    modelId: 1, path: "output.balance", ...params,
  }) as ValueHistoryResult;
}

// Shaped like exportSession() of a collector that was recording before the Model was created.
function replay(outputs: unknown[]) {
  const created: ModelCreatedEvent = {
    sequence: 0, timestamp: 0, runtimeId: "test", modelId: 1, modelName: "Account",
    operationId: 1, causes: [], type: "model-created", initialInput: 0,
  };
  const commits: ModelCommittedEvent[] = outputs.map((output, index) => ({
    sequence: index + 1, timestamp: index, runtimeId: "test", modelId: 1, modelName: "Account",
    operationId: index + 10, evaluationOperationId: index + 20, causes: [],
    type: "model-committed", input: index, output, previousOutput: outputs[index - 1],
    outputChanged: output !== outputs[index - 1],
  }));
  const session = {
    runtimeId: "test", exportedAt: 10, models: [], relations: [], events: [created, ...commits],
    drops: [],
    recording: {
      revision: 1, interval: 1, state: "recording", includeValues: true, changedAt: 0, source: "app", startedAt: 0,
    } as const,
    recordingIntervals: [[1, 0, outputs.length, 0, null]] as const,
    valuesTransformed: false,
  };
  return createOfflineInspectionCollector(session);
}

describe("getValueHistory", () => {
  it("records the first undefined output once in live and JSON sessions (BUG-236)", async () => {
    const collector = createInspectionCollector();
    const driver = createTestDriver((_input: number) => undefined, 0);
    try {
      driver.setInput(1);
      await driver.step();
      driver.setInput(2);
      await driver.step();
      const options = { modelId: runtimeInspector.getModelId(driver.ref), path: "output", where: { op: "==", value: null } };
      const live = history(collector, options);
      expect(live.rows).toHaveLength(1);
      expect(live.scanned.commitCount).toBe(3);
      expect(live.firstMatch).toBeUndefined();
      const offline = createOfflineInspectionCollector(JSON.parse(JSON.stringify(collector.exportSession())));
      expect(history(offline, options)).toEqual({ ...live, completeness: { ...live.completeness, offline: true } });
    } finally {
      driver.dispose();
      collector.disconnect();
    }
  });
  it("preserves undefined across JSON without duplicate unchanged rows (BUG-236)", () => {
    for (const [value, path] of [[{ balance: undefined }, "output.balance"], [[undefined], "output[0]"], [undefined, "output"]] as const) {
      const serialized = serializeInspectionValue(value);
      const collector = replay([serialized, serialized, serialized]);
      const options = { path, where: { op: "==", value: null } };
      const result = history(collector, options);
      expect(result.rows).toHaveLength(1);
      expect(result.firstMatch).toBeUndefined();
      expect(result.undecidedCommitCount).toBe(3);
      const offline = createOfflineInspectionCollector(JSON.parse(JSON.stringify(collector.exportSession())));
      expect(history(offline, options)).toEqual(result);
    }
    expect(serializeInspectionValue(undefined)).toEqual({ __behavonInspect__: "Undefined" });
    expect(serializeInspectionValue([, undefined, null])).toEqual([
      { __behavonInspect__: "Hole" }, { __behavonInspect__: "Undefined" }, null,
    ]);
    const sparse = replay([serializeInspectionValue([, undefined, null])]);
    expect(history(sparse, { path: "output[0]" }).rows).toEqual([]);
    expect(history(sparse, { path: "output[2]", where: { op: "==", value: null } }).firstMatch?.value).toBeNull();
    expect(history(replay([{ balance: undefined }, { balance: undefined }])).rows).toHaveLength(1);
  });

  it("refreshes merged drops without a retained event (BUG-239)", () => {
    const port = Behavon.createPort<{ ping: Signal<[]> }>({ ping: Behavon.SignalType() });
    function Counter() {
      const ping = Behavon.useCallback(() => {}, []);
      Behavon.useSignal(port, "ping", ping);
      Behavon.useExport(port, "ping");
      return 1;
    }
    const collector = createInspectionCollector({ filter: event => !event.type.startsWith("signal-") });
    const instance = Behavon.createModel<undefined, number, { ping: Signal<[]> }>(Counter, undefined);
    try {
      const options = { modelId: runtimeInspector.getModelId(instance), path: "output" };
      instance.ping();
      const before = history(collector, options);
      const anomalyBefore = collector.getAnomalies({ referenceTimestamp: 100 });
      for (let i = 0; i < 10; i++) instance.ping();
      const after = history(collector, options);
      expect(collector.getDrops()).toHaveLength(1);
      expect(after.completeness.drops[0]?.count).toBe(22);
      expect(before.completeness.drops[0]?.count).toBe(2);
      expect(collector.getAnomalies({ referenceTimestamp: 100 }).droppedEventCount).toBe(22);
      expect(anomalyBefore.droppedEventCount).toBe(2);
      expect(history(collector, options)).toBe(after);
    } finally {
      instance.dispose();
      collector.disconnect();
    }
  });
  it.each([
    { range: { fromSequence: 2 }, selected: 2 },
    { range: { toSequence: 1 }, selected: 1 },
  ])("keeps whole-Model completeness with a $range bound", ({ range, selected }) => {
    const omitted = { __behavonInspect__: "Omitted" };
    const outputs = selected === 2
      ? [omitted, { balance: 20 }]
      : [{ balance: 20 }, omitted];
    const collector = replay(outputs);
    const result = history(collector, { ...range, where: { op: "<", value: 0 } });
    expect(result).toMatchObject({
      scanned: { commitCount: 1, firstSequence: selected, lastSequence: selected },
      undecidedCommitCount: 0,
      completeness: { complete: false, valuesCaptured: false },
    });
    expect(result.rows.map(row => row.sequence)).toEqual(selected === 2 ? [2] : [1]);

    const captured = history(replay([{ balance: 10 }, { balance: 20 }]), range);
    expect(captured).toMatchObject({
      scanned: { commitCount: 1, firstSequence: selected, lastSequence: selected },
      completeness: { complete: true, valuesCaptured: true },
    });
    expect(captured.rows.map(row => row.sequence)).toEqual([selected]);
  });

  it("judges completeness over the whole recording when a range is given", () => {
    const where = { op: "<", value: 0 };
    const whole = replay([10, 20, 30].map(balance => ({ balance })));
    const session = whole.exportSession();
    // Only the previousOutput of the second commit is cut, as when the output object grew in place after its commit.
    const cut = createOfflineInspectionCollector({
      ...session,
      events: session.events.map(event => event.type === "model-committed" && event.sequence === 2
        ? { ...event, previousOutput: { balance: "x…(+1 chars)" } } : event),
    });
    expect(history(cut, { where }).completeness.complete).toBe(false);
    for (const range of [{ fromSequence: 3 }, { toSequence: 1 }, { fromSequence: 2, toSequence: 2 }]) {
      const expected = { scanned: { commitCount: 1 }, undecidedCommitCount: 0 };
      expect(history(cut, { where, ...range })).toMatchObject({ ...expected, completeness: { complete: false } });
      expect(history(whole, { where, ...range })).toMatchObject({ ...expected, completeness: { complete: true } });
    }
  });

  it("keeps the maximum page of escaped string previews below the peer frame limit", () => {
    const collector = replay(Array.from({ length: 2001 }, (_, i) => ({
      balance: String.fromCharCode(i % 2).repeat(200),
    })));
    const result = executeInspectionQuery(collector, "getValueHistory", {
      modelId: 1, path: "output.balance", limit: 2000, order: "newest",
    });
    expect(result.rows).toHaveLength(2000);
    expect(result.rows[0]?.sequence).toBe(2001);
    expect(result.rows.at(-1)?.sequence).toBe(2);
    expect(Buffer.byteLength(JSON.stringify(result))).toBeLessThan(32 * 1024 * 1024);
  });

  it("reports changes and the first match independently of ordering and limit", () => {
    expect(inspectionQueryCapabilities).toContain("value-history-v1");
    const collector = replay([100, 40, -20, -20, 10].map(balance => ({ balance })));
    const where = { op: "<", value: 0 };
    const result = history(collector, { where });
    expect(result.completeness.complete).toBe(true);
    expect(result.rows.map(row => row.value)).toEqual([100, 40, -20, 10]);
    expect(result.rows.map(row => row.matches)).toEqual([false, false, true, false]);
    expect(result.firstMatch).toEqual({ sequence: 3, operationId: 12, value: -20 });
    expect(history(collector, { where })).toBe(result);
    expect(history(collector, { where, limit: 1 })).toMatchObject({
      matchingRowCount: 4, truncated: true, firstMatch: result.firstMatch,
    });
    expect(history(collector, { where, limit: 3, order: "newest" }).rows).toEqual(result.rows.slice(1).reverse());
    expect(history(collector, { where, fromSequence: 4, toSequence: 4 })).toMatchObject({
      rows: [], firstMatch: { sequence: 4, value: -20 },
    });
    expect(history(collector, { path: "input", fromSequence: 3, toSequence: 3 }).rows[0])
      .toMatchObject({ previous: 1, value: 2 });
  });

  it("separates missing keys from truncated, omitted and unsupported values", () => {
    const collector = replay([{}, { balance: "x" }, {}]);
    expect(history(collector).rows.map(row => row.status)).toEqual(["value", "missing"]);
    expect(history(collector, { path: "output.nope" }).rows).toEqual([]);
    const cut = serializeInspectionValue({
      keys: Object.fromEntries(Array.from({ length: 110 }, (_, i) => [i, i])),
      items: Array(150).fill(1), buf: new Uint8Array(200), deep: { a: { b: { c: { d: { e: { f: 1 } } } } } },
    });
    for (const path of ["output.keys.hidden", "output.items[100]", "output.items[150]",
      "output.buf[150]", "output.deep.a.b.c.d.e.f"]) {
      expect(history(replay([cut]), { path, where: { op: "==", value: 1 } })).toMatchObject({
        rows: [{ status: "cut" }], undecidedCommitCount: 1, completeness: { complete: false },
      });
    }
    for (const marker of ["Getter", "Unreadable", "Circular", "Map", "Set", "DataView", "Error", "Date", "RegExp", "ModelRef"]) {
      const result = history(replay([{ balance: { __behavonInspect__: marker, size: 1 } }]), {
        path: "output.balance.size", where: { op: "==", value: 1 },
      });
      expect(result.rows[0]?.status).toBe("unsupported");
      expect(result.undecidedCommitCount).toBe(1);
    }
    expect(history(replay([{ __behavonInspect__: "Omitted" }]))).toMatchObject({
      rows: [], completeness: { valuesCaptured: false, offline: true },
    });
  });

  it("compares recorded structures and full scalars before limiting previews", () => {
    const collector = replay([{ balance: { count: 1 } }, { balance: { count: 1 } }, { balance: { count: 2 } }]);
    expect(history(collector).rows.map(row => row.status)).toEqual(["unsupported", "unsupported"]);
    const value = "x".repeat(300);
    const result = history(replay([{ balance: value }]), { where: { op: "==", value } });
    expect(result.rows[0]?.matches).toBe(true);
    expect(result.rows[0]?.value).toHaveLength(200);
    const strings = ["a", "b"].map(tail => serializeInspectionValue({ balance: "x".repeat(4999) + tail }));
    expect(history(replay(strings)).rows[1]?.status).toBe("cut");
    expect(history(replay([{ balance: -0 }, { balance: 0 }, { balance: "0" }])).matchingRowCount).toBe(2);
  });

  it("rejects invalid paths, conditions, ranges and unknown models", () => {
    const collector = replay([{}]);
    for (const path of ["hooks[0].value", "output.__proto__.x", "output.__behavonTruncatedKeys__", "output." + "x".repeat(507)]) {
      expect(() => history(collector, { path })).toThrow();
    }
    for (const where of [{ op: "=~", value: 0 }, { op: "==", value: {} }, { op: "==", value: NaN }]) {
      expect(() => history(collector, { where })).toThrow();
    }
    expect(() => history(collector, { modelId: 99 })).toThrow();
    expect(() => history(collector, { limit: 2001 })).toThrow();
    expect(() => history(collector, { fromSequence: 2, toSequence: 1 })).toThrow();
  });

  it("keeps previousOutput after eviction and replays the same rows offline", async () => {
    const collector = createInspectionCollector({ maxEvents: 4 });
    type Port = { update: Signal<[value: number]> };
    const port = Behavon.createPort<Port>({ update: Behavon.SignalType() });
    const Account: Model<undefined, { balance: number }, Port> = () => {
      const [balance, setBalance] = Behavon.useState(100);
      const update = Behavon.useCallback((value: number) => setBalance(value), [setBalance]);
      Behavon.useSignal(port, "update", update);
      Behavon.useExport(port, "update");
      return { balance };
    };
    const model = Behavon.createModel(Account, undefined);
    try {
      const modelId = runtimeInspector.getModelId(model);
      const before = history(collector, { modelId });
      model.update(-10);
      await Promise.resolve();
      await Promise.resolve();
      const result = history(collector, { modelId });
      expect(result).not.toBe(before);
      expect(result.completeness.complete).toBe(false);
      expect(result.completeness.drops.length).toBeGreaterThan(0);
      expect(result.rows[0]).toMatchObject({ previous: 100, value: -10 });
      const offline = createOfflineInspectionCollector(JSON.parse(JSON.stringify(collector.exportSession())));
      expect(history(offline, { modelId }).rows).toEqual(result.rows);
    } finally {
      model.dispose();
      collector.disconnect();
    }
  });

  it("does not evaluate conditions on masked or omitted live values", () => {
    for (const captureValues of [false, { mask: () => 0 }] as const) {
      const collector = createInspectionCollector({ captureValues });
      const model = Behavon.createModel(() => ({ balance: -10 }), undefined);
      try {
        const result = history(collector, { modelId: runtimeInspector.getModelId(model), where: { op: "<", value: 0 } });
        expect(result.undecidedCommitCount).toBe(1);
        expect(result.firstMatch).toBeUndefined();
        if (captureValues === false) {
          expect(result.rows).toEqual([]);
          expect(result.completeness.valuesCaptured).toBe(false);
        } else expect(result.rows[0]?.status).toBe("unsupported");
      } finally {
        model.dispose();
        collector.disconnect();
      }
    }
  });

  describe("exported sessions", () => {
    const reopen = (session: unknown) => createOfflineInspectionCollector(JSON.parse(JSON.stringify(session)));
    const record = (
      captureValues: InspectionCollectorOptions["captureValues"],
      run: (collector: InspectionCollector, params: Record<string, unknown>) => void,
    ) => {
      const collector = createInspectionCollector({ captureValues });
      const model = Behavon.createModel(() => ({ balance: -20 }), undefined);
      try {
        run(collector, { modelId: runtimeInspector.getModelId(model), where: { op: "<", value: 0 } });
      } finally {
        model.dispose();
        collector.disconnect();
      }
    };

    it.each([
      ["a mask that hides the match", { mask: () => 0 }],
      ["a mask that invents a match", { mask: () => ({ balance: -1 }) }],
      ["a captureValues function", () => ({ balance: 0 })],
      ["an identity captureValues function", (value: unknown) => value],
    ])("keeps masked and function-captured values undecided after export: %s", (_name, captureValues) => {
      record(captureValues, (collector, params) => {
        const live = history(collector, params);
        const whileRecording = collector.exportSession();
        collector.disconnect();
        const afterStop = collector.exportSession();
        for (const session of [whileRecording, afterStop]) {
          const result = history(reopen(session), params);
          expect(result).toMatchObject({
            rows: [{ status: "unsupported" }], undecidedCommitCount: 1, completeness: { complete: false, offline: true },
          });
          expect(result.rows).toEqual(live.rows);
          expect(result.firstMatch).toBeUndefined();
          expect(session.valuesTransformed).toBe(true);
          expect(reopen(session).exportSession().valuesTransformed).toBe(true);
        }
      });
    });

    it.each([
      ["the default capture", undefined],
      ["serialization limits without a mask", { maxDepth: 3 }],
    ])("stays complete after export with %s", (_name, captureValues) => {
      record(captureValues, (collector, params) => {
        const session = collector.exportSession();
        expect(session.valuesTransformed).toBe(false);
        expect(history(reopen(session), params)).toMatchObject({
          firstMatch: { value: -20 }, undecidedCommitCount: 0, completeness: { complete: true, offline: true },
        });
      });
    });

    it("treats a session without valuesTransformed as incomplete", () => {
      record(undefined, (collector, params) => {
        const { valuesTransformed: _omitted, ...older } = collector.exportSession();
        expect(history(reopen(older), params)).toMatchObject({
          rows: [{ status: "value", value: -20 }], firstMatch: { value: -20 }, undecidedCommitCount: 0,
          completeness: { complete: false, valuesCaptured: true },
        });
      });
    });
  });

  describe("a disposed Model without retained commits", () => {
    const Account = () => ({ balance: 1 });
    const offlineCopy = (collector: InspectionCollector) =>
      createOfflineInspectionCollector(JSON.parse(JSON.stringify(collector.exportSession())));

    it("returns no rows and is incomplete after the buffer evicted its commits, live and exported", () => {
      const collector = createInspectionCollector({ maxEvents: 6 });
      try {
        const model = Behavon.createModel(Account, undefined);
        const modelId = runtimeInspector.getModelId(model)!;
        model.dispose();
        expect(history(collector, { modelId }).rows).toHaveLength(1);
        for (let i = 0; i < 6; i++) Behavon.createModel(() => ({ other: i }), undefined).dispose();
        expect(collector.getRecordedModel(modelId)?.status).toBe("disposed");
        for (const from of [collector, offlineCopy(collector)]) {
          expect(history(from, { modelId })).toMatchObject({
            modelId, modelName: "Account", rows: [], matchingRowCount: 0,
            scanned: { commitCount: 0 }, completeness: { complete: false },
          });
        }
      } finally {
        collector.disconnect();
      }
    });

    it("returns no rows and is complete when its first evaluation failed", () => {
      const collector = createInspectionCollector();
      try {
        const Failing: Model<undefined, { balance: number }> = () => { throw new Error("first evaluation"); };
        expect(() => Behavon.createModel(Failing, undefined)).toThrow("first evaluation");
        const modelId = collector.getEvents().find(event => event.type === "model-created")!.modelId!;
        expect(collector.getRecordedModel(modelId)?.status).toBe("disposed");
        expect(history(collector, { modelId })).toMatchObject({
          modelId, modelName: "Failing", rows: [], scanned: { commitCount: 0 }, completeness: { complete: true },
        });
      } finally {
        collector.disconnect();
      }
    });

    it("rejects it as unknown after Clear removed its summary", () => {
      const collector = createInspectionCollector();
      try {
        const model = Behavon.createModel(Account, undefined);
        const modelId = runtimeInspector.getModelId(model)!;
        model.dispose();
        collector.clear();
        expect(collector.getRecordedModel(modelId)).toBeUndefined();
        expect(() => history(collector, { modelId })).toThrow("Unknown modelId");
      } finally {
        collector.disconnect();
      }
    });
  });

  describe("containers whose equality cannot be proven", () => {
    type Port = { update: Signal<[next: { value: unknown }]> };
    const port = Behavon.createPort<Port>({ update: Behavon.SignalType() });
    const Holder: Model<{ value: unknown }, { value: unknown; tick: object }, Port> = (first) => {
      const [held, setHeld] = Behavon.useState(first);
      const update = Behavon.useCallback((next: { value: unknown }) => setHeld(next), [setHeld]);
      Behavon.useSignal(port, "update", update);
      Behavon.useExport(port, "update");
      return { value: held.value, tick: {} };
    };

    // Commits both values as output, then returns the output.value history after checking that the export agrees.
    async function twoCommits(first: unknown, second: unknown) {
      const collector = createInspectionCollector();
      const model = Behavon.createModel(Holder, { value: first });
      try {
        model.update({ value: second });
        await Promise.resolve();
        await Promise.resolve();
        const params = { modelId: runtimeInspector.getModelId(model), path: "output.value", where: { op: "==", value: 1 } };
        const result = history(collector, params);
        const offline = createOfflineInspectionCollector(JSON.parse(JSON.stringify(collector.exportSession())));
        expect(history(offline, params).rows).toEqual(result.rows);
        expect(result.scanned.commitCount).toBe(2);
        return result;
      } finally {
        model.dispose();
        collector.disconnect();
      }
    }
    const items = (last: number) => [...Array<number>(149).fill(0), last];
    const nested = (leaf: number) => ({ a: { b: { c: { d: { e: { f: leaf } } } } } });
    const unreadable = () => new Proxy({}, { ownKeys() { throw new Error("unreadable"); } });

    it.each<[string, (n: number) => unknown]>([
      ["a cut array", items],
      ["an object with cut keys", n => Object.fromEntries(items(n).map((value, i) => [`k${i}`, value]))],
      ["an object holding a cut array", n => ({ list: items(n) })],
      ["an object cut by depth", nested],
      ["an object holding a cut string", n => ({ body: "x".repeat(5000) + n })],
      ["a Map holding a cut string", n => new Map([["body", "x".repeat(5000) + n]])],
    ])("keeps commits whose container was cut by a serialization limit: %s", async (_name, make) => {
      expect(await twoCommits(make(0), make(1))).toMatchObject({
        rows: [{ status: "cut" }, { status: "cut" }], undecidedCommitCount: 2, completeness: { complete: false },
      });
    });

    it.each<[string, (n: number) => unknown]>([
      ["Getter", n => ({ get count() { return n; } })],
      ["Getter in an array", n => [Object.defineProperty({}, "count", { enumerable: true, get: () => n })]],
      ["Function", n => ({ run: () => n })],
      ["Function in a Map", n => new Map([["run", () => n]])],
      ["Unreadable", () => ({ inner: unreadable() })],
      ["Unreadable at the path", unreadable],
    ])("keeps commits whose equality cannot be proven: %s", async (_name, make) => {
      expect(await twoCommits(make(0), make(1))).toMatchObject({
        rows: [{ status: "unsupported" }, { status: "unsupported" }], undecidedCommitCount: 2,
        completeness: { complete: false },
      });
    });

    const run = () => 0;
    const circular = () => {
      const value: Record<string, unknown> = { count: 1 };
      value.self = value;
      return value;
    };
    it.each<[string, () => unknown]>([
      ["the same function", () => ({ run, "other-key": [run] })],
      ["the same function in a Map", () => new Map([["run", run]])],
      ["equal structures", () => ({ list: [1, { a: "b" }], truncated: true })],
      ["empty objects", () => ({})],
      ["circular objects", circular],
      ["a full typed array", () => new Int32Array([1, 2])],
    ])("still skips commits recorded as equal: %s", async (_name, make) => {
      expect((await twoCommits(make(), make())).rows).toMatchObject([{ status: "unsupported" }]);
    });

    it("compares functions in input with the previous commit", async () => {
      const collector = createInspectionCollector();
      const other = () => 0;
      const Runner: Model<{ run: () => number }, number> = input => input.run();
      const driver = createTestDriver(Runner, { run });
      try {
        for (const next of [run, other]) {
          driver.setInput({ run: next });
          await driver.step();
        }
        const modelId = runtimeInspector.getModelId(driver.ref);
        const result = history(collector, { modelId, path: "input" });
        const commits = collector.getEvents().filter(event => event.type === "model-committed" && event.modelId === modelId);
        expect(result.rows.map(row => row.sequence)).toEqual([commits[0]!.sequence, commits.at(-1)!.sequence]);
        expect(commits).toHaveLength(3);
      } finally {
        driver.dispose();
        collector.disconnect();
      }
    });
  });

  describe("completeness", () => {
    type Port = { update: Signal<[value: number]> };
    const port = Behavon.createPort<Port>({ update: Behavon.SignalType() });
    const Account: Model<undefined, { balance: number }, Port> = () => {
      const [balance, setBalance] = Behavon.useState(-20);
      const update = Behavon.useCallback((value: number) => setBalance(value), [setBalance]);
      Behavon.useSignal(port, "update", update);
      Behavon.useExport(port, "update");
      return { balance };
    };

    async function withAccount(
      recordCreation: boolean,
      run: (context: {
        collector: InspectionCollector;
        set: (value: number) => Promise<void>;
        query: (from?: InspectionCollector) => ValueHistoryResult;
      }) => Promise<void> | void,
    ) {
      const collector = createInspectionCollector({ autoConnect: recordCreation });
      const model = Behavon.createModel(Account, undefined);
      const modelId = runtimeInspector.getModelId(model);
      try {
        await run({
          collector,
          set: async (value) => {
            model.update(value);
            await Promise.resolve();
            await Promise.resolve();
          },
          query: (from = collector) => history(from, { modelId, where: { op: "<", value: -100 } }),
        });
      } finally {
        model.dispose();
        collector.disconnect();
      }
    }
    const exported = (collector: InspectionCollector) =>
      createOfflineInspectionCollector(JSON.parse(JSON.stringify(collector.exportSession())));

    it("is complete while recording a Model created during the recording, live and exported", () =>
      withAccount(true, async ({ collector, set, query }) => {
        await set(7);
        expect(query()).toMatchObject({ scanned: { commitCount: 2 }, undecidedCommitCount: 0, completeness: { complete: true } });
        expect(query(exported(collector))).toMatchObject({
          scanned: { commitCount: 2 }, completeness: { complete: true, offline: true },
        });
      }));

    it("is incomplete when recording never started", () =>
      withAccount(false, ({ collector, query }) => {
        expect(query()).toMatchObject({ scanned: { commitCount: 0 }, completeness: { complete: false } });
        expect(collector.getEvents()).toEqual([]);
      }));

    it("is incomplete when recording started after the Model was created", () =>
      withAccount(false, async ({ collector, set, query }) => {
        collector.connect();
        expect(query().completeness.complete).toBe(false);
        await set(7);
        expect(query()).toMatchObject({ scanned: { commitCount: 1 }, completeness: { complete: false } });
        expect(query(exported(collector)).completeness.complete).toBe(false);
      }));

    it("is incomplete after recording stopped, also when it restarts without a new event", () =>
      withAccount(true, async ({ collector, set, query }) => {
        expect(query().completeness.complete).toBe(true);
        collector.disconnect();
        expect(query().completeness.complete).toBe(false);
        await set(-200);
        expect(query()).toMatchObject({ scanned: { commitCount: 1 }, completeness: { complete: false } });
        expect(query(exported(collector)).completeness.complete).toBe(false);
        collector.connect();
        expect(query().completeness).toMatchObject({ complete: false, recordingIntervals: [expect.anything()] });
        expect(query(exported(collector)).completeness.complete).toBe(false);
      }));

    it("is incomplete while paused, and complete again if nothing was missed", () =>
      withAccount(true, async ({ collector, set, query }) => {
        collector.pause();
        expect(query().completeness.complete).toBe(false);
        collector.resume();
        expect(query().completeness.complete).toBe(true);
        collector.pause();
        await set(-200);
        collector.resume();
        expect(query().completeness.complete).toBe(false);
      }));

    it("is incomplete after Clear removed the creation", () =>
      withAccount(true, async ({ collector, set, query }) => {
        collector.clear();
        expect(query()).toMatchObject({ scanned: { commitCount: 0 }, completeness: { complete: false } });
        await set(7);
        expect(query()).toMatchObject({ scanned: { commitCount: 1 }, completeness: { complete: false } });
      }));
  });
});
