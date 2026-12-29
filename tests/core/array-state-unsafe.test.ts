/* eslint-disable behavon-hooks/evaluation-purity -- these tests leak the setter and count evaluations from the Model body */
import { describe, expect, it, vi } from "vitest";
import Behavon, {
  type ArrayStateDirty,
  type ArrayStateSetter,
  type ArrayStateUnsafeDirty,
  type StateSetter,
} from "behavon";
import { createInspectionCollector } from "behavon/inspector";

const tick = (): Promise<void> => Promise.resolve();

type Arrays = readonly unknown[] | Float32Array | Uint8Array | BigInt64Array;

interface Harness<State extends Arrays> {
  setAt: ArrayStateSetter<State>;
  setOther: StateSetter<number>;
  state: unknown;
  dirty: ArrayStateDirty;
  first: unknown;
  evaluations: number;
  stateEffects: number;
  dirtyEffects: number;
  dispose(): void;
}

function mount<State extends Arrays>(initial: () => State): Harness<State> {
  const h = { evaluations: 0, stateEffects: 0, dirtyEffects: 0 } as Harness<State>;
  const ref = Behavon.createModel(() => {
    const [state, setAt, dirty] = Behavon.useArrayState<State>(initial);
    const [, setOther] = Behavon.useState(0);
    h.evaluations += 1;
    h.setAt = setAt;
    h.setOther = setOther;
    h.state = state;
    h.dirty = dirty;
    h.first ??= state;
    Behavon.useEffect(() => { h.stateEffects += 1; }, [state]);
    Behavon.useEffect(() => { h.dirtyEffects += 1; }, [dirty]);
    return state;
  }, undefined);
  h.dispose = () => ref.dispose();
  return h;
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
    await tick();
  } finally {
    process.emit = originalEmit;
  }
  return surfaced;
}

describe("useArrayState setAt.unsafe", () => {
  it("writes in place, keeps the reference and reports what the caller marked", async () => {
    const h = mount(() => [1, 2, 3]);
    await tick();
    expect([h.evaluations, h.stateEffects, h.dirtyEffects]).toEqual([1, 1, 1]);

    h.setAt.unsafe(({ array, dirty }) => {
      array[1] = 9;
      dirty.mark(1);
      return { array, dirty };
    });
    await tick();
    expect(h.state).toBe(h.first);
    expect(h.state).toEqual([1, 9, 3]);
    expect(h.dirty.isInitial).toBe(false);
    expect(h.dirty.isEmpty).toBe(false);
    expect(h.dirty.has()).toBe(true);
    expect(h.dirty.has(1)).toBe(true);
    expect(h.dirty.has(0)).toBe(false);
    expect(h.dirty.indices()).toEqual([1]);
    expect(h.dirty.lengthChanged()).toBe(false);
    // The change is known through dirty. The [state] Effect sees the same reference and does not run.
    expect([h.evaluations, h.stateEffects, h.dirtyEffects]).toEqual([2, 1, 2]);

    // The next evaluation has nothing marked.
    const marked = h.dirty;
    h.setOther(1);
    await tick();
    expect(h.dirty.isEmpty).toBe(true);
    expect([h.evaluations, h.stateEffects, h.dirtyEffects]).toEqual([3, 1, 3]);
    // The earlier evaluation's dirty still reads its own record.
    expect(marked.indices()).toEqual([1]);
    h.dispose();
  });

  it("does not commit when nothing is marked, and does not run the function again", async () => {
    const h = mount(() => [1, 2, 3]);
    await tick();
    let calls = 0;
    h.setAt.unsafe(({ array, dirty }) => {
      calls += 1;
      array[0] += 10;
      return { array, dirty };
    });
    await tick();
    expect(h.state).toEqual([11, 2, 3]);
    expect([h.stateEffects, h.dirtyEffects]).toEqual([1, 1]);
    h.setOther(1);
    await tick();
    expect(calls).toBe(1);
    expect(h.state).toEqual([11, 2, 3]);
    expect(h.dirty.isEmpty).toBe(true);
    h.dispose();
  });

  it("treats a path marked and then unmarked as unchanged and leaves the written value", async () => {
    const h = mount(() => [1, 2, 3]);
    await tick();
    h.setAt.unsafe(({ array, dirty }) => {
      array[2] = 7;
      dirty.mark(2);
      dirty.unmark(2);
      return { array, dirty };
    });
    await tick();
    expect(h.state).toEqual([1, 2, 7]);
    expect([h.stateEffects, h.dirtyEffects]).toEqual([1, 1]);
    h.dispose();
  });

  it("reads a marked array path as the existing dirty reads a replaced array: everything under it changed", async () => {
    const h = mount(() => [[1, 2], [3, 4]]);
    await tick();
    h.setAt.unsafe(({ array, dirty }) => {
      dirty.mark(0);
      dirty.mark(1, 0);
      return { array, dirty };
    });
    await tick();
    expect(h.dirty.indices()).toEqual([0, 1]);
    // An array path: the array and every cell under it.
    expect(h.dirty.has(0)).toBe(true);
    expect(h.dirty.lengthChanged(0)).toBe(true);
    expect(h.dirty.indices(0)).toEqual([0, 1]);
    expect(h.dirty.has(0, 0)).toBe(true);
    expect(h.dirty.has(0, 1)).toBe(true);
    expect(h.dirty.has(0, 2)).toBe(false);
    // A cell path: only that cell.
    expect(h.dirty.has(1)).toBe(true);
    expect(h.dirty.lengthChanged(1)).toBe(false);
    expect(h.dirty.indices(1)).toEqual([0]);
    expect(h.dirty.has(1, 0)).toBe(true);
    expect(h.dirty.has(1, 1)).toBe(false);
    expect(h.dirty.lengthChanged()).toBe(false);

    h.setAt.unsafe(({ array, dirty }) => {
      dirty.mark();
      return { array, dirty };
    });
    await tick();
    expect(h.dirty.has()).toBe(true);
    expect(h.dirty.lengthChanged()).toBe(true);
    expect(h.dirty.indices()).toEqual([0, 1]);
    expect(h.dirty.indices(1)).toEqual([0, 1]);
    expect(h.dirty.has(1, 1)).toBe(true);
    expect(h.dirty.lengthChanged(1)).toBe(true);
    h.dispose();
  });

  it("unmark removes only a mark written with the same path", async () => {
    const h = mount(() => [[1, 2], [3, 4]]);
    await tick();
    h.setAt.unsafe(({ array, dirty }) => {
      dirty.mark(0);
      dirty.unmark(0, 1);
      dirty.mark(1, 1);
      dirty.unmark(1);
      dirty.unmark();
      return { array, dirty };
    });
    await tick();
    // mark(0) is still there, so row 0 and all of its cells read as changed, (0, 1) included.
    expect(h.dirty.lengthChanged(0)).toBe(true);
    expect(h.dirty.indices(0)).toEqual([0, 1]);
    expect(h.dirty.has(0, 1)).toBe(true);
    expect(h.dirty.has(1, 1)).toBe(true);
    expect(h.dirty.has(1, 0)).toBe(false);
    expect(h.dirty.has(1)).toBe(true);
    expect(h.dirty.lengthChanged(1)).toBe(false);
    expect(h.dirty.indices()).toEqual([0, 1]);
    h.dispose();
  });

  it("does not check mark arguments and does not read marks for places the array lacks", async () => {
    const h = mount(() => [[1, 2, 3], [4, 5, 6]]);
    await tick();
    h.setAt.unsafe(({ array, dirty }) => {
      dirty.mark(-1);
      dirty.mark(0.5);
      dirty.mark("0" as unknown as number);
      dirty.mark(99);
      dirty.mark(0, 99);
      dirty.mark(0, 1, 5);
      return { array, dirty };
    });
    await tick();
    // Nothing readable was marked, so nothing was committed.
    expect([h.stateEffects, h.dirtyEffects]).toEqual([1, 1]);

    h.setAt.unsafe(({ array, dirty }) => {
      dirty.mark(-1);
      dirty.mark(0, 99);
      dirty.mark(1, 1);
      array[0].length = 2;
      dirty.mark(0, 2);
      return { array, dirty };
    });
    await tick();
    expect(h.dirty.indices()).toEqual([1]);
    expect(h.dirty.indices(1)).toEqual([1]);
    expect(h.dirty.has(0)).toBe(false);
    expect(h.dirty.has(0, 2)).toBe(false);
    expect(h.dirty.has(-1)).toBe(false);
    expect(h.dirty.indices(0)).toEqual([]);
    h.dispose();
  });

  it("reads a row marked before the array grew to hold it as wholly changed", async () => {
    const h = mount(() => [[1, 2]]);
    await tick();
    h.setAt.unsafe(({ array, dirty }) => {
      dirty.mark(2);
      array.push([3, 4], [5, 6]);
      return { array, dirty };
    });
    await tick();
    expect(h.dirty.indices()).toEqual([2]);
    expect(h.dirty.indices(2)).toEqual([0, 1]);
    expect(h.dirty.has(2, 1)).toBe(true);
    expect(h.dirty.lengthChanged(2)).toBe(true);
    expect(h.dirty.has(1)).toBe(false);
    h.dispose();
  });

  it("marks a length change at the array's own path", async () => {
    const h = mount(() => [[1], [2]]);
    await tick();
    h.setAt.unsafe(({ array, dirty }) => {
      array[0].push(8);
      dirty.mark(0);
      dirty.mark(0, 1);
      array.push([5]);
      dirty.mark();
      return { array, dirty };
    });
    await tick();
    expect(h.state).toEqual([[1, 8], [2], [5]]);
    expect(h.dirty.lengthChanged()).toBe(true);
    expect(h.dirty.lengthChanged(0)).toBe(true);
    expect(h.dirty.indices(0)).toEqual([0, 1]);
    expect(h.dirty.indices()).toEqual([0, 1, 2]);
    expect(h.dirty.has(2, 0)).toBe(true);
    h.dispose();
  });

  it("works on TypedArrays, nested TypedArray rows, three levels and BigInt columns", async () => {
    const column = mount(() => new Float32Array(4));
    const bytes = mount(() => new Uint8Array(2));
    const rows = mount(() => [new Float32Array(2), new Float32Array(2)]);
    const cube = mount(() => [[[0, 0], [0, 0]], [[0, 0], [0, 0]]]);
    const big = mount(() => new BigInt64Array(2));
    await tick();
    column.setAt.unsafe(({ array, dirty }) => {
      array.fill(1.5, 1, 3);
      dirty.mark(1);
      dirty.mark(2);
      return { array, dirty };
    });
    // 256 becomes 0 in a Uint8Array. A marked path is reported whether or not the value differs.
    bytes.setAt.unsafe(({ array, dirty }) => {
      array[0] = 256;
      dirty.mark(0);
      return { array, dirty };
    });
    rows.setAt.unsafe(({ array, dirty }) => {
      array[1][0] = 4;
      dirty.mark(1, 0);
      return { array, dirty };
    });
    cube.setAt.unsafe(({ array, dirty }) => {
      array[1][0][1] = 6;
      dirty.mark(1, 0, 1);
      return { array, dirty };
    });
    big.setAt.unsafe(({ array, dirty }) => {
      array[1] = 5n;
      dirty.mark(1);
      return { array, dirty };
    });
    await tick();
    expect(column.state).toBe(column.first);
    expect(Array.from(column.state as Float32Array)).toEqual([0, 1.5, 1.5, 0]);
    expect(column.dirty.indices()).toEqual([1, 2]);
    expect((bytes.state as Uint8Array)[0]).toBe(0);
    expect(bytes.dirty.has(0)).toBe(true);
    expect(rows.state).toBe(rows.first);
    expect(rows.dirty.indices()).toEqual([1]);
    expect(rows.dirty.indices(1)).toEqual([0]);
    expect(cube.dirty.indices(1, 0)).toEqual([1]);
    expect(cube.dirty.has(0)).toBe(false);
    expect((big.state as BigInt64Array)[1]).toBe(5n);
    expect(big.dirty.indices()).toEqual([1]);
    for (const h of [column, bytes, rows, cube, big]) h.dispose();
  });

  it("runs in call order with plain setAt calls and reads both kinds of change", async () => {
    for (const asFunction of [true, false]) {
      const h = mount(() => [1, 2, 3, 4]);
      await tick();
      let seenInside: boolean | undefined;
      h.setAt([0], asFunction ? () => 5 : 5);
      h.setAt([3], 40);
      h.setAt.unsafe(({ array, dirty }) => {
        expect(array[0]).toBe(5);
        array[1] = 9;
        dirty.mark(1);
        // The function's dirty holds only the caller's marks, and unmark cannot remove a setAt change.
        seenInside = dirty.has(3);
        dirty.unmark(3);
        return { array, dirty };
      });
      h.setAt([0], asFunction ? () => 1 : 1);
      await tick();
      expect(seenInside).toBe(false);
      expect(h.state).toEqual([1, 9, 3, 40]);
      expect(h.state).not.toBe(h.first);
      expect(h.dirty.indices()).toEqual([1, 3]);
      expect(h.dirty.has(0)).toBe(false);
      h.dispose();
    }

    const grid = mount(() => [[1, 2], [3, 4]]);
    await tick();
    grid.setAt([0, 0], () => 5);
    grid.setAt.unsafe(({ array, dirty }) => {
      array[0][1] = 9;
      dirty.mark(0, 1);
      return { array, dirty };
    });
    grid.setAt([0, 0], () => 1);
    await tick();
    expect(grid.state).toEqual([[1, 9], [3, 4]]);
    expect(grid.dirty.indices()).toEqual([0]);
    expect(grid.dirty.indices(0)).toEqual([1]);
    grid.dispose();
  });

  it("gives two queued functions the same record", async () => {
    const h = mount(() => [1, 2, 3]);
    await tick();
    h.setAt.unsafe(({ array, dirty }) => {
      array[0] = 4;
      dirty.mark(0);
      dirty.mark(2);
      return { array, dirty };
    });
    h.setAt.unsafe(({ array, dirty }) => {
      expect(dirty.has(0)).toBe(true);
      dirty.unmark(0);
      return { array, dirty };
    });
    await tick();
    expect(h.dirty.indices()).toEqual([2]);
    h.dispose();
  });

  it("uses the returned array as the state without comparing it to the one it passed", async () => {
    const h = mount(() => [1, 2, 3]);
    await tick();
    const other = [7, 8];
    h.setAt.unsafe(({ dirty }) => {
      dirty.mark();
      return { array: other, dirty };
    });
    await tick();
    expect(h.state).toBe(other);
    expect(h.dirty.lengthChanged()).toBe(true);
    h.dispose();
  });

  it("fails the evaluation with the existing root error when no array comes back", async () => {
    const h = mount(() => [1, 2, 3]);
    await tick();
    const failure = await captureScheduledFailure(() => {
      h.setAt.unsafe((() => undefined) as never);
    });
    expect(String((failure as Error).message)).toContain("root state must remain an array");
  });

  it("does not stop marks written after the function ended and does not evaluate again for them", async () => {
    const h = mount(() => [1, 2, 3]);
    await tick();
    let kept: ArrayStateUnsafeDirty | undefined;
    h.setAt.unsafe(({ array, dirty }) => {
      kept = dirty;
      dirty.mark(0);
      return { array, dirty };
    });
    await tick();
    const evaluations = h.evaluations;
    kept!.mark(2);
    await tick();
    expect(h.evaluations).toBe(evaluations);
    expect(h.dirty.indices()).toEqual([0, 2]);
    h.dispose();
  });

  it("keeps the marks and does not rerun the function when the same evaluation is retried", async () => {
    let calls = 0;
    let dirtySeen: readonly number[] = [];
    let setAt!: ArrayStateSetter<number[]>;
    const ref = Behavon.createModel(() => {
      const [state, set, dirty] = Behavon.useArrayState<number[]>(() => [0, 0]);
      const [flag, setFlag] = Behavon.useState(0);
      setAt = set;
      if (state[0] === 1 && flag === 0) setFlag(1);
      Behavon.useEffect(() => { dirtySeen = dirty.indices(); }, [dirty]);
      return flag;
    }, undefined);
    await tick();
    setAt.unsafe(({ array, dirty }) => {
      calls += 1;
      array[0] += 1;
      dirty.mark(0);
      return { array, dirty };
    });
    await tick();
    expect(calls).toBe(1);
    expect(dirtySeen).toEqual([0]);
    ref.dispose();
  });

  it("runs before the first commit when called from the Model body, under the initial dirty", async () => {
    let seen: ArrayStateDirty | undefined;
    let value: readonly number[] = [];
    const ref = Behavon.createModel(() => {
      const [state, setAt, dirty] = Behavon.useArrayState<number[]>(() => [0, 0]);
      if (state[0] === 0) {
        setAt.unsafe(({ array, dirty: marks }) => {
          array[0] = 1;
          marks.mark(0);
          return { array, dirty: marks };
        });
      }
      seen = dirty;
      value = state;
      return state;
    }, undefined);
    await tick();
    expect(value).toEqual([1, 0]);
    expect(seen!.isInitial).toBe(true);
    expect(seen!.indices()).toEqual([0, 1]);
    ref.dispose();
  });

  it("retries the evaluation when the function calls its own setter", async () => {
    const h = mount(() => [1, 2, 3]);
    await tick();
    h.setAt.unsafe(({ array, dirty }) => {
      array[0] = 5;
      dirty.mark(0);
      h.setAt([2], 30);
      return { array, dirty };
    });
    await tick();
    expect(h.state).toEqual([5, 2, 30]);
    expect(h.dirty.indices()).toEqual([0, 2]);
    h.dispose();
  });

  it("follows the setAt rules for a disposed Model and for transaction.run", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const label = Behavon.createId({ n: Behavon.StateType<number>() });
    let ranInside = false;
    let calls = 0;
    let go!: () => void;
    let setAt!: ArrayStateSetter<number[]>;
    let marked: readonly number[] = [];
    const ref = Behavon.createModel(() => {
      const [n] = Behavon.useLabelState(label.n, 0);
      const [, set, dirty] = Behavon.useArrayState<number[]>(() => [1, 2, 3]);
      setAt = set;
      Behavon.useEffect(() => { marked = dirty.indices(); }, [dirty]);
      go = Behavon.useCallback(() => {
        const id = Behavon.createId();
        Behavon.transaction.start(id, [label.n]);
        Behavon.transaction.run(id, () => {
          set.unsafe(({ array, dirty: marks }) => {
            calls += 1;
            array[0] = 2;
            marks.mark(0);
            return { array, dirty: marks };
          });
          ranInside = calls > 0;
        });
        Behavon.transaction.commit(id);
      }, [set]);
      return n;
    }, undefined);
    await tick();
    go();
    await tick();
    expect(warn).toHaveBeenCalledTimes(process.env.BEHAVON_TEST_QA === "1" ? 0 : 1);
    warn.mockRestore();
    expect(ranInside).toBe(false);
    expect(calls).toBe(1);
    expect(marked).toEqual([0]);

    ref.dispose();
    setAt.unsafe(({ array, dirty }) => {
      calls += 1;
      return { array, dirty };
    });
    await tick();
    expect(calls).toBe(1);
  });

  it("changes the array passed as the initial value and every place that holds the same row", async () => {
    const shared = [1, 2];
    const initial = [shared, shared];
    const h = mount(() => initial);
    await tick();
    h.setAt.unsafe(({ array, dirty }) => {
      array[0][0] = 9;
      dirty.mark(0, 0);
      return { array, dirty };
    });
    await tick();
    expect(initial[1][0]).toBe(9);
    expect(h.dirty.has(0, 0)).toBe(true);
    expect(h.dirty.has(1, 0)).toBe(false);
    h.dispose();
  });

  it("ends the Model when the function writes to a frozen array or throws midway", async () => {
    const frozen = mount(() => Object.freeze([1, 2]) as unknown as number[]);
    await tick();
    const frozenFailure = await captureScheduledFailure(() => {
      frozen.setAt.unsafe(({ array, dirty }) => {
        array[0] = 5;
        return { array, dirty };
      });
    });
    expect(frozenFailure).toBeInstanceOf(TypeError);

    const partial = mount(() => [1, 2]);
    await tick();
    const thrown = await captureScheduledFailure(() => {
      partial.setAt.unsafe(({ array }) => {
        array[0] = 5;
        throw new Error("stopped midway");
      });
    });
    expect(String((thrown as Error).message)).toContain("stopped midway");
    expect(partial.first).toEqual([5, 2]);
  });

  it("is known through dirty only: readers that compare the array reference do not react", async () => {
    const view = Behavon.createId(Behavon.SnapshotType<readonly (readonly number[])[]>());
    const counts = { dirtyEffect: 0, stateEffect: 0, rowEffect: 0, memo: 0, observer: 0, notifications: 0, store: 0, inputEffect: 0 };
    let setAt!: ArrayStateSetter<number[][]>;
    const receiver = Behavon.createModel((rows: readonly (readonly number[])[] | undefined) => {
      Behavon.useEffect(() => { counts.inputEffect += 1; void rows; }, [rows]);
      return 0;
    }, undefined);
    const source = Behavon.createModel(() => {
      const [state, set, dirty] = Behavon.useArrayState<number[][]>(() => [[1, 2], [3, 4]]);
      const [, publish] = Behavon.useSnapshot(view);
      const [, setInput] = Behavon.useModel(receiver);
      setAt = set;
      const firstRow = state[0];
      Behavon.useEffect(() => { counts.dirtyEffect += 1; publish(state); setInput(state); }, [dirty, publish, setInput, state]);
      Behavon.useEffect(() => { counts.stateEffect += 1; void state; }, [state]);
      Behavon.useEffect(() => { counts.rowEffect += 1; void firstRow; }, [firstRow]);
      const rowCount = Behavon.useMemo(() => { counts.memo += 1; return state.length; }, [state]);
      if (rowCount !== state.length) throw new Error("unreachable");
      return state;
    }, undefined);
    const observer = Behavon.createModel((target: typeof source) => {
      const [rows] = Behavon.useModel(target);
      counts.observer += 1;
      return rows.length;
    }, source);
    const reader = Behavon.createModel(() => {
      const rows = Behavon.useSyncExternalStore(Behavon.subscribe(view), Behavon.getSnapshot(view));
      counts.store += 1;
      return rows;
    }, undefined);
    const unsubscribe = Behavon.subscribe(view)(() => { counts.notifications += 1; });
    await tick();
    await tick();
    const before = { ...counts };

    setAt.unsafe(({ array, dirty }) => {
      array[0][1] = 9;
      dirty.mark(0, 1);
      return { array, dirty };
    });
    await tick();
    await tick();
    const delta = Object.fromEntries(
      Object.entries(counts).map(([key, value]) => [key, value - before[key as keyof typeof counts]]),
    );
    // Only the Effect that depends on dirty runs. It passes the same array on, and every reader that
    // receives only the array (output, Snapshot, input, [state] dependencies) sees the same reference.
    expect(delta).toEqual({ dirtyEffect: 1, stateEffect: 0, rowEffect: 0, memo: 0, observer: 0, notifications: 0, store: 0, inputEffect: 0 });
    unsubscribe();
    reader.dispose();
    observer.dispose();
    source.dispose();
    receiver.dispose();
  });

  it("reaches another Model when dirty is handed over with the array", async () => {
    let seen: readonly number[] = [];
    let observerEffects = 0;
    let setAt!: ArrayStateSetter<number[][]>;
    const source = Behavon.createModel(() => {
      const [state, set, dirty] = Behavon.useArrayState<number[][]>(() => [[1, 2], [3, 4]]);
      setAt = set;
      const output = Behavon.useMemo(() => ({ rows: state, dirty }), [dirty, state]);
      return output;
    }, undefined);
    const observer = Behavon.createModel((target: typeof source) => {
      const [{ rows, dirty }] = Behavon.useModel(target);
      Behavon.useEffect(() => {
        observerEffects += 1;
        seen = dirty.indices(0).map((column) => rows[0][column]);
      }, [dirty, rows]);
      return 0;
    }, source);
    await tick();
    await tick();
    const before = observerEffects;
    setAt.unsafe(({ array, dirty }) => {
      array[0][1] = 9;
      dirty.mark(0, 1);
      return { array, dirty };
    });
    await tick();
    await tick();
    expect(observerEffects - before).toBe(1);
    expect(seen).toEqual([9]);
    observer.dispose();
    source.dispose();
  });

  it("runs again after a joined commit fails, the same number of times as a setAt updater", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const ids = Behavon.createId({ a: Behavon.StateType<number>(), b: Behavon.StateType<number>() });
    let updaterCalls = 0;
    let unsafeCalls = 0;
    let goA!: (inner?: () => void) => void;
    let goB!: (inner?: () => void) => void;
    let setAt!: ArrayStateSetter<number[][]>;
    let value: readonly (readonly number[])[] = [];
    let marked: readonly number[] = [];
    const a = Behavon.createModel(() => {
      const [n] = Behavon.useLabelState(ids.a, 0);
      const [array, set, dirty] = Behavon.useArrayState<number[][]>(() => [[0, 0], [0]]);
      setAt = set;
      value = array;
      Behavon.useEffect(() => { marked = dirty.indices(); }, [dirty]);
      goA = Behavon.useCallback((inner?: () => void) => {
        const id = Behavon.createId();
        Behavon.transaction.start(id, [ids.a]);
        Behavon.transaction.run(id, ({ set: write }) => { write(ids.a, (current) => current + 1); inner?.(); });
        Behavon.transaction.commit(id);
      }, []);
      return n;
    }, undefined);
    const b = Behavon.createModel(() => {
      const [n] = Behavon.useLabelState(ids.b, 0);
      goB = Behavon.useCallback((inner?: () => void) => {
        const id = Behavon.createId();
        Behavon.transaction.start(id, [ids.b]);
        Behavon.transaction.run(id, ({ set: write }) => { write(ids.b, 1); inner?.(); });
        Behavon.transaction.commit(id);
      }, []);
      if (n === 1) throw new Error("B failed in commit evaluation");
      return n;
    }, undefined);
    await tick();
    setAt([0, 0], (previous) => { updaterCalls += 1; return previous + 1; });
    setAt.unsafe(({ array, dirty }) => {
      unsafeCalls += 1;
      array[0][1] += 1;
      array[1][0] += 1;
      dirty.mark(0, 1);
      dirty.mark(1, 0);
      return { array, dirty };
    });
    let commitError: unknown;
    await captureScheduledFailure(() => {
      try { goA(() => goB()); } catch (error) { commitError = error; }
    });
    await tick();
    expect(String((commitError as Error).message)).toContain("B failed in commit evaluation");
    warn.mockRestore();
    expect(updaterCalls).toBe(2);
    expect(unsafeCalls).toBe(updaterCalls);
    // The updater recomputes from the committed value. Row 0 was a copy made by that setAt and went away with
    // the failed evaluation, so its write lands once. Row 1 is shared with the committed array: twice.
    expect(value).toEqual([[1, 1], [2]]);
    expect(marked).toEqual([0, 1]);
    a.dispose();
    void b;
  });

  it("gives an empty new dirty when an evaluation with no marks commits for another change", async () => {
    const h = mount(() => [1, 2, 3]);
    await tick();
    const before = h.dirty;
    h.setAt.unsafe(({ array, dirty }) => {
      array[0] = 8;
      return { array, dirty };
    });
    h.setOther(1);
    await tick();
    expect(h.state).toEqual([8, 2, 3]);
    expect(h.dirty.isEmpty).toBe(true);
    expect(h.dirty.has()).toBe(false);
    expect(h.dirty).not.toBe(before);
    expect(h.stateEffects).toBe(1);
    h.dispose();
  });

  it("does not run a Model-body call again after a joined commit fails, and its write stays unreported", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const ids = Behavon.createId({ a: Behavon.StateType<number>(), b: Behavon.StateType<number>() });
    let unsafeCalls = 0;
    let dirtyEffects = 0;
    let goA!: (inner?: () => void) => void;
    let goB!: (inner?: () => void) => void;
    let value: readonly (readonly number[])[] = [];
    const a = Behavon.createModel(() => {
      const [n] = Behavon.useLabelState(ids.a, 0);
      const [array, set, dirty] = Behavon.useArrayState<number[][]>(() => [[0], [0]]);
      value = array;
      if (n === 1 && array[1][0] === 0) {
        set.unsafe(({ array: rows, dirty: marks }) => {
          unsafeCalls += 1;
          rows[1][0] += 1;
          marks.mark(1, 0);
          return { array: rows, dirty: marks };
        });
      }
      Behavon.useEffect(() => { dirtyEffects += 1; }, [dirty]);
      goA = Behavon.useCallback((inner?: () => void) => {
        const id = Behavon.createId();
        Behavon.transaction.start(id, [ids.a]);
        Behavon.transaction.run(id, ({ set: write }) => { write(ids.a, 1); inner?.(); });
        Behavon.transaction.commit(id);
      }, []);
      return n;
    }, undefined);
    Behavon.createModel(() => {
      const [n] = Behavon.useLabelState(ids.b, 0);
      goB = Behavon.useCallback((inner?: () => void) => {
        const id = Behavon.createId();
        Behavon.transaction.start(id, [ids.b]);
        Behavon.transaction.run(id, ({ set: write }) => { write(ids.b, 1); inner?.(); });
        Behavon.transaction.commit(id);
      }, []);
      if (n === 1) throw new Error("B failed in commit evaluation");
      return n;
    }, undefined);
    await tick();
    const effectsBefore = dirtyEffects;
    await captureScheduledFailure(() => {
      try { goA(() => goB()); } catch { /* the failed commit */ }
    });
    await tick();
    warn.mockRestore();
    expect(unsafeCalls).toBe(1);
    expect(value).toEqual([[0], [1]]);
    expect(dirtyEffects).toBe(effectsBefore);
    a.dispose();
  });

  it("fails the evaluation when the function calls another Model's setter", async () => {
    let setOtherModel!: StateSetter<number>;
    const other = Behavon.createModel(() => {
      const [n, setN] = Behavon.useState(0);
      setOtherModel = setN;
      return n;
    }, undefined);
    const h = mount(() => [1, 2]);
    await tick();
    const failure = await captureScheduledFailure(() => {
      h.setAt.unsafe(({ array, dirty }) => {
        array[0] = 5;
        setOtherModel(1);
        return { array, dirty };
      });
    });
    expect(String((failure as Error).message)).toContain("cannot be called while evaluating source Model#");
    // What the function wrote before it threw stays in the array.
    expect(h.first).toEqual([5, 2]);
    other.dispose();
  });

  it("is an error when called while another Model is being evaluated", async () => {
    const h = mount(() => [1, 2]);
    await tick();
    let calls = 0;
    expect(() => Behavon.createModel(() => {
      h.setAt.unsafe(({ array, dirty }) => {
        calls += 1;
        return { array, dirty };
      });
      return 0;
    }, undefined)).toThrow("cannot be called while evaluating source Model#");
    await tick();
    expect(calls).toBe(0);
    h.dispose();
  });

  it("hits the render-phase limit when the Model body calls it unconditionally, keeping what was written", () => {
    const initial = [0];
    let calls = 0;
    expect(() => Behavon.createModel(() => {
      const [state, setAt] = Behavon.useArrayState<number[]>(() => initial);
      setAt.unsafe(({ array, dirty }) => {
        calls += 1;
        array[0] += 1;
        dirty.mark(0);
        return { array, dirty };
      });
      return state;
    }, undefined)).toThrow("render-phase evaluation attempts");
    expect(calls).toBeGreaterThan(0);
    expect(initial[0]).toBe(calls);
  });

  it("cannot see a write made later through an array the function kept", async () => {
    const h = mount(() => [1, 2, 3]);
    await tick();
    let kept: number[] | undefined;
    h.setAt.unsafe(({ array, dirty }) => {
      kept = array;
      return { array, dirty };
    });
    await tick();
    const counts = [h.evaluations, h.stateEffects, h.dirtyEffects];
    kept![2] = 99;
    await tick();
    expect(h.state).toEqual([1, 2, 99]);
    expect([h.evaluations, h.stateEffects, h.dirtyEffects]).toEqual(counts);
    expect(h.dirty.has(2)).toBe(false);
    h.dispose();
  });

  it("does not read a mark whose path goes through a value that is not an array", async () => {
    const flat = mount(() => [1, 2]);
    const grid = mount(() => [[1, 2], [3, 4]]);
    await tick();
    flat.setAt.unsafe(({ array, dirty }) => {
      dirty.mark(0, 0);
      return { array, dirty };
    });
    grid.setAt.unsafe(({ array, dirty }) => {
      dirty.mark(0, 1, 0);
      dirty.mark(1, 1);
      return { array, dirty };
    });
    await tick();
    // The only mark of the flat array is unreadable, so nothing was committed.
    expect(flat.dirtyEffects).toBe(1);
    expect(grid.dirty.has(0, 1, 0)).toBe(false);
    expect(grid.dirty.has(0, 1)).toBe(false);
    expect(grid.dirty.has(0)).toBe(false);
    expect(grid.dirty.indices()).toEqual([1]);
    flat.dispose();
    grid.dispose();
  });

  it("works below the seventh level", async () => {
    type Deep = number[][][][][][][][];
    const h = mount<Deep>(() => [[[[[[[[1, 2]]]]]]]]);
    await tick();
    h.setAt.unsafe(({ array, dirty }) => {
      array[0][0][0][0][0][0][0][1] = 9;
      dirty.mark(0, 0, 0, 0, 0, 0, 0, 1);
      return { array, dirty };
    });
    await tick();
    expect(h.state).toBe(h.first);
    expect((h.state as Deep)[0][0][0][0][0][0][0]).toEqual([1, 9]);
    expect(h.dirty.has(0, 0, 0, 0, 0, 0, 0, 1)).toBe(true);
    expect(h.dirty.has(0, 0, 0, 0, 0, 0, 0, 0)).toBe(false);
    expect(h.dirty.indices(0, 0, 0, 0, 0, 0, 0)).toEqual([1]);
    expect(h.dirty.indices()).toEqual([0]);
    h.dispose();
  });

  it("records the cause of the next evaluation as a root update", async () => {
    const collector = createInspectionCollector();
    const h = mount(() => [1, 2]);
    await tick();
    h.setAt.unsafe(({ array, dirty }) => {
      array[0] = 3;
      dirty.mark(0);
      return { array, dirty };
    });
    await tick();
    const started = collector.getEvents().filter((event) => event.type === "evaluation-started");
    const causes = started.at(-1)!.causes.filter((cause) => cause.kind === "state-update");
    expect(causes).toHaveLength(1);
    expect(causes[0]).toMatchObject({ hookKind: "arrayState", arrayPath: [] });
    h.dispose();
  });

  it("reads random marks and unmarks the same way as a plain list of marked paths", async () => {
    const lengths = [0, 1, 31, 32, 33, 63, 64, 65, 100, 130];
    const h = mount(() => lengths.map((length) => new Array<number>(length).fill(0)));
    await tick();
    let seed = 12345;
    const random = (limit: number): number => {
      seed = (seed + 0x6d2b79f5) | 0;
      let mixed = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
      return ((mixed ^ (mixed >>> 14)) >>> 0) % limit;
    };
    const drawn = [0, 0, 0, 0];
    let checks = 0;
    h.setAt.unsafe(({ array, dirty }) => {
      const marked = new Set<string>();
      const valueAt = (path: readonly number[]): { ok: boolean; value: unknown } => {
        let value: unknown = array;
        for (const index of path) {
          if (!Array.isArray(value) || !Number.isSafeInteger(index) || index < 0 || index >= value.length) {
            return { ok: false, value: undefined };
          }
          value = value[index];
        }
        return { ok: true, value };
      };
      const expectedHas = (path: readonly number[]): boolean => {
        if (!valueAt(path).ok) return false;
        for (const key of marked) {
          const candidate = JSON.parse(key) as number[];
          // A mark at the path or above it covers the path. A mark below it is read if the array has that place.
          if (candidate.length <= path.length) {
            if (candidate.every((index, depth) => path[depth] === index)) return true;
          } else if (path.every((index, depth) => candidate[depth] === index) && valueAt(candidate).ok) {
            return true;
          }
        }
        return false;
      };
      const randomPath = (): number[] => {
        const depth = random(4);
        drawn[depth]! += 1;
        if (depth === 0) return [];
        const row = random(12) - 1;
        if (depth === 1) return [row];
        const column = random(140) - 2;
        return depth === 2 ? [row, column] : [row, column, random(3)];
      };
      for (let step = 0; step < 4000; step += 1) {
        const path = randomPath();
        if (random(4) === 0) {
          dirty.unmark(...path);
          marked.delete(JSON.stringify(path));
        } else {
          dirty.mark(...path);
          marked.add(JSON.stringify(path));
        }
        if (step % 40 !== 0) continue;
        expect(dirty.isEmpty).toBe(!expectedHas([]));
        for (let probe = 0; probe < 25; probe += 1) {
          const target = randomPath();
          const at = valueAt(target);
          expect(dirty.has(...target)).toBe(expectedHas(target));
          const markedAtOrAbove = target.some((_, depth) => marked.has(JSON.stringify(target.slice(0, depth)))) ||
            marked.has(JSON.stringify(target));
          expect(dirty.lengthChanged(...target)).toBe(at.ok && Array.isArray(at.value) && markedAtOrAbove);
          const expectedIndices: number[] = [];
          if (at.ok && Array.isArray(at.value)) {
            for (let index = 0; index < at.value.length; index += 1) {
              if (expectedHas([...target, index])) expectedIndices.push(index);
            }
          }
          expect(dirty.indices(...target)).toEqual(expectedIndices);
          checks += 1;
        }
      }
      return { array, dirty };
    });
    await tick();
    expect(checks).toBe(2500);
    // Every path depth was drawn often, so the check above is not empty.
    expect(Math.min(...drawn)).toBeGreaterThan(1000);
    h.dispose();
  // The unchanged oracle exceeded 5s (5671ms) under concurrent CLI load.
  // Keep a finite, local 10s budget; this is a correctness test, not a benchmark.
  }, 10_000);

  it("emits the queue event of a root update", async () => {
    const collector = createInspectionCollector();
    const h = mount(() => [1, 2]);
    await tick();
    const update = ({ array, dirty }: { array: number[]; dirty: ArrayStateUnsafeDirty }) => ({ array, dirty });
    h.setAt.unsafe(update);
    await tick();
    const events = collector.getEvents().filter((event) => event.type === "state-enqueued");
    expect(events.at(-1)).toMatchObject({ hookKind: "arrayState", arrayPath: [] });
    h.dispose();
  });
});

// BUG-096. A setAt.unsafe function that returns the array it got is not a replacement of the root.
describe("useArrayState setAt.unsafe that returns the array it got, with setAt in the same batch", () => {
  type Grid = readonly (readonly number[])[];
  const grid = (): Grid => [[0, 0, 0, 0], [0, 0, 0, 0]];

  it.each([
    ["after setAt", true],
    ["before setAt", false],
  ])("does not widen what setAt changed when it writes nothing, %s", async (_name, after) => {
    const h = mount(grid);
    await tick();
    if (!after) h.setAt.unsafe((refs) => refs);
    h.setAt([0, 0], (n) => n + 1);
    if (after) h.setAt.unsafe((refs) => refs);
    await tick();
    expect(h.state).toEqual([[1, 0, 0, 0], [0, 0, 0, 0]]);
    expect(h.dirty.indices()).toEqual([0]);
    expect(h.dirty.indices(0)).toEqual([0]);
    expect(h.dirty.lengthChanged(0)).toBe(false);
    expect(h.dirty.has(0, 1)).toBe(false);
    expect((h.state as Grid)[1]).toBe((h.first as Grid)[1]);
    expect([h.evaluations, h.stateEffects, h.dirtyEffects]).toEqual([2, 2, 2]);
    h.dispose();
  });

  it("lets a cancelled setAt change go back and does not commit", async () => {
    const h = mount(grid);
    await tick();
    h.setAt([0, 0], (n) => n + 1);
    h.setAt([0, 0], (n) => n - 1);
    h.setAt.unsafe((refs) => refs);
    await tick();
    expect(h.state).toBe(h.first);
    expect([h.stateEffects, h.dirtyEffects]).toEqual([1, 1]);
    h.dispose();
  });

  it("reports both cells when it marks one cell and setAt changes another, in either order", async () => {
    for (const unsafeFirst of [true, false]) {
      const h = mount(grid);
      await tick();
      const write = (): void => h.setAt.unsafe(({ array, dirty }) => {
        (array[1] as number[])[2] = 5;
        dirty.mark(1, 2);
        return { array, dirty };
      });
      if (unsafeFirst) write();
      h.setAt([0, 0], 1);
      if (!unsafeFirst) write();
      await tick();
      expect(h.state).toEqual([[1, 0, 0, 0], [0, 0, 5, 0]]);
      expect(h.dirty.indices()).toEqual([0, 1]);
      expect(h.dirty.indices(0)).toEqual([0]);
      expect(h.dirty.indices(1)).toEqual([2]);
      expect([h.dirty.lengthChanged(0), h.dirty.lengthChanged(1)]).toEqual([false, false]);
      h.dispose();
    }
  });

  it.each([
    { compared: [2, 1, 0], marks: [2, 0], expected: [0, 1, 2] },
    { compared: [2, 0], marks: [1], expected: [0, 1, 2] },
    { compared: [0, 1], marks: [2], expected: [0, 1, 2] },
    { compared: [1, 0], marks: [3, 0], expected: [0, 1, 3] },
  ])("combines $compared with marks $marks in a frozen sorted row", async ({ compared, marks, expected }) => {
    const h = mount(grid);
    await tick();
    for (const i of compared) h.setAt([0, i], 1);
    h.setAt.unsafe(({ array, dirty }) => {
      for (const i of marks) dirty.mark(0, i);
      return { array, dirty };
    });
    await tick();
    const row = h.dirty.indices(0);
    expect(row).toEqual(expected);
    expect(Object.isFrozen(row)).toBe(true);
    expect(h.dirty.indices()).toEqual([0]);
    for (let i = 0; i < 4; i += 1) expect(h.dirty.has(0, i)).toBe(expected.includes(i));
    h.dispose();
  });

  it.each([true, false])("merges overlapping marks across bit boundaries (unsafe first %s)", async (unsafeFirst) => {
    const h = mount(() => new Float32Array(66));
    await tick();
    const write = (): void => h.setAt.unsafe(({ array, dirty }) => {
      array[63] = 3;
      dirty.mark(63);
      dirty.mark(32);
      dirty.mark(31);
      dirty.unmark(31);
      return { array, dirty };
    });
    if (unsafeFirst) write();
    h.setAt([64], 4);
    h.setAt([32], 2);
    h.setAt([0], 1);
    if (!unsafeFirst) write();
    await tick();
    expect(h.dirty.indices()).toEqual([0, 32, 63, 64]);
    expect(h.dirty.has(31)).toBe(false);
    expect(h.dirty.has(32)).toBe(true);
    expect(h.dirty.lengthChanged()).toBe(false);
    expect([0, 32, 63, 64].map((i) => (h.state as Float32Array)[i])).toEqual([1, 2, 3, 4]);
    expect([h.stateEffects, h.dirtyEffects]).toEqual([2, 2]);
    h.dispose();
  });

  it("reports an unmarked write to a row setAt copied as the cells that differ", async () => {
    const h = mount(grid);
    await tick();
    h.setAt([0, 0], (n) => n + 1);
    h.setAt.unsafe(({ array, dirty }) => {
      (array[0] as number[])[2] = 5;
      return { array, dirty };
    });
    await tick();
    expect(h.state).toEqual([[1, 0, 5, 0], [0, 0, 0, 0]]);
    expect(h.dirty.indices(0)).toEqual([0, 2]);
    expect(h.dirty.lengthChanged(0)).toBe(false);
    expect(h.dirty.has(0, 1)).toBe(false);
    h.dispose();
  });

  it("keeps the other cells of a row the function put in place when setAt then takes one cell back", async () => {
    const h = mount((): Grid => [[0, 0], [0, 0]]);
    await tick();
    h.setAt([1, 0], (n) => n + 1);
    h.setAt.unsafe(({ array, dirty }) => {
      (array as number[][])[0] = [9, 9];
      dirty.mark(0);
      return { array, dirty };
    });
    h.setAt([0, 0], (n) => n - 9);
    await tick();
    expect(h.state).toEqual([[0, 9], [1, 0]]);
    expect(h.dirty.has(0)).toBe(true);
    expect(h.dirty.has(0, 1)).toBe(true);
    expect(h.dirty.indices()).toEqual([0, 1]);
    h.dispose();

    const unmarked = mount((): Grid => [[0, 0], [0, 0]]);
    await tick();
    unmarked.setAt([1, 0], (n) => n + 1);
    unmarked.setAt.unsafe(({ array, dirty }) => {
      (array as number[][])[0] = [9, 9, 9];
      return { array, dirty };
    });
    unmarked.setAt([0, 0], 7);
    await tick();
    expect(unmarked.state).toEqual([[7, 9, 9], [1, 0]]);
    expect(unmarked.dirty.has(0, 1)).toBe(true);
    expect(unmarked.dirty.lengthChanged(0)).toBe(true);
    unmarked.dispose();
  });

  it("keeps a write made in place when the evaluation is tried again", async () => {
    let again = false;
    const h = { state: undefined as unknown, dirty: undefined as unknown as ArrayStateDirty, setAt: undefined as unknown as ArrayStateSetter<number[]> };
    const ref = Behavon.createModel(() => {
      const [state, setAt, dirty] = Behavon.useArrayState<number[]>(() => [1, 2, 3]);
      h.state = state;
      h.dirty = dirty;
      h.setAt = setAt;
      if (state[0] === 5 && !again) {
        again = true;
        setAt.unsafe(({ array, dirty: marks }) => {
          array[1] = 9;
          return { array, dirty: marks };
        });
      }
      return state;
    }, undefined);
    await tick();
    h.setAt([0], 5);
    await tick();
    expect(again).toBe(true);
    expect(h.state).toEqual([5, 9, 3]);
    expect(h.dirty.indices()).toEqual([0, 1]);
    ref.dispose();
  });

  it("still finds an unmarked write to a copied row when the evaluation is tried again", async () => {
    let again = false;
    const h = { state: undefined as unknown, dirty: undefined as unknown as ArrayStateDirty, setAt: undefined as unknown as ArrayStateSetter<number[][]> };
    const ref = Behavon.createModel(() => {
      const [state, setAt, dirty] = Behavon.useArrayState<number[][]>(() => [[0, 0, 0, 0], [0, 0, 0, 0]]);
      h.state = state;
      h.dirty = dirty;
      h.setAt = setAt;
      if (state[0]![0] === 1 && !again) {
        again = true;
        setAt([1, 3], 1);
      }
      return state;
    }, undefined);
    await tick();
    h.setAt([0, 0], 1);
    h.setAt.unsafe(({ array, dirty }) => {
      array[0]![2] = 5;
      return { array, dirty };
    });
    await tick();
    expect(again).toBe(true);
    expect(h.state).toEqual([[1, 0, 5, 0], [0, 0, 0, 1]]);
    expect(h.dirty.indices(0)).toEqual([0, 2]);
    expect(h.dirty.indices(1)).toEqual([3]);
    ref.dispose();
  });

  it("gives a new empty dirty once, then the constant, when another state commits the evaluation", async () => {
    const h = mount(grid);
    await tick();
    h.setOther(1);
    await tick();
    const started = [h.stateEffects, h.dirtyEffects];
    h.setAt([0, 0], (n) => n + 1);
    h.setAt([0, 0], (n) => n - 1);
    h.setAt.unsafe((refs) => refs);
    h.setOther(2);
    await tick();
    expect(h.state).toBe(h.first);
    expect(h.dirty.isEmpty).toBe(true);
    expect(h.dirty.indices()).toEqual([]);
    expect([h.stateEffects - started[0]!, h.dirtyEffects - started[1]!]).toEqual([0, 1]);
    h.setOther(3);
    await tick();
    expect([h.stateEffects - started[0]!, h.dirtyEffects - started[1]!]).toEqual([0, 2]);
    h.setOther(4);
    await tick();
    expect([h.stateEffects - started[0]!, h.dirtyEffects - started[1]!]).toEqual([0, 2]);
    h.dispose();
  });
});
