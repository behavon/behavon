// What a dirty record must keep meaning, whatever represents it inside useArrayState:
// repeated and cancelled writes to one index, writes that change nothing, the earlier snapshot,
// and length changes. The same expectations run on the package build and on every experimental build.
import { setImmediate as nextTurn } from "node:timers/promises";
import Behavon, { type Model, type Signal } from "behavon";
import { describe, expect, it } from "vitest";

type Op =
  | readonly [kind: "set", index: number, value: number]
  | readonly [kind: "root", next: readonly number[]];

interface Seen {
  readonly values: readonly number[];
  readonly indices: readonly number[];
  readonly has: readonly number[];
  readonly lengthChanged: boolean;
  readonly isEmpty: boolean;
  /** The state as the Model holds it, to check that a later write does not alter it. */
  readonly state: ArrayLike<number>;
}

interface Port {
  apply: Signal<[ops: readonly Op[]]>;
}

const port = Behavon.createPort<Port>({ apply: Behavon.SignalType() });

interface Input {
  readonly typed: boolean;
  readonly initial: readonly number[];
  confirmed(seen: Seen): void;
}

const ColumnModel: Model<Input, undefined, Port> = ({ typed, initial, confirmed }) => {
  const [numbers, setNumber, numbersDirty] = Behavon.useArrayState<number[]>(() => (typed ? [] : [...initial]));
  const [ints, setInt, intsDirty] = Behavon.useArrayState<Int32Array>(() => Int32Array.from(typed ? initial : []));
  Behavon.useEffect(() => {
    const state: ArrayLike<number> = typed ? ints : numbers;
    const dirty = typed ? intsDirty : numbersDirty;
    const has: number[] = [];
    for (let i = 0; i < state.length + 2; i += 1) if (dirty.has(i)) has.push(i);
    confirmed({
      values: Array.from(state), indices: dirty.indices(), has, lengthChanged: dirty.lengthChanged(),
      isEmpty: dirty.isEmpty, state,
    });
  }, [confirmed, ints, intsDirty, numbers, numbersDirty, typed]);
  const apply = Behavon.useCallback((ops: readonly Op[]) => {
    for (const op of ops) {
      if (op[0] === "set") {
        if (typed) setInt([op[1]], op[2]);
        else setNumber([op[1]], op[2]);
      } else if (typed) {
        setInt([], Int32Array.from(op[1]));
      } else {
        setNumber([], [...op[1]]);
      }
    }
  }, [setInt, setNumber, typed]);
  Behavon.useSignal(port, "apply", apply);
  Behavon.useExport(port, "apply");
  return undefined;
};

const initial = [10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21];

describe.each([["plain array", false], ["Int32Array", true]] as const)("dirty record of a %s", (_name, typed) => {
  async function start() {
    const seen: Seen[] = [];
    const model = Behavon.createModel(ColumnModel, { typed, initial, confirmed: (entry) => { seen.push(entry); } });
    expect(seen).toHaveLength(1);
    return {
      seen,
      model,
      async apply(ops: readonly Op[]): Promise<Seen | undefined> {
        const before = seen.length;
        model.apply(ops);
        await nextTurn();
        expect(seen.length - before).toBeLessThanOrEqual(1);
        return seen.length > before ? seen[seen.length - 1] : undefined;
      },
    };
  }

  it("lists an index once when it is written several times, with the last value", async () => {
    const { model, apply } = await start();
    try {
      const seen = await apply([["set", 3, 1], ["set", 3, 2], ["set", 7, 5], ["set", 3, 3]]);
      expect(seen?.indices).toEqual([3, 7]);
      expect(seen?.has).toEqual([3, 7]);
      expect(seen?.values[3]).toBe(3);
      expect(seen?.lengthChanged).toBe(false);
    } finally {
      model.dispose();
    }
  });

  it("leaves out an index written back to its confirmed value, and confirms nothing when all are", async () => {
    const { model, apply } = await start();
    try {
      const partly = await apply([["set", 2, 99], ["set", 5, 98], ["set", 2, 12]]);
      expect(partly?.indices).toEqual([5]);
      expect(await apply([["set", 4, 1], ["set", 4, 14]])).toBeUndefined();
      expect(await apply([["set", 6, 16]])).toBeUndefined();
      expect(await apply([["root", [10, 11, 12, 13, 14, 98, 16, 17, 18, 19, 20, 21]]])).toBeUndefined();
    } finally {
      model.dispose();
    }
  });

  it.each([
    ["scattered", [0, 4, 5, 9, 11]],
    ["one leading run", [0, 1, 2, 3]],
    ["one inner run", [4, 5, 6, 7]],
    ["two runs", [1, 2, 3, 8, 9]],
    ["a run and scattered", [2, 3, 4, 7, 10]],
    ["all but one", [0, 1, 2, 3, 4, 5, 6, 8, 9, 10, 11]],
    ["all", [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]],
  ] as const)("names exactly the changed indices of a replaced root: %s", async (_pattern, changed) => {
    const { model, seen: all, apply } = await start();
    try {
      const next = initial.map((value, i) => ((changed as readonly number[]).includes(i) ? value + 100 : value));
      const earlier = all[0].state;
      const seen = await apply([["root", next]]);
      expect(seen?.indices).toEqual([...changed]);
      expect(seen?.has).toEqual([...changed]);
      expect(seen?.values).toEqual(next);
      expect(seen?.lengthChanged).toBe(false);
      expect(seen?.isEmpty).toBe(false);
      // The snapshot confirmed before the replacement still holds its values.
      expect(Array.from(earlier)).toEqual(initial);
      // An indexed write in the same evaluation as a replacement is part of the same record.
      const mixed = await apply([["root", initial], ["set", 6, 600]]);
      const expected = [...new Set([...changed, 6])].sort((a, b) => a - b);
      expect(mixed?.indices).toEqual(expected);
      expect(mixed?.values).toEqual(initial.map((value, i) => (i === 6 ? 600 : value)));
    } finally {
      model.dispose();
    }
  });

  it("reports a length change, lists new and changed indices, and not removed ones", async () => {
    const { model, apply } = await start();
    try {
      const longer = await apply([["root", [...initial.slice(0, 3), 77, ...initial.slice(4), 30, 31]]]);
      expect(longer?.lengthChanged).toBe(true);
      expect(longer?.indices).toEqual([3, 12, 13]);
      expect(longer?.has).toEqual([3, 12, 13]);
      const shorter = await apply([["root", [10, 11, 12, 77, 14, 15]]]);
      expect(shorter?.lengthChanged).toBe(true);
      expect(shorter?.indices).toEqual([]);
      expect(shorter?.values).toEqual([10, 11, 12, 77, 14, 15]);
      const shorterAndChanged = await apply([["root", [10, 0, 12]]]);
      expect(shorterAndChanged?.lengthChanged).toBe(true);
      expect(shorterAndChanged?.indices).toEqual([1]);
    } finally {
      model.dispose();
    }
  });
});
