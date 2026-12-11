import type { Model, Signal as PortOnlySignal, Slot as PortOnlySlot } from "behavon";
import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import type { Signal, StateSetter } from "behavon";
import {
  inspectModelInstanceForTests,
  inspectRetainedOperationForTests,
} from "../../src/internal/model-inspection";
import {
  inspectMutableStateForTests,
  type MutableStateSubject,
} from "../../src/internal/mutable-observer";
import { inspectSnapshotChannelForTests } from "../../src/internal/snapshot-channels";
import { uniqueChannel, waitFor, signalOf } from "../helpers";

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

describe("self render-phase updates", () => {
  it("progresses construction retry memo and callback caches from the immediately previous attempt", () => {
    const cases = [
      { name: "A to A", dependencies: [0, 0], factoryRuns: 1, finalClosure: "0:0" },
      { name: "A to B to B", dependencies: [0, 1, 1], factoryRuns: 2, finalClosure: "1:1" },
      { name: "A to B to A", dependencies: [0, 1, 0], factoryRuns: 3, finalClosure: "0:2" },
    ] as const;

    for (const retryCase of cases) {
      let factoryRuns = 0;
      const memoValues: Array<Readonly<{ dependency: number; attempt: number }>> = [];
      const callbacks: Array<() => string> = [];

      function Model(): undefined {
        const [attempt, setAttempt] = Behavon.useState(0);
        const dependency = retryCase.dependencies[attempt] as number;
        const memo = Behavon.useMemo(() => {
          // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe counts retry-local memo factory execution
          factoryRuns += 1;
          return { dependency, attempt } as const;
        // eslint-disable-next-line behavon-hooks/exhaustive-deps -- test-only retry cache probe intentionally keys the value only by the selected dependency
        }, [dependency]);
        // eslint-disable-next-line behavon-hooks/exhaustive-deps -- test-only retry cache probe intentionally keys the closure only by the selected dependency
        const callback = Behavon.useCallback(() => `${dependency}:${attempt}`, [dependency]);
        // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe records retry-local identity progression
        memoValues.push(memo);
        // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe records retry-local identity progression
        callbacks.push(callback);
        if (attempt < retryCase.dependencies.length - 1) setAttempt(attempt + 1);
        return undefined;
      }

      const root = Behavon.createModel(Model, undefined);
      expect(factoryRuns, retryCase.name).toBe(retryCase.factoryRuns);
      expect(callbacks.at(-1)?.(), retryCase.name).toBe(retryCase.finalClosure);
      if (retryCase.name === "A to A") {
        expect(memoValues[1]).toBe(memoValues[0]);
        expect(callbacks[1]).toBe(callbacks[0]);
      } else if (retryCase.name === "A to B to B") {
        expect(memoValues[1]).not.toBe(memoValues[0]);
        expect(memoValues[2]).toBe(memoValues[1]);
        expect(callbacks[1]).not.toBe(callbacks[0]);
        expect(callbacks[2]).toBe(callbacks[1]);
      } else {
        expect(memoValues[2]).not.toBe(memoValues[0]);
        expect(memoValues[2]).not.toBe(memoValues[1]);
        expect(callbacks[2]).not.toBe(callbacks[0]);
        expect(callbacks[2]).not.toBe(callbacks[1]);
      }
      root.dispose();
    }
  });

  it("progresses active retry caches without promoting a discarded candidate into the next transaction", async () => {
    const cases = [
      { name: "A to A", dependencies: [0, 0], factoryRuns: 1, finalClosure: "0:-1" },
      { name: "A to B to B", dependencies: [0, 1, 1], factoryRuns: 2, finalClosure: "1:1" },
      { name: "A to B to A", dependencies: [0, 1, 0], factoryRuns: 3, finalClosure: "0:2" },
    ] as const;

    for (const retryCase of cases) {
      let factoryRuns = 0;
      let start: ((attempt: number) => void) | undefined;
      const memoValues: Array<Readonly<{ dependency: number; attempt: number }>> = [];
      const callbacks: Array<() => string> = [];

      function Model(): undefined {
        const [attempt, setAttempt] = Behavon.useState(-1);
        // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe exposes a setter for an active retry transaction
        start = setAttempt;
        const dependency = attempt < 0 ? 0 : retryCase.dependencies[attempt] as number;
        const memo = Behavon.useMemo(() => {
          // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe counts retry-local memo factory execution
          factoryRuns += 1;
          return { dependency, attempt } as const;
        // eslint-disable-next-line behavon-hooks/exhaustive-deps -- test-only retry cache probe intentionally keys the value only by the selected dependency
        }, [dependency]);
        // eslint-disable-next-line behavon-hooks/exhaustive-deps -- test-only retry cache probe intentionally keys the closure only by the selected dependency
        const callback = Behavon.useCallback(() => `${dependency}:${attempt}`, [dependency]);
        // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe records retry-local identity progression
        memoValues.push(memo);
        // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe records retry-local identity progression
        callbacks.push(callback);
        if (attempt >= 0 && attempt < retryCase.dependencies.length - 1) setAttempt(attempt + 1);
        return undefined;
      }

      const root = Behavon.createModel(Model, undefined);
      const committedMemo = memoValues[0];
      const committedCallback = callbacks[0];
      start?.(0);
      await waitFor(() => callbacks.length === retryCase.dependencies.length + 1);
      expect(factoryRuns, retryCase.name).toBe(retryCase.factoryRuns);
      expect(callbacks.at(-1)?.(), retryCase.name).toBe(retryCase.finalClosure);
      if (retryCase.name === "A to A") {
        expect(memoValues[1]).toBe(committedMemo);
        expect(memoValues[2]).toBe(committedMemo);
        expect(callbacks[1]).toBe(committedCallback);
        expect(callbacks[2]).toBe(committedCallback);
      } else if (retryCase.name === "A to B to B") {
        expect(memoValues[2]).not.toBe(committedMemo);
        expect(memoValues[3]).toBe(memoValues[2]);
        expect(callbacks[2]).not.toBe(committedCallback);
        expect(callbacks[3]).toBe(callbacks[2]);
      } else {
        expect(memoValues[3]).not.toBe(committedMemo);
        expect(memoValues[3]).not.toBe(memoValues[2]);
        expect(callbacks[3]).not.toBe(committedCallback);
        expect(callbacks[3]).not.toBe(callbacks[2]);
      }
      root.dispose();
    }

    let phase = "A";
    let update: StateSetter<number> | undefined;
    let leakProbeFactoryRuns = 0;
    const leakProbeMemos: Array<Readonly<{ phase: string }>> = [];
    const leakProbeCallbacks: Array<() => string> = [];

    function LeakProbe(): undefined {
      const [, setTick] = Behavon.useState(0);
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe exposes a setter for independent transactions
      update = setTick;
      const memo = Behavon.useMemo(() => {
        // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe counts candidate memo factories
        leakProbeFactoryRuns += 1;
        return { phase };
      // eslint-disable-next-line behavon-hooks/exhaustive-deps -- test-only candidate cache probe uses an outer phase changed before an independently scheduled evaluation
      }, [phase]);
      // eslint-disable-next-line behavon-hooks/exhaustive-deps -- test-only candidate cache probe uses an outer phase changed before an independently scheduled evaluation
      const callback = Behavon.useCallback(() => phase, [phase]);
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe records candidate memo identity
      leakProbeMemos.push(memo);
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe records candidate callback identity
      leakProbeCallbacks.push(callback);
      return undefined;
    }

    const leakProbeRoot = Behavon.createModel(LeakProbe, undefined);
    const committedMemo = leakProbeMemos[0];
    const committedCallback = leakProbeCallbacks[0];
    phase = "B";
    update?.((value) => value);
    await waitFor(() => leakProbeCallbacks.length === 2);
    expect(leakProbeCallbacks[1]).not.toBe(committedCallback);
    expect(leakProbeCallbacks[1]()).toBe("B");
    phase = "A";
    update?.((value) => value + 1);
    await waitFor(() => leakProbeCallbacks.length === 3);
    expect(leakProbeFactoryRuns).toBe(2);
    expect(leakProbeMemos[2]).toBe(committedMemo);
    expect(leakProbeCallbacks[2]).toBe(committedCallback);
    leakProbeRoot.dispose();
  });

  it("applies updater-enqueued state suffixes once without replaying the processed prefix", () => {
    const evaluations: number[] = [];
    const updaterOrder: string[] = [];

    function Model(): undefined {
      const [value, setValue] = Behavon.useState(0);
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe records evaluation or dispatch behavior outside supported authoring
      evaluations.push(value);
      if (value === 0) {
        setValue((previous) => {
          updaterOrder.push("prefix");
          setValue((suffixPrevious) => {
            updaterOrder.push("suffix");
            return suffixPrevious + 1;
          });
          return previous + 1;
        });
      }
      return undefined;
    }

    const root = Behavon.createModel(Model, undefined);
    expect(evaluations).toEqual([0, 1, 2]);
    expect(updaterOrder).toEqual(["prefix", "suffix"]);
    root.dispose();
  });

  it("discards failed active state suffixes before terminal root cleanup", async () => {
    interface Endpoints {
      readonly start: Signal;
    }

    const failure = new Error("active state retry failed");
    const evaluations: number[] = [];
    const setups: number[] = [];
    let externalUpdaterCalls = 0;

    type ModelPortType = { "start": PortOnlySignal<any> };
    const modelPort = Behavon.createPort<ModelPortType>({ "start": Behavon.SignalType() });
    function Model(): undefined {
      const [value, setValue] = Behavon.useState(0);
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe records evaluation or dispatch behavior outside supported authoring
      evaluations.push(value);
      if (value === 1) setValue((previous) => previous + 1);
      if (value === 2) {
        setValue((previous) => previous + 1);
        throw failure;
      }
      const start = Behavon.useCallback(() => setValue((previous) => {
        externalUpdaterCalls += 1;
        return previous + 1;
      }), [setValue]);
      Behavon.useSignal(modelPort, "start", start);
      Behavon.useExport(modelPort, "start");
      Behavon.useEffect(() => {
        setups.push(value);
      }, [value]);
      return undefined;
    }

    const root = Behavon.createModel((Model as unknown as Model<any, any, ModelPortType>), undefined);
    expect(await captureScheduledFailure(() => signalOf(root, "start")())).toBe(failure);
    await Promise.resolve();
    expect(evaluations).toEqual([0, 1, 2]);
    expect(setups).toEqual([0]);
    expect(externalUpdaterCalls).toBe(1);
    expect(() => Behavon.getInterface(root)).toThrow(/disposed/);
  });

  it("preserves queued external prefix and discards only evaluation-added suffixes on abort for state, reducer, arrayState, and input queues", async () => {
    const stateFailure = new Error("state suffix rollback");
    let stateCell: MutableStateSubject | undefined;
    let reducerCell: MutableStateSubject | undefined;
    let arrayCell: MutableStateSubject | undefined;
    let stateQueueAtCleanup: unknown[] | undefined;
    let reducerQueueAtCleanup: unknown[] | undefined;
    let arrayQueueAtCleanup: unknown[] | undefined;
    let stateStatusAtCleanup: string | undefined;

    const externalStateUpdate = (previous: number): number => previous + 1;
    const renderStateRetry = (previous: number): number => previous + 1;
    const renderStateFail = (previous: number): number => previous + 1;
    const externalReducerAction = 10;
    const renderReducerAction = 20;
    const externalArrayUpdate = (previous: number): number => previous + 5;
    const renderArrayUpdate = (previous: number): number => previous + 1;

    type PortType = { readonly start: PortOnlySignal<[]> };
    const port = Behavon.createPort<PortType>({ start: Behavon.SignalType() });

    function MultiStateModel(): undefined {
      const [value, setValue] = Behavon.useState(0);
      const [sum, dispatch] = Behavon.useReducer((acc: number, delta: number) => acc + delta, 0);
      const [items, setAt] = Behavon.useArrayState([0]);
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe retains internal cells for abort queue inspection
      stateCell = inspectRetainedOperationForTests(setValue).cell as MutableStateSubject;
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe retains internal cells for abort queue inspection
      reducerCell = inspectRetainedOperationForTests(dispatch).cell as MutableStateSubject;
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe retains internal cells for abort queue inspection
      arrayCell = inspectRetainedOperationForTests(setAt).cell as MutableStateSubject;
      if (value === 1) {
        setValue(renderStateRetry);
        dispatch(renderReducerAction);
        setAt([0], renderArrayUpdate);
      }
      if (value === 2 && sum === externalReducerAction + renderReducerAction && items[0] === 6) {
        setValue(renderStateFail);
        dispatch(renderReducerAction);
        setAt([0], renderArrayUpdate);
        throw stateFailure;
      }
      const start = Behavon.useCallback(() => {
        setValue(externalStateUpdate);
        dispatch(externalReducerAction);
        setAt([0], externalArrayUpdate);
      }, [setValue, dispatch, setAt]);
      Behavon.useSignal(port, "start", start);
      Behavon.useExport(port, "start");
      Behavon.useEffect(() => () => {
        stateStatusAtCleanup = inspectMutableStateForTests(stateCell as MutableStateSubject).status;
        stateQueueAtCleanup = [...(stateCell as MutableStateSubject).queue];
        reducerQueueAtCleanup = [...(reducerCell as MutableStateSubject).queue];
        arrayQueueAtCleanup = [...(arrayCell as MutableStateSubject).queue];
      }, []);
      return undefined;
    }

    const root = Behavon.createModel((MultiStateModel as unknown as Model<undefined, undefined, PortType>), undefined);
    expect(await captureScheduledFailure(() => signalOf(root, "start")())).toBe(stateFailure);
    expect(stateStatusAtCleanup).toBe("live");
    expect(stateQueueAtCleanup).toEqual([externalStateUpdate]);
    expect(reducerQueueAtCleanup).toEqual([[externalReducerAction]]);
    expect(arrayQueueAtCleanup).toEqual([{ path: [0], update: externalArrayUpdate }]);

    const inputFailure = new Error("input suffix rollback");
    let inputQueueAtCleanup: unknown[] | undefined;
    let externalInputUpdater: ((previous: unknown) => unknown) | undefined;
    const renderInputUpdater = (previous: unknown): unknown => previous;
    function Target(input: unknown): undefined {
      Behavon.useEffect(() => () => {
        inputQueueAtCleanup = [...inspectModelInstanceForTests(target as object).inputQueue];
      }, []);
      if (typeof input === "function") {
        (input as StateSetter<unknown>)(renderInputUpdater);
        throw inputFailure;
      }
      return undefined;
    }
    const target = Behavon.createModel(Target, undefined);
    let setTargetInput: StateSetter<unknown> | undefined;
    function Consumer(): undefined {
      const [, setInput] = Behavon.useModel(target);
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe exposes external input setter
      setTargetInput = setInput;
      return undefined;
    }
    const consumer = Behavon.createModel(Consumer, undefined);
    externalInputUpdater = () => setTargetInput;
    const surfaced: unknown[] = [];
    const originalEmit = process.emit;
    process.emit = ((event: string | symbol, ...args: unknown[]) => {
      if (event !== "uncaughtException") return Reflect.apply(originalEmit, process, [event, ...args]) as boolean;
      surfaced.push(args[0]);
      return true;
    }) as typeof process.emit;
    try {
      setTargetInput?.(externalInputUpdater);
      await waitFor(() => surfaced.length === 2);
    } finally {
      process.emit = originalEmit;
    }
    expect(surfaced[0]).toBe(inputFailure);
    expect(inputQueueAtCleanup).toEqual([externalInputUpdater]);
    expect(() => Behavon.getInterface(target)).toThrow(/disposed/);
    expect(() => Behavon.getInterface(consumer)).toThrow(/disposed/);
  });

  it("does not reclassify a post-commit Effect update as an evaluation suffix before terminal teardown", async () => {
    interface Endpoints {
      readonly advance: Signal;
    }

    const failure = new Error("effect setup failed after scheduling state");
    const evaluations: Array<readonly [number, number]> = [];

    type ModelPort1Type = { "advance": PortOnlySignal<any> };
    const modelPort1 = Behavon.createPort<ModelPort1Type>({ "advance": Behavon.SignalType() });
    function Model(): undefined {
      const [value, setValue] = Behavon.useState(0);
      const [phase, setPhase] = Behavon.useState(0);
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe records evaluation or dispatch behavior outside supported authoring
      evaluations.push([value, phase]);
      Behavon.useEffect(() => {
        if (phase === 1) {
          setValue(5);
          throw failure;
        }
      }, [phase]);
      const advance = Behavon.useCallback(() => setPhase(1), [setPhase]);
      Behavon.useSignal(modelPort1, "advance", advance);
      Behavon.useExport(modelPort1, "advance");
      return undefined;
    }

    const root = Behavon.createModel((Model as unknown as Model<any, any, ModelPort1Type>), undefined);
    expect(await captureScheduledFailure(() => signalOf(root, "advance")())).toBe(failure);
    await Promise.resolve();
    expect(evaluations).toEqual([[0, 0], [0, 1]]);
    expect(() => root.advance()).toThrow(/disposed/);
    expect(() => root.dispose()).toThrow(/dispose\(\) called more than once/);
  });

  it("does not activate a subscription selected only by a discarded attempt", async () => {
    interface Endpoints {
      readonly advance: Signal;
    }

    const subscriptions = [0, 0, 0];
    const unsubscriptions = [0, 0, 0];
    const subscribeFunctions = subscriptions.map((_count, index) => (_listener: () => void) => {
      subscriptions[index] += 1;
      return () => {
        unsubscriptions[index] += 1;
      };
    });

    type ModelPort2Type = { "advance": PortOnlySignal<any> };
    const modelPort2 = Behavon.createPort<ModelPort2Type>({ "advance": Behavon.SignalType() });
    function Model(): undefined {
      const [phase, setPhase] = Behavon.useState(0);
      if (phase === 1) setPhase(2);
      Behavon.useSyncExternalStore(
        subscribeFunctions[phase] as (listener: () => void) => () => void,
        () => phase,
      );
      const advance = Behavon.useCallback(() => setPhase(1), [setPhase]);
      Behavon.useSignal(modelPort2, "advance", advance);
      Behavon.useExport(modelPort2, "advance");
      return undefined;
    }

    const root = Behavon.createModel((Model as unknown as Model<any, any, ModelPort2Type>), undefined);
    expect(subscriptions).toEqual([1, 0, 0]);
    signalOf(root, "advance")();
    await waitFor(() => subscriptions[2] === 1);
    expect(subscriptions).toEqual([1, 0, 1]);
    expect(unsubscriptions).toEqual([1, 0, 0]);
    root.dispose();
    expect(unsubscriptions).toEqual([1, 0, 1]);
  });

  it("stops unconditional same-value construction updates after 25 attempts and releases candidates", () => {
    const channel = uniqueChannel("render-phase-limit");
    let evaluations = 0;

    function Loop(): undefined {
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe records evaluation or dispatch behavior outside supported authoring
      evaluations += 1;
      const [, setValue] = Behavon.useState(0);
      Behavon.useSnapshot(channel);
      setValue(0);
      return undefined;
    }

    let failure: unknown;
    try {
      Behavon.createModel(Loop, undefined);
    } catch (error: unknown) {
      failure = error;
    }
    expect(failure).toMatchObject({
      message: expect.stringMatching(/Behavon Model#\d+ exceeded 25 render-phase evaluation attempts/),
    });
    const cause = (failure as Error).cause;
    expect(cause).toBeInstanceOf(Error);
    expect((cause as Error).message).toMatch(/Behavon\.useState setter was called while Model#\d+ was being evaluated/);
    expect((cause as Error).stack).toContain("Loop");
    expect(evaluations).toBe(25);
    expect(inspectSnapshotChannelForTests(channel)).toBeUndefined();
  });

  it("applies the same 25-attempt limit to an active Model reevaluation", async () => {
    interface Endpoints {
      readonly enableLoop: Signal;
    }

    let evaluations = 0;
    type ModelPort3Type = { "enableLoop": PortOnlySignal<any> };
    const modelPort3 = Behavon.createPort<ModelPort3Type>({ "enableLoop": Behavon.SignalType() });
    function Model(): undefined {
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe records evaluation or dispatch behavior outside supported authoring
      evaluations += 1;
      const [enabled, setEnabled] = Behavon.useState(false);
      if (enabled) setEnabled(true);
      const enableLoop = Behavon.useCallback(() => setEnabled(true), [setEnabled]);
      Behavon.useSignal(modelPort3, "enableLoop", enableLoop);
      Behavon.useExport(modelPort3, "enableLoop");
      return undefined;
    }

    const root = Behavon.createModel((Model as unknown as Model<any, any, ModelPort3Type>), undefined);
    const failure = await captureScheduledFailure(() => signalOf(root, "enableLoop")());
    expect(failure).toMatchObject({
      message: expect.stringMatching(/Behavon Model#\d+ exceeded 25 render-phase evaluation attempts/),
    });
    const cause = (failure as Error).cause;
    expect(cause).toBeInstanceOf(Error);
    expect((cause as Error).message).toMatch(/Behavon\.useState setter was called while Model#\d+ was being evaluated/);
    expect((cause as Error).stack).toContain("Model");
    expect(evaluations).toBe(26);
    expect(() => Behavon.getInterface(root)).toThrow(/disposed/);
  });

  it("attaches the useModel input setter call site as the cause of the 25-attempt error", async () => {
    let targetEvaluations = 0;
    function Target(input: unknown): undefined {
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe records evaluation or dispatch behavior outside supported authoring
      targetEvaluations += 1;
      if (typeof input === "function") (input as StateSetter<unknown>)(() => input);
      return undefined;
    }
    const target = Behavon.createModel(Target, undefined);
    let setTargetInput: StateSetter<unknown> | undefined;
    function Consumer(): undefined {
      const [, setInput] = Behavon.useModel(target);
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe records evaluation or dispatch behavior outside supported authoring
      setTargetInput = setInput;
      return undefined;
    }
    const consumer = Behavon.createModel(Consumer, undefined);

    // The Target failure is reported once for the Target and once more when the Consumer's useModel
    // rethrows the Target's terminal error, so both reports are collected here.
    const surfaced: unknown[] = [];
    const originalEmit = process.emit;
    process.emit = ((event: string | symbol, ...args: unknown[]) => {
      if (event !== "uncaughtException") return Reflect.apply(originalEmit, process, [event, ...args]) as boolean;
      surfaced.push(args[0]);
      return true;
    }) as typeof process.emit;
    try {
      setTargetInput?.(() => setTargetInput);
      await waitFor(() => surfaced.length === 2);
    } finally {
      process.emit = originalEmit;
    }
    const failure = surfaced[0];
    expect(failure).toMatchObject({
      message: expect.stringMatching(/Behavon Model#\d+ exceeded 25 render-phase evaluation attempts/),
    });
    const cause = (failure as Error).cause;
    expect(cause).toBeInstanceOf(Error);
    expect((cause as Error).message).toMatch(/Behavon\.useModel setter was called while Model#\d+ was being evaluated/);
    expect((cause as Error).stack).toContain("Target");
    expect(surfaced[1]).toBe(failure);
    expect(targetEvaluations).toBe(26);
    expect(() => Behavon.getInterface(target)).toThrow(/disposed/);
    expect(() => Behavon.getInterface(consumer)).toThrow(/disposed/);
  });

  it("keeps hook count enforcement across construction retries", () => {
    function Broken(): undefined {
      const [value, setValue] = Behavon.useState(0);
      if (value === 0) setValue(1);
      // eslint-disable-next-line react-hooks/rules-of-hooks, behavon-hooks/canonical-api, behavon-hooks/exhaustive-deps -- test-only runtime hook-count probe intentionally discards a conditional memo with incomplete dependencies
      if (value === 1) Behavon.useMemo(() => value, []);
      return undefined;
    }

    expect(() => Behavon.createModel(Broken, undefined)).toThrow(
      /Behavon hook count changed in Model#\d+: expected 1, received 2/,
    );
  });

  it("keeps hook order and dependency shape enforcement across construction retries", () => {
    function WrongOrder(): undefined {
      const [value, setValue] = Behavon.useState(0);
      if (value === 0) {
        // eslint-disable-next-line react-hooks/rules-of-hooks, behavon-hooks/canonical-api, behavon-hooks/exhaustive-deps -- test-only runtime hook-order probe intentionally discards a memo with incomplete dependencies
        Behavon.useMemo(() => value, []);
        setValue(1);
      } else {
        // eslint-disable-next-line react-hooks/rules-of-hooks, behavon-hooks/canonical-api, behavon-hooks/exhaustive-deps -- test-only runtime hook-order probe intentionally discards a callback with incomplete dependencies
        Behavon.useCallback(() => value, []);
      }
      return undefined;
    }

    function WrongDependencies(): undefined {
      const [value, setValue] = Behavon.useState(0);
      // eslint-disable-next-line behavon-hooks/canonical-api, behavon-hooks/exhaustive-deps -- test-only dependency-shape probe needs a dynamic list and incomplete branch
      Behavon.useMemo(() => value, value === 0 ? [] : [value]);
      if (value === 0) setValue(1);
      return undefined;
    }

    expect(() => Behavon.createModel(WrongOrder, undefined)).toThrow(
      /Behavon hook order changed in Model#\d+: expected memo, received callback/,
    );
    expect(() => Behavon.createModel(WrongDependencies, undefined)).toThrow(
      /Behavon\.useMemo dependency shape changed in Model#\d+ at hook index 1: expected array\(length 0\), received array\(length 1\)/,
    );
  });
});
