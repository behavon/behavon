import { describe, expect, it, vi } from "vitest";
import Behavon, {
  type ArrayStateDirty,
  type ArrayStateSetter,
  type Model,
  type ModelInstance,
  type Signal,
  type Slot,
  type SnapshotRootId,
  type StateSetter,
  type TypedModelRef,
} from "behavon";
import {
  inspectModelInstanceForTests,
  inspectRetainedOperationForTests,
} from "../../src/internal/model-inspection";
import {
  inspectMutableStateForTests,
  type MutableStateSubject,
} from "../../src/internal/mutable-observer";
import { waitFor } from "../helpers";

function outputOf<T = unknown>(target: object): T {
  return inspectModelInstanceForTests(target).output as T;
}

async function captureScheduledFailure(trigger: () => void): Promise<unknown> {
  let surfaced: unknown;
  const originalEmit = process.emit;
  process.emit = ((event: string | symbol, ...args: unknown[]) => {
    if (event !== "uncaughtException") {
      return Reflect.apply(originalEmit, process, [event, ...args]) as boolean;
    }
    surfaced = args[0];
    return true;
  }) as typeof process.emit;
  try {
    trigger();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  } finally {
    process.emit = originalEmit;
  }
  return surfaced;
}

describe("useArrayState", () => {
  it("initializes 1D, multi-dimensional, ragged, and empty arrays with O(1) initial dirty state", () => {
    let initializerCalls = 0;
    let capturedDirty: ArrayStateDirty | undefined;

    function RaggedModel(): readonly (readonly number[])[] {
      const [grid, , dirty] = Behavon.useArrayState<readonly (readonly number[])[]>(() => {
        // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe counts lazy initializer invocations
        initializerCalls += 1;
        return [[10, 20], [30], []];
      });
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe captures initial dirty handle
      capturedDirty = dirty;
      return grid;
    }

    const ragged = Behavon.createModel(RaggedModel, undefined);
    expect(initializerCalls).toBe(1);
    expect(outputOf(ragged)).toEqual([[10, 20], [30], []]);
    expect(capturedDirty?.isInitial).toBe(true);
    expect(capturedDirty?.isEmpty).toBe(false);
    expect(capturedDirty?.has()).toBe(true);
    expect(capturedDirty?.has(0)).toBe(true);
    expect(capturedDirty?.has(0, 1)).toBe(true);
    expect(capturedDirty?.has(1, 0)).toBe(true);
    expect(capturedDirty?.has(1, 1)).toBe(false);
    expect(capturedDirty?.has(2)).toBe(true);
    expect(capturedDirty?.has(2, 0)).toBe(false);
    expect(capturedDirty?.has(3)).toBe(false);
    expect(capturedDirty?.has(-1)).toBe(false);
    expect(capturedDirty?.has(0.5)).toBe(false);
    expect(capturedDirty?.has(Number.NaN)).toBe(false);
    expect(capturedDirty?.indices()).toEqual([0, 1, 2]);
    expect(capturedDirty?.indices(0)).toEqual([0, 1]);
    expect(capturedDirty?.indices(1)).toEqual([0]);
    expect(capturedDirty?.indices(2)).toEqual([]);
    expect(capturedDirty?.indices(0, 0)).toEqual([]);
    expect(capturedDirty?.indices(9)).toEqual([]);
    expect(capturedDirty?.lengthChanged()).toBe(true);
    expect(capturedDirty?.lengthChanged(0)).toBe(true);
    expect(capturedDirty?.lengthChanged(2)).toBe(true);
    expect(capturedDirty?.lengthChanged(0, 0)).toBe(false);
    expect(capturedDirty?.lengthChanged(9)).toBe(false);
    expect(Object.isFrozen(capturedDirty)).toBe(true);
    expect(Object.isFrozen(capturedDirty?.indices())).toBe(true);
    ragged.dispose();

    let emptyDirty: ArrayStateDirty | undefined;
    function EmptyModel(): readonly number[] {
      const [items, , dirty] = Behavon.useArrayState<readonly number[]>([]);
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe captures empty initial dirty handle
      emptyDirty = dirty;
      return items;
    }

    const empty = Behavon.createModel(EmptyModel, undefined);
    expect(emptyDirty?.isInitial).toBe(true);
    expect(emptyDirty?.isEmpty).toBe(false);
    expect(emptyDirty?.has()).toBe(true);
    expect(emptyDirty?.has(0)).toBe(false);
    expect(emptyDirty?.indices()).toEqual([]);
    expect(emptyDirty?.lengthChanged()).toBe(true);
    empty.dispose();
  });

  it("rejects non-array initializers, preserves error identity, and releases cells on failed construction", () => {
    function NonArrayInitial(): undefined {
      // eslint-disable-next-line behavon-hooks/canonical-api -- test-only invalid reproduction exercises runtime non-array guard
      Behavon.useArrayState("not-an-array" as never);
      return undefined;
    }
    expect(() => Behavon.createModel(NonArrayInitial, undefined)).toThrow(
      "Behavon.useArrayState initial state must be an array",
    );

    function TypedArrayInitial(): undefined {
      // eslint-disable-next-line behavon-hooks/canonical-api -- test-only invalid reproduction exercises runtime TypedArray rejection
      Behavon.useArrayState(new Int32Array([1, 2]) as never);
      return undefined;
    }
    expect(() => Behavon.createModel(TypedArrayInitial, undefined)).toThrow(
      "Behavon.useArrayState initial state must be an array",
    );

    const initFailure = new Error("lazy array initializer failed");
    function FailingInitializer(): undefined {
      // eslint-disable-next-line behavon-hooks/canonical-api -- test-only invalid reproduction verifies error identity before cell registration
      Behavon.useArrayState(() => {
        throw initFailure;
      });
      return undefined;
    }
    expect(() => Behavon.createModel(FailingInitializer, undefined)).toThrow(initFailure);

    function NestedHookInitializer(): undefined {
      // eslint-disable-next-line behavon-hooks/canonical-api -- test-only invalid reproduction verifies nested Hook guard inside lazy initializer
      Behavon.useArrayState(() => {
        // eslint-disable-next-line behavon-hooks/canonical-api, react-hooks/rules-of-hooks -- runtime probe checks nested Hook failure boundary
        Behavon.useState(0);
        return [1];
      });
      return undefined;
    }
    expect(() => Behavon.createModel(NestedHookInitializer, undefined)).toThrow(
      /Behavon\.useState cannot be called inside useArrayState lazy initializer/,
    );

    const afterFailure = new Error("failed after useArrayState");
    let escapedSetAt: ArrayStateSetter<number[]> | undefined;
    let provisionalCell: MutableStateSubject | undefined;
    function FailedAfterMount(): never {
      const [, setAt] = Behavon.useArrayState([1, 2]);
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe captures provisional setter
      escapedSetAt = setAt;
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe captures provisional cell
      provisionalCell = inspectRetainedOperationForTests(setAt).cell as MutableStateSubject;
      throw afterFailure;
    }
    expect(() => Behavon.createModel(FailedAfterMount, undefined)).toThrow(afterFailure);
    expect(inspectMutableStateForTests(provisionalCell as MutableStateSubject).status).toBe("released");
    expect(inspectRetainedOperationForTests(escapedSetAt as Function).cell).toBeUndefined();
    expect(() => escapedSetAt?.([0], 9)).not.toThrow();
  });

  it("tracks 4D hierarchical paths in ascending index order while preserving untouched sibling references", async () => {
    interface CubePort {
      mutate: Signal;
    }
    const cubePort = Behavon.createPort<CubePort>({ mutate: Behavon.SignalType() });

    const initial4D: number[][][][] = [
      [
        [[1, 2], [3, 4]],
        [[5, 6], [7, 8, 9]],
        [
          [10, 11],
          [12, 13, 14, 15],
          [16],
          [17, 18],
          [19, 20, 21, 22, 23, 24],
        ],
      ],
      [
        [[100, 200]],
      ],
    ];

    let latestDirty: ArrayStateDirty | undefined;
    const setterRefs: Function[] = [];

    const CubeModel: Model<undefined, readonly (readonly (readonly (readonly number[])[])[])[], CubePort> = () => {
      const [state, setAt, dirty] = Behavon.useArrayState(initial4D);
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe records latest dirty descriptor
      latestDirty = dirty;
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe records setter identity stability
      setterRefs.push(setAt);

      const mutate = Behavon.useCallback(() => {
        // Intentionally out of ascending order (4 before 1) to verify sorted indices.
        setAt([0, 2, 4, 5], 240);
        setAt([0, 2, 1, 3], (prev) => prev + 100);
      }, [setAt]);
      Behavon.useSignal(cubePort, "mutate", mutate);
      Behavon.useExport(cubePort, "mutate");

      return state;
    };

    const cube = Behavon.createModel(CubeModel, undefined);
    const before = outputOf<number[][][][]>(cube as object);
    cube.mutate();
    await waitFor(() => outputOf<number[][][][]>(cube as object)[0]?.[2]?.[4]?.[5] === 240);

    const after = outputOf<number[][][][]>(cube as object);
    expect(setterRefs[1]).toBe(setterRefs[0]);
    expect(after[0][2][1][3]).toBe(115);
    expect(after[0][2][4][5]).toBe(240);

    // Untouched subtrees keep exact reference identity.
    expect(after[1]).toBe(before[1]);
    expect(after[0][0]).toBe(before[0][0]);
    expect(after[0][1]).toBe(before[0][1]);
    expect(after[0][2][0]).toBe(before[0][2][0]);
    expect(after[0][2][2]).toBe(before[0][2][2]);
    expect(after[0][2][3]).toBe(before[0][2][3]);

    expect(latestDirty?.isInitial).toBe(false);
    expect(latestDirty?.isEmpty).toBe(false);
    expect(latestDirty?.has()).toBe(true);
    expect(latestDirty?.has(0)).toBe(true);
    expect(latestDirty?.has(0, 2)).toBe(true);
    expect(latestDirty?.has(0, 2, 1)).toBe(true);
    expect(latestDirty?.has(0, 2, 1, 3)).toBe(true);
    expect(latestDirty?.has(0, 2, 4, 5)).toBe(true);
    expect(latestDirty?.has(0, 1)).toBe(false);
    expect(latestDirty?.has(1)).toBe(false);

    expect(latestDirty?.indices()).toEqual([0]);
    expect(latestDirty?.indices(0)).toEqual([2]);
    expect(latestDirty?.indices(0, 2)).toEqual([1, 4]);
    expect(latestDirty?.indices(0, 2, 1)).toEqual([3]);
    expect(latestDirty?.indices(0, 2, 4)).toEqual([5]);
    expect(latestDirty?.indices(1)).toEqual([]);
    expect(latestDirty?.lengthChanged()).toBe(false);
    expect(latestDirty?.lengthChanged(0, 2)).toBe(false);

    cube.dispose();
  });

  it("restores committed references and skips commit on A -> B -> A cancellation, NaN, and function elements", async () => {
    interface OpsPort {
      cancelOut: Signal;
      sameNaN: Signal;
      flipZero: Signal;
      replaceFn: Signal;
    }
    const opsPort = Behavon.createPort<OpsPort>({
      cancelOut: Behavon.SignalType(),
      sameNaN: Behavon.SignalType(),
      flipZero: Behavon.SignalType(),
      replaceFn: Behavon.SignalType(),
    });

    const fnA = () => 1;
    const fnB = () => 2;
    let effectRuns = 0;
    let latestDirty: ArrayStateDirty | undefined;

    const OpsModel: Model<
      undefined,
      {
        readonly grid: readonly (readonly number[])[];
        readonly specials: readonly number[];
        readonly handlers: readonly (() => number)[];
      },
      OpsPort
    > = () => {
      const [grid, setGridAt, gridDirty] = Behavon.useArrayState([[1, 2], [3, 4]]);
      const [specials, setSpecialAt, specialDirty] = Behavon.useArrayState([Number.NaN, +0]);
      const [handlers, setHandlerAt] = Behavon.useArrayState<Array<() => number>>([fnA]);

      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe captures special dirty state
      latestDirty = specialDirty;

      Behavon.useEffect(() => {
        effectRuns += 1;
      }, [grid, gridDirty, handlers, specialDirty, specials]);

      const cancelOut = Behavon.useCallback(() => {
        setGridAt([0, 1], 99);
        setGridAt([0, 1], (prev) => prev - 97);
      }, [setGridAt]);
      Behavon.useSignal(opsPort, "cancelOut", cancelOut);
      Behavon.useExport(opsPort, "cancelOut");

      const sameNaN = Behavon.useCallback(() => {
        setSpecialAt([0], Number.NaN);
      }, [setSpecialAt]);
      Behavon.useSignal(opsPort, "sameNaN", sameNaN);
      Behavon.useExport(opsPort, "sameNaN");

      const flipZero = Behavon.useCallback(() => {
        const negativeZeroIndex = -0;
        setSpecialAt([negativeZeroIndex], Number.NaN);
        setSpecialAt([1], -0);
      }, [setSpecialAt]);
      Behavon.useSignal(opsPort, "flipZero", flipZero);
      Behavon.useExport(opsPort, "flipZero");

      const replaceFn = Behavon.useCallback(() => {
        setHandlerAt([0], () => fnB);
      }, [setHandlerAt]);
      Behavon.useSignal(opsPort, "replaceFn", replaceFn);
      Behavon.useExport(opsPort, "replaceFn");

      const view = Behavon.useMemo(
        () => ({ grid, specials, handlers }),
        [grid, handlers, specials],
      );
      return view;
    };

    const instance = Behavon.createModel(OpsModel, undefined);
    const initialGrid = outputOf<{ readonly grid: readonly (readonly number[])[] }>(instance as object).grid;
    expect(effectRuns).toBe(1);

    instance.cancelOut();
    await Promise.resolve();
    await Promise.resolve();
    expect(effectRuns).toBe(1);
    expect(outputOf<{ readonly grid: readonly (readonly number[])[] }>(instance as object).grid).toBe(initialGrid);

    instance.sameNaN();
    await Promise.resolve();
    await Promise.resolve();
    expect(effectRuns).toBe(1);

    instance.flipZero();
    await waitFor(() => Object.is(
      outputOf<{ readonly specials: readonly number[] }>(instance as object).specials[1],
      -0,
    ));
    expect(effectRuns).toBe(2);
    expect(latestDirty?.indices()).toEqual([1]);
    expect(latestDirty?.has(0)).toBe(false);

    instance.replaceFn();
    await waitFor(() =>
      outputOf<{ readonly handlers: readonly (() => number)[] }>(instance as object).handlers[0]?.() === 2,
    );
    expect(effectRuns).toBe(3);

    instance.dispose();
  });

  it("handles E1-E3: subarray grow/shrink, wholesale replacement + child edit, parent overwrite, and Object.freeze inputs", async () => {
    type Mode = "append" | "shrink" | "sameLengthReplace" | "growThenEditChild" | "e1ReplaceThenChild" | "e2ChildThenOverwrite";
    interface StructuralPort {
      run: Signal<[mode: Mode]>;
    }
    const structuralPort = Behavon.createPort<StructuralPort>({ run: Behavon.SignalType() });

    const frozenInitial = Object.freeze([
      Object.freeze([Object.freeze([1, 2]), Object.freeze([3, 4])]),
      Object.freeze([Object.freeze([5, 6])]),
    ]);

    let latestDirty: ArrayStateDirty | undefined;

    const StructuralModel: Model<
      undefined,
      readonly (readonly (readonly number[])[])[],
      StructuralPort
    > = () => {
      const [cube, setAt, dirty] = Behavon.useArrayState<readonly (readonly (readonly number[])[])[]>(frozenInitial);
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe captures dirty handle
      latestDirty = dirty;

      const run = Behavon.useCallback((mode: Mode) => {
        if (mode === "append") {
          setAt([0], (row) => Object.freeze([...row, Object.freeze([7, 8])]));
        } else if (mode === "shrink") {
          setAt([0], (row) => row.slice(0, 1));
        } else if (mode === "sameLengthReplace") {
          setAt([1], Object.freeze([Object.freeze([50, 60])]));
        } else if (mode === "growThenEditChild") {
          setAt([1], (row) => [...row, [70, 80]]);
          setAt([1, 1, 0], 77);
        } else if (mode === "e1ReplaceThenChild") {
          // E1: wholesale replace [0] with [[9, 999]], then restore [0, 0, 0] back to committed value (1).
          // [0, 0, 1] changed to 999 and must NOT be lost!
          setAt([0], Object.freeze([Object.freeze([9, 999])]));
          setAt([0, 0, 0], 1);
        } else if (mode === "e2ChildThenOverwrite") {
          // E2: modify [0, 0, 0], then overwrite [0] back to an array matching committed state.
          setAt([0, 0, 0], 12345);
          setAt([0], Object.freeze([cube[0][0]]));
        }
      }, [cube, setAt]);
      Behavon.useSignal(structuralPort, "run", run);
      Behavon.useExport(structuralPort, "run");

      return cube;
    };

    const instance = Behavon.createModel(StructuralModel, undefined);

    // 1. Append to frozen row 0 -> only new index 2 is dirty
    instance.run("append");
    await waitFor(() => outputOf<number[][][]>(instance as object)[0]?.length === 3);
    expect(latestDirty?.indices()).toEqual([0]);
    expect(latestDirty?.indices(0)).toEqual([2]);
    expect(latestDirty?.has(0, 0)).toBe(false);
    expect(latestDirty?.has(0, 2, 1)).toBe(true);
    expect(latestDirty?.lengthChanged()).toBe(false);
    expect(latestDirty?.lengthChanged(0)).toBe(true);
    expect(latestDirty?.lengthChanged(0, 2)).toBe(true);

    // 2. Shrink row 0 from length 3 to length 1 -> surviving [0, 0] is clean, deleted indices return false
    instance.run("shrink");
    await waitFor(() => outputOf<number[][][]>(instance as object)[0]?.length === 1);
    expect(latestDirty?.has()).toBe(true);
    expect(latestDirty?.has(0)).toBe(true);
    expect(latestDirty?.has(0, 0)).toBe(false);
    expect(latestDirty?.has(0, 1)).toBe(false);
    expect(latestDirty?.has(0, 2)).toBe(false);
    expect(latestDirty?.indices()).toEqual([0]);
    expect(latestDirty?.indices(0)).toEqual([]);
    expect(latestDirty?.lengthChanged(0)).toBe(true);

    // 3. Same-length wholesale replacement on row 1 (length 1 -> 1) -> lengthChanged(1) is false
    instance.run("sameLengthReplace");
    await waitFor(() => outputOf<number[][][]>(instance as object)[1]?.[0]?.[0] === 50);
    expect(latestDirty?.indices()).toEqual([1]);
    expect(latestDirty?.indices(1)).toEqual([0]);
    expect(latestDirty?.lengthChanged(1)).toBe(false);

    // 4. Grow row 1 and edit newly created child [1, 1, 0] in the same batch
    instance.run("growThenEditChild");
    await waitFor(() => outputOf<number[][][]>(instance as object)[1]?.[1]?.[0] === 77);
    expect(outputOf<number[][][]>(instance as object)[1]).toEqual([[50, 60], [77, 80]]);
    expect(latestDirty?.indices(1)).toEqual([1]);
    expect(latestDirty?.has(1, 0)).toBe(false);
    expect(latestDirty?.has(1, 1, 0)).toBe(true);
    expect(latestDirty?.lengthChanged(1)).toBe(true);

    // 5. E1: wholesale replace [0] with [[9, 999]] then setAt([0, 0, 0], 1) -> [0, 0] becomes [1, 999], only index 1 dirty
    instance.run("e1ReplaceThenChild");
    await waitFor(() => outputOf<number[][][]>(instance as object)[0]?.[0]?.[1] === 999);
    expect(outputOf<number[][][]>(instance as object)[0]).toEqual([[1, 999]]);
    expect(latestDirty?.indices()).toEqual([0]);
    expect(latestDirty?.indices(0)).toEqual([0]);
    expect(latestDirty?.indices(0, 0)).toEqual([1]);
    expect(latestDirty?.has(0, 0, 0)).toBe(false);
    expect(latestDirty?.has(0, 0, 1)).toBe(true);

    // 6. E2: modify [0, 0, 0] then overwrite [0] back to committed reference -> cancels out completely
    const committedBeforeE2 = outputOf<number[][][]>(instance as object);
    instance.run("e2ChildThenOverwrite");
    await Promise.resolve();
    await Promise.resolve();
    expect(outputOf<number[][][]>(instance as object)).toBe(committedBeforeE2);

    instance.dispose();
  });

  it("handles E4, E8, E10, and Effect EMPTY_DIRTY transition + snapshot-self-contained dirty retention", async () => {
    interface LifecyclePort {
      reentrant: Signal;
      bumpOther: Signal;
      shrinkAndCancelArray: Signal;
    }
    const lifecyclePort = Behavon.createPort<LifecyclePort>({
      reentrant: Behavon.SignalType(),
      bumpOther: Behavon.SignalType(),
      shrinkAndCancelArray: Behavon.SignalType(),
    });

    const dirtySnapshots: ArrayStateDirty[] = [];
    const effectSnapshots: Array<{ readonly empty: boolean; readonly indices: readonly number[] }> = [];

    const LifecycleModel: Model<
      undefined,
      { readonly other: number; readonly values: readonly number[] },
      LifecyclePort
    > = () => {
      const [other, setOther] = Behavon.useState(0);
      const [values, setAt, dirty] = Behavon.useArrayState([10, 20, 30]);
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe retains past dirty descriptors across commits
      dirtySnapshots.push(dirty);

      Behavon.useEffect(() => {
        effectSnapshots.push({ empty: dirty.isEmpty, indices: dirty.indices() });
      }, [dirty, values]);

      const reentrant = Behavon.useCallback(() => {
        setAt([0], (prev) => {
          setAt([2], prev + 100);
          return prev + 1;
        });
      }, [setAt]);
      Behavon.useSignal(lifecyclePort, "reentrant", reentrant);
      Behavon.useExport(lifecyclePort, "reentrant");

      const bumpOther = Behavon.useCallback(() => {
        setOther((n) => n + 1);
      }, [setOther]);
      Behavon.useSignal(lifecyclePort, "bumpOther", bumpOther);
      Behavon.useExport(lifecyclePort, "bumpOther");

      const shrinkAndCancelArray = Behavon.useCallback(() => {
        // E10: cancel out array update while changing `other`
        setAt([0], 999);
        setAt([0], (prev) => prev - 988); // back to 11
        setOther((n) => n + 10);
      }, [setAt, setOther]);
      Behavon.useSignal(lifecyclePort, "shrinkAndCancelArray", shrinkAndCancelArray);
      Behavon.useExport(lifecyclePort, "shrinkAndCancelArray");

      const result = Behavon.useMemo(() => ({ other, values }), [other, values]);
      return result;
    };

    const model = Behavon.createModel(LifecycleModel, undefined);
    const initialDirty = dirtySnapshots[0] as ArrayStateDirty;
    expect(effectSnapshots).toEqual([{ empty: false, indices: [0, 1, 2] }]);

    // E4: Re-entrant setAt inside functional updater accumulates dirty [0, 2] across attempts
    model.reentrant();
    await waitFor(() => outputOf<{ readonly values: readonly number[] }>(model as object).values[2] === 110);
    expect(outputOf(model)).toEqual({ other: 0, values: [11, 20, 110] });
    expect(effectSnapshots).toEqual([
      { empty: false, indices: [0, 1, 2] },
      { empty: false, indices: [0, 2] },
    ]);

    // First unrelated commit transitions dirty -> EMPTY_DIRTY (Effect runs once with empty: true)
    model.bumpOther();
    await waitFor(() => outputOf<{ readonly other: number }>(model as object).other === 1);
    expect(effectSnapshots).toEqual([
      { empty: false, indices: [0, 1, 2] },
      { empty: false, indices: [0, 2] },
      { empty: true, indices: [] },
    ]);

    // Second unrelated commit keeps EMPTY_DIRTY === EMPTY_DIRTY (Effect stays quiescent!)
    model.bumpOther();
    await waitFor(() => outputOf<{ readonly other: number }>(model as object).other === 2);
    expect(effectSnapshots).toHaveLength(3);

    // E10: Simultaneous other state update + A -> B -> A array cancellation preserves values reference and EMPTY_DIRTY
    const valuesBeforeE10 = outputOf<{ readonly values: readonly number[] }>(model as object).values;
    model.shrinkAndCancelArray();
    await waitFor(() => outputOf<{ readonly other: number }>(model as object).other === 12);
    expect(outputOf<{ readonly values: readonly number[] }>(model as object).values).toBe(valuesBeforeE10);
    expect(effectSnapshots).toHaveLength(3);

    model.dispose();

    // Retained past dirty handle remains self-consistent even after Model disposal
    expect(initialDirty.isInitial).toBe(true);
    expect(initialDirty.indices()).toEqual([0, 1, 2]);
    expect(initialDirty.has(2)).toBe(true);

    // Render-phase 25-attempt loop limit includes cause
    function InfiniteRenderLoop(): number {
      const [arr, setAt] = Behavon.useArrayState([0]);
      setAt([0], (n) => n + 1);
      return arr[0] ?? 0;
    }
    let loopError: unknown;
    try {
      Behavon.createModel(InfiniteRenderLoop, undefined);
    } catch (error: unknown) {
      loopError = error;
    }
    expect(loopError).toBeInstanceOf(Error);
    expect((loopError as Error).message).toMatch(/exceeded 25 render-phase evaluation attempts/);
    expect(((loopError as Error).cause as Error)?.message).toMatch(
      /Behavon\.useArrayState setter was called while Model#\d+ was being evaluated/,
    );

    // E8: Cyclic arrays do not cause infinite recursion on mount or wholesale replacement
    interface CyclicPort {
      swap: Signal;
    }
    const cyclicPort = Behavon.createPort<CyclicPort>({ swap: Behavon.SignalType() });
    const cycleA: unknown[] = [];
    cycleA.push(cycleA);
    const cycleB: unknown[] = [];
    cycleB.push(cycleB);

    const CyclicModel: Model<undefined, number, CyclicPort> = () => {
      const [arr, setAt, dirty] = Behavon.useArrayState<unknown[]>(cycleA);
      const swap = Behavon.useCallback(() => {
        setAt([], cycleB);
      }, [setAt]);
      Behavon.useSignal(cyclicPort, "swap", swap);
      Behavon.useExport(cyclicPort, "swap");
      return arr.length + dirty.indices().length;
    };
    const cyclic = Behavon.createModel(CyclicModel, undefined);
    expect(outputOf(cyclic)).toBe(2);
    cyclic.swap();
    await Promise.resolve();
    await Promise.resolve();
    expect(outputOf(cyclic)).toBe(2);
    cyclic.dispose();
  });

  it("validates E5, E11, E12: path shape, caller path mutation defense, cross-Model setter, replay bounds, transactions, and release", async () => {
    let capturedSetAt: ArrayStateSetter<Array<number | undefined>> | undefined;

    interface GuardPort {
      badBounds: Signal;
      badNonArrayPath: Signal;
      badRoot: Signal;
    }
    const guardPort = Behavon.createPort<GuardPort>({
      badBounds: Behavon.SignalType(),
      badNonArrayPath: Behavon.SignalType(),
      badRoot: Behavon.SignalType(),
    });

    const GuardModel: Model<undefined, readonly (number | undefined)[], GuardPort> = () => {
      const [items, setAt] = Behavon.useArrayState<Array<number | undefined>>([1, 2]);
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe exposes setter for call-site guard assertions
      capturedSetAt = setAt;

      const badBounds = Behavon.useCallback(() => {
        setAt([2], 99);
      }, [setAt]);
      Behavon.useSignal(guardPort, "badBounds", badBounds);
      Behavon.useExport(guardPort, "badBounds");

      const badNonArrayPath = Behavon.useCallback(() => {
        (setAt as (path: readonly number[], update: unknown) => void)([0, 0], 99);
      }, [setAt]);
      Behavon.useSignal(guardPort, "badNonArrayPath", badNonArrayPath);
      Behavon.useExport(guardPort, "badNonArrayPath");

      const badRoot = Behavon.useCallback(() => {
        setAt([], "not-array" as never);
      }, [setAt]);
      Behavon.useSignal(guardPort, "badRoot", badRoot);
      Behavon.useExport(guardPort, "badRoot");

      return items;
    };

    const guard = Behavon.createModel(GuardModel, undefined);

    // E5: Arity validation vs undefined value assignment
    expect(() => (capturedSetAt as unknown as (path: number[]) => void)([0])).toThrow(
      "Behavon.useArrayState setter requires a path array and an update",
    );
    expect(() => (capturedSetAt as unknown as (...args: unknown[]) => void)([0], 1, 2)).toThrow(
      "Behavon.useArrayState setter requires a path array and an update",
    );
    expect(() => capturedSetAt?.("bad" as never, 1)).toThrow(
      "Behavon.useArrayState setter path must be an array of non-negative safe integers",
    );
    expect(() => capturedSetAt?.([-1], 1)).toThrow(
      "Behavon.useArrayState setter path must be an array of non-negative safe integers",
    );
    expect(() => capturedSetAt?.([1.5], 1)).toThrow(
      "Behavon.useArrayState setter path must be an array of non-negative safe integers",
    );
    expect(() => capturedSetAt?.([Number.NaN], 1)).toThrow(
      "Behavon.useArrayState setter path must be an array of non-negative safe integers",
    );

    // Mutating caller's path array after calling setAt does not corrupt queued path, and undefined value is valid
    const callerPath = [0];
    capturedSetAt?.(callerPath as [number], undefined);
    callerPath[0] = 1;
    await waitFor(() => outputOf<readonly (number | undefined)[]>(guard as object)[0] === undefined);
    expect(outputOf(guard)).toEqual([undefined, 2]);

    // Cross-Model evaluation owner check
    function ForeignCaller(): undefined {
      capturedSetAt?.([0], 5);
      return undefined;
    }
    expect(() => Behavon.createModel(ForeignCaller, undefined)).toThrow(
      /Behavon\.useArrayState setter for target Model#\d+ cannot be called while evaluating source Model#\d+/,
    );

    // Out-of-bounds during queue replay terminates Model without committing
    const boundsError = await captureScheduledFailure(() => guard.badBounds());
    expect((boundsError as Error).message).toMatch(/index 2 is out of bounds for array length 2/);
    expect(inspectModelInstanceForTests(guard as object).status).toBe("disposed");
    expect(inspectModelInstanceForTests(guard as object).retainedOperationTargets.size).toBe(0);
    expect(inspectRetainedOperationForTests(capturedSetAt as Function).cell).toBeUndefined();

    // Post-dispose valid call is a no-op, while foreign evaluation check and path validation still take precedence
    expect(() => capturedSetAt?.([0], 123)).not.toThrow();
    expect(() => capturedSetAt?.([-1], 123)).toThrow(/non-negative safe integers/);
    expect(() => Behavon.createModel(ForeignCaller, undefined)).toThrow(/cannot be called while evaluating source/);

    // Non-array traversal and non-array root replacement during replay
    const guard2 = Behavon.createModel(GuardModel, undefined);
    const nonArrayError = await captureScheduledFailure(() => guard2.badNonArrayPath());
    expect((nonArrayError as Error).message).toMatch(/traversed a non-array value at depth 1/);

    const guard3 = Behavon.createModel(GuardModel, undefined);
    const rootError = await captureScheduledFailure(() => guard3.badRoot());
    expect((rootError as Error).message).toBe("Behavon.useArrayState root state must remain an array");

    // E11: Transaction deferral across rollback/commit + pre-queued update consumption + terminal owner safety
    interface TxPort {
      runTx: Signal<[mode: "rollback" | "commit" | "prequeueAndCommit"]>;
    }
    const txPort = Behavon.createPort<TxPort>({ runTx: Behavon.SignalType() });
    const txStates = Behavon.createId({ locked: Behavon.StateType<number>() });
    const warning = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    const TxModel: Model<undefined, { readonly locked: number; readonly arr: readonly number[] }, TxPort> = () => {
      const [locked] = Behavon.useLabelState(txStates.locked, 0);
      const [arr, setAt] = Behavon.useArrayState([10, 20]);

      const runTx = Behavon.useCallback((mode: "rollback" | "commit" | "prequeueAndCommit") => {
        if (mode === "prequeueAndCommit") {
          setAt([0], 99);
        }
        const txId = Behavon.createId();
        Behavon.transaction.start(txId, [txStates.locked]);
        Behavon.transaction.run(txId, ({ set }) => {
          set(txStates.locked, (n) => n + 1);
          if (mode !== "prequeueAndCommit") {
            setAt([1], (n) => n + 5);
          }
        });
        if (mode === "rollback") Behavon.transaction.rollback(txId);
        else Behavon.transaction.commit(txId);
      }, [setAt]);
      Behavon.useSignal(txPort, "runTx", runTx);
      Behavon.useExport(txPort, "runTx");

      const out = Behavon.useMemo(() => ({ locked, arr }), [arr, locked]);
      return out;
    };

    const txInstance = Behavon.createModel(TxModel, undefined);
    txInstance.runTx("rollback");
    await waitFor(() => outputOf<{ readonly arr: readonly number[] }>(txInstance as object).arr[1] === 25);
    expect(outputOf(txInstance)).toEqual({ locked: 0, arr: [10, 25] });

    txInstance.runTx("commit");
    await waitFor(() => outputOf<{ readonly arr: readonly number[] }>(txInstance as object).arr[1] === 30);
    expect(outputOf(txInstance)).toEqual({ locked: 1, arr: [10, 30] });

    // Pre-queued setAt before transaction.start commits synchronously alongside transaction.commit
    txInstance.runTx("prequeueAndCommit");
    expect(outputOf(txInstance)).toEqual({ locked: 2, arr: [99, 30] });
    expect(warning).toHaveBeenCalledTimes(1);
    expect(String(warning.mock.calls[0]?.[0])).toMatch(/useArrayState setter.*nontransactional/);
    txInstance.dispose();
    warning.mockRestore();
  });

  it("supports N-M multi-Model architecture A: Tableau-style useModel gating and output Object.is cutoff", async () => {
    interface CellsInput {
      readonly seq: number;
      readonly rowCount: number;
    }
    interface CellsPort {
      editCell: Signal<[row: number, col: number, value: number]>;
      editPairBalanced: Signal<[row: number, delta: number]>;
    }
    const cellsPort = Behavon.createPort<CellsPort>({
      editCell: Behavon.SignalType(),
      editPairBalanced: Behavon.SignalType(),
    });

    function sumRow(row: readonly number[]): number {
      let sum = 0;
      for (const value of row) sum += value;
      return sum;
    }

    let cellsEvaluations = 0;
    let groupsEvaluations = 0;

    const Cells: Model<CellsInput, readonly number[], CellsPort> = (input) => {
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe counts Cells evaluations
      cellsEvaluations += 1;
      const [appliedSeq, setAppliedSeq] = Behavon.useState(input.seq);
      const [rows, setAt, dirty] = Behavon.useArrayState<readonly (readonly number[])[]>(() =>
        Array.from({ length: input.rowCount }, () => [0, 0]),
      );
      const [rowSums, setRowSums] = Behavon.useState<readonly number[]>(() => rows.map(sumRow));

      if (appliedSeq !== input.seq) {
        setAppliedSeq(input.seq);
        if (rows.length < input.rowCount) {
          const added = Array.from({ length: input.rowCount - rows.length }, () => [0, 0]);
          setAt([], (current) => [...current, ...added]);
        } else if (rows.length > input.rowCount) {
          setAt([], (current) => current.slice(0, input.rowCount));
        }
      }

      Behavon.useEffect(() => {
        if (dirty.isInitial || !dirty.has()) return;
        setRowSums((previous) => {
          const next = previous.slice(0, rows.length);
          for (const r of dirty.indices()) {
            next[r] = sumRow(rows[r]);
          }
          return next.length === previous.length && next.every((v, i) => Object.is(v, previous[i]))
            ? previous
            : next;
        });
      }, [dirty, rows, setRowSums]);

      const editCell = Behavon.useCallback((row: number, col: number, value: number) => {
        setAt([row, col], value);
      }, [setAt]);
      Behavon.useSignal(cellsPort, "editCell", editCell);
      Behavon.useExport(cellsPort, "editCell");

      const editPairBalanced = Behavon.useCallback((row: number, delta: number) => {
        setAt([row, 0], (n) => n + delta);
        setAt([row, 1], (n) => n - delta);
      }, [setAt]);
      Behavon.useSignal(cellsPort, "editPairBalanced", editPairBalanced);
      Behavon.useExport(cellsPort, "editPairBalanced");

      return rowSums;
    };

    interface GroupsPort {
      renameGroup: Signal<[row: number, title: string]>;
      addGroup: Signal<[title: string]>;
    }
    const groupsPort = Behavon.createPort<GroupsPort>({
      renameGroup: Behavon.SignalType(),
      addGroup: Behavon.SignalType(),
    });

    const Groups: Model<
      ModelInstance<CellsInput, readonly number[], CellsPort>,
      readonly string[],
      GroupsPort
    > = (cellsModel) => {
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe counts Groups evaluations
      groupsEvaluations += 1;
      const [titles, setTitleAt] = Behavon.useArrayState(["A", "B"]);
      const [rowSums, setCellsInput] = Behavon.useModel(cellsModel);

      const renameGroup = Behavon.useCallback((row: number, title: string) => {
        setTitleAt([row], title);
      }, [setTitleAt]);
      Behavon.useSignal(groupsPort, "renameGroup", renameGroup);
      Behavon.useExport(groupsPort, "renameGroup");

      const addGroup = Behavon.useCallback((title: string) => {
        setCellsInput((prev) => ({ seq: prev.seq + 1, rowCount: prev.rowCount + 1 }));
        setTitleAt([], (current) => [...current, title]);
      }, [setCellsInput, setTitleAt]);
      Behavon.useSignal(groupsPort, "addGroup", addGroup);
      Behavon.useExport(groupsPort, "addGroup");

      const summary = Behavon.useMemo(
        () => titles.map((title, i) => `${title}:${rowSums[i] ?? 0}`),
        [rowSums, titles],
      );
      return summary;
    };

    const cells = Behavon.createModel(Cells, { seq: 0, rowCount: 2 });
    const groups = Behavon.createModel(Groups, cells);
    expect(outputOf(groups)).toEqual(["A:0", "B:0"]);
    expect(cellsEvaluations).toBe(1);
    expect(groupsEvaluations).toBe(1);

    // 1. Gated top-down change: renameGroup does NOT reevaluate Cells at all
    groups.renameGroup(0, "Alpha");
    await waitFor(() => outputOf<readonly string[]>(groups as object)[0] === "Alpha:0");
    expect(cellsEvaluations).toBe(1);
    expect(groupsEvaluations).toBe(2);

    // 2. Bottom-up Object.is cutoff: balanced cell edit (+3, -3) keeps row sum 0 -> Groups evaluates 0 times!
    const groupsBeforeBalanced = groupsEvaluations;
    cells.editPairBalanced(1, 3);
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(groupsEvaluations).toBe(groupsBeforeBalanced);

    // 3. Bottom-up change: changing row 1 sum propagates cleanly to Groups
    cells.editCell(1, 0, 10);
    await waitFor(() => outputOf<readonly string[]>(groups as object)[1] === "B:7");
    expect(outputOf(groups)).toEqual(["Alpha:0", "B:7"]);

    // 4. Dimension growth: addGroup resizes Cells and updates Groups
    groups.addGroup("C");
    await waitFor(() => outputOf<readonly string[]>(groups as object)[2] === "C:0");
    expect(outputOf(groups)).toEqual(["Alpha:0", "B:7", "C:0"]);

    groups.dispose();
    cells.dispose();
  });

  it("supports N-M multi-Model architecture B: ECA-style useConnect with external wiring and zero mutual coupling", async () => {
    interface RowDelta {
      readonly row: number;
      readonly sum: number;
    }

    interface GroupsEcaPort {
      view: SnapshotRootId<readonly string[]>;
      addGroup: Signal<[title: string]>;
      groupAdded: Signal;
      applyRowDeltas: Slot<[deltas: readonly RowDelta[]]>;
    }
    const groupsEcaPort = Behavon.createPort<GroupsEcaPort>({
      view: Behavon.SnapshotType(),
      addGroup: Behavon.SignalType(),
      groupAdded: Behavon.SignalType(),
      applyRowDeltas: Behavon.SlotType(),
    });

    const GroupsEca: Model<undefined, undefined, GroupsEcaPort> = () => {
      const viewId = Behavon.useExport(groupsEcaPort, "view");
      const [items, setAt] = Behavon.useArrayState<Array<{ readonly title: string; readonly sum: number }>>([
        { title: "G0", sum: 0 },
        { title: "G1", sum: 0 },
      ]);
      const [, publish] = Behavon.useSnapshot(viewId);

      Behavon.useEffect(() => {
        publish(items.map((item) => `${item.title}=${item.sum}`));
      }, [items, publish]);

      const groupAddedBody = Behavon.useCallback(() => undefined, []);
      const groupAdded = Behavon.useSignal(groupsEcaPort, "groupAdded", groupAddedBody);
      Behavon.useExport(groupsEcaPort, "groupAdded");

      const addGroup = Behavon.useCallback((title: string) => {
        setAt([], (current) => [...current, { title, sum: 0 }]);
        groupAdded();
      }, [groupAdded, setAt]);
      Behavon.useSignal(groupsEcaPort, "addGroup", addGroup);
      Behavon.useExport(groupsEcaPort, "addGroup");

      const applyRowDeltas = Behavon.useCallback((deltas: readonly RowDelta[]) => {
        for (const delta of deltas) {
          setAt([delta.row], (prev) => ({ ...prev, sum: delta.sum }));
        }
      }, [setAt]);
      Behavon.useSlot(groupsEcaPort, "applyRowDeltas", applyRowDeltas);

      return undefined;
    };

    interface CellsEcaPort {
      view: SnapshotRootId<readonly (readonly number[])[]>;
      editCell: Signal<[row: number, col: number, value: number]>;
      rowsChanged: Signal<[deltas: readonly RowDelta[]]>;
      allocateRow: Slot;
    }
    const cellsEcaPort = Behavon.createPort<CellsEcaPort>({
      view: Behavon.SnapshotType(),
      editCell: Behavon.SignalType(),
      rowsChanged: Behavon.SignalType(),
      allocateRow: Behavon.SlotType(),
    });

    const CellsEca: Model<undefined, undefined, CellsEcaPort> = () => {
      const viewId = Behavon.useExport(cellsEcaPort, "view");
      const [rows, setAt, dirty] = Behavon.useArrayState<readonly (readonly number[])[]>([
        [0, 0],
        [0, 0],
      ]);
      const sumsCache = Behavon.useMutable<number[]>([0, 0]);
      const [, publish] = Behavon.useSnapshot(viewId);

      const rowsChangedBody = Behavon.useCallback((_deltas: readonly RowDelta[]) => undefined, []);
      const rowsChanged = Behavon.useSignal(cellsEcaPort, "rowsChanged", rowsChangedBody);
      Behavon.useExport(cellsEcaPort, "rowsChanged");

      Behavon.useEffect(() => {
        publish(rows);
        if (dirty.isInitial || !dirty.has()) return;
        const sums = sumsCache.get();
        if (dirty.lengthChanged()) sums.length = rows.length;
        const deltas: RowDelta[] = [];
        for (const r of dirty.indices()) {
          let sum = 0;
          for (const v of rows[r]) sum += v;
          if (sums[r] !== sum) {
            sums[r] = sum;
            deltas.push({ row: r, sum });
          }
        }
        if (deltas.length > 0) rowsChanged(deltas);
      }, [dirty, publish, rows, rowsChanged, sumsCache]);

      const editCell = Behavon.useCallback((row: number, col: number, value: number) => {
        setAt([row, col], value);
      }, [setAt]);
      Behavon.useSignal(cellsEcaPort, "editCell", editCell);
      Behavon.useExport(cellsEcaPort, "editCell");

      const allocateRow = Behavon.useCallback(() => {
        setAt([], (current) => [...current, [0, 0]]);
      }, [setAt]);
      Behavon.useSlot(cellsEcaPort, "allocateRow", allocateRow);

      return undefined;
    };

    function Wiring(input: {
      readonly groups: TypedModelRef<GroupsEcaPort>;
      readonly cells: TypedModelRef<CellsEcaPort>;
    }): undefined {
      const g = Behavon.usePort(input.groups);
      const c = Behavon.usePort(input.cells);
      Behavon.useConnect(g.groupAdded, c.allocateRow);
      Behavon.useConnect(c.rowsChanged, g.applyRowDeltas);
      return undefined;
    }

    const groups = Behavon.createModel(GroupsEca, undefined);
    const cells = Behavon.createModel(CellsEca, undefined);
    const wiring = Behavon.createModel(Wiring, { groups, cells });

    expect(Behavon.getSnapshot(groups.view)()).toEqual(["G0=0", "G1=0"]);

    groups.addGroup("G2");
    await waitFor(() => Behavon.getSnapshot(cells.view)()?.length === 3);
    expect(Behavon.getSnapshot(groups.view)()).toEqual(["G0=0", "G1=0", "G2=0"]);

    cells.editCell(2, 1, 15);
    await waitFor(() => Behavon.getSnapshot(groups.view)?.()?.[2] === "G2=15");
    expect(Behavon.getSnapshot(groups.view)()).toEqual(["G0=0", "G1=0", "G2=15"]);

    // Order-independent disposal (target Cells disposed before Groups without error)
    cells.dispose();
    wiring.dispose();
    groups.dispose();
  });
});
