import type { Model, Signal as PortOnlySignal, Slot as PortOnlySlot } from "behavon";
import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import type { Signal, Slot, StateSetter, TypedModelRef } from "behavon";
import { inspectSnapshotChannelForTests } from "../../src/internal/snapshot-channels";
import { uniqueChannel, waitFor, signalOf } from "../helpers";

function captureThrown(trigger: () => void): unknown {
  try {
    trigger();
  } catch (reason: unknown) {
    return reason;
  }
  throw new Error("Expected a synchronous failure");
}

async function captureScheduledFailure(trigger: () => void): Promise<unknown> {
  let surfaced: unknown;
  const originalEmit = process.emit;
  process.emit = ((event: string | symbol, ...args: unknown[]) => {
    if (event !== "uncaughtException") return Reflect.apply(originalEmit, process, [event, ...args]) as boolean;
    const error = args[0];
    surfaced = error;
    return true;
  }) as typeof process.emit;
  try {
    trigger();
    await Promise.resolve();
    // A failed Model ends the Model that observes it one flush later; that report belongs to this capture.
    await Promise.resolve();
    await Promise.resolve();
  } finally {
    process.emit = originalEmit;
  }
  return surfaced;
}

function captureUnhandledRejection(trigger: () => void): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      process.off("unhandledRejection", onUnhandledRejection);
      reject(new Error("Expected an unhandled rejection"));
    }, 1_000);
    const onUnhandledRejection = (reason: unknown): void => {
      setImmediate(() => {
        clearTimeout(timeout);
        process.off("unhandledRejection", onUnhandledRejection);
        resolve(reason);
      });
    };
    process.on("unhandledRejection", onUnhandledRejection);
    try {
      trigger();
    } catch (error: unknown) {
      clearTimeout(timeout);
      process.off("unhandledRejection", onUnhandledRejection);
      reject(error);
    }
  });
}

describe("user-code failure boundaries", () => {
  it("B02 preserves a lazy state initializer failure and aborts construction", () => {
    const failure = new Error("lazy state initializer failed");
    let modelCompleted = false;

    function Broken(): undefined {
      // eslint-disable-next-line behavon-hooks/canonical-api -- initializer-failure probe throws before a state handle can be consumed
      Behavon.useState(() => {
        throw failure;
      });
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe records evaluation or dispatch behavior outside supported authoring
      modelCompleted = true;
      return undefined;
    }

    expect(captureThrown(() => Behavon.createModel(Broken, undefined))).toBe(failure);
    expect(modelCompleted).toBe(false);
  });

  it("B03 preserves a state updater failure without activating the failed evaluation", async () => {
    interface Endpoints {
      readonly fail: Signal;
    }
    const failure = { boundary: "state updater" };
    let evaluations = 0;

    type ModelPortType = { "fail": PortOnlySignal<any> };
    const modelPort = Behavon.createPort<ModelPortType>({ "fail": Behavon.SignalType() });
    function Model(): undefined {
      const [, setValue] = Behavon.useState(0);
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe records evaluation or dispatch behavior outside supported authoring
      evaluations += 1;
      const failBody = Behavon.useCallback(() => {
        setValue(() => {
          throw failure;
        });
      }, [setValue]);
      Behavon.useSignal(modelPort, "fail", failBody);
      Behavon.useExport(modelPort, "fail");
      return undefined;
    }

    const root = Behavon.createModel((Model as unknown as Model<any, any, ModelPortType>), undefined);
    expect(await captureScheduledFailure(() => signalOf(root, "fail")())).toBe(failure);
    expect(evaluations).toBe(1);
    expect(() => Behavon.getInterface(root)).toThrow(/disposed/);
  });

  it("B04 preserves a Model input updater failure without reevaluating the target", async () => {
    const failure = new Error("Child input updater failed");
    let childEvaluations = 0;
    let setInput: StateSetter<number> | undefined;

    function Child(_input: number): undefined {
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe records evaluation or dispatch behavior outside supported authoring
      childEvaluations += 1;
      return undefined;
    }

    const child = Behavon.createModel(Child, 1);
    function Observer(): undefined {
      const [, setter] = Behavon.useModel(child);
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe records evaluation or dispatch behavior outside supported authoring
      setInput = setter;
      return undefined;
    }

    // The setter works only while its observer lives. The child's failure then ends the observer too.
    const observer = Behavon.createModel(Observer, undefined);
    expect(await captureScheduledFailure(() => setInput?.(() => {
      throw failure;
    }))).toBe(failure);
    expect(childEvaluations).toBe(1);
    expect(() => Behavon.getInterface(child)).toThrow(/disposed/);
    expect(() => Behavon.getInterface(observer)).toThrow(/disposed/);
  });

  it("B05 preserves a memo factory failure and the latest successful endpoint registry", async () => {
    interface Endpoints {
      readonly fail: Signal;
      readonly stable: Signal;
    }
    const failure = new Error("memo factory failed");
    let stableCalls = 0;

    type ModelPort1Type = { "fail": PortOnlySignal<any>; "stable": PortOnlySignal<any> };
    const modelPort1 = Behavon.createPort<ModelPort1Type>({ "fail": Behavon.SignalType(), "stable": Behavon.SignalType() });
    function Model(): undefined {
      const [shouldFail, setShouldFail] = Behavon.useState(false);
      // eslint-disable-next-line behavon-hooks/canonical-api -- memo-failure probe needs the factory invocation, not its value
      Behavon.useMemo(() => {
        if (shouldFail) throw failure;
        return 1;
      }, [shouldFail]);
      const failBody = Behavon.useCallback(() => setShouldFail(true), [setShouldFail]);
      Behavon.useSignal(modelPort1, "fail", failBody);
      Behavon.useExport(modelPort1, "fail");
      const stableBody = Behavon.useCallback(() => {
        stableCalls += 1;
      }, []);
      Behavon.useSignal(modelPort1, "stable", stableBody);
      Behavon.useExport(modelPort1, "stable");
      return undefined;
    }

    const root = Behavon.createModel((Model as unknown as Model<any, any, ModelPort1Type>), undefined);
    expect(Behavon.getInterface(root).endpoints.map((entry) => entry.name).sort()).toEqual(["fail", "stable"]);
    signalOf(root, "stable")();
    expect(stableCalls).toBe(1);
    expect(await captureScheduledFailure(() => {
      signalOf(root, "fail")();
      // Until the scheduled re-evaluation runs and fails, the latest successful endpoint registry stays intact.
      expect(Behavon.getInterface(root).endpoints.map((entry) => entry.name).sort()).toEqual(["fail", "stable"]);
      signalOf(root, "stable")();
    })).toBe(failure);
    expect(stableCalls).toBe(2);
    expect(() => Behavon.getInterface(root)).toThrow(/disposed/);
  });

  it("B06 preserves a dependency-list Proxy accessor failure", async () => {
    interface Endpoints {
      readonly fail: Signal;
    }
    const failure = new Error("dependency length failed");

    type ModelPort2Type = { "fail": PortOnlySignal<any> };
    const modelPort2 = Behavon.createPort<ModelPort2Type>({ "fail": Behavon.SignalType() });
    function Model(): undefined {
      const [shouldFail, setShouldFail] = Behavon.useState(false);
      const dependencies = shouldFail
        ? new Proxy([] as unknown[], {
          get(target, property, receiver) {
            if (property === "length") throw failure;
            return Reflect.get(target, property, receiver);
          },
        })
        : [];
      // eslint-disable-next-line behavon-hooks/canonical-api, behavon-hooks/exhaustive-deps -- test-only dependency-access failure probe requires a dynamic dependency object
      Behavon.useMemo(() => 1, dependencies);
      const failBody = Behavon.useCallback(() => setShouldFail(true), [setShouldFail]);
      Behavon.useSignal(modelPort2, "fail", failBody);
      Behavon.useExport(modelPort2, "fail");
      return undefined;
    }

    const root = Behavon.createModel((Model as unknown as Model<any, any, ModelPort2Type>), undefined);
    expect(await captureScheduledFailure(() => signalOf(root, "fail")())).toBe(failure);
    expect(() => Behavon.getInterface(root)).toThrow(/disposed/);
  });

  it("B06 preserves dependency-list length and index accessor failures without reading every", async () => {
    const everyFailure = new Error("dependency every should not be read");
    const lengthFailure = new Error("dependency length failed");
    const indexFailure = new Error("dependency index failed");
    const everyDependencies = new Proxy([0], {
      get(target, property, receiver) {
        if (property === "every") throw everyFailure;
        return Reflect.get(target, property, receiver);
      },
    });

    function createBrokenRoot(mode: "every" | "length" | "index"): TypedModelRef<any> {
      type ModelPort3Type = { "reevaluate": PortOnlySignal<any> };
      const modelPort3 = Behavon.createPort<ModelPort3Type>({ "reevaluate": Behavon.SignalType() });
      function Model(): undefined {
        const [epoch, setEpoch] = Behavon.useState(0);
        const initial = mode === "every" ? everyDependencies : [0];
        const next = mode === "index" && epoch > 0
          ? new Proxy([0], {
            get(target, property, receiver) {
              if (property === "0") throw indexFailure;
              return Reflect.get(target, property, receiver);
            },
          })
          : mode === "length" && epoch > 0
            ? new Proxy([0], {
              get(target, property, receiver) {
                if (property === "length") throw lengthFailure;
                return Reflect.get(target, property, receiver);
              },
            })
            : initial;
        // eslint-disable-next-line behavon-hooks/canonical-api, behavon-hooks/exhaustive-deps -- test-only dependency-access failure probe requires a dynamic dependency object
        Behavon.useMemo(() => 1, next);
        const reevaluateBody = Behavon.useCallback(() => {
          setEpoch((value) => value + 1);
        }, [setEpoch]);
        Behavon.useSignal(modelPort3, "reevaluate", reevaluateBody);
        Behavon.useExport(modelPort3, "reevaluate");
        return undefined;
      }
      return Behavon.createModel((Model as unknown as Model<any, any, ModelPort3Type>), undefined);
    }

    const everyRoot = createBrokenRoot("every");
    try {
      signalOf(everyRoot, "reevaluate")();
      await Promise.resolve();
      expect(() => Behavon.getInterface(everyRoot)).not.toThrow();
    } finally {
      everyRoot.dispose();
    }

    const lengthRoot = createBrokenRoot("length");
    expect(await captureScheduledFailure(() => signalOf(lengthRoot, "reevaluate")())).toBe(lengthFailure);
    expect(() => Behavon.getInterface(lengthRoot)).toThrow(/disposed/);

    const indexRoot = createBrokenRoot("index");
    expect(await captureScheduledFailure(() => signalOf(indexRoot, "reevaluate")())).toBe(indexFailure);
    expect(() => Behavon.getInterface(indexRoot)).toThrow(/disposed/);
  });

  it("B06 does not invoke a custom dependency every method", async () => {
    const failure = new Error("custom dependency every method should not be called");
    let everyCalled = false;
    const dependencies = {
      0: 0,
      length: 1,
      every() {
        everyCalled = true;
        throw failure;
      },
    } as unknown as readonly unknown[];

    type ModelPort4Type = { "reevaluate": PortOnlySignal<any> };
    const modelPort4 = Behavon.createPort<ModelPort4Type>({ "reevaluate": Behavon.SignalType() });
    function Model(): undefined {
      const [, setEpoch] = Behavon.useState(0);
      // eslint-disable-next-line behavon-hooks/canonical-api, behavon-hooks/exhaustive-deps -- test-only dependency-method failure probe requires a dynamic dependency object
      Behavon.useMemo(() => 1, dependencies);
      const reevaluateBody = Behavon.useCallback(() => {
        setEpoch((value) => value + 1);
      }, [setEpoch]);
      Behavon.useSignal(modelPort4, "reevaluate", reevaluateBody);
      Behavon.useExport(modelPort4, "reevaluate");
      return undefined;
    }

    const root = Behavon.createModel((Model as unknown as Model<any, any, ModelPort4Type>), undefined);
    try {
      signalOf(root, "reevaluate")();
      await Promise.resolve();
      expect(everyCalled).toBe(false);
      expect(() => Behavon.getInterface(root)).not.toThrow();
    } finally {
      root.dispose();
    }
  });

  it("B07 preserves a primitive thrown by an ordinary managed callback", () => {
    const failure = Symbol("ordinary callback failure");
    let callback: (() => void) | undefined;

    function Model(): undefined {
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe records evaluation or dispatch behavior outside supported authoring
      callback = Behavon.useCallback(() => {
        throw failure;
      }, []);
      return undefined;
    }

    const root = Behavon.createModel(Model, undefined);
    expect(captureThrown(() => callback?.())).toBe(failure);
    root.dispose();
  });

  it("B08 surfaces an async Signal body rejection through the host with its original reason", async () => {
    interface Endpoints {
      readonly fire: Signal;
    }
    const failure = { boundary: "async Signal body" };

    type ModelPort5Type = { "fire": PortOnlySignal<any> };
    const modelPort5 = Behavon.createPort<ModelPort5Type>({ "fire": Behavon.SignalType() });
    function Model(): undefined {
      const fireBody = Behavon.useCallback(() => Promise.reject(failure), []);
      Behavon.useSignal(modelPort5, "fire", fireBody);
      Behavon.useExport(modelPort5, "fire");
      return undefined;
    }

    const root = Behavon.createModel((Model as unknown as Model<any, any, ModelPort5Type>), undefined);
    expect(await captureUnhandledRejection(() => signalOf(root, "fire")())).toBe(failure);
    root.dispose();
  });

  it("B11 turns a Slot then getter throw into a host rejection without stopping a sibling", async () => {
    const failure = new Error("then getter failed");
    let direct: Slot | undefined;
    let getterCalls = 0;
    let siblingCalls = 0;

    type ModelPort6Type = { "receive": PortOnlySlot<any> };
    const modelPort6 = Behavon.createPort<ModelPort6Type>({ "receive": Behavon.SlotType() });
    function Model(): undefined {
      const receiveBody = Behavon.useCallback(() => Object.defineProperty({}, "then", {
        get(): never {
          getterCalls += 1;
          throw failure;
        },
      }), []);
      const siblingBody = Behavon.useCallback(() => {
        siblingCalls += 1;
      }, []);
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe records evaluation or dispatch behavior outside supported authoring
      direct = Behavon.useSlot(modelPort6, "receive", receiveBody);
      Behavon.useSlot(modelPort6, "receive", siblingBody);
      return undefined;
    }

    const root = Behavon.createModel((Model as unknown as Model<any, any, ModelPort6Type>), undefined);
    let returned: unknown;
    expect(await captureUnhandledRejection(() => {
      returned = direct?.();
    })).toBe(failure);
    expect(returned).toBeUndefined();
    expect(getterCalls).toBe(1);
    expect(siblingCalls).toBe(1);
    root.dispose();
  });

  it("B14 preserves an initial effect setup failure and releases runtime-owned state", () => {
    const channel = uniqueChannel("effect-setup-failure");
    const failure = new Error("effect setup failed");

    function Broken(): undefined {
      Behavon.useSnapshot(channel);
      Behavon.useEffect(() => {
        throw failure;
      }, []);
      return undefined;
    }

    expect(captureThrown(() => Behavon.createModel(Broken, undefined))).toBe(failure);
    expect(inspectSnapshotChannelForTests(channel)).toBeUndefined();
  });

  it("B15 preserves an initial external-store getSnapshot failure without subscribing", () => {
    const failure = new Error("evaluation getSnapshot failed");
    let subscribeCalls = 0;

    function Broken(): undefined {
      Behavon.useSyncExternalStore(
        () => {
          subscribeCalls += 1;
          return () => undefined;
        },
        () => {
          throw failure;
        },
      );
      return undefined;
    }

    expect(captureThrown(() => Behavon.createModel(Broken, undefined))).toBe(failure);
    expect(subscribeCalls).toBe(0);
  });

  it("B15 preserves an active external-store evaluation read failure", async () => {
    interface Endpoints {
      readonly reevaluate: Signal;
    }
    const failure = new Error("active getSnapshot failed");
    let shouldFail = false;

    type ModelPort7Type = { "reevaluate": PortOnlySignal<any> };
    const modelPort7 = Behavon.createPort<ModelPort7Type>({ "reevaluate": Behavon.SignalType() });
    function Model(): undefined {
      const [, setEpoch] = Behavon.useState(0);
      Behavon.useSyncExternalStore(
        () => () => undefined,
        () => {
          if (shouldFail) throw failure;
          return 0;
        },
      );
      const reevaluateBody = Behavon.useCallback(() => {
        setEpoch((value) => value + 1);
      }, [setEpoch]);
      Behavon.useSignal(modelPort7, "reevaluate", reevaluateBody);
      Behavon.useExport(modelPort7, "reevaluate");
      return undefined;
    }

    const root = Behavon.createModel((Model as unknown as Model<any, any, ModelPort7Type>), undefined);
    shouldFail = true;
    expect(await captureScheduledFailure(() => signalOf(root, "reevaluate")())).toBe(failure);
    expect(() => Behavon.getInterface(root)).toThrow(/disposed/);
  });

  it("B16 preserves an initial external-store subscribe failure", () => {
    const failure = new Error("initial subscribe failed");

    function Broken(): undefined {
      Behavon.useSyncExternalStore(
        () => {
          throw failure;
        },
        () => 0,
      );
      return undefined;
    }

    expect(captureThrown(() => Behavon.createModel(Broken, undefined))).toBe(failure);
  });

  it("B17 keeps an initial subscription when the post-subscribe changed-check fails", async () => {
    const failure = new Error("post-subscribe getSnapshot failed");
    let reads = 0;
    let subscribeCalls = 0;
    let unsubscribeCalls = 0;
    const subscribeStore = (): (() => void) => {
      subscribeCalls += 1;
      return () => {
        unsubscribeCalls += 1;
      };
    };

    function Broken(): undefined {
      Behavon.useSyncExternalStore(
        subscribeStore,
        () => {
          // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe records evaluation or dispatch behavior outside supported authoring
          reads += 1;
          if (reads === 2) throw failure;
          return 0;
        },
      );
      return undefined;
    }

    const root = Behavon.createModel(Broken, undefined);
    await waitFor(() => reads >= 3);
    expect(subscribeCalls).toBe(1);
    expect(unsubscribeCalls).toBe(0);
    root.dispose();
    expect(unsubscribeCalls).toBe(1);
  });

  it("B18 schedules evaluation after a store-listener changed-check failure", async () => {
    const failure = new Error("listener getSnapshot failed");
    let current = 0;
    let shouldFail = false;
    let listener: (() => void) | undefined;
    const observed: number[] = [];

    function Model(): undefined {
      const value = Behavon.useSyncExternalStore(
        (nextListener) => {
          listener = nextListener;
          return () => {
            listener = undefined;
          };
        },
        () => {
          if (shouldFail) throw failure;
          return current;
        },
      );
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe records evaluation or dispatch behavior outside supported authoring
      observed.push(value);
      return undefined;
    }

    const root = Behavon.createModel(Model, undefined);
    shouldFail = true;
    expect(() => listener?.()).not.toThrow();
    shouldFail = false;
    current = 1;
    await waitFor(() => observed.at(-1) === 1);
    expect(observed).toEqual([0, 1]);
    root.dispose();
  });

  it("B20 completes terminal disposal when external-store unsubscribe throws", () => {
    const channel = uniqueChannel("unsubscribe-dispose-failure");
    const failure = new Error("unsubscribe failed");

    function Model(): undefined {
      Behavon.useSyncExternalStore(
        () => () => {
          throw failure;
        },
        () => 0,
      );
      Behavon.useSnapshot(channel);
      return undefined;
    }

    const root = Behavon.createModel(Model, undefined);
    expect(captureThrown(() => root.dispose())).toBe(failure);
    expect(() => Behavon.getInterface(root as TypedModelRef<any>)).toThrow(/disposed/);
    expect(inspectSnapshotChannelForTests(channel)).toBeUndefined();
  });

  it("B01 aborts a failed Child construction and releases its provisional owner", () => {
    const channel = uniqueChannel("failed-child-construction");
    const failure = new Error("Child construction failed");

    function BrokenChild(): never {
      Behavon.useSnapshot(channel);
      throw failure;
    }

    expect(captureThrown(() => Behavon.createModel(BrokenChild, undefined))).toBe(failure);
    expect(inspectSnapshotChannelForTests(channel)).toBeUndefined();
  });

  it("B01 terminates an active target after its public input setter triggers reevaluation failure", async () => {
    interface ChildEndpoints {
      readonly ping: Signal;
    }
    const failure = new Error("active Child reevaluation failed");
    let pingCalls = 0;
    const observedStates: number[] = [];
    let setInput: StateSetter<number> | undefined;

    type ChildPortType = { "ping": PortOnlySignal<any> };
    const childPort = Behavon.createPort<ChildPortType>({ "ping": Behavon.SignalType() });
    function Child(input: number): undefined {
      const [state] = Behavon.useState(7);
      const pingBody = Behavon.useCallback(() => {
        pingCalls += 1;
        observedStates.push(state);
      }, [state]);
      Behavon.useSignal(childPort, "ping", pingBody);
      Behavon.useExport(childPort, "ping");
      if (input === 2) throw failure;
      return undefined;
    }

    const child = Behavon.createModel((Child as unknown as Model<any, any, ChildPortType>), 1);
    function Observer(): undefined {
      const [, setter] = Behavon.useModel(child);
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe records evaluation or dispatch behavior outside supported authoring
      setInput = setter;
      return undefined;
    }

    // The setter works only while its observer lives. The child's failure then ends the observer too.
    const observer = Behavon.createModel(Observer, undefined);
    expect(await captureScheduledFailure(() => setInput?.(2))).toBe(failure);
    expect(() => Behavon.getInterface(child)).toThrow(/disposed/);
    expect(() => Behavon.getInterface(observer)).toThrow(/disposed/);
    expect(() => child.ping()).toThrow(/disposed/);
    expect(pingCalls).toBe(0);
    expect(observedStates).toEqual([]);
  });

  it("B22 preserves a primary activation failure across throwing rollback cleanup", () => {
    const channel = uniqueChannel("primary-activation-failure");
    const primary = new Error("primary activation failed");
    const cleanupFailure = new Error("rollback cleanup failed");
    let cleanupCalls = 0;

    function Broken(): undefined {
      Behavon.useSnapshot(channel);
      Behavon.useEffect(() => () => {
        cleanupCalls += 1;
        throw cleanupFailure;
      }, []);
      Behavon.useEffect(() => {
        throw primary;
      }, []);
      return undefined;
    }

    const surfaced = captureThrown(() => Behavon.createModel(Broken, undefined));
    expect(surfaced).toBeInstanceOf(AggregateError);
    expect((surfaced as AggregateError).errors).toEqual([primary, cleanupFailure]);
    expect(cleanupCalls).toBe(1);
    expect(inspectSnapshotChannelForTests(channel)).toBeUndefined();
  });

  it("BUG-035 publishes surviving Model Future transitions even when another Model's commit-phase effect throws", async () => {
    const effectFailure = new Error("sibling effect failed");
    interface FuturePort {
      startWork: Signal<[value: number]>;
    }
    const futurePort = Behavon.createPort<FuturePort>({ startWork: Behavon.SignalType() });
    interface TriggerPort {
      trigger: Signal;
    }
    const triggerPort = Behavon.createPort<TriggerPort>({ trigger: Behavon.SignalType() });

    let promise: Promise<number> | undefined;
    const ModelA: Model<undefined, number, FuturePort> = () => {
      const future = Behavon.useFuture(async (x: number) => x * 2, { concurrency: "serial" });
      const startWork = Behavon.useCallback((value: number) => {
        promise = future.start(value);
      }, [future]);
      Behavon.useSignal(futurePort, "startWork", startWork);
      Behavon.useExport(futurePort, "startWork");
      const snap = future.snapshot();
      return snap.status === "fulfilled" ? snap.value : 0;
    };

    const ModelB: Model<undefined, number, TriggerPort> = () => {
      const [count, setCount] = Behavon.useState(0);
      const trigger = Behavon.useCallback(() => setCount((c) => c + 1), [setCount]);
      Behavon.useSignal(triggerPort, "trigger", trigger);
      Behavon.useExport(triggerPort, "trigger");
      Behavon.useEffect(() => {
        if (count > 0) throw effectFailure;
      }, [count]);
      return count;
    };

    const a = Behavon.createModel(ModelA, undefined);
    const b = Behavon.createModel(ModelB, undefined);

    const scheduledErr = await captureScheduledFailure(() => {
      a.startWork(21);
      b.trigger();
    });
    expect(scheduledErr).toBe(effectFailure);
    await expect(promise).resolves.toBe(42);
    a.dispose();
  });

  it("REVIEW-041 unifies disposal order, snapshot readability during cleanup, and AggregateError reporting across dispose() and commit-phase failure", async () => {
    const chDispose = uniqueChannel("review-041-dispose");
    const chCommit = uniqueChannel("review-041-commit");
    const orderDispose: string[] = [];
    const orderCommit: string[] = [];
    const err1 = new Error("unsubscribe-boom");
    const err2 = new Error("effect-boom");
    const commitErr = new Error("effect-setup-boom");

    function makeModel(channel: ReturnType<typeof uniqueChannel>, log: string[], failSetupOnUpdate: boolean) {
      interface CtrlPort {
        boom: Signal;
      }
      const ctrlPort = Behavon.createPort<CtrlPort>({ boom: Behavon.SignalType() });
      const M: Model<undefined, number, CtrlPort> = () => {
        const [tick, setTick] = Behavon.useState(0);
        const boom = Behavon.useCallback(() => setTick((n) => n + 1), [setTick]);
        Behavon.useSignal(ctrlPort, "boom", boom);
        Behavon.useExport(ctrlPort, "boom");

        const [, publish] = Behavon.useSnapshot(channel);
        Behavon.useEffect(() => {
          publish(tick);
        }, [publish, tick]);
        Behavon.useEffect(() => () => {
          log.push(`effect-cleanup:snapshot=${String(Behavon.getSnapshot(channel)())}`);
          throw err2;
        }, []);
        const subscribe = Behavon.useCallback(
          () => () => {
            log.push(`store-unsub:snapshot=${String(Behavon.getSnapshot(channel)())}`);
            throw err1;
          },
          [],
        );
        const getStoreSnap = Behavon.useCallback(() => 1, []);
        Behavon.useSyncExternalStore(subscribe, getStoreSnap);
        Behavon.useEffect(() => {
          if (failSetupOnUpdate && tick > 0) throw commitErr;
        }, [tick]);
        return tick;
      };
      return M;
    }

    const m1 = Behavon.createModel(makeModel(chDispose, orderDispose, false), undefined);
    const disposeThrown = captureThrown(() => m1.dispose());
    expect(disposeThrown).toBeInstanceOf(AggregateError);
    expect((disposeThrown as AggregateError).errors).toEqual([err1, err2]);
    expect(orderDispose).toEqual([
      "store-unsub:snapshot=0",
      "effect-cleanup:snapshot=0",
    ]);
    expect(inspectSnapshotChannelForTests(chDispose)).toBeUndefined();

    const m2 = Behavon.createModel(makeModel(chCommit, orderCommit, true), undefined);
    const commitThrown = await captureScheduledFailure(() => m2.boom());
    expect(commitThrown).toBeInstanceOf(AggregateError);
    expect((commitThrown as AggregateError).errors).toEqual([commitErr, err1, err2]);
    expect(orderCommit).toEqual([
      "store-unsub:snapshot=1",
      "effect-cleanup:snapshot=1",
    ]);
    expect(inspectSnapshotChannelForTests(chCommit)).toBeUndefined();
  });
});
