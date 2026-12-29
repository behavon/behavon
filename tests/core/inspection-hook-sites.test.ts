import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import Behavon, { Fact, createRules, type Model, type Signal, type Slot } from "../../src/index.js";
import {
  connectInspectionBridge,
  createInspectionCollector,
  createOfflineInspectionCollector,
  executeInspectionQuery,
  inspectionQueryCapabilities,
  runtimeInspector,
  type ExportedInspectionSession,
  type GetHookSitesQueryResult,
} from "../../src/inspector.js";
import { isHookSiteTrackingEnabled } from "../../src/internal/runtime-inspection.js";
import { inspectCollectorRetentionForTests } from "../../src/internal/inspection-collector.js";

describe("Hook site lifetime regressions", () => {
  it.each(["zero", "paused", "filtered", "disconnected"] as const)("BUG-237: releases unretained sites after %s disposal", (mode) => {
    const collector = createInspectionCollector({
      maxDisposedModels: mode === "zero" ? 0 : 1,
      filter: mode === "filtered" ? (event) => event.type !== "model-disposed" : undefined,
    });
    const model = Behavon.createModel(() => Behavon.useState(1)[0], undefined);
    const id = runtimeInspector.getModelId(model)!;
    try {
      expect(collector.getHookSites!(id)?.stacks[0]).toContain("inspection-hook-sites.test.ts");
      if (mode === "paused") collector.pause();
      if (mode === "disconnected") collector.disconnect();
      model.dispose();
      collector.resume();
      collector.connect();
      expect(executeInspectionQuery(collector, "inspectModel", { modelId: id })).toMatchObject({ found: false });
      expect(executeInspectionQuery(collector, "getHookSites", { modelId: id })).toMatchObject({ found: false });
      expect(inspectCollectorRetentionForTests(collector).recordedHookSites).toBe(0);
    } finally {
      collector.disconnect();
    }
  });

  it("BUG-237: retains sites only for retained disposed models across reconnect and clear", () => {
    const collector = createInspectionCollector({ maxDisposedModels: 1 });
    const Model = () => Behavon.useState(1)[0];
    const first = Behavon.createModel(Model, undefined);
    const firstId = runtimeInspector.getModelId(first)!;
    const second = Behavon.createModel(Model, undefined);
    const secondId = runtimeInspector.getModelId(second)!;
    try {
      first.dispose();
      expect(collector.getHookSites!(firstId)?.stacks[0]).toContain("inspection-hook-sites.test.ts");
      collector.disconnect();
      collector.connect();
      second.dispose();
      expect(collector.getHookSites!(firstId)).toBeUndefined();
      expect(collector.getHookSites!(secondId)?.stacks[0]).toContain("inspection-hook-sites.test.ts");
      expect(inspectCollectorRetentionForTests(collector).recordedHookSites).toBe(1);
      collector.clear();
      expect(inspectCollectorRetentionForTests(collector).recordedHookSites).toBe(0);
    } finally {
      collector.disconnect();
    }
  });

  it("BUG-238: fills missing sites after repeated failed construction without losing shared sites", () => {
    const collector = createInspectionCollector();
    const instances: { dispose(): void }[] = [];
    let fail = true;
    const Model = () => {
      const [value] = Behavon.useState(1);
      if (fail) throw new Error("construction failed");
      const memo = Behavon.useMemo(() => value + 1, [value]);
      Behavon.useEffect(() => undefined, []);
      return memo;
    };
    try {
      expect(() => Behavon.createModel(Model, undefined)).toThrow("construction failed");
      expect(() => Behavon.createModel(Model, undefined)).toThrow("construction failed");
      fail = false;
      const first = Behavon.createModel(Model, undefined);
      const second = Behavon.createModel(Model, undefined);
      instances.push(first, second);
      const firstId = runtimeInspector.getModelId(first)!;
      const secondId = runtimeInspector.getModelId(second)!;
      const sites = collector.getHookSites!(firstId)!;
      expect(sites.stacks).toHaveLength(3);
      for (const stack of sites.stacks) expect(stack).toContain("inspection-hook-sites.test.ts");
      fail = true;
      expect(() => Behavon.createModel(Model, undefined)).toThrow("construction failed");
      expect(collector.getHookSites!(firstId)?.stacks).toEqual(sites.stacks);
      first.dispose();
      expect(collector.getHookSites!(secondId)?.stacks).toEqual(sites.stacks);
      second.dispose();
      expect(collector.getHookSites!(secondId)?.stacks).toEqual(sites.stacks);
    } finally {
      for (const instance of instances) {
        if (runtimeInspector.getModel(runtimeInspector.getModelId(instance)!) !== undefined) instance.dispose();
      }
      collector.disconnect();
    }
  });
});

describe("FEAT-051: Hook call-site stack capture (core runtime)", () => {
  it("T-1: captures a stack for every public use* Hook in Behavon", () => {
    const collector = createInspectionCollector({ autoConnect: true });
    try {
      const publicHooks = Object.keys(Behavon)
        .filter((k) => k.startsWith("use"))
        .sort();
      expect(publicHooks.length).toBeGreaterThanOrEqual(20);

      const labelStates = Behavon.createId({ count: Behavon.StateType<number>() });
      const snapId = Behavon.createId(Behavon.SnapshotType<number>());
      const resourceType = Behavon.createResource({
        open: async () => ({}),
        close: async () => undefined,
        abort: () => undefined,
      });
      const machineSpec = Behavon.createMachine({
        name: "HookSiteMachine",
        initial: () => ({ op: "idle", args: [] }),
        rules: [],
      });
      const rulesSpec = createRules({
        signals: { tick: {} },
        rules: {
          ping: {
            facts: { t: Fact.take("tick", { count: 1 }) },
            verdict: () => true,
          },
        },
        decisions: {
          act: { rules: ["ping"], resolve: () => ({ consume: [], result: null }) },
        },
      });
      interface ChildPort { readonly tick: Signal<readonly []> }
      const childPort = Behavon.createPort<ChildPort>({
        tick: Behavon.SignalType(),
      });
      const mainPort = Behavon.createPort<{ readonly go: Signal<readonly []>; readonly recv: Slot<readonly []> }>({
        go: Behavon.SignalType(),
        recv: Behavon.SlotType(),
      });

      const ChildModel: Model<undefined, number, ChildPort> = () => {
        const tickCb = Behavon.useCallback(() => undefined, []);
        const emitTick = Behavon.useSignal(childPort, "tick", tickCb);
        Behavon.useExport(childPort, "tick");
        void emitTick;
        return 1;
      };
      const child = Behavon.createModel(ChildModel, undefined);

      const externalListeners = new Set<() => void>();
      let externalValue = 0;

      const AllHooksModel = () => {
        const [s] = Behavon.useState(1);
        const [ls] = Behavon.useLabelState(labelStates.count, 2);
        const [arr] = Behavon.useArrayState([1, 2]);
        const [red] = Behavon.useReducer((v: number, a: number) => v + a, 0);
        const mut = Behavon.useMutable({ ok: true });
        const memo = Behavon.useMemo(() => s + ls + arr.length + red, [s, ls, arr, red]);
        const cb = Behavon.useCallback(() => memo, [memo]);
        Behavon.useEffect(() => undefined, [memo]);
        const ext = Behavon.useSyncExternalStore(
          (listener) => {
            externalListeners.add(listener);
            return () => externalListeners.delete(listener);
          },
          () => externalValue,
        );
        const obs = Behavon.useModel(child);
        const port = Behavon.usePort(child);
        const sig = Behavon.useSignal(mainPort, "go", cb);
        const slot = Behavon.useSlot(mainPort, "recv", cb);
        Behavon.useConnect(sig, slot);
        Behavon.useListen(sig, cb);
        const [snap] = Behavon.useSnapshot(snapId);
        Behavon.useExport(mainPort, "go");
        const fut = Behavon.useFuture(async () => 42, { concurrency: "serial" });
        const res = Behavon.useResource(resourceType, undefined);
        const mach = Behavon.useMachine(machineSpec, undefined);
        const sel = Behavon.useSelection();
        const rules = Behavon.useRules(rulesSpec, { signals: { tick: port.tick } });
        return { mut, ext, obs, snap, fut, res, mach, sel, rules };
      };

      const exercisedHooks = [
        "useArrayState",
        "useCallback",
        "useConnect",
        "useEffect",
        "useExport",
        "useFuture",
        "useLabelState",
        "useListen",
        "useMachine",
        "useMemo",
        "useModel",
        "useMutable",
        "usePort",
        "useReducer",
        "useResource",
        "useRules",
        "useSelection",
        "useSignal",
        "useSlot",
        "useSnapshot",
        "useState",
        "useSyncExternalStore",
      ].sort();
      expect(publicHooks).toEqual(exercisedHooks);

      const m = Behavon.createModel(AllHooksModel, undefined);
      const id = runtimeInspector.getModelId(m)!;
      const inspection = collector.getModel(id)!;
      const sites = collector.getHookSites!(id)!;

      expect(sites.modelId).toBe(id);
      expect(sites.stacks.length).toBe(inspection.hooks.length);
      for (let i = 0; i < inspection.hooks.length; i += 1) {
        const stack = sites.stacks[i];
        const prevHook = i > 0 ? inspection.hooks[i - 1] : undefined;
        if (prevHook?.kind === "rules" && inspection.hooks[i]?.kind === "effect") {
          expect(stack).toBeNull();
          expect(sites.sharedSiteIndices).toContain(i);
          continue;
        }
        expect(typeof stack).toBe("string");
        expect(stack!).toContain("inspection-hook-sites.test.ts");
      }

      m.dispose();
      child.dispose();
    } finally {
      collector.disconnect();
    }
  });

  it("T-2: custom Hooks (1-level & 2-level) and 100 instances of the same Model share recorded stacks", () => {
    const collector = createInspectionCollector({ autoConnect: true });
    try {
      const useStepCount = (initial: number) => {
        const [count, setCount] = Behavon.useState(initial);
        return { count, setCount };
      };
      const useDoubleCount = (initial: number) => {
        const inner = useStepCount(initial);
        return inner;
      };
      const MultiModel = () => {
        const first = useStepCount(1);
        const second = useDoubleCount(2);
        return first.count + second.count;
      };

      const instances = Array.from({ length: 100 }, () => Behavon.createModel(MultiModel, undefined));
      const firstId = runtimeInspector.getModelId(instances[0]!)!;
      const lastId = runtimeInspector.getModelId(instances[99]!)!;
      const firstSites = collector.getHookSites!(firstId)!;
      const lastSites = collector.getHookSites!(lastId)!;

      expect(firstSites.stacks.length).toBe(2);
      expect(firstSites.stacks[0]).toContain("useStepCount");
      expect(firstSites.stacks[1]).toContain("useDoubleCount");
      expect(lastSites.stacks).toEqual(firstSites.stacks);

      for (const inst of instances) inst.dispose();
    } finally {
      collector.disconnect();
    }
  });

  it("T-3: detached runtime does not capture stacks and turns off when collector disconnects", () => {
    expect(isHookSiteTrackingEnabled()).toBe(false);
    const DetachedModel = () => {
      const [x] = Behavon.useState(1);
      return x;
    };
    const m = Behavon.createModel(DetachedModel, undefined);
    const id = runtimeInspector.getModelId(m)!;
    expect(runtimeInspector.getHookSites!(id)?.stacks).toEqual([]);
    m.dispose();

    const collector = createInspectionCollector({ autoConnect: true });
    expect(isHookSiteTrackingEnabled()).toBe(true);
    collector.disconnect();
    expect(isHookSiteTrackingEnabled()).toBe(false);
  });

  it("T-4: pre-attach Model captures stacks on post-attach re-evaluation and retains them after dispose", async () => {
    let setVal!: (v: number) => void;
    const PreAttachModel = () => {
      const [val, set] = Behavon.useState(0);
      setVal = set;
      return val;
    };
    const m = Behavon.createModel(PreAttachModel, undefined);
    const id = runtimeInspector.getModelId(m)!;

    const collector = createInspectionCollector({ autoConnect: true });
    try {
      // Before re-evaluation, no stacks were captured
      expect(collector.getHookSites!(id)?.stacks).toEqual([]);

      // Trigger re-evaluation after collector attached
      setVal(1);
      await Promise.resolve();
      const afterEval = collector.getHookSites!(id)!;
      expect(afterEval.stacks.length).toBe(1);
      expect(afterEval.stacks[0]).toContain("inspection-hook-sites.test.ts");

      // After dispose, collector still retains the recorded hook sites
      m.dispose();
      const afterDispose = collector.getHookSites!(id)!;
      expect(afterDispose.stacks.length).toBe(1);
      expect(afterDispose.stacks[0]).toContain("inspection-hook-sites.test.ts");
    } finally {
      collector.disconnect();
    }
  });

  it("T-5: render-phase retry records stable stacks matching final Hook indices", () => {
    const collector = createInspectionCollector({ autoConnect: true });
    try {
      const RetryModel = () => {
        const [count, setCount] = Behavon.useState(0);
        if (count === 0) setCount(1);
        const doubled = Behavon.useMemo(() => count * 2, [count]);
        return doubled;
      };
      const m = Behavon.createModel(RetryModel, undefined);
      const id = runtimeInspector.getModelId(m)!;
      const sites = collector.getHookSites!(id)!;
      expect(sites.stacks.length).toBe(2);
      expect(sites.stacks[0]).toContain("inspection-hook-sites.test.ts");
      expect(sites.stacks[1]).toContain("inspection-hook-sites.test.ts");
      m.dispose();
    } finally {
      collector.disconnect();
    }
  });

  it("T-6: Error.stackTraceLimit = 0 does not throw or break Model execution", () => {
    const collector = createInspectionCollector({ autoConnect: true });
    const prevLimit = Error.stackTraceLimit;
    try {
      Error.stackTraceLimit = 0;
      const ZeroLimitModel = () => {
        const [x] = Behavon.useState(42);
        return x;
      };
      const m = Behavon.createModel(ZeroLimitModel, undefined);
      const id = runtimeInspector.getModelId(m)!;
      expect(collector.getModel(id)?.output).toBe(42);
      const sites = collector.getHookSites!(id)!;
      expect(sites.stacks.length).toBe(1);
      m.dispose();
    } finally {
      Error.stackTraceLimit = prevLimit;
      collector.disconnect();
    }
  });

  it("T-7: offline collector preserves hookNames and answers getHookSites query", () => {
    const session: ExportedInspectionSession = {
      schemaVersion: 2,
      runtimeId: "offline-rt",
      exportedAt: 1000,
      models: [
        {
          id: 7,
          name: "CartModel",
          status: "active",
          createdAt: 10,
          evaluationCount: 1,
          commitCount: 1,
          scheduled: false,
          evaluating: false,
          hasTerminalError: false,
          discoveredBeforeAttach: false,
        },
      ],
      relations: [],
      events: [],
      drops: [],
      hookNames: {
        "7": ["items", "total", null],
      },
    };
    const offline = createOfflineInspectionCollector(session);
    const result = executeInspectionQuery(offline, "getHookSites", { modelId: 7 }) as GetHookSitesQueryResult;
    expect(result.found).toBe(true);
    expect(result.modelId).toBe(7);
    expect(result.modelName).toBe("CartModel");
    expect(result.stacks).toEqual([]);
    expect(result.names).toEqual(["items", "total", null]);

    const missing = executeInspectionQuery(offline, "getHookSites", { modelId: 999 }) as GetHookSitesQueryResult;
    expect(missing.found).toBe(false);
    expect(missing.names).toEqual([]);
  });

  it("T-8: inspectionQueryCapabilities includes hook-sites-v1 and manual bridge captures hook sites", () => {
    expect(inspectionQueryCapabilities).toContain("hook-sites-v1");
    const bridge = connectInspectionBridge({
      createSocket: () => ({
        readyState: 0,
        send: () => undefined,
        close: () => undefined,
        addEventListener: () => undefined,
      }),
    });
    try {
      expect(isHookSiteTrackingEnabled()).toBe(true);
      const ManualBridgeModel = () => {
        const [count] = Behavon.useState(1);
        return count;
      };
      const m = Behavon.createModel(ManualBridgeModel, undefined);
      const id = runtimeInspector.getModelId(m)!;
      const res = executeInspectionQuery(bridge.collector, "getHookSites", { modelId: id }) as GetHookSitesQueryResult;
      expect(res.found).toBe(true);
      expect(res.stacks.length).toBe(1);
      m.dispose();
    } finally {
      bridge.close();
    }
    expect(isHookSiteTrackingEnabled()).toBe(false);
  });

  it("prod bundle eliminates hook-site capture code", () => {
    const prodPath = path.resolve(process.cwd(), "dist/prod/index.js");
    const prodCode = readFileSync(prodPath, "utf8");
    expect(prodCode).not.toContain("modelHookStacks");
    expect(prodCode).not.toContain("recordModelHookStack");
    expect(prodCode).not.toContain("getHookSites");
  });
});
