// REVIEW-181: transaction 기록 구조(안 J)를 바꿔도 그대로여야 하는 관측 동작. 초안은 plan/REVIEW-179/scripts/txr-observed.test.ts.
import { describe, expect, it } from "vitest";
import Behavon, { type Model, type Signal, type StateId, type TransactionId } from "../../src/index";
import { inspectMutableStateForTests, type MutableStateSubject } from "../../src/internal/mutable-observer";
import { inspectModelInstanceForTests } from "../../src/internal/model-inspection";

const flush = async (): Promise<void> => {
  await Promise.resolve();
  await Promise.resolve();
};

interface RunPort { readonly go: Signal<[step: string]> }
const runPort = Behavon.createPort<RunPort>({ go: Behavon.SignalType() });

function stateCells(model: object): MutableStateSubject[] {
  const instance = inspectModelInstanceForTests(model) as unknown as { hooks: { kind: string }[] };
  return instance.hooks.filter((hook) => hook.kind === "state") as unknown as MutableStateSubject[];
}

describe("txr: access object", () => {
  const ids = Behavon.createId({ a: Behavon.StateType<number>(), b: Behavon.StateType<number>() });

  it("is a frozen object with exactly get and set, usable after destructuring", () => {
    const seen: unknown[] = [];
    const M: Model<undefined, number, RunPort> = () => {
      const [a] = Behavon.useLabelState(ids.a, 1);
      const [b] = Behavon.useLabelState(ids.b, 10);
      const go = Behavon.useCallback(() => {
        const tx = Behavon.createId();
        Behavon.transaction.start(tx, [ids.a, ids.b]);
        const result = Behavon.transaction.run(tx, (access) => {
          seen.push(Object.isFrozen(access), Reflect.ownKeys(access), typeof access.get, typeof access.set,
            access.get.name, access.set.name, access.get.length, access.set.length,
            Object.getPrototypeOf(access) === Object.prototype);
          const { get, set } = access;
          set(ids.a, (n) => n + 1);
          set(ids.b, 20);
          return [get(ids.a), get(ids.b)];
        });
        seen.push(result);
        Behavon.transaction.commit(tx);
      }, []);
      Behavon.useSignal(runPort, "go", go);
      Behavon.useExport(runPort, "go");
      return a + b;
    };
    const model = Behavon.createModel(M, undefined);
    model.go("");
    expect(seen).toEqual([true, ["get", "set"], "function", "function", "get", "set", 1, 2, true, [2, 20]]);
    model.dispose();
  });

  it("rejects an access object kept from an earlier run in a later run of the same transaction, and after run", () => {
    const messages: string[] = [];
    const M: Model<undefined, number, RunPort> = () => {
      const [a] = Behavon.useLabelState(ids.a, 1);
      const go = Behavon.useCallback(() => {
        const tx = Behavon.createId();
        Behavon.transaction.start(tx, [ids.a]);
        let first: { get(id: StateId<number>): number; set(id: StateId<number>, next: number): void } | undefined;
        Behavon.transaction.run(tx, (access) => { first = access; access.set(ids.a, 2); });
        const attempt = (label: string, call: () => unknown) => {
          try { call(); messages.push(`${label}: no error`); }
          catch (error) { messages.push(`${label}: ${(error as Error).message}`); }
        };
        attempt("after run get", () => first!.get(ids.a));
        attempt("after run set", () => first!.set(ids.a, 3));
        Behavon.transaction.run(tx, (second) => {
          attempt("earlier access in later run get", () => first!.get(ids.a));
          attempt("earlier access in later run set", () => first!.set(ids.a, 4));
          messages.push(`second run sees ${second.get(ids.a)}`);
          messages.push(`same object: ${second === first}, same get: ${second.get === first!.get}`);
        });
        Behavon.transaction.commit(tx);
        attempt("after commit get", () => first!.get(ids.a));
      }, []);
      Behavon.useSignal(runPort, "go", go);
      Behavon.useExport(runPort, "go");
      return a;
    };
    const model = Behavon.createModel(M, undefined);
    model.go("");
    expect(messages).toEqual([
      "after run get: Behavon transaction get can be used only while its run body executes",
      "after run set: Behavon transaction set can be used only while its run body executes",
      "earlier access in later run get: Behavon transaction get can be used only while its run body executes",
      "earlier access in later run set: Behavon transaction set can be used only while its run body executes",
      "second run sees 2",
      "same object: false, same get: false",
      "after commit get: Behavon transaction get can be used only while its run body executes",
    ]);
    model.dispose();
  });

  it("gives the documented errors for a StateId outside the lock list and for a value that is not a StateId", () => {
    const messages: string[] = [];
    const M: Model<undefined, number, RunPort> = () => {
      const [a] = Behavon.useLabelState(ids.a, 1);
      const [b] = Behavon.useLabelState(ids.b, 10);
      const go = Behavon.useCallback(() => {
        const tx = Behavon.createId();
        Behavon.transaction.start(tx, [ids.a]);
        Behavon.transaction.run(tx, ({ get, set }) => {
          for (const [label, call] of [
            ["get unlocked", () => get(ids.b)],
            ["set unlocked", () => set(ids.b, 1)],
            ["get not an id", () => get({} as StateId<number>)],
            ["set not an id", () => set(undefined as unknown as StateId<number>, 1)],
          ] as const) {
            try { call(); messages.push(`${label}: no error`); }
            catch (error) { messages.push(`${label}: ${(error as Error).message}`); }
          }
        });
        Behavon.transaction.rollback(tx);
      }, []);
      Behavon.useSignal(runPort, "go", go);
      Behavon.useExport(runPort, "go");
      return a + b;
    };
    const model = Behavon.createModel(M, undefined);
    model.go("");
    expect(messages).toEqual([
      "get unlocked: Behavon transaction get requires a StateId locked by this transaction.start",
      "set unlocked: Behavon transaction set requires a StateId locked by this transaction.start",
      "get not an id: Behavon.transaction get requires a StateId created by Behavon.createId",
      "set not an id: Behavon.transaction set requires a StateId created by Behavon.createId",
    ]);
    model.dispose();
  });
});

describe("txr: lock lists", () => {
  const width = 20;
  const wide = Behavon.createId(
    Object.fromEntries(Array.from({ length: width }, (_, i) => [`s${i}`, Behavon.StateType<number>()])),
  ) as Record<string, StateId<number>>;
  const wideIds = Array.from({ length: width }, (_, i) => wide[`s${i}`]!);

  it.each([3, 8, 9, 20])("locks, reads, writes and unlocks a list of %i states with duplicates in it", (size) => {
    const log: unknown[] = [];
    const M: Model<undefined, number, RunPort> = () => {
      let sum = 0;
      // eslint-disable-next-line react-hooks/rules-of-hooks -- wideIds is a fixed list, so every evaluation calls the Hooks in the same order
      for (const id of wideIds) sum += Behavon.useLabelState(id, 1)[0];
      const go = Behavon.useCallback(() => {
        const tx = Behavon.createId();
        const list = [...wideIds.slice(0, size), wideIds[0]!, wideIds[size - 1]!];
        Behavon.transaction.start(tx, list);
        const total = Behavon.transaction.run(tx, ({ get, set }) => {
          for (const id of wideIds.slice(0, size)) set(id, (n) => n + 1);
          let read = 0;
          for (const id of wideIds.slice(0, size)) read += get(id);
          if (size < width) {
            try { get(wideIds[size]!); } catch (error) { log.push((error as Error).message); }
          }
          return read;
        });
        log.push(total);
        Behavon.transaction.commit(tx);
      }, []);
      Behavon.useSignal(runPort, "go", go);
      Behavon.useExport(runPort, "go");
      return sum;
    };
    const model = Behavon.createModel(M, undefined);
    const cells = stateCells(model as object);
    model.go("");
    const expected: unknown[] = size < width
      ? ["Behavon transaction get requires a StateId locked by this transaction.start", size * 2]
      : [size * 2];
    expect(log).toEqual(expected);
    expect(cells.map((cell) => cell.value)).toEqual(wideIds.map((_, i) => (i < size ? 2 : 1)));
    expect(cells.every((cell) => !inspectMutableStateForTests(cell).locked)).toBe(true);
    model.dispose();
  });
});

describe("txr: joined scopes", () => {
  const ids = Behavon.createId({ x: Behavon.StateType<number>(), y: Behavon.StateType<number>() });

  it("keeps the surviving scope's later write when an earlier writer of the same state is rolled back", () => {
    const log: unknown[] = [];
    const M: Model<undefined, string, RunPort> = () => {
      const [x, setX] = Behavon.useLabelState(ids.x, 0);
      const [y] = Behavon.useLabelState(ids.y, 0);
      const go = Behavon.useCallback(() => {
        const outer = Behavon.createId();
        const first = Behavon.createId();
        const second = Behavon.createId();
        Behavon.transaction.start(outer, [ids.y]);
        Behavon.transaction.run(outer, (outerAccess) => {
          outerAccess.set(ids.y, 5);
          Behavon.transaction.start(first, [ids.x]);
          Behavon.transaction.run(first, ({ set }) => set(ids.x, 1));
          Behavon.transaction.start(second, [ids.x]);
          Behavon.transaction.run(second, ({ get, set }) => { set(ids.x, (n) => n + 10); log.push(get(ids.x)); });
          Behavon.transaction.rollback(first);
          Behavon.transaction.run(second, ({ get }) => log.push(get(ids.x)));
          // x is still locked by `second`, so its setter still throws.
          try { setX(99); log.push("setter accepted"); } catch (error) { log.push((error as Error).message); }
          Behavon.transaction.commit(second);
          log.push(outerAccess.get(ids.y));
        });
        Behavon.transaction.commit(outer);
      }, [setX]);
      Behavon.useSignal(runPort, "go", go);
      Behavon.useExport(runPort, "go");
      return `${x}/${y}`;
    };
    const model = Behavon.createModel(M, undefined);
    const cells = stateCells(model as object);
    model.go("");
    expect(log).toEqual([
      11,
      11,
      "Behavon.useLabelState setter requires its StateId in the active transaction.start lock list",
      5,
    ]);
    expect(cells.map((cell) => cell.value)).toEqual([11, 5]);
    model.dispose();
  });

  it("unlocks a state as soon as the only scope that listed it is rolled back, while the root stays open", async () => {
    const log: unknown[] = [];
    const M: Model<undefined, string, RunPort> = () => {
      const [x, setX] = Behavon.useLabelState(ids.x, 0);
      const [y] = Behavon.useLabelState(ids.y, 0);
      const go = Behavon.useCallback(() => {
        const outer = Behavon.createId();
        const inner = Behavon.createId();
        Behavon.transaction.start(outer, [ids.y]);
        Behavon.transaction.run(outer, (outerAccess) => {
          outerAccess.set(ids.y, 1);
          Behavon.transaction.start(inner, [ids.x]);
          Behavon.transaction.run(inner, ({ set }) => set(ids.x, 7));
          Behavon.transaction.rollback(inner);
        });
        // Outside run, x is unlocked again: its setter queues an ordinary update.
        try { setX(3); log.push("setter accepted"); } catch (error) { log.push((error as Error).message); }
        Behavon.transaction.commit(outer);
      }, [setX]);
      Behavon.useSignal(runPort, "go", go);
      Behavon.useExport(runPort, "go");
      return `${x}/${y}`;
    };
    const model = Behavon.createModel(M, undefined);
    const cells = stateCells(model as object);
    model.go("");
    await flush();
    expect(log).toEqual(["setter accepted"]);
    expect(cells.map((cell) => cell.value)).toEqual([3, 1]);
    model.dispose();
  });

  it("ends a root without error after a Model whose joined scope was rolled back has been disposed", () => {
    interface ChildPort { readonly touch: Signal; readonly undo: Signal }
    const childPort = Behavon.createPort<ChildPort>({ touch: Behavon.SignalType(), undo: Behavon.SignalType() });
    const childTx = Behavon.createId();
    const Child: Model<undefined, number, ChildPort> = () => {
      const [x] = Behavon.useLabelState(ids.x, 0);
      const touch = Behavon.useCallback(() => {
        Behavon.transaction.start(childTx, [ids.x]);
        Behavon.transaction.run(childTx, ({ set }) => set(ids.x, 1));
      }, []);
      const undo = Behavon.useCallback(() => Behavon.transaction.rollback(childTx), []);
      Behavon.useSignal(childPort, "touch", touch);
      Behavon.useExport(childPort, "touch");
      Behavon.useSignal(childPort, "undo", undo);
      Behavon.useExport(childPort, "undo");
      return x;
    };
    const child = Behavon.createModel(Child, undefined);
    const log: unknown[] = [];
    const Parent: Model<undefined, number, RunPort> = () => {
      const [y] = Behavon.useLabelState(ids.y, 0);
      const go = Behavon.useCallback(() => {
        const tx = Behavon.createId();
        Behavon.transaction.start(tx, [ids.y]);
        Behavon.transaction.run(tx, ({ set }) => {
          set(ids.y, 2);
          child.touch();
          child.undo();
          child.dispose();
        });
        try { Behavon.transaction.commit(tx); log.push("committed"); } catch (error) { log.push((error as Error).message); }
      }, []);
      Behavon.useSignal(runPort, "go", go);
      Behavon.useExport(runPort, "go");
      return y;
    };
    const parent = Behavon.createModel(Parent, undefined);
    const cells = stateCells(parent as object);
    parent.go("");
    expect(log).toEqual(["committed"]);
    expect(cells.map((cell) => cell.value)).toEqual([2]);
    parent.dispose();
  });
});

describe("txr: updates queued before the lock", () => {
  const ids = Behavon.createId({ n: Behavon.StateType<number>() });

  it("applies them under the transaction's writes at commit and shows them to get", async () => {
    const seen: number[] = [];
    let updaterRuns = 0;
    const M: Model<undefined, number, RunPort> = () => {
      const [n, setN] = Behavon.useLabelState(ids.n, 1);
      const go = Behavon.useCallback((step: string) => {
        if (step === "queue-only") {
          setN((v) => { updaterRuns += 1; return v + 100; });
          const tx = Behavon.createId();
          Behavon.transaction.start(tx, [ids.n]);
          Behavon.transaction.run(tx, ({ get }) => { seen.push(get(ids.n), get(ids.n)); });
          Behavon.transaction.commit(tx);
          return;
        }
        setN((v) => { updaterRuns += 1; return v + 100; });
        const tx = Behavon.createId();
        Behavon.transaction.start(tx, [ids.n]);
        Behavon.transaction.run(tx, ({ get, set }) => {
          seen.push(get(ids.n));
          set(ids.n, (v) => v + 1);
          seen.push(get(ids.n));
        });
        Behavon.transaction.commit(tx);
      }, [setN]);
      Behavon.useSignal(runPort, "go", go);
      Behavon.useExport(runPort, "go");
      return n;
    };
    const model = Behavon.createModel(M, undefined);
    const [cell] = stateCells(model as object);
    model.go("write");
    expect(seen).toEqual([101, 102]);
    expect(cell!.value).toBe(102);
    await flush();
    expect(cell!.value).toBe(102);
    model.go("queue-only");
    // An empty transaction does not evaluate the Model: the queued update is applied by the microtask flush.
    expect(seen).toEqual([101, 102, 202, 202]);
    await flush();
    expect(cell!.value).toBe(202);
    model.dispose();
  });

  it("re-reads after a joined scope's rollback without changing the value (updater call count is not a contract)", () => {
    const seen: number[] = [];
    let updaterRuns = 0;
    const M: Model<undefined, number, RunPort> = () => {
      const [n, setN] = Behavon.useLabelState(ids.n, 1);
      const go = Behavon.useCallback(() => {
        setN((v) => { updaterRuns += 1; return v + 100; });
        const outer = Behavon.createId();
        Behavon.transaction.start(outer, [ids.n]);
        Behavon.transaction.run(outer, (access) => {
          seen.push(access.get(ids.n));
          const inner = Behavon.createId();
          Behavon.transaction.start(inner, [ids.n]);
          Behavon.transaction.run(inner, ({ set }) => set(ids.n, 5));
          Behavon.transaction.rollback(inner);
          seen.push(access.get(ids.n));
        });
        Behavon.transaction.rollback(outer);
      }, [setN]);
      Behavon.useSignal(runPort, "go", go);
      Behavon.useExport(runPort, "go");
      return n;
    };
    const model = Behavon.createModel(M, undefined);
    model.go("");
    expect(seen).toEqual([101, 101]);
    model.dispose();
  });
});

describe("txr: one state across transactions and scopes", () => {
  const ids = Behavon.createId({ x: Behavon.StateType<number>(), y: Behavon.StateType<number>() });

  it("starts each transaction from the committed value, whatever an earlier transaction on the state left", async () => {
    const seen: unknown[] = [];
    const M: Model<undefined, number, RunPort> = () => {
      const [x] = Behavon.useLabelState(ids.x, 0);
      const go = Behavon.useCallback(() => {
        const first = Behavon.createId();
        Behavon.transaction.start(first, [ids.x]);
        Behavon.transaction.run(first, ({ get, set }) => { set(ids.x, 5); seen.push(get(ids.x)); });
        Behavon.transaction.rollback(first);
        const second = Behavon.createId();
        Behavon.transaction.start(second, [ids.x]);
        Behavon.transaction.run(second, ({ get, set }) => { seen.push(get(ids.x)); set(ids.x, (v) => v + 1); seen.push(get(ids.x)); });
        Behavon.transaction.commit(second);
        const third = Behavon.createId();
        Behavon.transaction.start(third, [ids.x]);
        Behavon.transaction.run(third, ({ get, set }) => { seen.push(get(ids.x)); set(ids.x, 10); });
        Behavon.transaction.rollback(third);
        const fourth = Behavon.createId();
        Behavon.transaction.start(fourth, [ids.x]);
        Behavon.transaction.run(fourth, ({ get }) => seen.push(get(ids.x)));
        Behavon.transaction.commit(fourth);
      }, []);
      Behavon.useSignal(runPort, "go", go);
      Behavon.useExport(runPort, "go");
      return x;
    };
    const model = Behavon.createModel(M, undefined);
    const [cell] = stateCells(model as object);
    model.go("");
    expect(seen).toEqual([5, 0, 1, 1, 1]);
    expect(cell!.value).toBe(1);
    await flush();
    model.go("");
    expect(seen).toEqual([5, 0, 1, 1, 1, 5, 1, 2, 2, 2]);
    expect(cell!.value).toBe(2);
    expect(inspectMutableStateForTests(cell!).locked).toBe(false);
    model.dispose();
  });

  it("keeps a state locked and readable while another scope of the root still lists it", () => {
    const log: unknown[] = [];
    const M: Model<undefined, number, RunPort> = () => {
      const [x, setX] = Behavon.useLabelState(ids.x, 0);
      const go = Behavon.useCallback(() => {
        const outer = Behavon.createId();
        const inner = Behavon.createId();
        Behavon.transaction.start(outer, [ids.x]);
        Behavon.transaction.run(outer, (outerAccess) => {
          outerAccess.set(ids.x, 1);
          Behavon.transaction.start(inner, [ids.x]);
          Behavon.transaction.run(inner, ({ get, set }) => { set(ids.x, (v) => v + 10); log.push(get(ids.x)); });
          Behavon.transaction.rollback(inner);
          log.push(outerAccess.get(ids.x));
          try { setX(99); log.push("setter accepted"); } catch (error) { log.push((error as Error).message); }
          outerAccess.set(ids.x, (v) => v + 1);
        });
        Behavon.transaction.commit(outer);
      }, [setX]);
      Behavon.useSignal(runPort, "go", go);
      Behavon.useExport(runPort, "go");
      return x;
    };
    const model = Behavon.createModel(M, undefined);
    const [cell] = stateCells(model as object);
    model.go("");
    // The outer scope lists x itself, so the setter gets the "inside transaction.run" message.
    expect(log).toEqual([11, 1, "Behavon.useLabelState setter cannot change a locked state inside transaction.run; use set from the run body"]);
    expect(cell!.value).toBe(2);
    expect(inspectMutableStateForTests(cell!).locked).toBe(false);
    model.dispose();
  });

  it("commits and rolls back one root that ten Models joined", () => {
    interface ChildPort { readonly add: Signal<[amount: number]> }
    const childPort = Behavon.createPort<ChildPort>({ add: Behavon.SignalType() });
    const Child: Model<undefined, number, ChildPort> = () => {
      const [x] = Behavon.useLabelState(ids.x, 0);
      const add = Behavon.useCallback((amount: number) => {
        const tx = Behavon.createId();
        Behavon.transaction.start(tx, [ids.x]);
        Behavon.transaction.run(tx, ({ set }) => set(ids.x, (v) => v + amount));
        Behavon.transaction.commit(tx);
      }, []);
      Behavon.useSignal(childPort, "add", add);
      Behavon.useExport(childPort, "add");
      return x;
    };
    const children = Array.from({ length: 10 }, () => Behavon.createModel(Child, undefined));
    const Parent: Model<undefined, number, RunPort> = () => {
      const [y] = Behavon.useLabelState(ids.y, 0);
      const go = Behavon.useCallback((step: string) => {
        const tx = Behavon.createId();
        Behavon.transaction.start(tx, [ids.y]);
        Behavon.transaction.run(tx, ({ set }) => {
          children.forEach((child, index) => child.add(index + 1));
          set(ids.y, (v) => v + 1);
        });
        if (step === "commit") Behavon.transaction.commit(tx);
        else Behavon.transaction.rollback(tx);
      }, []);
      Behavon.useSignal(runPort, "go", go);
      Behavon.useExport(runPort, "go");
      return y;
    };
    const parent = Behavon.createModel(Parent, undefined);
    const cells = [...children.map((child) => stateCells(child as object)[0]!), stateCells(parent as object)[0]!];
    parent.go("commit");
    expect(cells.map((cell) => cell.value)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 1]);
    parent.go("rollback");
    expect(cells.map((cell) => cell.value)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 1]);
    parent.go("commit");
    expect(cells.map((cell) => cell.value)).toEqual([2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 2]);
    expect(cells.every((cell) => !inspectMutableStateForTests(cell).locked)).toBe(true);
    parent.dispose();
    for (const child of children) child.dispose();
  });
});

describe("txr: TransactionId", () => {
  it("stays a frozen empty plain object through a transaction and cannot be reused by the same instance", () => {
    const ids = Behavon.createId({ n: Behavon.StateType<number>() });
    const shared: TransactionId = Behavon.createId();
    const messages: string[] = [];
    const M: Model<undefined, number, RunPort> = () => {
      const [n] = Behavon.useLabelState(ids.n, 0);
      const go = Behavon.useCallback(() => {
        try {
          Behavon.transaction.start(shared, [ids.n]);
          Behavon.transaction.run(shared, ({ set }) => set(ids.n, (v) => v + 1));
          Behavon.transaction.commit(shared);
          messages.push("committed");
        } catch (error) { messages.push((error as Error).message); }
      }, []);
      Behavon.useSignal(runPort, "go", go);
      Behavon.useExport(runPort, "go");
      return n;
    };
    const first = Behavon.createModel(M, undefined);
    const second = Behavon.createModel(M, undefined);
    first.go("");
    second.go("");
    first.go("");
    expect(messages).toEqual([
      "committed",
      "committed",
      "Behavon.transaction.start cannot reuse a TransactionId in the same Model instance",
    ]);
    expect(Object.isFrozen(shared)).toBe(true);
    expect(Reflect.ownKeys(shared as object)).toEqual([]);
    expect(Object.getPrototypeOf(shared)).toBe(Object.prototype);
    first.dispose();
    second.dispose();
  });
});
