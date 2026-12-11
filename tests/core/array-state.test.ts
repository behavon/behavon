import { Buffer } from "node:buffer";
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

type NumericView = ArrayBufferView & Iterable<number> & { readonly length: number; readonly [index: number]: number };
const float16 = (globalThis as { Float16Array?: new (values: readonly number[]) => NumericView }).Float16Array;
type TypedTestRoot = NumericView | BigInt64Array | (Uint8Array | Int16Array | Float32Array | number[])[];

interface TypedTestPort {
  update: Signal<[changes: readonly (readonly [path: readonly number[], value: unknown])[]]>;
}

const typedTestPort = Behavon.createPort<TypedTestPort>({ update: Behavon.SignalType() });

const TypedArrayStateModel: Model<TypedTestRoot, unknown, TypedTestPort> = (initial) => {
  const [state, setAt, dirty] = Behavon.useArrayState(initial);
  const update = Behavon.useCallback((changes: Parameters<TypedTestPort["update"]>[0]) => {
    for (const [path, value] of changes) Reflect.apply(setAt, undefined, [path, value]);
  }, [setAt]);
  Behavon.useSignal(typedTestPort, "update", update);
  Behavon.useExport(typedTestPort, "update");
  return { state, dirty, setAt };
};

function typedOutput<T extends TypedTestRoot>(model: object) {
  return outputOf<{ state: T; dirty: ArrayStateDirty; setAt: ArrayStateSetter<T> }>(model);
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

    function DataViewInitial(): undefined {
      // eslint-disable-next-line behavon-hooks/canonical-api -- test-only invalid reproduction checks runtime DataView rejection
      Behavon.useArrayState(new DataView(new ArrayBuffer(8)) as never);
      return undefined;
    }
    expect(() => Behavon.createModel(DataViewInitial, undefined)).toThrow(
      /Behavon\.useArrayState initial state/,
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

  for (const typed of [false, true]) {
    for (const target of [0, 1]) {
      it(`preserves independent ${typed ? "Uint8Array" : "array"} copies when writing row ${target}`, async () => {
        const row = () => typed ? Uint8Array.of(0, 0) : [0, 0];
        const initial = [row(), row()];
        const model = Behavon.createModel(TypedArrayStateModel, initial);
        try {
          model.update([
            [[0, 0], 1],
            [[], (rows: typeof initial) => [rows[0].slice(), rows[0].slice()]],
            [[target, 1], 2],
          ]);
          await waitFor(() => typedOutput<typeof initial>(model).state[target][1] === 2);
          const { state } = typedOutput<typeof initial>(model);
          expect(state).not.toBe(initial);
          expect(state[0]).not.toBe(state[1]);
          expect(initial).toStrictEqual([row(), row()]);
          for (const current of state) expect(current).toBeInstanceOf(typed ? Uint8Array : Array);
          expect([...state[target]]).toEqual([1, 2]);
          expect([...state[1 - target]]).toEqual([1, 0]);
        } finally {
          model.dispose();
        }
      });
    }
  }

  it("copies only the written TypedArray view, applies queued coercions in order, and retains older snapshots", async () => {
    const backing = Uint8Array.of(99, 1, 2, 3, 4, 88);
    const view = backing.subarray(1, 5);
    const model = Behavon.createModel(TypedArrayStateModel, view);
    try {
      const first = typedOutput<Uint8Array>(model);
      expect(first.state).toBe(view);
      expect(first.dirty.isInitial).toBe(true);
      expect(first.dirty.indices()).toEqual([0, 1, 2, 3]);
      expect(first.dirty.lengthChanged()).toBe(true);

      model.update([[[2], 511], [[1], 258], [[2], (value: number) => value + 2], [[0], 257]]);
      await waitFor(() => typedOutput<Uint8Array>(model).state[2] === 1);
      const second = typedOutput<Uint8Array>(model);
      expect(second.state).toBeInstanceOf(Uint8Array);
      expect(second.state).not.toBe(view);
      expect(second.state.buffer).not.toBe(backing.buffer);
      expect(second.state.byteOffset).toBe(0);
      expect(second.state.buffer.byteLength).toBe(view.byteLength);
      expect([...second.state]).toEqual([1, 2, 1, 4]);
      expect([...first.state]).toEqual([1, 2, 3, 4]);
      expect([...backing]).toEqual([99, 1, 2, 3, 4, 88]);
      expect(second.dirty.indices()).toEqual([2]);
      expect(second.dirty.has(2)).toBe(true);
      expect(second.dirty.has(2, 0)).toBe(false);
      expect(second.dirty.lengthChanged()).toBe(false);
      expect(second.setAt).toBe(first.setAt);

      model.update([[[3], 9]]);
      await waitFor(() => typedOutput<Uint8Array>(model).state[3] === 9);
      expect([...second.state]).toEqual([1, 2, 1, 4]);
      expect(second.dirty.indices()).toEqual([2]);
      expect(typedOutput<Uint8Array>(model).dirty.indices()).toEqual([3]);
    } finally {
      model.dispose();
    }
  });

  it("retains TypedArray references across net-zero writes and distinguishes signed zero from NaN", async () => {
    const original = Float64Array.of(NaN, 0, 4);
    const model = Behavon.createModel(TypedArrayStateModel, original);
    try {
      const before = typedOutput<Float64Array>(model);
      model.update([[[0], NaN], [[2], 12], [[2], 4]]);
      await Promise.resolve();
      await Promise.resolve();
      expect(typedOutput<Float64Array>(model).state).toBe(before.state);

      model.update([[[1], -0]]);
      await waitFor(() => Object.is(typedOutput<Float64Array>(model).state[1], -0));
      const changed = typedOutput<Float64Array>(model);
      expect(changed.state).not.toBe(original);
      expect(Object.is(original[1], +0)).toBe(true);
      expect(changed.dirty.indices()).toEqual([1]);
      expect(changed.dirty.has(0)).toBe(false);
    } finally {
      model.dispose();
    }
  });

  it("reconciles a TypedArray replacement and subsequent path writes, including length changes", async () => {
    const original = Uint8Array.of(1, 2, 3);
    const model = Behavon.createModel(TypedArrayStateModel, original);
    try {
      const equal = Uint8Array.of(1, 2, 3);
      model.update([[[], equal]]);
      await Promise.resolve();
      await Promise.resolve();
      expect(typedOutput<Uint8Array>(model).state).toBe(original);

      const replacement = Uint8Array.of(7, 8);
      model.update([[[], replacement], [[1], (value: number) => value + 1]]);
      await waitFor(() => typedOutput<Uint8Array>(model).state[1] === 9);
      const { state, dirty } = typedOutput<Uint8Array>(model);
      expect([...state]).toEqual([7, 9]);
      expect([...replacement]).toEqual([7, 8]);
      expect([...original]).toEqual([1, 2, 3]);
      expect(dirty.lengthChanged()).toBe(true);
      expect(dirty.indices()).toEqual([0, 1]);
      expect(dirty.has(2)).toBe(false);
    } finally {
      model.dispose();
    }
  });

  it("copies a nested typed view without copying untouched siblings and tracks a nested brand change", async () => {
    const backing = Uint8Array.of(1, 2, 3, 4);
    const root = [backing.subarray(0, 2), backing.subarray(2), [9]];
    const model = Behavon.createModel(TypedArrayStateModel, root);
    try {
      model.update([[[0, 1], 7]]);
      await waitFor(() => typedOutput<typeof root>(model).state[0][1] === 7);
      const first = typedOutput<typeof root>(model);
      expect(first.state).not.toBe(root);
      expect(first.state[0]).not.toBe(root[0]);
      expect(first.state[1]).toBe(root[1]);
      expect(first.state[2]).toBe(root[2]);
      expect([...backing]).toEqual([1, 2, 3, 4]);
      expect(first.dirty.indices()).toEqual([0]);
      expect(first.dirty.indices(0)).toEqual([1]);
      expect(first.dirty.indices(1)).toEqual([]);
      expect(first.dirty.lengthChanged(0)).toBe(false);

      model.update([[[0], Int16Array.of(1, 7)]]);
      await waitFor(() => typedOutput<typeof root>(model).state[0] instanceof Int16Array);
      const second = typedOutput<typeof root>(model);
      expect(second.dirty.indices()).toEqual([0]);
      expect(second.dirty.indices(0)).toEqual([0, 1]);
      expect(second.dirty.lengthChanged(0)).toBe(false);
      expect(second.dirty.has(1)).toBe(false);
    } finally {
      model.dispose();
    }
  });

  it("retains an equal-content nested Float32Array and compares coerced precision", async () => {
    const leaf = Float32Array.of(0.1, 2);
    const initial = [leaf, [3]];
    const model = Behavon.createModel(TypedArrayStateModel, initial);
    try {
      const sameValues = Float32Array.of(0.1, 2);
      model.update([[[0], sameValues]]);
      await Promise.resolve();
      await Promise.resolve();
      expect(typedOutput<typeof initial>(model).state).toBe(initial);
      expect(typedOutput<typeof initial>(model).state[0]).toBe(leaf);

      model.update([[[0, 0], 0.1], [[0, 1], 0.2]]);
      await waitFor(() => typedOutput<typeof initial>(model).state[0][1] === Math.fround(0.2));
      const after = typedOutput<typeof initial>(model);
      expect(after.state[0]).toBeInstanceOf(Float32Array);
      expect(after.dirty.indices(0)).toEqual([1]);
      expect(after.state[1]).toBe(initial[1]);
      expect([...leaf]).toEqual([Math.fround(0.1), 2]);
    } finally {
      model.dispose();
    }
  });

  it.runIf(float16 !== undefined)("preserves a Float16Array brand and tracks native rounding", async () => {
    const Float16 = float16!;
    const initial = new Float16([1, 2]);
    const model = Behavon.createModel(TypedArrayStateModel, initial);
    try {
      model.update([[[0], 1 + 2 ** -13], [[1], 1 + 2 ** -10]]);
      await waitFor(() => typedOutput<NumericView>(model).state[1] === 1 + 2 ** -10);
      const { state, dirty } = typedOutput<NumericView>(model);
      expect(state).toBeInstanceOf(Float16);
      expect(state[0]).toBe(1);
      expect(initial[1]).toBe(2);
      expect(dirty.indices()).toEqual([1]);
    } finally {
      model.dispose();
    }
  });

  it("preserves Buffer as an opaque ordinary-array leaf and rejects it as a TypedArray root", async () => {
    const original = Buffer.from([1, 2]);
    const replacement = Buffer.from([1, 2]);
    expect(() => Behavon.createModel(TypedArrayStateModel, original)).toThrow(/standard TypedArray/i);

    const initial = [original, [3]];
    const model = Behavon.createModel(TypedArrayStateModel, initial);
    model.update([[[0], replacement]]);
    await waitFor(() => typedOutput<typeof initial>(model).state[0] === replacement);
    const after = typedOutput<typeof initial>(model);
    expect(after.state[0]).toBe(replacement);
    expect(after.state[1]).toBe(initial[1]);
    expect(after.dirty.indices()).toEqual([0]);
    expect(after.dirty.indices(0)).toEqual([]);
    expect(after.dirty.has(0, 0)).toBe(false);

    const failure = await captureScheduledFailure(() => model.update([[[0, 0], 99]]));
    expect(failure).toBeInstanceOf(Error);
    expect(inspectModelInstanceForTests(model).status).toBe("disposed");
    expect([...replacement]).toEqual([1, 2]);
  });

  it("supports BigInt typed values and keeps a disposed setter inert", async () => {
    const initial = BigInt64Array.of(2n, 3n);
    const model = Behavon.createModel(TypedArrayStateModel, initial);
    let result: ReturnType<typeof typedOutput<BigInt64Array>>;
    try {
      model.update([[[0], (value: bigint) => value + 5n], [[1], (1n << 64n) + 8n]]);
      await waitFor(() => typedOutput<BigInt64Array>(model).state[1] === 8n);
      result = typedOutput<BigInt64Array>(model);
      expect([...result.state]).toEqual([7n, 8n]);
      expect([...initial]).toEqual([2n, 3n]);
      expect(result.dirty.indices()).toEqual([0, 1]);
    } finally {
      model.dispose();
    }
    expect(() => result.setAt([0], 99n)).not.toThrow();
    await Promise.resolve();
    expect([...result.state]).toEqual([7n, 8n]);
  });

  it("rejects typed path or root errors before publishing a partial write", async () => {
    const cases: [TypedTestRoot, Parameters<TypedTestPort["update"]>[0], RegExp][] = [
      [Uint8Array.of(1, 2), [[[0], 99], [[2], 8]], /index 2.*length 2/],
      [Uint8Array.of(1, 2), [[[0], 99], [[0, 0], 8]], /array|TypedArray/i],
      [Uint8Array.of(1, 2), [[[0], 99], [[], Int16Array.of(1, 2)]], /root.*(?:brand|type|Uint8)/i],
      [Uint8Array.of(1, 2), [[[0], 99], [[], [1, 2]]], /root.*(?:array|type)/i],
      [BigInt64Array.of(1n, 2n), [[[0], 99n], [[1], 8]], /BigInt/i],
    ];
    for (const [initial, changes, expected] of cases) {
      const model = Behavon.createModel(TypedArrayStateModel, initial);
      const { state, setAt } = typedOutput(model);
      const retained = [...state];
      const failure = await captureScheduledFailure(() => model.update(changes));
      expect(failure).toBeInstanceOf(Error);
      expect((failure as Error).message).toMatch(expected);
      expect(inspectModelInstanceForTests(model).status).toBe("disposed");
      expect(inspectRetainedOperationForTests(setAt).cell).toBeUndefined();
      expect([...state]).toEqual(retained);
    }
  });

  it("rejects detached, resizable and shared TypedArray roots", () => {
    const detached = Uint8Array.of(1, 2);
    structuredClone(detached.buffer, { transfer: [detached.buffer] });
    for (const view of [
      detached,
      new Uint8Array(new ArrayBuffer(4, { maxByteLength: 8 })),
      new Uint8Array(new SharedArrayBuffer(4)),
    ]) {
      expect(() => Behavon.createModel(TypedArrayStateModel, view)).toThrow(/useArrayState|TypedArray/i);
    }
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
    cycleB.push(cycleB, "replaced");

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
    expect(outputOf(cyclic)).toBe(4);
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
        (setAt as unknown as (path: readonly number[], update: unknown) => void)([0, 0], 99);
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
    if (process.env.BEHAVON_TEST_QA === "1") {
      expect(warning).not.toHaveBeenCalled();
    } else {
      expect(warning).toHaveBeenCalledTimes(1);
      expect(String(warning.mock.calls[0]?.[0])).toMatch(/useArrayState setter.*nontransactional/);
    }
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

/* eslint-disable behavon-hooks/evaluation-purity -- these tests leak the setter and count evaluations from the Model body */
// BUG-096. An update that returns the array it was given is not a replacement: it must not widen dirty and must
// not stop a change that came back to its committed value from being taken back.
describe("useArrayState updates that return the array they were given", () => {
  const nextTick = (): Promise<void> => Promise.resolve();
  type Grid = readonly (readonly number[])[];

  interface SameHarness<State extends readonly unknown[]> {
    setAt: ArrayStateSetter<State>;
    setOther: StateSetter<number>;
    state: State;
    dirty: ArrayStateDirty;
    first: State;
    evaluations: number;
    stateEffects: number;
    dirtyEffects: number;
    dispose(): void;
  }

  function mountSame<State extends readonly unknown[]>(
    initial: () => State,
    body?: (h: SameHarness<State>) => void,
  ): SameHarness<State> {
    const h = { evaluations: 0, stateEffects: 0, dirtyEffects: 0 } as SameHarness<State>;
    const ref = Behavon.createModel(() => {
      const [state, setAt, dirty] = Behavon.useArrayState<State>(initial);
      const [, setOther] = Behavon.useState(0);
      h.evaluations += 1;
      h.setAt = setAt;
      h.setOther = setOther;
      h.state = state as State;
      h.dirty = dirty;
      h.first ??= state as State;
      body?.(h);
      Behavon.useEffect(() => { h.stateEffects += 1; }, [state]);
      Behavon.useEffect(() => { h.dirtyEffects += 1; }, [dirty]);
      return state;
    }, undefined);
    h.dispose = () => ref.dispose();
    return h;
  }

  const grid = (): Grid => [[0, 0, 0, 0], [0, 0, 0, 0]];
  const sameRoot = (h: SameHarness<Grid>): void => h.setAt([], (rows) => rows);
  const increment = (h: SameHarness<Grid>): void => h.setAt([0, 0], (n) => n + 1);

  it.each([
    ["after the change", (h: SameHarness<Grid>) => { increment(h); sameRoot(h); }],
    ["before the change", (h: SameHarness<Grid>) => { sameRoot(h); increment(h); }],
    ["between two changes", (h: SameHarness<Grid>) => { increment(h); sameRoot(h); h.setAt([0, 0], (n) => n + 1); h.setAt([0, 0], (n) => n - 1); }],
    ["ten times", (h: SameHarness<Grid>) => { increment(h); for (let i = 0; i < 10; i += 1) sameRoot(h); }],
    ["as a value while the root is still the committed one", (h: SameHarness<Grid>) => { h.setAt([], h.state); increment(h); }],
    ["below the root", (h: SameHarness<Grid>) => { increment(h); h.setAt([0], (row) => row); h.setAt([1], (row) => row); }],
  ])("reports only the changed cell when the same root comes back %s", async (_name, act) => {
    const h = mountSame(grid);
    await nextTick();
    act(h);
    await nextTick();
    expect(h.state).toEqual([[1, 0, 0, 0], [0, 0, 0, 0]]);
    expect(h.dirty.indices()).toEqual([0]);
    expect(h.dirty.indices(0)).toEqual([0]);
    expect(h.dirty.lengthChanged()).toBe(false);
    expect(h.dirty.lengthChanged(0)).toBe(false);
    expect(h.dirty.has(0, 0)).toBe(true);
    expect(h.dirty.has(0, 1)).toBe(false);
    expect(h.dirty.has(1)).toBe(false);
    expect(h.state[1]).toBe(h.first[1]);
    expect([h.evaluations, h.stateEffects, h.dirtyEffects]).toEqual([2, 2, 2]);
    h.dispose();
  });

  describe.each([false, true])("with intervening identity update = %s", (identity) => {
    it.each([
      ["VF", 6], ["FV", 5], ["VV", 5], ["FF", 2],
    ] as const)("preserves snapshot and updater order in one batch (%s)", async (order, expected) => {
      const h = mountSame<readonly number[]>(() => [0, 0]);
      await nextTick();
      const value = (h.state[0] as number) + 5;
      const enqueue = (kind: string): void => {
        if (kind === "V") h.setAt([0], value);
        else h.setAt([0], (n) => n + 1);
      };
      enqueue(order.charAt(0));
      if (identity) h.setAt([], (root) => root);
      enqueue(order.charAt(1));
      await nextTick();
      expect(h.state).toEqual([expected, 0]);
      expect(h.dirty.indices()).toEqual([0]);
      expect(h.dirty.lengthChanged()).toBe(false);
      expect([h.stateEffects, h.dirtyEffects]).toEqual([2, 2]);
      h.dispose();
    });

    it.each([true, false])("respects the scope of a later value write (whole root %s)", async (whole) => {
      const h = mountSame<readonly number[]>(() => [0, 0]);
      await nextTick();
      h.setAt([1], (n) => n + 1);
      if (identity) h.setAt([], (root) => root);
      if (whole) h.setAt([], [5, 0]);
      else h.setAt([0], 5);
      await nextTick();
      expect(h.state).toEqual(whole ? [5, 0] : [5, 1]);
      expect(h.dirty.indices()).toEqual(whole ? [0] : [0, 1]);
      expect(h.dirty.lengthChanged()).toBe(false);
      h.dispose();
    });
  });

  it.each([255, 256, 257])("compares offset Float64 views by value at shared length %i", async (length) => {
    const before = new Float64Array(length + 1).subarray(1);
    const after = new Float64Array(length + 3).subarray(2);
    new BigUint64Array(before.buffer, before.byteOffset)[31] = 0x7ff8000000000001n;
    new BigUint64Array(after.buffer, after.byteOffset)[31] = 0x7ff8000000000002n;
    after[32] = -0;
    after[64] = 1;
    after[length - 1] = 3;
    after[length] = 7;
    const expected = Array.from(after.keys()).filter((i) => !Object.is(before[i], after[i]));
    const h = mountSame<readonly Float64Array[]>(() => [before]);
    await nextTick();
    h.setAt([0], after);
    h.setAt([], (root) => root);
    await nextTick();
    expect(h.state[0]).toBe(after);
    expect(h.dirty.indices(0)).toEqual(expected);
    expect(h.dirty.has(0, 31)).toBe(false);
    expect(h.dirty.has(0, 32)).toBe(true);
    expect(h.dirty.lengthChanged(0)).toBe(true);
    expect(h.dirty.lengthChanged()).toBe(false);
    h.dispose();
  });

  it.each([31, 32, 33])("scans a short TypedArray row of length %i after the same root returns", async (length) => {
    const h = mountSame<readonly Uint8Array[]>(() => [new Uint8Array(length), new Uint8Array(length)]);
    await nextTick();
    const changed = length === 33 ? [31, 32] : [length - 1];
    for (const i of changed) h.setAt([0, i], 7);
    h.setAt([], (root) => root);
    await nextTick();
    expect(h.state[1]).toBe(h.first[1]);
    expect(h.dirty.indices()).toEqual([0]);
    expect(h.dirty.indices(0)).toEqual(changed);
    expect(h.dirty.indices(1)).toEqual([]);
    expect(h.dirty.has(0, 31)).toBe(length >= 32);
    expect(h.dirty.has(0, 32)).toBe(length === 33);
    expect(h.dirty.lengthChanged(0)).toBe(false);
    for (const i of changed) expect(h.state[0]?.[i]).toBe(7);
    h.dispose();
  });

  it.each([16, 24, 30, 32])("restores only cancelled Float32 rows without changing a retained root, width %i", async (width) => {
    for (const partial of [false, true]) {
      const h = mountSame<readonly Float32Array[]>(() => [new Float32Array(width), new Float32Array(width)]);
      await nextTick();
      for (const v of [1, 2, 1]) {
        const previous = h.state;
        let captured: readonly unknown[] | undefined;
        let capturedRow: unknown;
        for (const row of [0, 1]) {
          h.setAt([row, 0], 3);
          h.setAt([row, 1], 3);
          h.setAt([row, 0], partial && row === 1 ? 0 : v);
          h.setAt([row, 1], partial && row === 0 ? v : 0);
        }
        h.setAt([], (root) => {
          captured = root;
          capturedRow = root[1];
          return root;
        });
        await nextTick();
        expect(captured?.[1]).toBe(capturedRow);
        expect(capturedRow).not.toBe(previous[1]);
        expect(h.state === captured).toBe(!partial);
        expect(h.state[1] === previous[1]).toBe(partial);
        expect(h.state.map((row) => [row[0], row[1]])).toEqual(partial ? [[v, v], [0, 0]] : [[v, 0], [v, 0]]);
        expect(h.dirty.indices()).toEqual(partial ? [0] : [0, 1]);
        expect(h.dirty.indices(0)).toEqual(partial ? [0, 1] : [0]);
        expect(h.dirty.indices(1)).toEqual(partial ? [] : [0]);
        expect(h.dirty.lengthChanged(0)).toBe(false);
      }
      expect([h.stateEffects, h.dirtyEffects]).toEqual([4, 4]);
      h.dispose();
    }
  });

  it.each([255, 256, 257])("reports only surviving changes when Float32 shrinks to %i", async (length) => {
    const before = new Float32Array(length + 1);
    before[0] = NaN;
    const after = before.slice(0, length);
    after[length - 1] = -0;
    const h = mountSame<readonly Float32Array[]>(() => [before]);
    await nextTick();
    h.setAt([0], after);
    h.setAt([], (root) => root);
    await nextTick();
    expect(h.dirty.indices(0)).toEqual([length - 1]);
    expect(h.dirty.has(0, length)).toBe(false);
    expect(h.dirty.lengthChanged(0)).toBe(true);
    expect(h.state[0]?.[length - 1]).toBe(-0);
    h.dispose();
  });

  it.each([false, true])("reads the committed row again during reconciliation (throw %s)", async (fail) => {
    const first = [0, 0];
    const rows = [first];
    const error = new Error("second row read");
    let armed = false;
    let reads = 0;
    Object.defineProperty(rows, 0, {
      get() {
        if (!armed || ++reads === 1) return first;
        if (fail) throw error;
        return [0, 5];
      },
    });
    const h = mountSame<Grid>(() => rows);
    await nextTick();
    const queue = (): void => {
      h.setAt([0, 0], 1);
      h.setAt([], (root) => {
        armed = true;
        return root;
      });
    };
    if (fail) {
      expect(await captureScheduledFailure(queue)).toBe(error);
      expect(h.state).toBe(rows);
      expect([h.stateEffects, h.dirtyEffects]).toEqual([1, 1]);
    } else {
      queue();
      await nextTick();
      expect(h.dirty.indices(0)).toEqual([0, 1]);
    }
    expect(reads).toBe(2);
    if (!fail) h.dispose(); // A failed evaluation already disposed the Model.
  });

  it("takes a cancelled change back and does not commit when the same root came back in the batch", async () => {
    const h = mountSame(grid);
    await nextTick();
    increment(h);
    h.setAt([0, 0], (n) => n - 1);
    sameRoot(h);
    await nextTick();
    expect(h.state).toBe(h.first);
    expect([h.stateEffects, h.dirtyEffects]).toEqual([1, 1]);
    h.dispose();
  });

  it("keeps the range of a length change, a row replacement and a fully changed row", async () => {
    const longer = mountSame(grid);
    await nextTick();
    longer.setAt([0], (row) => [...row, 9]);
    sameRoot(longer);
    await nextTick();
    expect(longer.dirty.indices(0)).toEqual([4]);
    expect(longer.dirty.lengthChanged(0)).toBe(true);
    expect(longer.dirty.has(0, 0)).toBe(false);
    longer.dispose();

    const replaced = mountSame(grid);
    await nextTick();
    replaced.setAt([0], [5, 0, 0, 0]);
    sameRoot(replaced);
    await nextTick();
    expect(replaced.dirty.indices(0)).toEqual([0]);
    expect(replaced.dirty.lengthChanged(0)).toBe(false);
    replaced.dispose();

    const all = mountSame(grid);
    await nextTick();
    for (let c = 0; c < 4; c += 1) all.setAt([0, c], 7);
    sameRoot(all);
    await nextTick();
    expect(all.dirty.indices(0)).toEqual([0, 1, 2, 3]);
    expect(all.dirty.lengthChanged(0)).toBe(false);
    expect(all.dirty.indices()).toEqual([0]);
    all.dispose();
  });

  it("works three levels deep when an array below the root comes back", async () => {
    const h = mountSame<readonly (readonly (readonly number[])[])[]>(() => [[[0, 0], [0, 0]], [[0, 0], [0, 0]]]);
    await nextTick();
    h.setAt([0, 0, 0], 1);
    h.setAt([0], (plane) => plane);
    h.setAt([1], (plane) => plane);
    await nextTick();
    expect(h.state).toEqual([[[1, 0], [0, 0]], [[0, 0], [0, 0]]]);
    expect(h.dirty.indices()).toEqual([0]);
    expect(h.dirty.indices(0)).toEqual([0]);
    expect(h.dirty.indices(0, 0)).toEqual([0]);
    expect(h.dirty.lengthChanged(0)).toBe(false);
    expect(h.dirty.lengthChanged(0, 0)).toBe(false);
    expect(h.state[0]![1]).toBe(h.first[0]![1]);
    expect(h.state[1]).toBe(h.first[1]);
    h.dispose();
  });

  it("restores TypedArray rows whose writes convert to the committed value", async () => {
    const h = mountSame<readonly Uint8Array[]>(() => [new Uint8Array(4), new Uint8Array(4)]);
    await nextTick();
    h.setAt([0, 0], 256);
    h.setAt([], (rows) => rows);
    await nextTick();
    expect(h.state).toBe(h.first);
    expect([h.stateEffects, h.dirtyEffects]).toEqual([1, 1]);
    h.dispose();
  });

  it("reads indices past 31 and long TypedArrays exactly", async () => {
    const wide = mountSame<readonly (readonly number[])[]>(() => [Array.from({ length: 70 }, () => 0), [0]]);
    await nextTick();
    wide.setAt([0, 40], 1);
    wide.setAt([0, 69], 1);
    wide.setAt([0, 31], 1);
    wide.setAt([0, 32], 1);
    wide.setAt([0, 32], 0);
    wide.setAt([], (rows) => rows);
    await nextTick();
    expect(wide.dirty.indices(0)).toEqual([31, 40, 69]);
    expect([31, 32, 40, 41, 69].map((c) => wide.dirty.has(0, c))).toEqual([true, false, true, false, true]);
    expect(wide.dirty.lengthChanged(0)).toBe(false);
    wide.dispose();

    for (const make of [() => new Float32Array(600), () => new Float64Array(600), () => new BigInt64Array(600)]) {
      const long = mountSame<readonly (Float32Array | Float64Array | BigInt64Array)[]>(() => [make()]);
      await nextTick();
      const big = long.first[0] instanceof BigInt64Array;
      const setCell = long.setAt as unknown as (path: readonly number[], value: unknown) => void;
      setCell([0, 5], big ? 3n : Number.NaN);
      setCell([0, 300], big ? 1n : -0);
      setCell([0, 599], big ? 2n : 0.5);
      setCell([0, 7], big ? 0n : 0);
      long.setAt([], (rows) => rows);
      await nextTick();
      expect(long.dirty.indices(0)).toEqual([5, 300, 599]);
      expect([5, 7, 300, 301, 599].map((c) => long.dirty.has(0, c))).toEqual([true, false, true, false, true]);
      expect(long.dirty.lengthChanged(0)).toBe(false);
      long.dispose();
    }
  });

  it("still reports a copied row whole when the root is really replaced", async () => {
    const h = mountSame(grid);
    await nextTick();
    increment(h);
    h.setAt([], (rows) => [...rows]);
    await nextTick();
    expect(h.state).toEqual([[1, 0, 0, 0], [0, 0, 0, 0]]);
    expect(h.dirty.indices(0)).toEqual([0, 1, 2, 3]);
    expect(h.dirty.lengthChanged(0)).toBe(true);
    expect(h.dirty.has(1)).toBe(false);
    h.dispose();
  });

  it("gives an empty dirty and no state Effect when another state commits the evaluation", async () => {
    const h = mountSame(grid);
    await nextTick();
    h.setOther(1);
    await nextTick();
    const before = [h.stateEffects, h.dirtyEffects];
    for (let round = 0; round < 3; round += 1) {
      increment(h);
      sameRoot(h);
      h.setAt([0, 0], (n) => n - 1);
      h.setOther((n) => n + 1);
      await nextTick();
      expect(h.state).toBe(h.first);
      expect(h.dirty.isEmpty).toBe(true);
    }
    expect([h.stateEffects, h.dirtyEffects]).toEqual(before);
    h.dispose();
  });

  it("gives the same result when the same root comes back in a later attempt of the evaluation", async () => {
    let returned = false;
    const h = mountSame(grid, (harness) => {
      if (harness.state[0]![0] === 1 && !returned) {
        returned = true;
        harness.setAt([], (rows) => rows);
      }
    });
    await nextTick();
    increment(h);
    await nextTick();
    expect(returned).toBe(true);
    expect(h.state).toEqual([[1, 0, 0, 0], [0, 0, 0, 0]]);
    expect(h.dirty.indices()).toEqual([0]);
    expect(h.dirty.indices(0)).toEqual([0]);
    expect(h.dirty.lengthChanged(0)).toBe(false);
    expect(h.state[1]).toBe(h.first[1]);
    h.dispose();
  });

  it("does not fold a fully changed array into all new when the same root came back", async () => {
    const h = mountSame<readonly (readonly (readonly number[])[])[]>(() => [[[0, 0], [0, 0]], [[0, 0], [0, 0]]]);
    await nextTick();
    for (const r of [0, 1]) for (const c of [0, 1]) h.setAt([0, r, c], 7);
    h.setAt([], (planes) => planes);
    await nextTick();
    expect(h.dirty.indices(0)).toEqual([0, 1]);
    expect(h.dirty.indices(0, 0)).toEqual([0, 1]);
    expect([h.dirty.lengthChanged(0), h.dirty.lengthChanged(0, 0), h.dirty.lengthChanged(0, 1)]).toEqual([false, false, false]);
    h.dispose();
  });

  it("leaves no record on the way to an array that came back, so a replaced array above still reads as all new", async () => {
    const h = mountSame<readonly (readonly (readonly number[])[])[]>(() => [[[0, 0], [0, 0]], [[0, 0], [0, 0]]]);
    await nextTick();
    h.setAt([], (planes) => [planes[0]!.map((row) => [...row]), planes[1]!]);
    h.setAt([0, 1], (row) => row);
    await nextTick();
    expect(h.dirty.indices()).toEqual([0]);
    expect(h.dirty.indices(0)).toEqual([0, 1]);
    expect(h.dirty.lengthChanged(0)).toBe(true);
    expect(h.state[0]).not.toBe(h.first[0]);
    h.dispose();
  });

  it("keeps the record of cells past index 31 when the evaluation is tried again", async () => {
    let again = false;
    const h = mountSame<readonly number[]>(() => Array.from({ length: 70 }, () => 0), (harness) => {
      if (harness.state[40] === 1 && !again) {
        again = true;
        harness.setAt([1], 1);
      }
    });
    await nextTick();
    h.setAt([40], 1);
    h.setAt([69], 1);
    await nextTick();
    expect(again).toBe(true);
    expect(h.dirty.indices()).toEqual([1, 40, 69]);
    expect([h.dirty.has(40), h.dirty.has(41)]).toEqual([true, false]);
    h.dispose();
  });

  it("gives the same value, references and dirty as the same calls without the ones that return what they got", async () => {
    let seed = 96;
    const random = (n: number): number => {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
      return (seed >>> 8) % n;
    };
    const used = { cell: 0, row: 0, sameRoot: 0, sameRow: 0, sameUnsafe: 0 };
    const observe = (h: SameHarness<Grid>): unknown => ({
      state: h.state,
      rows: h.state.map((row, r) => row === h.first[r]),
      root: h.state === h.first,
      indices: h.dirty.indices(),
      below: h.state.map((_row, r) => [h.dirty.indices(r), h.dirty.lengthChanged(r), h.dirty.has(r)]),
      cells: h.state.map((row, r) => row.map((_cell, c) => h.dirty.has(r, c))),
      effects: [h.stateEffects, h.dirtyEffects],
    });
    for (let round = 0; round < 80; round += 1) {
      const withSame = mountSame(grid);
      const without = mountSame(grid);
      await nextTick();
      // One commit first: the dirty of the first evaluation reads as all changed and is not what is compared here.
      withSame.setOther(1);
      without.setOther(1);
      await nextTick();
      const calls: ((h: SameHarness<Grid>) => void)[] = [];
      const same: boolean[] = [];
      for (let n = 1 + random(5); n > 0; n -= 1) {
        const kind = random(6);
        const r = random(2), c = random(4), value = random(2);
        if (kind === 0) { used.cell += 1; same.push(false); calls.push((h) => h.setAt([r, c], value)); }
        else if (kind === 1) { used.cell += 1; same.push(false); calls.push((h) => h.setAt([r, c], (cell) => (cell + 1) % 2)); }
        else if (kind === 2) { used.row += 1; same.push(false); calls.push((h) => h.setAt([r], (row) => [...row])); }
        else if (kind === 3) { used.sameRoot += 1; same.push(true); calls.push((h) => h.setAt([], (rows) => rows)); }
        else if (kind === 4) { used.sameRow += 1; same.push(true); calls.push((h) => h.setAt([r], (row) => row)); }
        else { used.sameUnsafe += 1; same.push(true); calls.push((h) => h.setAt.unsafe((refs) => refs)); }
      }
      calls.forEach((call, i) => { call(withSame); if (!same[i]) call(without); });
      await nextTick();
      const expected = observe(without) as { effects: number[] };
      const actual = observe(withSame) as { effects: number[] };
      // setAt.unsafe gives a new dirty object to an evaluation that commits; the other answers must not move.
      if (calls.some((_call, i) => same[i]) && actual.effects[0] === expected.effects[0]) actual.effects = expected.effects;
      expect(actual).toEqual(expected);
      withSame.dispose();
      without.dispose();
    }
    for (const count of Object.values(used)) expect(count).toBeGreaterThan(20);
  }, 30_000);

  it.each(["plain", "row", "root", "replace", "throw"])("observes an untouched trailing Proxy row only during a root scan (%s)", async (mode) => {
    const rows = Array.from({ length: 10_000 }, () => [0, 0]);
    const error = new Error("trailing row");
    let armed = false;
    let reads = 0;
    const proxy = new Proxy(rows, {
      get(target, key, receiver) {
        if (armed && key === "9999") {
          reads += 1;
          if (mode === "throw") throw error;
          if (mode === "replace") return [7, 0];
        }
        return Reflect.get(target, key, receiver);
      },
    });
    const h = mountSame<Grid>(() => proxy);
    await nextTick();
    const queue = (): void => {
      h.setAt([0, 0], 1);
      h.setAt([0, 1], () => {
        armed = true;
        return 2;
      });
      if (mode === "row") h.setAt([0], (row) => row);
      else if (mode !== "plain") h.setAt([], (root) => root);
    };
    if (mode === "throw") {
      const failure = await captureScheduledFailure(queue);
      armed = false;
      expect(failure).toBe(error);
      expect(reads).toBe(1);
      expect(h.state).toBe(proxy);
      expect([h.stateEffects, h.dirtyEffects]).toEqual([1, 1]);
      return;
    }
    queue();
    await nextTick();
    armed = false;
    expect(reads).toBe(mode === "plain" || mode === "row" ? 0 : 1);
    expect(h.dirty.indices()).toEqual(mode === "replace" ? [0, 9999] : [0]);
    expect(h.dirty.indices(9999)).toEqual(mode === "replace" ? [0, 1] : []);
    expect(h.state[9999]).toBe(rows[9999]);
    h.dispose();
  });

  it.each(["root", "repeated row"])("publishes only changed row sums across edits, balanced changes and cancellation (%s)", async (mode) => {
    interface OutputPort { changed: Signal<[sum: number]> }
    const port = Behavon.createPort<OutputPort>({ changed: Behavon.SignalType() });
    const events: number[] = [];
    const outputs: number[] = [];
    const firstRowOutputs: number[] = [];
    const changedRows: Array<readonly number[]> = [];
    const columns: Array<readonly number[]> = [];
    let setAt!: ArrayStateSetter<Grid>;
    const Cells: Model<undefined, readonly [readonly number[], number], OutputPort> = () => {
      const [rows, set, dirty] = Behavon.useArrayState<Grid>([[0, 0], [0, 0]]);
      setAt = set;
      const [sum, setSum] = Behavon.useState(0);
      const body = Behavon.useCallback((_sum: number) => undefined, []);
      const changed = Behavon.useSignal(port, "changed", body);
      Behavon.useExport(port, "changed");
      Behavon.useEffect(() => {
        if (dirty.isInitial || dirty.isEmpty) return;
        changedRows.push(dirty.indices());
        for (const r of dirty.indices()) {
          if (r !== 1) continue;
          columns.push(dirty.indices(r));
          const next = rows[r].reduce((a, b) => a + b, 0);
          if (sum !== next) {
            setSum(next);
            changed(next);
          }
        }
      }, [rows, dirty, sum, setSum, changed]);
      const firstRow = rows[0];
      const output = Behavon.useMemo(() => [firstRow, sum] as const, [firstRow, sum]);
      return output;
    };
    const cells = Behavon.createModel(Cells, undefined);
    const destination = Behavon.createPort<{ receive: Slot<[number]> }>({ receive: Behavon.SlotType() });
    const consumer = Behavon.createModel((source: typeof cells) => {
      const [[row, sum]] = Behavon.useModel(source);
      const total = row.reduce((a, b) => a + b, 0);
      Behavon.useEffect(() => { firstRowOutputs.push(total); }, [row, total]);
      const signals = Behavon.usePort(source);
      const receive = Behavon.useCallback((value: number) => { events.push(value); }, []);
      const slot = Behavon.useSlot(destination, "receive", receive);
      Behavon.useConnect(signals.changed, slot);
      Behavon.useEffect(() => { outputs.push(sum); }, [sum]);
      return [total, sum] as const;
    }, cells);
    await nextTick();
    setAt([0, 1], 7);
    setAt([], (root) => root);
    await nextTick();
    expect(outputOf(consumer)).toEqual([7, 0]);
    expect(firstRowOutputs).toEqual([0, 7]);
    expect(changedRows).toEqual([[0]]);
    expect(events).toEqual([]);
    expect(outputs).toEqual([0]);
    for (const [a, b] of [[4, 0], [3, 1], [3, 1]] as const) {
      setAt([1, 0], 99);
      if (mode === "repeated row") {
        setAt([1], (row) => row);
        setAt([1], (row) => row);
      }
      setAt([1, 0], a);
      setAt([1, 1], b);
      if (mode === "root") setAt([], (root) => root);
      await nextTick();
      expect(outputOf(consumer)).toEqual([7, 4]);
      expect(events).toEqual([4]);
      expect(outputs).toEqual([0, 4]);
      expect(firstRowOutputs).toEqual([0, 7]);
    }
    expect(changedRows).toEqual([[0], [1], [1]]);
    expect(columns).toEqual([[0], [0, 1]]);
    consumer.dispose();
    cells.dispose();
  });

  it.each(["plain", "mark first", "mark last", "retry"])("retains exact high columns across mixed Float32 row widths (%s)", async (mode) => {
    const published: number[][] = [];
    const last: number[] = [];
    const neighbor: number[] = [];
    let retried = false;
    const h = mountSame<readonly Float32Array[]>(
      () => [new Float32Array(30), new Float32Array(60), new Float32Array(120)],
      ({ state, setAt, dirty }) => {
        if (mode === "retry" && !retried && state[2][35] === 4) {
          retried = true;
          setAt([], (rows) => rows);
        }
        Behavon.useEffect(() => {
          if (!dirty.has(2)) return;
          const output = published.at(-1)?.slice() ?? [0, 0, 0, 0];
          for (const c of dirty.indices(2)) {
            if (c >= 32 && c <= 35) output[c - 32] = state[2][c];
            if (c === 35) last.push(state[2][c]);
            if (c === 36) neighbor.push(state[2][c]);
          }
          published.push(output);
        }, [state, dirty]);
      },
    );
    await nextTick();
    const mark = (): void => h.setAt.unsafe((refs) => {
      refs.dirty.mark(2, 35);
      refs.dirty.mark(2, 32);
      return refs;
    });
    if (mode === "mark first") mark();
    h.setAt([1, 59], 7);
    for (const c of [35, 32, 34, 33]) h.setAt([2, c], c - 31);
    h.setAt([1, 59], 0);
    if (mode === "mark last") mark();
    await nextTick();
    expect(retried).toBe(mode === "retry");
    expect(h.state[0]).toBe(h.first[0]);
    expect(h.state[1]).toBe(h.first[1]);
    expect(h.state[2]).not.toBe(h.first[2]);
    expect(h.state[1][59]).toBe(0);
    const previous = h.dirty;
    const indices = previous.indices(2);
    expect(Object.isFrozen(indices)).toBe(true);
    expect(previous.indices()).toEqual([2]);
    expect(indices).toEqual([32, 33, 34, 35]);
    expect(previous.lengthChanged(2)).toBe(false);
    for (const c of [31, 36, 64, 119, 120]) expect(previous.has(2, c)).toBe(false);
    expect(published).toEqual([[0, 0, 0, 0], [1, 2, 3, 4]]);
    h.setAt([2, 35], 8);
    h.setAt([], (rows) => rows);
    await nextTick();
    expect(h.dirty.indices(2)).toEqual([35]);
    expect(previous.indices(2)).toEqual([32, 33, 34, 35]);
    expect(previous.has(2, 32)).toBe(true);
    expect(h.dirty.has(2, 32)).toBe(false);
    const committed = h.state;
    h.setAt([2, 35], 9);
    h.setAt([2, 35], 8);
    h.setAt([], (rows) => rows);
    await nextTick();
    expect(h.state).toBe(committed);
    expect(published).toEqual([[0, 0, 0, 0], [1, 2, 3, 4], [1, 2, 3, 8]]);
    expect(last).toEqual([0, 4, 8]);
    expect(neighbor).toEqual([0]);
    expect([h.stateEffects, h.dirtyEffects]).toEqual([3, 3]);
    h.dispose();
  });

  it.each(["plain", "repeat", "retry after return", "retry after writes", "other row", "replace"])(
    "keeps retained rows and updates selected and unselected columns (%s)", async (mode) => {
      const retained: Grid[number][] = [];
      const columns: number[][] = [];
      const observe = (row: Grid[number]): Grid[number] => {
        retained.push(row);
        return row;
      };
      const finish = (set: ArrayStateSetter<Grid>): void => {
        if (mode === "replace") set([0], [1, 0]);
        set([0, 1], (n) => n + 2);
        set([1, 0], (n) => n + 3);
      };
      const h = mountSame<Grid>(() => [[0, 0], [0, 0], [0, 0]], ({ state, setAt, dirty, evaluations }) => {
        if (evaluations === 2) {
          if (mode === "retry after return") {
            setAt([0], observe);
            finish(setAt);
          }
          if (mode === "retry after writes") setAt([1], (row) => row);
        }
        Behavon.useEffect(() => {
          if (dirty.isInitial || dirty.isEmpty) return;
          const next = columns.at(-1)?.slice() ?? [0, 0, 0, 0, 0, 0];
          for (const r of dirty.indices()) {
            for (const c of dirty.indices(r)) next[2 * r + c] = state[r][c];
          }
          columns.push(next);
        }, [state, dirty]);
      });
      await nextTick();
      h.setAt([0, 0], 1);
      if (mode !== "plain") {
        const r = mode === "other row" ? 2 : 0;
        h.setAt([r], observe);
        if (mode !== "retry after return") h.setAt([r], observe);
      }
      if (mode !== "retry after return") finish(h.setAt);
      await nextTick();
      expect(h.evaluations).toBe(mode.startsWith("retry") ? 3 : 2);
      expect(retained).toHaveLength(mode === "plain" ? 0 : 2);
      if (retained.length) {
        expect(retained[0]).toBe(retained[1]);
        expect(retained[0]).toEqual(mode === "other row" ? [0, 0] : [1, 0]);
        expect(h.state[0]).not.toBe(retained[0]);
      }
      expect(h.state[2]).toBe(h.first[2]);
      expect(h.state).toEqual([[1, 2], [3, 0], [0, 0]]);
      const previous = h.dirty;
      expect(previous.indices()).toEqual([0, 1]);
      expect(previous.indices(0)).toEqual([0, 1]);
      expect(previous.indices(1)).toEqual([0]);
      expect(previous.lengthChanged(0)).toBe(false);
      const committed = h.state;
      h.setAt([0, 0], 9);
      h.setAt([0], (row) => row);
      h.setAt([0], (row) => row);
      h.setAt([0, 0], 1);
      h.setAt([1, 1], 4);
      await nextTick();
      expect(h.state[0]).toBe(committed[0]);
      expect(h.dirty.indices()).toEqual([1]);
      expect(h.dirty.indices(1)).toEqual([1]);
      expect(previous.indices(1)).toEqual([0]);
      expect(columns).toEqual([[1, 2, 3, 0, 0, 0], [1, 2, 3, 4, 0, 0]]);
      expect([h.stateEffects, h.dirtyEffects]).toEqual([3, 3]);
      h.dispose();
    },
  );

  it("ends a failed batch without publishing a retained row or invoking later writes", async () => {
    const h = mountSame(grid);
    await nextTick();
    const error = new Error("row callback failed");
    const calls: string[] = [];
    const failure = await captureScheduledFailure(() => {
      h.setAt([0, 0], 1);
      h.setAt([0], (row) => { calls.push("return"); return row; });
      h.setAt([0], () => { calls.push("throw"); throw error; });
      h.setAt([1], (row) => { calls.push("later"); return row; });
    });
    expect(failure).toBe(error);
    expect(calls).toEqual(["return", "throw"]);
    expect(h.state).toBe(h.first);
    expect(h.state).toEqual(grid());
    expect([h.stateEffects, h.dirtyEffects]).toEqual([1, 1]);
    expect(() => h.dispose()).toThrow(/dispose\(\) called more than once/);
  });
});
/* eslint-enable behavon-hooks/evaluation-purity */
