/* eslint-disable behavon-hooks/evaluation-purity -- test-only probes retain and intentionally discard Hook results */
import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import type { Model, ModelInstance, Signal, SnapshotRootId, TypedModelRef } from "behavon";
import { waitFor, signalOf } from "../helpers";
import {
  inspectModelInstanceForTests,
  observeModelInstanceCreationForTests,
} from "../../src/internal/model-inspection";
import { inspectSnapshotChannelCountForTests } from "../../src/internal/snapshot-channels";
import { getSnapshotTokenMetadata } from "../../src/internal/snapshot-identities";
import { runtimeInspector } from "behavon/inspector";

async function captureScheduledFailure(action: () => void): Promise<unknown> {
  let surfaced: unknown;
  const originalEmit = process.emit;
  process.emit = ((event: string | symbol, ...args: unknown[]) => {
    if (event !== "uncaughtException") return Reflect.apply(originalEmit, process, [event, ...args]) as boolean;
    const error = args[0];
    surfaced = error;
    return true;
  }) as typeof process.emit;
  try {
    action();
    await Promise.resolve();
  } finally {
    process.emit = originalEmit;
  }
  return surfaced;
}

interface ExportedSurface {
  readonly identity: SnapshotRootId<number>;
  readonly set: Signal<readonly [next: number]>;
}

const exportedSurfacePort = Behavon.createPort<ExportedSurface>({
  identity: Behavon.SnapshotType(),
  set: Behavon.SignalType(),
});

interface IdentityPort {
  readonly identity: SnapshotRootId<number>;
}

const identityPort = Behavon.createPort<IdentityPort>({ identity: Behavon.SnapshotType() });

describe("Model public exports", () => {
  it("retains each Snapshot's first identity when later inputs swap the supplied IDs", async () => {
    interface Pair {
      left: SnapshotRootId<number>;
      right: SnapshotRootId<number>;
    }
    const port = Behavon.createPort<Pair>({
      left: Behavon.SnapshotType(),
      right: Behavon.SnapshotType(),
    });
    const left = Behavon.createId(Behavon.SnapshotType<number>());
    const right = Behavon.createId(Behavon.SnapshotType<number>());
    const Target: Model<boolean, boolean, Pair> = (swap) => {
      Behavon.useExport(port, "left", swap ? right : left);
      Behavon.useExport(port, "right", swap ? left : right);
      return swap;
    };
    const target = Behavon.createModel(Target, false);
    let swapped = false;
    let setInput: ((next: boolean) => void) | undefined;
    function Observer(): undefined {
      [swapped, setInput] = Behavon.useModel(target);
      return undefined;
    }
    const observer = Behavon.createModel(Observer, undefined);
    try {
      expect(target.left).toBe(left);
      expect(target.right).toBe(right);
      setInput?.(true);
      await waitFor(() => swapped);
      expect(target.left).toBe(left);
      expect(target.right).toBe(right);
    } finally {
      observer.dispose();
      target.dispose();
    }
  });

  it("shares one export identity through the direct ref and dependency view", () => {
    let dependencyIdentity: SnapshotRootId<number> | undefined;
    const Target: Model<undefined, number, ExportedSurface> = () => {
      Behavon.useExport(exportedSurfacePort, "identity");
      const [value, setValue] = Behavon.useState(1);
      const set = Behavon.useCallback((next: number) => setValue(next), [setValue]);
      Behavon.useSignal(exportedSurfacePort, "set", set);
      Behavon.useExport(exportedSurfacePort, "set");
      return value;
    };
    const target = Behavon.createModel(Target, undefined);
    function Consumer(): undefined {
      const dependency = Behavon.usePort(target);
      dependencyIdentity = dependency.identity;
      return undefined;
    }
    const consumer = Behavon.createModel(Consumer, undefined);
    expect(dependencyIdentity).toBe(target.identity);
    signalOf(target, "set")(2);
    expect(target.identity).toBe(dependencyIdentity);
    consumer.dispose();
    target.dispose();
    expect(() => target.identity).toThrow(/disposed/);
  });

  it("keeps exports separate from the committed Model output observed by useModel", async () => {
    const Target: Model<number, number, IdentityPort> = (input) => {
      Behavon.useExport(identityPort, "identity");
      return input * 2;
    };
    const target = Behavon.createModel(Target, 2);
    let output = 0;
    let setInput: ((next: number) => void) | undefined;
    function Observer(): undefined {
      [output, setInput] = Behavon.useModel(target);
      return undefined;
    }
    const observer = Behavon.createModel(Observer, undefined);
    const identity = target.identity;
    expect(output).toBe(4);
    setInput?.(3);
    await waitFor(() => output === 6);
    expect(output).toBe(6);
    expect(target.identity).toBe(identity);
    observer.dispose();
    target.dispose();
  });

  it("does not publish a construction candidate and retains committed exports after failed reevaluation", async () => {
    let candidate: object | undefined;
    const stop = observeModelInstanceCreationForTests((ref) => { candidate = ref; });
    try {
      const FailingConstruction: Model<undefined, undefined, IdentityPort> = () => {
        const exported = Behavon.useExport(identityPort, "identity");
        void exported;
        throw new Error("construction failed");
      };
      expect(() => Behavon.createModel(FailingConstruction, undefined)).toThrow("construction failed");
    } finally {
      stop();
    }
    expect(candidate).toBeDefined();
    expect(inspectModelInstanceForTests(candidate as object).exports.size).toBe(0);
    expect(() => (candidate as TypedModelRef<IdentityPort>).identity).toThrow(/disposed/);

    interface StableThenFailPort {
      readonly identity: SnapshotRootId<number>;
      readonly fail: Signal;
    }
    const stableThenFailPort = Behavon.createPort<StableThenFailPort>({
      identity: Behavon.SnapshotType(),
      fail: Behavon.SignalType(),
    });
    const StableThenFail: Model<undefined, undefined, StableThenFailPort> = () => {
      Behavon.useExport(stableThenFailPort, "identity");
      const [fail, setFail] = Behavon.useState(false);
      const failNow = Behavon.useCallback(() => setFail(true), [setFail]);
      Behavon.useSignal(stableThenFailPort, "fail", failNow);
      Behavon.useExport(stableThenFailPort, "fail");
      if (fail) throw new Error("reevaluation failed");
      return undefined;
    };
    const model = Behavon.createModel(StableThenFail, undefined);
    const identity = model.identity;
    expect(await captureScheduledFailure(() => signalOf(model, "fail")())).toEqual(new Error("reevaluation failed"));
    expect(() => model.identity).toThrow(/disposed/);
    expect(identity).toBeDefined();
  });

  it("rejects a non-Port argument, an undeclared name, and a duplicate export", () => {
    function NonPort(): undefined {
      // @ts-expect-error useExport only takes a Port declared with createPort.
      Behavon.useExport(() => ({ value: 1 }));
      return undefined;
    }
    expect(() => Behavon.createModel(NonPort, undefined)).toThrow(
      "Behavon.useExport requires a Port created by Behavon.createPort as its first argument",
    );

    function Undeclared(): undefined {
      // @ts-expect-error The name must be declared in the Port.
      Behavon.useExport(identityPort, "missing");
      return undefined;
    }
    expect(() => Behavon.createModel(Undeclared, undefined)).toThrow("Behavon Port has no declared member 'missing'");

    function Duplicate(): undefined {
      const first = Behavon.useExport(identityPort, "identity");
      const second = Behavon.useExport(identityPort, "identity");
      void first;
      void second;
      return undefined;
    }
    expect(() => Behavon.createModel(Duplicate, undefined)).toThrow(/duplicate public export 'identity'/);
  });

  it("retains the first export through render-phase retries and keeps reflection endpoint-only", () => {
    let seen: SnapshotRootId<number> | undefined;
    const Retry: Model<undefined, number, IdentityPort> = () => {
      const exported = Behavon.useExport(identityPort, "identity");
      const [value, setValue] = Behavon.useState(0);
      if (seen === undefined) seen = exported;
      else expect(exported).toBe(seen);
      if (value === 0) setValue(1);
      return value;
    };
    const model = Behavon.createModel(Retry, undefined) as ModelInstance<undefined, number, IdentityPort>;
    expect(model.identity).toBe(seen);
    expect(Behavon.getInterface(model)).toEqual({ endpoints: [] });
    model.dispose();
  });

  it("rejects direct and dependency export reads during cleanup and after disposal", () => {
    let target: TypedModelRef<IdentityPort>;
    let dependency: { readonly identity: SnapshotRootId<number> } | undefined;
    const cleanupFailures: unknown[] = [];
    const Target: Model<undefined, undefined, IdentityPort> = () => {
      Behavon.useExport(identityPort, "identity");
      Behavon.useEffect(() => () => {
        try {
          target.identity;
        } catch (error: unknown) {
          cleanupFailures.push(error);
        }
        try {
          dependency?.identity;
        } catch (error: unknown) {
          cleanupFailures.push(error);
        }
      }, []);
      return undefined;
    };
    const instance = Behavon.createModel(Target, undefined);
    target = instance;
    function Consumer(): undefined {
      dependency = Behavon.usePort(target);
      return undefined;
    }
    const consumer = Behavon.createModel(Consumer, undefined);
    instance.dispose();
    expect(cleanupFailures).toHaveLength(2);
    for (const failure of cleanupFailures) expect(String(failure)).toMatch(/disposed during .*export lookup 'identity'/);
    expect(() => target.identity).toThrow(/disposed/);
    expect(() => dependency?.identity).toThrow(/disposed/);
    consumer.dispose();
  });

  it("does not leak an uncommitted Signal callback when a later line throws or a same-value update discards", async () => {
    interface AddPort {
      readonly add: Signal<readonly [delta: number]>;
    }
    const addPort = Behavon.createPort<AddPort>({ add: Behavon.SignalType() });
    const calls: string[] = [];
    let modelRef: TypedModelRef<AddPort> | undefined;
    let triggerFail: (() => void) | undefined;
    let triggerSameValue: (() => void) | undefined;
    let seenMidEvalEndpointRecord: unknown;
    let committedEndpointRecord: unknown;

    const Target: Model<undefined, number, AddPort> = () => {
      const [mode, setMode] = Behavon.useState<"ok" | "fail">("ok");
      const [nonce, setNonce] = Behavon.useState(0);
      const token = Behavon.useMemo(() => ({ mode, nonce }), [mode, nonce]);
      const add = Behavon.useCallback((delta: number) => {
        calls.push(`${token.mode}:${delta}`);
      }, [token]);
      Behavon.useSignal(addPort, "add", add);
      Behavon.useExport(addPort, "add");
      const fail = Behavon.useCallback(() => setMode("fail"), [setMode]);
      const sameValue = Behavon.useCallback(() => setNonce((current) => current), [setNonce]);
      triggerFail = fail;
      triggerSameValue = sameValue;
      if (modelRef !== undefined) {
        seenMidEvalEndpointRecord = inspectModelInstanceForTests(modelRef).endpoints.get("add");
      }
      if (mode === "fail") {
        // Committed instance.endpoints must still hold the previous record before commit.
        expect(seenMidEvalEndpointRecord).toBe(committedEndpointRecord);
        throw new Error("late evaluation failure");
      }
      return nonce;
    };

    const model = Behavon.createModel(Target, undefined);
    modelRef = model;
    committedEndpointRecord = inspectModelInstanceForTests(model).endpoints.get("add");
    const committedRecordSnapshot = committedEndpointRecord as { readonly signals: readonly unknown[] };
    const committedVersion = committedRecordSnapshot.signals[0];

    const addSignal = signalOf(model, "add");
    addSignal(1);
    expect(calls).toEqual(["ok:1"]);

    // Same-value update evaluates the body and discards the draft without replacing committed endpoints.
    triggerSameValue?.();
    await Promise.resolve();
    expect(inspectModelInstanceForTests(model).endpoints.get("add")).toBe(committedEndpointRecord);
    expect((inspectModelInstanceForTests(model).endpoints.get("add") as { readonly signals: readonly unknown[] }).signals[0]).toBe(committedVersion);
    addSignal(2);
    expect(calls).toEqual(["ok:1", "ok:2"]);

    // Throwing after useSignal(add, newCb) must never mutate the committed EndpointRecord.
    const failure = await captureScheduledFailure(() => triggerFail?.());
    expect(failure).toEqual(new Error("late evaluation failure"));
    expect(committedRecordSnapshot.signals[0]).toBe(committedVersion);
    expect(seenMidEvalEndpointRecord).toBe(committedEndpointRecord);
    expect(calls).toEqual(["ok:1", "ok:2"]);
    expect(() => addSignal(3)).toThrow(/disposed/);
    expect(calls).toEqual(["ok:1", "ok:2"]);
  });

  it("keeps mid-evaluation export/endpoint lookup isolated to hooks registered so far", async () => {
    interface TwoSignalPort {
      readonly first: Signal;
      readonly second: Signal;
    }
    const twoSignalPort = Behavon.createPort<TwoSignalPort>({
      first: Behavon.SignalType(),
      second: Behavon.SignalType(),
    });
    let modelRef: TypedModelRef<TwoSignalPort> | undefined;
    let midEvalMissingError: unknown;
    let midEvalExportMissingError: unknown;
    let triggerRerender: (() => void) | undefined;

    const Target: Model<undefined, number, TwoSignalPort> = () => {
      const [count, setCount] = Behavon.useState(0);
      if (count > 0 && modelRef !== undefined) {
        try {
          void (modelRef as unknown as Record<string, unknown>).second;
        } catch (error: unknown) {
          midEvalMissingError = error;
        }
        try {
          void modelRef.first;
        } catch (error: unknown) {
          midEvalExportMissingError = error;
        }
      }
      const firstCb = Behavon.useCallback(() => setCount((c) => c + 1), [setCount]);
      triggerRerender = firstCb;
      Behavon.useSignal(twoSignalPort, "first", firstCb);
      Behavon.useExport(twoSignalPort, "first");
      const secondCb = Behavon.useCallback(() => undefined, []);
      Behavon.useSignal(twoSignalPort, "second", secondCb);
      Behavon.useExport(twoSignalPort, "second");
      return count;
    };

    const model = Behavon.createModel(Target, undefined);
    modelRef = model;
    triggerRerender?.();
    await Promise.resolve();
    expect(String(midEvalMissingError)).toMatch(/has no endpoint 'second'/);
    expect(String(midEvalExportMissingError)).toMatch(/has no endpoint 'first'/);
    expect(typeof model.first).toBe("function");
    expect(typeof model.second).toBe("function");
    model.dispose();
  });
});

describe("REVIEW-182: Snapshot exports that omit the identity", () => {
  interface MarkerPort {
    readonly summary: SnapshotRootId<number>;
  }
  const markerPort = Behavon.createPort<MarkerPort>({ summary: Behavon.SnapshotType() });
  const labelNumber = (token: unknown): number => {
    const path = getSnapshotTokenMetadata(token)?.path ?? "";
    const match = /^SnapshotId#(\d+)$/.exec(path);
    if (match === null) throw new Error(`unexpected snapshot label '${path}'`);
    return Number(match[1]);
  };

  it("creates a frozen plain token with no own keys, inside a frozen null-prototype export record", () => {
    let exported: unknown;
    const Target: Model<void, void, MarkerPort> = () => {
      exported = Behavon.useExport(markerPort, "summary");
    };
    const model = Behavon.createModel(Target, undefined);
    try {
      expect(model.summary).toBe(exported);
      expect(Object.isFrozen(exported)).toBe(true);
      expect(Object.getPrototypeOf(exported)).toBe(Object.prototype);
      expect(Reflect.ownKeys(exported as object)).toEqual([]);
      const metadata = getSnapshotTokenMetadata(exported);
      expect(metadata).toMatchObject({ payload: true, root: true });
      expect(metadata?.family.root).toBe(exported);
      expect(metadata?.family.payloads).toEqual([exported]);
      expect(Object.isFrozen(metadata?.family.payloads)).toBe(true);
      expect(metadata?.family.label).toBe(metadata?.path);
      const record = inspectModelInstanceForTests(model as object).hooks.find(
        (hook) => (hook as { kind: string }).kind === "export",
      ) as { value: object } | undefined;
      expect(record).toBeDefined();
      expect(Object.getPrototypeOf(record?.value)).toBeNull();
      expect(Object.isFrozen(record?.value)).toBe(true);
      expect(Object.keys(record?.value as object)).toEqual(["summary"]);
    } finally {
      model.dispose();
    }
  });

  it("draws the export label from the same counter as createId", () => {
    const before = labelNumber(Behavon.createId(Behavon.SnapshotType<number>()));
    let exported: unknown;
    const Target: Model<void, void, MarkerPort> = () => {
      exported = Behavon.useExport(markerPort, "summary");
    };
    const model = Behavon.createModel(Target, undefined);
    try {
      const after = labelNumber(Behavon.createId(Behavon.SnapshotType<number>()));
      expect(labelNumber(exported)).toBe(before + 1);
      expect(after).toBe(before + 2);
    } finally {
      model.dispose();
    }
  });

  it("treats an explicit undefined identity like an omitted one", () => {
    const tokens: unknown[] = [];
    const Omitted: Model<void, void, MarkerPort> = () => {
      const token = Behavon.useExport(markerPort, "summary");
      tokens.push(token);
    };
    const ExplicitUndefined: Model<void, void, MarkerPort> = () => {
      const token = Behavon.useExport(markerPort, "summary", undefined as unknown as SnapshotRootId<number>);
      tokens.push(token);
    };
    const first = Behavon.createModel(Omitted, undefined);
    const second = Behavon.createModel(ExplicitUndefined, undefined);
    try {
      expect(tokens).toHaveLength(2);
      expect(tokens[1]).not.toBe(tokens[0]);
      expect(labelNumber(tokens[1])).toBe(labelNumber(tokens[0]) + 1);
      expect(Object.getPrototypeOf(tokens[1])).toBe(Object.prototype);
      expect(Reflect.ownKeys(tokens[1] as object)).toEqual([]);
      expect(getSnapshotTokenMetadata(tokens[1])).toMatchObject({ payload: true, root: true });
    } finally {
      first.dispose();
      second.dispose();
    }
  });

  it("leaves the Snapshot family count unchanged when the body throws after the export", () => {
    const baseline = inspectSnapshotChannelCountForTests();
    const failure = new Error("body failed after export");
    const Failing: Model<void, void, MarkerPort> = () => {
      Behavon.useExport(markerPort, "summary");
      throw failure;
    };
    expect(() => Behavon.createModel(Failing, undefined)).toThrow(failure);
    expect(inspectSnapshotChannelCountForTests()).toBe(baseline);
  });

  it("reports the export label as the Inspector snapshotPath of the export Hook", () => {
    let exported: unknown;
    const Target: Model<void, void, MarkerPort> = () => {
      exported = Behavon.useExport(markerPort, "summary");
    };
    const model = Behavon.createModel(Target, undefined);
    try {
      const id = runtimeInspector.getModelId(model);
      expect(id).toBeTypeOf("number");
      const hook = runtimeInspector.getModel(id as number)?.hooks.find((entry) => entry.kind === "export");
      expect(hook).toMatchObject({
        kind: "export",
        memberNames: ["summary"],
        exportedKind: "snapshot",
        snapshotPath: getSnapshotTokenMetadata(exported)?.path,
      });
      expect((hook as { snapshotPath?: string }).snapshotPath).toMatch(/^SnapshotId#\d+$/);
    } finally {
      model.dispose();
    }
  });
});
