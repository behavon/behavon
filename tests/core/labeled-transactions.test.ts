import { describe, expect, it, vi } from "vitest";
import Behavon from "behavon";
import type { Model, ModelInstance, Signal, Slot, TransactionAccess, TransactionId } from "behavon";
import { inspectModelInstanceForTests } from "../../src/internal/model-inspection";
import { inspectMutableStateForTests, type MutableStateSubject } from "../../src/internal/mutable-observer";
import { runtimeInspector } from "behavon/inspector";
import { waitFor } from "../helpers";

function outputOf<Value>(instance: object): Value {
  return inspectModelInstanceForTests(instance).output as Value;
}

describe("labeled transactions", () => {
  it("activates all labeled state only at the outer commit", () => {
    interface Port {
      execute: Signal;
    }
    const port = Behavon.createPort<Port>({ execute: Behavon.SignalType() });
    const states = Behavon.createId({
      first: Behavon.StateType<number>(),
      second: Behavon.StateType<number>(),
    });
    const observations: Array<readonly [number, number]> = [];

    const Model: Model<undefined, readonly [number, number], Port> = () => {
      const [first] = Behavon.useLabelState(states.first, 0);
      const [second] = Behavon.useLabelState(states.second, 0);
      const execute = Behavon.useCallback(() => {
        const id = Behavon.createId();
        Behavon.transaction.start(id, [states.first, states.second]);
        Behavon.transaction.run(id, ({ set }) => {
          set(states.first, 1);
          set(states.second, 2);
          observations.push(outputOf<readonly [number, number]>(instance as object));
        });
        Behavon.transaction.commit(id);
      }, []);
      Behavon.useSignal(port, "execute", execute);
      Behavon.useExport(port, "execute");
      return [first, second] as const;
    };

    const instance = Behavon.createModel(Model, undefined);
    instance.execute();
    expect(observations).toEqual([[0, 0]]);
    expect(outputOf(instance as object)).toEqual([1, 2]);
    instance.dispose();
  });

  it("rolls back the escaping run scope and preserves the original error", () => {
    const failure = new Error("transaction failed");
    interface Port {
      fail: Signal;
    }
    const port = Behavon.createPort<Port>({ fail: Behavon.SignalType() });
    const states = Behavon.createId({ value: Behavon.StateType<number>() });
    const Model: Model<undefined, number, Port> = () => {
      const [value] = Behavon.useLabelState(states.value, 0);
      const fail = Behavon.useCallback(() => {
        const id = Behavon.createId();
        Behavon.transaction.start(id, [states.value]);
        Behavon.transaction.run(id, ({ set }) => {
          set(states.value, 1);
          throw failure;
        });
      }, []);
      Behavon.useSignal(port, "fail", fail);
      Behavon.useExport(port, "fail");
      return value;
    };
    const instance = Behavon.createModel(Model, undefined);
    expect(() => instance.fail()).toThrow(failure);
    expect(outputOf(instance as object)).toBe(0);
    instance.dispose();
  });

  it("fails fast when a different root relocks the same concrete StateId", () => {
    interface Port {
      open: Signal;
      conflict: Signal;
      cancel: Signal;
    }
    const port = Behavon.createPort<Port>({
      open: Behavon.SignalType(),
      conflict: Behavon.SignalType(),
      cancel: Behavon.SignalType(),
    });
    const states = Behavon.createId({ value: Behavon.StateType<number>() });
    const Model: Model<undefined, number, Port> = () => {
      const [value] = Behavon.useLabelState(states.value, 0);
      const active = Behavon.useMutable<TransactionId | undefined>(undefined);
      const open = Behavon.useCallback(() => {
        const id = Behavon.createId();
        active.set(id);
        Behavon.transaction.start(id, [states.value]);
      }, []);
      const conflict = Behavon.useCallback(() => {
        const other = Behavon.createId();
        Behavon.transaction.start(other, [states.value]);
      }, []);
      const cancel = Behavon.useCallback(() => {
        const id = active.get();
        if (id !== undefined) Behavon.transaction.rollback(id);
      }, []);
      Behavon.useSignal(port, "open", open);
      Behavon.useExport(port, "open");
      Behavon.useSignal(port, "conflict", conflict);
      Behavon.useExport(port, "conflict");
      Behavon.useSignal(port, "cancel", cancel);
      Behavon.useExport(port, "cancel");
      return value;
    };
    const instance = Behavon.createModel(Model, undefined);
    instance.open();
    expect(() => instance.conflict()).toThrow(/relock a StateId held by another root/);
    instance.cancel();
    instance.dispose();
  });

  it("rejects an external labeled setter while locked and allows it after rollback", async () => {
    interface Port {
      open: Signal;
      externalSet: Signal<[value: number]>;
      cancel: Signal;
    }
    const port = Behavon.createPort<Port>({
      open: Behavon.SignalType(),
      externalSet: Behavon.SignalType(),
      cancel: Behavon.SignalType(),
    });
    const states = Behavon.createId({ value: Behavon.StateType<number>() });
    const Model: Model<undefined, number, Port> = () => {
      const [value, setValue] = Behavon.useLabelState(states.value, 0);
      const active = Behavon.useMutable<TransactionId | undefined>(undefined);
      const open = Behavon.useCallback(() => {
        const id = Behavon.createId();
        active.set(id);
        Behavon.transaction.start(id, [states.value]);
      }, []);
      const externalSet = Behavon.useCallback((next: number) => setValue(next), [setValue]);
      const cancel = Behavon.useCallback(() => {
        const id = active.get();
        if (id !== undefined) Behavon.transaction.rollback(id);
      }, []);
      Behavon.useSignal(port, "open", open);
      Behavon.useExport(port, "open");
      Behavon.useSignal(port, "externalSet", externalSet);
      Behavon.useExport(port, "externalSet");
      Behavon.useSignal(port, "cancel", cancel);
      Behavon.useExport(port, "cancel");
      return value;
    };
    const instance = Behavon.createModel(Model, undefined);
    instance.open();
    expect(() => instance.externalSet(7)).toThrow(/locked state/);
    expect(outputOf(instance as object)).toBe(0);
    instance.cancel();
    instance.externalSet(7);
    await waitFor(() => outputOf(instance as object) === 7);
    instance.dispose();
  });

  it("keeps the lock after a throw outside run following start, until rollback by id or Model termination (REVIEW-117)", async () => {
    interface Port {
      open: Signal;
      tryOpen: Signal;
      externalSet: Signal<[value: number]>;
      cancel: Signal;
    }
    const port = Behavon.createPort<Port>({
      open: Behavon.SignalType(),
      tryOpen: Behavon.SignalType(),
      externalSet: Behavon.SignalType(),
      cancel: Behavon.SignalType(),
    });
    const states = Behavon.createId({ value: Behavon.StateType<number>() });
    const failure = new Error("thrown after start");
    const Model: Model<undefined, number, Port> = () => {
      const [value, setValue] = Behavon.useLabelState(states.value, 0);
      const active = Behavon.useMutable<TransactionId | undefined>(undefined);
      const open = Behavon.useCallback(() => {
        const id = Behavon.createId();
        active.set(id);
        Behavon.transaction.start(id, [states.value]);
        throw failure;
      }, []);
      const tryOpen = Behavon.useCallback(() => {
        const id = Behavon.createId();
        Behavon.transaction.start(id, [states.value]);
        Behavon.transaction.rollback(id);
      }, []);
      const externalSet = Behavon.useCallback((next: number) => setValue(next), [setValue]);
      const cancel = Behavon.useCallback(() => {
        const id = active.get();
        if (id !== undefined) Behavon.transaction.rollback(id);
      }, []);
      Behavon.useSignal(port, "open", open);
      Behavon.useExport(port, "open");
      Behavon.useSignal(port, "tryOpen", tryOpen);
      Behavon.useExport(port, "tryOpen");
      Behavon.useSignal(port, "externalSet", externalSet);
      Behavon.useExport(port, "externalSet");
      Behavon.useSignal(port, "cancel", cancel);
      Behavon.useExport(port, "cancel");
      return value;
    };

    const first = Behavon.createModel(Model, undefined);
    expect(() => first.open()).toThrow(failure);
    expect(() => first.externalSet(7)).toThrow(/locked state/);
    expect(() => first.tryOpen()).toThrow(/relock/);
    first.cancel();
    expect(() => first.tryOpen()).not.toThrow();
    first.externalSet(7);
    await waitFor(() => outputOf(first as object) === 7);

    expect(() => first.open()).toThrow(failure);
    expect(() => first.dispose()).not.toThrow();
  });

  it("rejects a render-phase labeled setter when its StateId is locked by an open transaction (BUG-044)", async () => {
    interface Port {
      open: Signal;
      bump: Signal;
      cancel: Signal;
    }
    const port = Behavon.createPort<Port>({
      open: Behavon.SignalType(),
      bump: Behavon.SignalType(),
      cancel: Behavon.SignalType(),
    });
    const states = Behavon.createId({ x: Behavon.StateType<number>() });
    let renderError: unknown;
    const Model: Model<undefined, readonly [number, number], Port> = () => {
      const [x, setX] = Behavon.useLabelState(states.x, 0);
      const [p, setP] = Behavon.useState(0);
      const active = Behavon.useMutable<TransactionId | undefined>(undefined);
      if (p === 1 && x === 0) {
        try {
          setX(99);
        } catch (err) {
          // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only capture
          renderError = err;
        }
      }
      const open = Behavon.useCallback(() => {
        const id = Behavon.createId();
        active.set(id);
        Behavon.transaction.start(id, [states.x]);
      }, []);
      const bump = Behavon.useCallback(() => setP(1), [setP]);
      const cancel = Behavon.useCallback(() => {
        const id = active.get();
        if (id !== undefined) Behavon.transaction.rollback(id);
      }, []);
      Behavon.useSignal(port, "open", open);
      Behavon.useExport(port, "open");
      Behavon.useSignal(port, "bump", bump);
      Behavon.useExport(port, "bump");
      Behavon.useSignal(port, "cancel", cancel);
      Behavon.useExport(port, "cancel");
      return [p, x] as const;
    };
    const instance = Behavon.createModel(Model, undefined);
    instance.open();
    instance.bump();
    await waitFor(() => renderError !== undefined);
    expect(renderError).toBeInstanceOf(Error);
    expect((renderError as Error).message).toMatch(/locked state/);
    expect(outputOf(instance as object)).toEqual([1, 0]);
    instance.cancel();
    instance.dispose();
  });

  it("rejects thenable run bodies and rolls their scope back", () => {
    interface Port {
      execute: Signal;
    }
    const port = Behavon.createPort<Port>({ execute: Behavon.SignalType() });
    const states = Behavon.createId({ value: Behavon.StateType<number>() });
    const Model: Model<undefined, number, Port> = () => {
      const [value] = Behavon.useLabelState(states.value, 0);
      const execute = Behavon.useCallback(() => {
        const id = Behavon.createId();
        Behavon.transaction.start(id, [states.value]);
        const asyncBody = (async ({ set }: TransactionAccess) => {
          set(states.value, 1);
        }) as unknown as () => void;
        Behavon.transaction.run(id, asyncBody);
      }, []);
      Behavon.useSignal(port, "execute", execute);
      Behavon.useExport(port, "execute");
      return value;
    };
    const instance = Behavon.createModel(Model, undefined);
    expect(() => instance.execute()).toThrow(/requires a synchronous body/);
    expect(outputOf(instance as object)).toBe(0);
    instance.dispose();
  });

  it("fails fast when a labeled setter was omitted from the active lock list", () => {
    interface Port {
      execute: Signal;
    }
    const port = Behavon.createPort<Port>({ execute: Behavon.SignalType() });
    const states = Behavon.createId({
      first: Behavon.StateType<number>(),
      second: Behavon.StateType<number>(),
    });
    const Model: Model<undefined, readonly [number, number], Port> = () => {
      const [first] = Behavon.useLabelState(states.first, 0);
      const [second] = Behavon.useLabelState(states.second, 0);
      const execute = Behavon.useCallback(() => {
        const id = Behavon.createId();
        Behavon.transaction.start(id, [states.first]);
        Behavon.transaction.run(id, ({ set }) => set(states.second, 1));
      }, []);
      Behavon.useSignal(port, "execute", execute);
      Behavon.useExport(port, "execute");
      return [first, second] as const;
    };
    const instance = Behavon.createModel(Model, undefined);
    expect(() => instance.execute()).toThrow(/requires a StateId locked by this transaction\.start/);
    expect(outputOf(instance as object)).toEqual([0, 0]);
    instance.dispose();
  });

  it("rolls back and unlocks an open root when its owner is disposed", () => {
    interface Port {
      open: Signal;
    }
    const port = Behavon.createPort<Port>({ open: Behavon.SignalType() });
    const states = Behavon.createId({ value: Behavon.StateType<number>() });
    const Model: Model<undefined, number, Port> = () => {
      const [value] = Behavon.useLabelState(states.value, 0);
      const open = Behavon.useCallback(() => {
        const id = Behavon.createId();
        Behavon.transaction.start(id, [states.value]);
        Behavon.transaction.run(id, ({ set }) => set(states.value, 1));
      }, []);
      Behavon.useSignal(port, "open", open);
      Behavon.useExport(port, "open");
      return value;
    };
    const instance = Behavon.createModel(Model, undefined);
    const cell = inspectModelInstanceForTests(instance as object).hooks.find(
      (hook) => (hook as { kind?: string }).kind === "state",
    ) as MutableStateSubject;
    instance.open();
    expect(inspectMutableStateForTests(cell).locked).toBe(true);
    instance.dispose();
    expect(inspectMutableStateForTests(cell)).toMatchObject({ status: "released", locked: false });
  });

  it("prepares touched observation dependencies before one multi-Model activation", () => {
    interface ChildPort {
      add: Signal<[amount: number]>;
    }
    interface ParentPort {
      execute: Signal;
    }
    const childPort = Behavon.createPort<ChildPort>({ add: Behavon.SignalType() });
    const parentPort = Behavon.createPort<ParentPort>({ execute: Behavon.SignalType() });
    const childStates = Behavon.createId({ value: Behavon.StateType<number>() });
    const parentStates = Behavon.createId({ value: Behavon.StateType<number>() });
    const Child: Model<undefined, number, ChildPort> = () => {
      const [value] = Behavon.useLabelState(childStates.value, 0);
      const add = Behavon.useCallback((amount: number) => {
        const id = Behavon.createId();
        Behavon.transaction.start(id, [childStates.value]);
        Behavon.transaction.run(id, ({ set }) => set(childStates.value, (previous) => previous + amount));
        Behavon.transaction.commit(id);
      }, []);
      Behavon.useSignal(childPort, "add", add);
      Behavon.useExport(childPort, "add");
      return value;
    };
    const Parent: Model<{
      child: ModelInstance<undefined, number, ChildPort>;
    }, number, ParentPort> = (input) => {
      const child = input.child;
      const [childValue] = Behavon.useModel(child);
      const [value] = Behavon.useLabelState(parentStates.value, 0);
      const execute = Behavon.useCallback(() => {
        const id = Behavon.createId();
        Behavon.transaction.start(id, [parentStates.value]);
        Behavon.transaction.run(id, ({ set }) => {
          set(parentStates.value, 1);
          child.add(2);
        });
        Behavon.transaction.commit(id);
      }, [child]);
      Behavon.useSignal(parentPort, "execute", execute);
      Behavon.useExport(parentPort, "execute");
      return value + childValue;
    };
    const child = Behavon.createModel(Child, undefined);
    const parent = Behavon.createModel(Parent, { child });
    parent.execute();
    expect(outputOf(child as object)).toBe(2);
    expect(outputOf(parent as object)).toBe(3);
    parent.dispose();
    child.dispose();
  });

  it("reads a null output that the observed Model produced in the same commit", () => {
    interface ChildPort {
      clear: Signal;
    }
    interface ParentPort {
      execute: Signal;
    }
    const childPort = Behavon.createPort<ChildPort>({ clear: Behavon.SignalType() });
    const parentPort = Behavon.createPort<ParentPort>({ execute: Behavon.SignalType() });
    const childStates = Behavon.createId({ value: Behavon.StateType<string | null>() });
    const parentStates = Behavon.createId({ count: Behavon.StateType<number>() });
    const Child: Model<undefined, string | null, ChildPort> = () => {
      const [value] = Behavon.useLabelState<string | null>(childStates.value, "a");
      const clear = Behavon.useCallback(() => {
        const id = Behavon.createId();
        Behavon.transaction.start(id, [childStates.value]);
        Behavon.transaction.run(id, ({ set }) => set(childStates.value, null));
        Behavon.transaction.commit(id);
      }, []);
      Behavon.useSignal(childPort, "clear", clear);
      Behavon.useExport(childPort, "clear");
      return value;
    };
    const Parent: Model<{
      child: ModelInstance<undefined, string | null, ChildPort>;
    }, { count: number; value: string | null }, ParentPort> = (input) => {
      const child = input.child;
      const [childValue] = Behavon.useModel(child);
      const [count] = Behavon.useLabelState(parentStates.count, 0);
      const execute = Behavon.useCallback(() => {
        const id = Behavon.createId();
        Behavon.transaction.start(id, [parentStates.count]);
        Behavon.transaction.run(id, ({ set }) => {
          set(parentStates.count, 1);
          child.clear();
        });
        Behavon.transaction.commit(id);
      }, [child]);
      Behavon.useSignal(parentPort, "execute", execute);
      Behavon.useExport(parentPort, "execute");
      return { count, value: childValue };
    };
    const child = Behavon.createModel(Child, undefined);
    const parent = Behavon.createModel(Parent, { child });
    expect(outputOf(parent as object)).toStrictEqual({ count: 0, value: "a" });
    parent.execute();
    expect(outputOf(child as object)).toBe(null);
    expect(outputOf(parent as object)).toStrictEqual({ count: 1, value: null });
    parent.dispose();
    child.dispose();
  });

  it("reads an undefined output that the observed Model produced in the same commit", () => {
    interface ChildPort {
      clear: Signal;
    }
    interface ParentPort {
      execute: Signal;
    }
    const childPort = Behavon.createPort<ChildPort>({ clear: Behavon.SignalType() });
    const parentPort = Behavon.createPort<ParentPort>({ execute: Behavon.SignalType() });
    const childStates = Behavon.createId({ value: Behavon.StateType<string | undefined>() });
    const parentStates = Behavon.createId({ count: Behavon.StateType<number>() });
    const Child: Model<undefined, string | undefined, ChildPort> = () => {
      const [value] = Behavon.useLabelState<string | undefined>(childStates.value, "a");
      const clear = Behavon.useCallback(() => {
        const id = Behavon.createId();
        Behavon.transaction.start(id, [childStates.value]);
        Behavon.transaction.run(id, ({ set }) => set(childStates.value, undefined));
        Behavon.transaction.commit(id);
      }, []);
      Behavon.useSignal(childPort, "clear", clear);
      Behavon.useExport(childPort, "clear");
      return value;
    };
    const Parent: Model<{
      child: ModelInstance<undefined, string | undefined, ChildPort>;
    }, { count: number; value: string | undefined }, ParentPort> = (input) => {
      const child = input.child;
      const [childValue] = Behavon.useModel(child);
      const [count] = Behavon.useLabelState(parentStates.count, 0);
      const execute = Behavon.useCallback(() => {
        const id = Behavon.createId();
        Behavon.transaction.start(id, [parentStates.count]);
        Behavon.transaction.run(id, ({ set }) => {
          set(parentStates.count, 1);
          child.clear();
        });
        Behavon.transaction.commit(id);
      }, [child]);
      Behavon.useSignal(parentPort, "execute", execute);
      Behavon.useExport(parentPort, "execute");
      return { count, value: childValue };
    };
    const child = Behavon.createModel(Child, undefined);
    const parent = Behavon.createModel(Parent, { child });
    expect(outputOf(parent as object)).toStrictEqual({ count: 0, value: "a" });
    parent.execute();
    expect(outputOf(child as object)).toBe(undefined);
    expect(outputOf(parent as object)).toStrictEqual({ count: 1, value: undefined });
    parent.dispose();
    child.dispose();
  });

  it.each([
    ["0", 0],
    ["an empty string", ""],
    ["false", false],
  ] as const)("reads %s that the observed Model produced in the same commit", (_name, next) => {
    type Value = string | number | boolean;
    interface ChildPort {
      clear: Signal;
    }
    interface ParentPort {
      execute: Signal;
    }
    const childPort = Behavon.createPort<ChildPort>({ clear: Behavon.SignalType() });
    const parentPort = Behavon.createPort<ParentPort>({ execute: Behavon.SignalType() });
    const childStates = Behavon.createId({ value: Behavon.StateType<Value>() });
    const parentStates = Behavon.createId({ count: Behavon.StateType<number>() });
    const Child: Model<undefined, Value, ChildPort> = () => {
      const [value] = Behavon.useLabelState<Value>(childStates.value, "a");
      const clear = Behavon.useCallback(() => {
        const id = Behavon.createId();
        Behavon.transaction.start(id, [childStates.value]);
        Behavon.transaction.run(id, ({ set }) => set(childStates.value, next));
        Behavon.transaction.commit(id);
      }, []);
      Behavon.useSignal(childPort, "clear", clear);
      Behavon.useExport(childPort, "clear");
      return value;
    };
    const Parent: Model<{
      child: ModelInstance<undefined, Value, ChildPort>;
    }, { count: number; value: Value }, ParentPort> = (input) => {
      const child = input.child;
      const [childValue] = Behavon.useModel(child);
      const [count] = Behavon.useLabelState(parentStates.count, 0);
      const execute = Behavon.useCallback(() => {
        const id = Behavon.createId();
        Behavon.transaction.start(id, [parentStates.count]);
        Behavon.transaction.run(id, ({ set }) => {
          set(parentStates.count, 1);
          child.clear();
        });
        Behavon.transaction.commit(id);
      }, [child]);
      Behavon.useSignal(parentPort, "execute", execute);
      Behavon.useExport(parentPort, "execute");
      return { count, value: childValue };
    };
    const child = Behavon.createModel(Child, undefined);
    const parent = Behavon.createModel(Parent, { child });
    expect(outputOf(parent as object)).toStrictEqual({ count: 0, value: "a" });
    parent.execute();
    expect(outputOf(child as object)).toBe(next);
    expect(outputOf(parent as object)).toStrictEqual({ count: 1, value: next });
    parent.dispose();
    child.dispose();
  });

  it("rejects transaction.commit while a Model is being evaluated", () => {
    const id = Behavon.createId();
    const Committer: Model<undefined, undefined> = () => {
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- runtime probe: commit during evaluation must be rejected
      Behavon.transaction.commit(id);
      return undefined;
    };
    expect(() => Behavon.createModel(Committer, undefined))
      .toThrow(/Behavon\.transaction\.commit cannot run while evaluating a Model/);
  });

  it("rejects transaction.start while a Model is being evaluated", () => {
    const id = Behavon.createId();
    const states = Behavon.createId({ value: Behavon.StateType<number>() });
    const Starter: Model<undefined, undefined> = () => {
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- runtime probe: start during evaluation must be rejected
      Behavon.transaction.start(id, [states.value]);
      return undefined;
    };
    expect(() => Behavon.createModel(Starter, undefined))
      .toThrow(/Behavon\.transaction\.start cannot run while evaluating a Model/);
  });

  it("rejects transaction.run while a Model is being evaluated", () => {
    const id = Behavon.createId();
    const Runner: Model<undefined, undefined> = () => {
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- runtime probe: run during evaluation must be rejected
      Behavon.transaction.run(id, () => undefined);
      return undefined;
    };
    expect(() => Behavon.createModel(Runner, undefined))
      .toThrow(/Behavon\.transaction\.run cannot run while evaluating a Model/);
  });

  it("rejects transaction.rollback while a Model is being evaluated", () => {
    const id = Behavon.createId();
    const Reverter: Model<undefined, undefined> = () => {
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- runtime probe: rollback during evaluation must be rejected
      Behavon.transaction.rollback(id);
      return undefined;
    };
    expect(() => Behavon.createModel(Reverter, undefined))
      .toThrow(/Behavon\.transaction\.rollback cannot run while evaluating a Model/);
  });

  it("treats the same raw TransactionId as independent lifecycle identity in different Models", () => {
    interface Port {
      open: Signal<[amount: number]>;
      finish: Signal;
    }
    const port = Behavon.createPort<Port>({
      open: Behavon.SignalType(),
      finish: Behavon.SignalType(),
    });
    const stateIds = Behavon.createId({ value: Behavon.StateType<number>() });
    const sharedId = Behavon.createId();
    const Model: Model<undefined, number, Port> = () => {
      const [value] = Behavon.useLabelState(stateIds.value, 0);
      const open = Behavon.useCallback((amount: number) => {
        Behavon.transaction.start(sharedId, [stateIds.value]);
        Behavon.transaction.run(sharedId, ({ set }) => set(stateIds.value, amount));
      }, []);
      const finish = Behavon.useCallback(() => Behavon.transaction.commit(sharedId), []);
      Behavon.useSignal(port, "open", open);
      Behavon.useExport(port, "open");
      Behavon.useSignal(port, "finish", finish);
      Behavon.useExport(port, "finish");
      return value;
    };
    const first = Behavon.createModel(Model, undefined);
    const second = Behavon.createModel(Model, undefined);
    first.open(1);
    second.open(2);
    first.finish();
    second.finish();
    expect(outputOf(first as object)).toBe(1);
    expect(outputOf(second as object)).toBe(2);
    first.dispose();
    second.dispose();
  });

  it.each(["commit", "rollback"] as const)("rejects a second start with the same TransactionId on the same Model after %s", (ending) => {
    interface Port {
      open: Signal;
      finish: Signal;
    }
    const port = Behavon.createPort<Port>({
      open: Behavon.SignalType(),
      finish: Behavon.SignalType(),
    });
    const stateIds = Behavon.createId({ value: Behavon.StateType<number>() });
    const sharedId = Behavon.createId();
    const Model: Model<undefined, number, Port> = () => {
      const [value] = Behavon.useLabelState(stateIds.value, 0);
      const open = Behavon.useCallback(() => {
        Behavon.transaction.start(sharedId, [stateIds.value]);
      }, []);
      const finish = Behavon.useCallback(() => {
        if (ending === "commit") Behavon.transaction.commit(sharedId);
        else Behavon.transaction.rollback(sharedId);
      }, []);
      Behavon.useSignal(port, "open", open);
      Behavon.useExport(port, "open");
      Behavon.useSignal(port, "finish", finish);
      Behavon.useExport(port, "finish");
      return value;
    };
    const model = Behavon.createModel(Model, undefined);
    model.open();
    model.finish();
    expect(() => model.open()).toThrow(/cannot reuse a TransactionId/);
    model.dispose();
  });

  it("rejects cross-owner run and rollback without current-root provenance authority", () => {
    interface OwnerPort {
      open: Signal;
      finish: Signal;
    }
    interface IntruderPort {
      run: Signal;
      rollback: Signal;
      commit: Signal;
    }
    const ownerPort = Behavon.createPort<OwnerPort>({
      open: Behavon.SignalType(),
      finish: Behavon.SignalType(),
    });
    const intruderPort = Behavon.createPort<IntruderPort>({
      run: Behavon.SignalType(),
      rollback: Behavon.SignalType(),
      commit: Behavon.SignalType(),
    });
    const states = Behavon.createId({ value: Behavon.StateType<number>() });
    const sharedId = Behavon.createId();
    const Owner: Model<undefined, number, OwnerPort> = () => {
      const [value] = Behavon.useLabelState(states.value, 0);
      const open = Behavon.useCallback(() => {
        Behavon.transaction.start(sharedId, [states.value]);
        Behavon.transaction.run(sharedId, ({ set }) => set(states.value, 1));
      }, []);
      const finish = Behavon.useCallback(() => Behavon.transaction.commit(sharedId), []);
      Behavon.useSignal(ownerPort, "open", open);
      Behavon.useExport(ownerPort, "open");
      Behavon.useSignal(ownerPort, "finish", finish);
      Behavon.useExport(ownerPort, "finish");
      return value;
    };
    const Intruder: Model<undefined, undefined, IntruderPort> = () => {
      const run = Behavon.useCallback(() => Behavon.transaction.run(sharedId, () => undefined), []);
      const rollback = Behavon.useCallback(() => Behavon.transaction.rollback(sharedId), []);
      const commit = Behavon.useCallback(() => Behavon.transaction.commit(sharedId), []);
      Behavon.useSignal(intruderPort, "run", run);
      Behavon.useExport(intruderPort, "run");
      Behavon.useSignal(intruderPort, "rollback", rollback);
      Behavon.useExport(intruderPort, "rollback");
      Behavon.useSignal(intruderPort, "commit", commit);
      Behavon.useExport(intruderPort, "commit");
      return undefined;
    };
    const owner = Behavon.createModel(Owner, undefined);
    const intruder = Behavon.createModel(Intruder, undefined);
    owner.open();
    expect(() => intruder.run()).toThrow(/started by the current Model instance/);
    expect(() => intruder.rollback()).toThrow(/started by the current Model instance/);
    expect(() => intruder.commit()).toThrow(/current root transaction provenance/);
    owner.finish();
    expect(outputOf(owner as object)).toBe(1);
    intruder.dispose();
    owner.dispose();
  });

  it("prefers current-root upstream commit provenance over an unrelated owned scope with the same raw id", () => {
    interface SourcePort {
      transfer: Signal;
      changed: Signal<[sourceId: TransactionId]>;
    }
    interface TargetPort {
      openOwn: Signal;
      finishOwn: Signal;
      receive: Slot<[sourceId: TransactionId]>;
    }
    const sourcePort = Behavon.createPort<SourcePort>({
      transfer: Behavon.SignalType(),
      changed: Behavon.SignalType(),
    });
    const targetPort = Behavon.createPort<TargetPort>({
      openOwn: Behavon.SignalType(),
      finishOwn: Behavon.SignalType(),
      receive: Behavon.SlotType(),
    });
    const sourceStates = Behavon.createId({ value: Behavon.StateType<number>() });
    const targetStates = Behavon.createId({ value: Behavon.StateType<number>() });
    const sharedId = Behavon.createId();

    const Source: Model<undefined, number, SourcePort> = () => {
      const [value] = Behavon.useLabelState(sourceStates.value, 0);
      const changedBody = Behavon.useCallback((_sourceId: TransactionId) => undefined, []);
      const changed = Behavon.useSignal(sourcePort, "changed", changedBody);
      Behavon.useExport(sourcePort, "changed");
      const transfer = Behavon.useCallback(() => {
        Behavon.transaction.start(sharedId, [sourceStates.value]);
        Behavon.transaction.run(sharedId, ({ set }) => {
          set(sourceStates.value, 1);
          changed(sharedId);
        });
      }, [changed]);
      Behavon.useSignal(sourcePort, "transfer", transfer);
      Behavon.useExport(sourcePort, "transfer");
      return value;
    };
    const Target: Model<undefined, number, TargetPort> = () => {
      const [value] = Behavon.useLabelState(targetStates.value, 0);
      const openOwn = Behavon.useCallback(() => {
        Behavon.transaction.start(sharedId, [targetStates.value]);
        Behavon.transaction.run(sharedId, ({ set }) => set(targetStates.value, 10));
      }, []);
      const finishOwn = Behavon.useCallback(() => Behavon.transaction.commit(sharedId), []);
      const receive = Behavon.useCallback((sourceId: TransactionId) => {
        Behavon.transaction.commit(sourceId);
      }, []);
      Behavon.useSignal(targetPort, "openOwn", openOwn);
      Behavon.useExport(targetPort, "openOwn");
      Behavon.useSignal(targetPort, "finishOwn", finishOwn);
      Behavon.useExport(targetPort, "finishOwn");
      Behavon.useSlot(targetPort, "receive", receive);
      return value;
    };
    const Connection: Model<{
      source: ModelInstance<undefined, number, SourcePort>;
      target: ModelInstance<undefined, number, TargetPort>;
    }, undefined> = (input) => {
      const source = Behavon.usePort(input.source);
      const target = Behavon.usePort(input.target);
      Behavon.useConnect(source.changed, target.receive);
      return undefined;
    };

    const source = Behavon.createModel(Source, undefined);
    const target = Behavon.createModel(Target, undefined);
    const connection = Behavon.createModel(Connection, { source, target });
    target.openOwn();
    source.transfer();
    expect(outputOf(source as object)).toBe(1);
    expect(outputOf(target as object)).toBe(0);
    target.finishOwn();
    expect(outputOf(target as object)).toBe(10);
    connection.dispose();
    target.dispose();
    source.dispose();
  });

  it("rolls back a root owned by a disposed Model even when only a nested Model owns locks", () => {
    interface ChildPort {
      add: Signal;
    }
    interface ParentPort {
      open: Signal;
    }
    const childPort = Behavon.createPort<ChildPort>({ add: Behavon.SignalType() });
    const parentPort = Behavon.createPort<ParentPort>({ open: Behavon.SignalType() });
    const childStates = Behavon.createId({ value: Behavon.StateType<number>() });
    const Child: Model<undefined, number, ChildPort> = () => {
      const [value] = Behavon.useLabelState(childStates.value, 0);
      const add = Behavon.useCallback(() => {
        const id = Behavon.createId();
        Behavon.transaction.start(id, [childStates.value]);
        Behavon.transaction.run(id, ({ set }) => set(childStates.value, (previous) => previous + 1));
        Behavon.transaction.commit(id);
      }, []);
      Behavon.useSignal(childPort, "add", add);
      Behavon.useExport(childPort, "add");
      return value;
    };
    const Parent: Model<{
      child: ModelInstance<undefined, number, ChildPort>;
    }, undefined, ParentPort> = (input) => {
      const child = input.child;
      const open = Behavon.useCallback(() => {
        const id = Behavon.createId();
        Behavon.transaction.start(id, []);
        Behavon.transaction.run(id, () => child.add());
      }, [child]);
      Behavon.useSignal(parentPort, "open", open);
      Behavon.useExport(parentPort, "open");
      return undefined;
    };

    const child = Behavon.createModel(Child, undefined);
    const parent = Behavon.createModel(Parent, { child });
    parent.open();
    expect(outputOf(child as object)).toBe(0);
    parent.dispose();
    child.add();
    expect(outputOf(child as object)).toBe(1);
    child.dispose();
  });

  it("rolls back a lockless outer root when commit-phase failure disposes its owner", () => {
    const failure = new Error("outer owner effect failed");
    interface ChildPort {
      add: Signal;
    }
    interface ParentPort {
      open: Signal;
      fail: Signal;
    }
    const childPort = Behavon.createPort<ChildPort>({ add: Behavon.SignalType() });
    const parentPort = Behavon.createPort<ParentPort>({
      open: Behavon.SignalType(),
      fail: Behavon.SignalType(),
    });
    const childStates = Behavon.createId({ value: Behavon.StateType<number>() });
    const parentStates = Behavon.createId({ failed: Behavon.StateType<boolean>() });
    const Child: Model<undefined, number, ChildPort> = () => {
      const [value] = Behavon.useLabelState(childStates.value, 0);
      const add = Behavon.useCallback(() => {
        const id = Behavon.createId();
        Behavon.transaction.start(id, [childStates.value]);
        Behavon.transaction.run(id, ({ set }) => set(childStates.value, (previous) => previous + 1));
        Behavon.transaction.commit(id);
      }, []);
      Behavon.useSignal(childPort, "add", add);
      Behavon.useExport(childPort, "add");
      return value;
    };
    const Parent: Model<{
      child: ModelInstance<undefined, number, ChildPort>;
    }, boolean, ParentPort> = (input) => {
      const child = input.child;
      const [failed] = Behavon.useLabelState(parentStates.failed, false);
      const open = Behavon.useCallback(() => {
        const id = Behavon.createId();
        Behavon.transaction.start(id, []);
        Behavon.transaction.run(id, () => child.add());
      }, [child]);
      const fail = Behavon.useCallback(() => {
        const id = Behavon.createId();
        Behavon.transaction.start(id, [parentStates.failed]);
        Behavon.transaction.run(id, ({ set }) => set(parentStates.failed, true));
        Behavon.transaction.commit(id);
      }, []);
      Behavon.useSignal(parentPort, "open", open);
      Behavon.useExport(parentPort, "open");
      Behavon.useSignal(parentPort, "fail", fail);
      Behavon.useExport(parentPort, "fail");
      Behavon.useEffect(() => {
        if (failed) throw failure;
      }, [failed]);
      return failed;
    };

    const child = Behavon.createModel(Child, undefined);
    const parent = Behavon.createModel(Parent, { child });
    parent.open();
    expect(() => parent.fail()).toThrow(failure);
    child.add();
    expect(outputOf(child as object)).toBe(1);
    child.dispose();
  });

  it("preserves root-global write order across nested scopes sharing one StateCell", () => {
    interface Port {
      execute: Signal<[rollbackNested: boolean]>;
    }
    const port = Behavon.createPort<Port>({ execute: Behavon.SignalType() });
    const states = Behavon.createId({ value: Behavon.StateType<number>() });
    const Model: Model<undefined, number, Port> = () => {
      const [value] = Behavon.useLabelState(states.value, 0);
      const execute = Behavon.useCallback((rollbackNested: boolean) => {
        const outer = Behavon.createId();
        Behavon.transaction.start(outer, [states.value]);
        Behavon.transaction.run(outer, ({ set }) => {
          set(states.value, (previous) => previous * 10 + 1);
          const nested = Behavon.createId();
          Behavon.transaction.start(nested, [states.value]);
          Behavon.transaction.run(nested, ({ set }) => {
            set(states.value, (previous) => previous * 10 + 2);
          });
          if (rollbackNested) Behavon.transaction.rollback(nested);
          else Behavon.transaction.commit(nested);
          set(states.value, (previous) => previous * 10 + 3);
        });
        Behavon.transaction.commit(outer);
      }, []);
      Behavon.useSignal(port, "execute", execute);
      Behavon.useExport(port, "execute");
      return value;
    };
    const committed = Behavon.createModel(Model, undefined);
    committed.execute(false);
    expect(outputOf(committed as object)).toBe(123);
    committed.dispose();

    const rolledBack = Behavon.createModel(Model, undefined);
    rolledBack.execute(true);
    expect(outputOf(rolledBack as object)).toBe(13);
    rolledBack.dispose();
  });

  it("keeps plain useState writes outside commit and releases them after commit or rollback", async () => {
    interface Port {
      execute: Signal<[commit: boolean]>;
    }
    const port = Behavon.createPort<Port>({ execute: Behavon.SignalType() });
    const states = Behavon.createId({ labeled: Behavon.StateType<number>() });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const Model: Model<undefined, readonly [number, number], Port> = () => {
      const [labeled] = Behavon.useLabelState(states.labeled, 0);
      const [plain, setPlain] = Behavon.useState(0);
      const execute = Behavon.useCallback((commit: boolean) => {
        const id = Behavon.createId();
        Behavon.transaction.start(id, [states.labeled]);
        Behavon.transaction.run(id, ({ set }) => {
          set(states.labeled, 1);
          setPlain(1);
        });
        if (commit) Behavon.transaction.commit(id);
        else Behavon.transaction.rollback(id);
      }, [setPlain]);
      Behavon.useSignal(port, "execute", execute);
      Behavon.useExport(port, "execute");
      return [labeled, plain] as const;
    };

    const committed = Behavon.createModel(Model, undefined);
    committed.execute(true);
    expect(outputOf(committed as object)).toEqual([1, 0]);
    await waitFor(() => outputOf<readonly [number, number]>(committed as object)[1] === 1);
    expect(outputOf(committed as object)).toEqual([1, 1]);
    committed.dispose();

    const rolledBack = Behavon.createModel(Model, undefined);
    rolledBack.execute(false);
    expect(outputOf(rolledBack as object)).toEqual([0, 0]);
    await waitFor(() => outputOf<readonly [number, number]>(rolledBack as object)[1] === 1);
    expect(outputOf(rolledBack as object)).toEqual([0, 1]);
    expect(warn).toHaveBeenCalled();
    rolledBack.dispose();
  });

  it("releases deferred plain writes after commit evaluation failure", async () => {
    const failure = new Error("transaction evaluation failed");
    interface PlainPort {
      set: Signal<[value: number]>;
    }
    interface FailingPort {
      execute: Signal;
    }
    const plainPort = Behavon.createPort<PlainPort>({ set: Behavon.SignalType() });
    const failingPort = Behavon.createPort<FailingPort>({ execute: Behavon.SignalType() });
    const states = Behavon.createId({ fail: Behavon.StateType<boolean>() });
    const Plain: Model<undefined, number, PlainPort> = () => {
      const [value, setValue] = Behavon.useState(0);
      const set = Behavon.useCallback((next: number) => setValue(next), [setValue]);
      Behavon.useSignal(plainPort, "set", set);
      Behavon.useExport(plainPort, "set");
      return value;
    };
    const Failing: Model<{
      plain: ModelInstance<undefined, number, PlainPort>;
    }, boolean, FailingPort> = (input) => {
      const [failed] = Behavon.useLabelState(states.fail, false);
      if (failed) throw failure;
      const plain = input.plain;
      const execute = Behavon.useCallback(() => {
        const id = Behavon.createId();
        Behavon.transaction.start(id, [states.fail]);
        Behavon.transaction.run(id, ({ set }) => {
          set(states.fail, true);
          plain.set(7);
        });
        Behavon.transaction.commit(id);
      }, [plain]);
      Behavon.useSignal(failingPort, "execute", execute);
      Behavon.useExport(failingPort, "execute");
      return failed;
    };
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const plain = Behavon.createModel(Plain, undefined);
    const failing = Behavon.createModel(Failing, { plain });
    expect(() => failing.execute()).toThrow(failure);
    await waitFor(() => outputOf(plain as object) === 7);
    expect(outputOf(plain as object)).toBe(7);
    plain.dispose();
  });

  it("does not roll back activated labeled state when its commit-phase Effect fails", () => {
    const failure = new Error("transaction effect failed");
    interface Port {
      execute: Signal;
    }
    const port = Behavon.createPort<Port>({ execute: Behavon.SignalType() });
    const states = Behavon.createId({ value: Behavon.StateType<number>() });
    const Model: Model<undefined, number, Port> = () => {
      const [value] = Behavon.useLabelState(states.value, 0);
      const execute = Behavon.useCallback(() => {
        const id = Behavon.createId();
        Behavon.transaction.start(id, [states.value]);
        Behavon.transaction.run(id, ({ set }) => set(states.value, 1));
        Behavon.transaction.commit(id);
      }, []);
      Behavon.useSignal(port, "execute", execute);
      Behavon.useExport(port, "execute");
      Behavon.useEffect(() => {
        if (value === 1) throw failure;
      }, [value]);
      return value;
    };

    const instance = Behavon.createModel(Model, undefined);
    const cell = inspectModelInstanceForTests(instance as object).hooks.find(
      (hook) => (hook as { kind?: string }).kind === "state",
    ) as MutableStateSubject;
    expect(() => instance.execute()).toThrow(failure);
    expect(cell.value).toBe(1);
    expect(inspectMutableStateForTests(cell).status).toBe("released");
  });
});

describe("transaction run get and set", () => {
  class InsufficientFunds extends Error {}

  it("lets get see earlier set calls in the same run and refuses the second withdrawal", () => {
    interface Port {
      withdrawTwice: Signal<[first: number, second: number]>;
    }
    const port = Behavon.createPort<Port>({ withdrawTwice: Behavon.SignalType() });
    const states = Behavon.createId({ balance: Behavon.StateType<number>() });
    const seen: number[] = [];
    const Account: Model<undefined, number, Port> = () => {
      const [balance] = Behavon.useLabelState(states.balance, 100);
      const withdrawTwice = Behavon.useCallback((first: number, second: number) => {
        const id = Behavon.createId();
        Behavon.transaction.start(id, [states.balance]);
        Behavon.transaction.run(id, ({ get, set }) => {
          for (const amount of [first, second]) {
            seen.push(get(states.balance));
            if (get(states.balance) < amount) throw new InsufficientFunds();
            set(states.balance, get(states.balance) - amount);
          }
        });
        Behavon.transaction.commit(id);
      }, []);
      Behavon.useSignal(port, "withdrawTwice", withdrawTwice);
      Behavon.useExport(port, "withdrawTwice");
      return balance;
    };
    const account = Behavon.createModel(Account, undefined);

    expect(() => account.withdrawTwice(80, 30)).toThrow(InsufficientFunds);
    expect(seen).toEqual([100, 20]);
    expect(outputOf(account as object)).toBe(100);

    account.withdrawTwice(60, 30);
    expect(outputOf(account as object)).toBe(10);
    account.dispose();
  });

  it("runs a set function at once and rolls back without ending the Model when it throws", () => {
    interface Port {
      update: Signal<[fail: boolean]>;
    }
    const port = Behavon.createPort<Port>({ update: Behavon.SignalType() });
    const states = Behavon.createId({ value: Behavon.StateType<number>() });
    const calls: string[] = [];
    const Counter: Model<undefined, number, Port> = () => {
      const [value] = Behavon.useLabelState(states.value, 1);
      const update = Behavon.useCallback((fail: boolean) => {
        const id = Behavon.createId();
        Behavon.transaction.start(id, [states.value]);
        Behavon.transaction.run(id, ({ set }) => {
          set(states.value, (last) => {
            calls.push(`updater:${last}`);
            if (fail) throw new Error("refused");
            return last + 1;
          });
          calls.push("after set");
        });
        Behavon.transaction.commit(id);
      }, []);
      Behavon.useSignal(port, "update", update);
      Behavon.useExport(port, "update");
      return value;
    };
    const counter = Behavon.createModel(Counter, undefined);

    expect(() => counter.update(true)).toThrow("refused");
    expect(calls).toEqual(["updater:1"]);
    expect(outputOf(counter as object)).toBe(1);

    calls.length = 0;
    counter.update(false);
    expect(calls).toEqual(["updater:1", "after set"]);
    expect(outputOf(counter as object)).toBe(2);
    counter.dispose();
  });

  it("keeps a function returned by a set updater as the stored value", () => {
    interface Port {
      replace: Signal;
    }
    const port = Behavon.createPort<Port>({ replace: Behavon.SignalType() });
    const states = Behavon.createId({ format: Behavon.StateType<(value: number) => string>() });
    const initial = (value: number) => `initial ${value}`;
    const replacement = (value: number) => `replacement ${value}`;
    const Formatter: Model<undefined, (value: number) => string, Port> = () => {
      const [format] = Behavon.useLabelState(states.format, () => initial);
      const replace = Behavon.useCallback(() => {
        const id = Behavon.createId();
        Behavon.transaction.start(id, [states.format]);
        Behavon.transaction.run(id, ({ set }) => set(states.format, () => replacement));
        Behavon.transaction.commit(id);
      }, []);
      Behavon.useSignal(port, "replace", replace);
      Behavon.useExport(port, "replace");
      return format;
    };
    const formatter = Behavon.createModel(Formatter, undefined);
    formatter.replace();
    expect(outputOf(formatter as object)).toBe(replacement);
    formatter.dispose();
  });

  it("rejects get and set for a state outside the lock list, a locked setter inside run, and access after run", () => {
    interface Port {
      probe: Signal<[mode: "get" | "set" | "setter" | "unlockedSetter" | "late"]>;
    }
    const port = Behavon.createPort<Port>({ probe: Behavon.SignalType() });
    const states = Behavon.createId({
      locked: Behavon.StateType<number>(),
      other: Behavon.StateType<number>(),
    });
    let retained: TransactionAccess | undefined;
    const Probe: Model<undefined, readonly [number, number], Port> = () => {
      const [locked, setLocked] = Behavon.useLabelState(states.locked, 0);
      const [other, setOther] = Behavon.useLabelState(states.other, 0);
      const probe = Behavon.useCallback((mode: "get" | "set" | "setter" | "unlockedSetter" | "late") => {
        const id = Behavon.createId();
        Behavon.transaction.start(id, [states.locked]);
        try {
          Behavon.transaction.run(id, (access) => {
            retained = access;
            if (mode === "get") access.get(states.other);
            if (mode === "set") access.set(states.other, 1);
            if (mode === "setter") setLocked(1);
            if (mode === "unlockedSetter") setOther(1);
          });
          if (mode === "late") retained?.get(states.locked);
          Behavon.transaction.commit(id);
        } catch (error) {
          if (mode === "late") Behavon.transaction.rollback(id);
          throw error;
        }
      }, [setLocked, setOther]);
      Behavon.useSignal(port, "probe", probe);
      Behavon.useExport(port, "probe");
      return [locked, other] as const;
    };
    const probe = Behavon.createModel(Probe, undefined);

    expect(() => probe.probe("get")).toThrow("Behavon transaction get requires a StateId locked by this transaction.start");
    expect(() => probe.probe("set")).toThrow("Behavon transaction set requires a StateId locked by this transaction.start");
    expect(() => probe.probe("setter")).toThrow(
      "Behavon.useLabelState setter cannot change a locked state inside transaction.run; use set from the run body",
    );
    expect(() => probe.probe("unlockedSetter")).toThrow(
      "Behavon.useLabelState setter requires its StateId in the active transaction.start lock list",
    );
    expect(() => probe.probe("late")).toThrow("Behavon transaction get can be used only while its run body executes");
    expect(outputOf(probe as object)).toEqual([0, 0]);
    probe.dispose();
  });

  it("lets a joined Model see its own earlier change in the same root and rolls the whole root back", () => {
    interface AccountPort {
      withdraw: Signal<[amount: number]>;
    }
    const accountPort = Behavon.createPort<AccountPort>({ withdraw: Behavon.SignalType() });
    const accountStates = Behavon.createId({ balance: Behavon.StateType<number>() });
    const Account: Model<undefined, number, AccountPort> = () => {
      const [balance] = Behavon.useLabelState(accountStates.balance, 100);
      const withdraw = Behavon.useCallback((amount: number) => {
        const id = Behavon.createId();
        Behavon.transaction.start(id, [accountStates.balance]);
        Behavon.transaction.run(id, ({ get, set }) => {
          if (get(accountStates.balance) < amount) throw new InsufficientFunds();
          set(accountStates.balance, get(accountStates.balance) - amount);
        });
        Behavon.transaction.commit(id);
      }, []);
      Behavon.useSignal(accountPort, "withdraw", withdraw);
      Behavon.useExport(accountPort, "withdraw");
      return balance;
    };

    interface BankPort {
      pay: Signal<[amount: number, fee: number]>;
    }
    const bankPort = Behavon.createPort<BankPort>({ pay: Behavon.SignalType() });
    const bankStates = Behavon.createId({ payments: Behavon.StateType<number>() });
    const Bank: Model<ModelInstance<undefined, number, AccountPort>, number, BankPort> = (account) => {
      const [payments] = Behavon.useLabelState(bankStates.payments, 0);
      const pay = Behavon.useCallback((amount: number, fee: number) => {
        const id = Behavon.createId();
        Behavon.transaction.start(id, [bankStates.payments]);
        Behavon.transaction.run(id, ({ set }) => {
          set(bankStates.payments, (count) => count + 1);
          account.withdraw(amount);
          account.withdraw(fee);
        });
        Behavon.transaction.commit(id);
      }, [account]);
      Behavon.useSignal(bankPort, "pay", pay);
      Behavon.useExport(bankPort, "pay");
      return payments;
    };

    const account = Behavon.createModel(Account, undefined);
    const bank = Behavon.createModel(Bank, account);

    expect(() => bank.pay(80, 30)).toThrow(InsufficientFunds);
    expect(outputOf(account as object)).toBe(100);
    expect(outputOf(bank as object)).toBe(0);

    bank.pay(60, 30);
    expect(outputOf(account as object)).toBe(10);
    expect(outputOf(bank as object)).toBe(1);
    bank.dispose();
    account.dispose();
  });

  // BUG-095: a joined commit that fails while evaluating another Model must not strand the work
  // that was already pending on a surviving participant.
  describe("pending work of a surviving participant after a failed joined commit", () => {
    type PendingKind = "none" | "arrayState" | "state" | "reducer";
    interface SurvivorPort {
      write: Signal;
      bump: Signal;
    }
    interface FailingPort {
      go: Signal;
    }
    interface SourcePort {
      set: Signal<[value: number]>;
    }
    interface PusherPort {
      push: Signal<[value: number]>;
    }

    function createParticipants(kind: PendingKind, fails: boolean) {
      const failure = new Error("joined commit evaluation failed");
      const states = Behavon.createId({
        survivor: Behavon.StateType<number>(),
        failing: Behavon.StateType<number>(),
      });
      const survivorPort = Behavon.createPort<SurvivorPort>({
        write: Behavon.SignalType(),
        bump: Behavon.SignalType(),
      });
      const failingPort = Behavon.createPort<FailingPort>({ go: Behavon.SignalType() });
      const sourcePort = Behavon.createPort<SourcePort>({ set: Behavon.SignalType() });
      const sourceStates = Behavon.createId({ value: Behavon.StateType<number>() });
      const Source: Model<undefined, number, SourcePort> = () => {
        const [value] = Behavon.useLabelState(sourceStates.value, 0);
        const set = Behavon.useCallback((next: number) => {
          const id = Behavon.createId();
          Behavon.transaction.start(id, [sourceStates.value]);
          Behavon.transaction.run(id, (access) => access.set(sourceStates.value, next));
          Behavon.transaction.commit(id);
        }, []);
        Behavon.useSignal(sourcePort, "set", set);
        Behavon.useExport(sourcePort, "set");
        return value;
      };
      const source = Behavon.createModel(Source, undefined);

      const Survivor: Model<number, readonly [value: number, input: number, observed: number, bumps: number], SurvivorPort> = (input) => {
        const [bumps] = Behavon.useLabelState(states.survivor, 0);
        const [column, setAt] = Behavon.useArrayState(() => [0]);
        const [plain, setPlain] = Behavon.useState(0);
        const [reduced, dispatch] = Behavon.useReducer((_state: number, next: number) => next, 0);
        const [observed] = Behavon.useModel(source);
        const write = Behavon.useCallback(() => {
          if (kind === "arrayState") setAt([0], 5);
          else if (kind === "state") setPlain(5);
          else if (kind === "reducer") dispatch(5);
        }, [dispatch, setAt, setPlain]);
        Behavon.useSignal(survivorPort, "write", write);
        Behavon.useExport(survivorPort, "write");
        const bump = Behavon.useCallback(() => {
          const id = Behavon.createId();
          Behavon.transaction.start(id, [states.survivor]);
          Behavon.transaction.run(id, ({ set }) => set(states.survivor, (n) => n + 1));
          Behavon.transaction.commit(id);
        }, []);
        Behavon.useSignal(survivorPort, "bump", bump);
        Behavon.useExport(survivorPort, "bump");
        const value = kind === "arrayState" ? column[0] : kind === "state" ? plain : reduced;
        return [value, input, observed, bumps] as const;
      };

      const Failing: Model<ModelInstance<number, unknown, SurvivorPort>, number, FailingPort> = (survivor) => {
        const [flag] = Behavon.useLabelState(states.failing, 0);
        const go = Behavon.useCallback(() => {
          const id = Behavon.createId();
          Behavon.transaction.start(id, [states.failing]);
          Behavon.transaction.run(id, ({ set }) => {
            set(states.failing, 1);
            survivor.bump();
          });
          Behavon.transaction.commit(id);
        }, [survivor]);
        Behavon.useSignal(failingPort, "go", go);
        Behavon.useExport(failingPort, "go");
        if (fails && flag === 1) throw failure;
        return flag;
      };

      const survivor = Behavon.createModel(Survivor, 0);
      const failing = Behavon.createModel(Failing, survivor);
      return {
        failure,
        survivor,
        failing,
        source,
        dispose() {
          survivor.dispose();
          source.dispose();
        },
      };
    }

    async function settle(): Promise<void> {
      for (let turn = 0; turn < 8; turn += 1) await Promise.resolve();
    }

    it.each(["arrayState", "state", "reducer"] as const)(
      "applies a %s update queued before the transaction",
      async (kind) => {
        const { failure, survivor, failing, dispose } = createParticipants(kind, true);
        survivor.write();
        expect(() => failing.go()).toThrow(failure);
        // The failed Model is disposed and left unscheduled; the survivor keeps its schedule.
        expect(inspectModelInstanceForTests(failing as object).status).toBe("disposed");
        expect(inspectModelInstanceForTests(failing as object).scheduled).toBe(false);
        expect(inspectModelInstanceForTests(survivor as object).scheduled).toBe(true);
        await settle();
        // The queued update is applied once, and the rolled-back transaction change is not.
        expect(outputOf<readonly number[]>(survivor as object)).toEqual([5, 0, 0, 0]);
        dispose();
      },
    );

    it("applies an input update queued before the transaction", async () => {
      const pusherPort = Behavon.createPort<PusherPort>({ push: Behavon.SignalType() });
      const { failure, survivor, failing, dispose } = createParticipants("none", true);
      const Pusher: Model<typeof survivor, number, PusherPort> = (target) => {
        const [, setInput] = Behavon.useModel(target);
        const push = Behavon.useCallback((value: number) => setInput(value), [setInput]);
        Behavon.useSignal(pusherPort, "push", push);
        Behavon.useExport(pusherPort, "push");
        return 0;
      };
      const pusher = Behavon.createModel(Pusher, survivor);
      pusher.push(5);
      expect(() => failing.go()).toThrow(failure);
      await settle();
      expect(outputOf<readonly number[]>(survivor as object)[1]).toBe(5);
      pusher.dispose();
      dispose();
    });

    it("re-evaluates for an observed Model that committed before the transaction", async () => {
      const { failure, survivor, failing, source, dispose } = createParticipants("none", true);
      source.set(5);
      expect(inspectModelInstanceForTests(survivor as object).independentActivationRequired).toBe(true);
      expect(() => failing.go()).toThrow(failure);
      expect(inspectModelInstanceForTests(survivor as object).independentActivationRequired).toBe(true);
      await settle();
      expect(outputOf<readonly number[]>(survivor as object)[2]).toBe(5);
      dispose();
    });

    it("applies the queued update while an inspector subscriber is attached", async () => {
      const events: string[] = [];
      const unsubscribe = runtimeInspector.subscribe((event) => { events.push(event.type); });
      try {
        const { failure, survivor, failing, dispose } = createParticipants("arrayState", true);
        survivor.write();
        expect(() => failing.go()).toThrow(failure);
        await settle();
        expect(outputOf<readonly number[]>(survivor as object)).toEqual([5, 0, 0, 0]);
        expect(events).toContain("transaction-rolledback");
        dispose();
      } finally {
        unsubscribe();
      }
    });

    it("does not schedule a survivor that had nothing pending", async () => {
      const { failure, survivor, failing, dispose } = createParticipants("state", true);
      expect(() => failing.go()).toThrow(failure);
      expect(inspectModelInstanceForTests(survivor as object).scheduled).toBe(false);
      await settle();
      expect(outputOf<readonly number[]>(survivor as object)).toEqual([0, 0, 0, 0]);
      dispose();
    });

    it("keeps applying a queued update when the joined commit succeeds", async () => {
      const { survivor, failing, dispose } = createParticipants("arrayState", false);
      survivor.write();
      failing.go();
      await settle();
      expect(outputOf<readonly number[]>(survivor as object)).toEqual([5, 0, 0, 1]);
      failing.dispose();
      dispose();
    });
  });
});

describe("REVIEW-181: TransactionId records", () => {
  it("creates a TransactionId as a frozen empty plain object that only createId() makes", () => {
    const id = Behavon.createId();
    expect(Object.isFrozen(id)).toBe(true);
    expect(Object.getPrototypeOf(id)).toBe(Object.prototype);
    expect(Reflect.ownKeys(id)).toEqual([]);
    expect(Behavon.createId()).not.toBe(id);
  });

  it.each(["commit", "rollback"] as const)("reports every call on a TransactionId ended by %s as inactive", (ending) => {
    interface Port {
      open: Signal;
      finish: Signal;
      probe: Signal<[api: "run" | "commit" | "rollback", report: (message: string) => void]>;
    }
    const port = Behavon.createPort<Port>({
      open: Behavon.SignalType(),
      finish: Behavon.SignalType(),
      probe: Behavon.SignalType(),
    });
    const stateIds = Behavon.createId({ value: Behavon.StateType<number>() });
    const id = Behavon.createId();
    const Target: Model<undefined, number, Port> = () => {
      const [value] = Behavon.useLabelState(stateIds.value, 0);
      const open = Behavon.useCallback(() => Behavon.transaction.start(id, [stateIds.value]), []);
      const finish = Behavon.useCallback(() => {
        if (ending === "commit") Behavon.transaction.commit(id);
        else Behavon.transaction.rollback(id);
      }, []);
      const probe = Behavon.useCallback((api: "run" | "commit" | "rollback", report: (message: string) => void) => {
        try {
          if (api === "run") Behavon.transaction.run(id, () => undefined);
          else if (api === "commit") Behavon.transaction.commit(id);
          else Behavon.transaction.rollback(id);
          report("no error");
        } catch (error: unknown) {
          report((error as Error).message);
        }
      }, []);
      Behavon.useSignal(port, "open", open);
      Behavon.useExport(port, "open");
      Behavon.useSignal(port, "finish", finish);
      Behavon.useExport(port, "finish");
      Behavon.useSignal(port, "probe", probe);
      Behavon.useExport(port, "probe");
      return value;
    };
    const model = Behavon.createModel(Target, undefined);
    model.open();
    model.finish();
    const messages: string[] = [];
    for (const api of ["run", "commit", "rollback"] as const) model.probe(api, (message) => messages.push(message));
    expect(messages).toEqual([
      "Behavon.transaction.run requires an active TransactionId",
      "Behavon.transaction.commit requires an active TransactionId",
      "Behavon.transaction.rollback requires an active TransactionId",
    ]);
    const other = Behavon.createModel(Target, undefined);
    const otherMessages: string[] = [];
    other.probe("run", (message) => otherMessages.push(message));
    expect(otherMessages).toEqual(["Behavon.transaction.run requires a TransactionId started by the current Model instance"]);
    model.dispose();
    other.dispose();
  });
});

describe("transaction.atomic", () => {
  const { atomic } = Behavon.transaction;
  const ids = Behavon.createId({
    a: Behavon.StateType<number>(),
    b: Behavon.StateType<number>(),
    fn: Behavon.StateType<() => number>(),
  });
  type Action = (write: (value: number) => void) => void;
  type Port = { go: Signal<[Action]> };
  const port = Behavon.createPort<Port>({ go: Behavon.SignalType() });

  function expectSameError(action: () => void, failure: Error) {
    let thrown: unknown;
    try {
      action();
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBe(failure);
  }

  function setup(observe?: (a: number) => void, effect?: (a: number) => void) {
    let callback!: (action: Action) => void;
    const Probe: Model<undefined, readonly [number, number, () => number], Port> = () => {
      const [a, write] = Behavon.useLabelState(ids.a, 0);
      const [b] = Behavon.useLabelState(ids.b, 0);
      const [fn] = Behavon.useLabelState(ids.fn, () => () => 0);
      const go = Behavon.useCallback((action: Action) => action(write), [write]);
      Behavon.useSignal(port, "go", go);
      Behavon.useExport(port, "go");
      Behavon.useEffect(() => { callback = go; }, [go]);
      Behavon.useEffect(() => { effect?.(a); }, [a]);
      observe?.(a);
      return [a, b, fn] as const;
    };
    const model = Behavon.createModel(Probe, undefined);
    const read = () => outputOf<readonly [number, number, () => number]>(model as object);
    const values = () => read().slice(0, 2);
    const checkUnlocked = () => model.go(() => {
      expect(atomic([ids.a, ids.b], () => true)).toBe(true);
    });
    return { model, read, values, checkUnlocked, callback };
  }

  it.each([true, false, undefined, 1, "yes", {}, null, Object(true), Symbol(), [], Infinity, -0, NaN])(
    "commits synchronously only for literal true (%s)", (decision) => {
      const t = setup();
      t.model.go(() => {
        const result = atomic([ids.a, ids.b], ({ set }) => {
          set(ids.a, 1);
          set(ids.b, 2);
          return decision as boolean;
        });
        expect(result).toBe(decision === true);
      });
      expect(t.values()).toEqual(decision === true ? [1, 2] : [0, 0]);
      t.checkUnlocked();
      t.model.dispose();
    },
  );

  it("preserves the thrown object and rejects a late write after an async body", async () => {
    const t = setup();
    const failure = new Error("body");
    expectSameError(() => t.model.go(() => atomic([ids.a], ({ set }) => {
      set(ids.a, 1);
      throw failure;
    })), failure);
    const late = vi.fn();
    const body = async ({ set }: TransactionAccess) => {
      set(ids.a, 2);
      await Promise.resolve();
      try {
        set(ids.a, 3);
      } catch (error) {
        late(error);
      }
      return true;
    };
    expect(() => t.model.go(() => atomic([ids.a], body as never))).toThrow(/synchronous body/);
    await Promise.resolve();
    expect(late).toHaveBeenCalledWith(expect.objectContaining({
      message: expect.stringMatching(/only while its run body executes/),
    }));
    expect(t.values()).toEqual([0, 0]);
    t.checkUnlocked();
    t.model.dispose();
  });

  it.each([[false, true], [true, false], [true, true]])(
    "isolates joined writes with inner %s and outer %s", (inner, outer) => {
      const t = setup();
      t.model.go((write) => {
        expect(atomic([ids.a], ({ get, set }) => {
          set(ids.a, 1);
          expect(atomic([ids.a, ids.b], (access) => {
            access.set(ids.a, access.get(ids.a) + 10);
            access.set(ids.b, 5);
            return inner;
          })).toBe(inner);
          expect(get(ids.a)).toBe(inner ? 11 : 1);
          expect(() => write(3)).toThrow(/locked state/);
          expect(t.values()).toEqual([0, 0]);
          return outer;
        })).toBe(outer);
      });
      expect(t.values()).toEqual(!outer ? [0, 0] : inner ? [11, 5] : [1, 0]);
      t.checkUnlocked();
      t.model.dispose();
    },
  );

  it("discards only the failed joined scope when the outer body catches the error", () => {
    const t = setup();
    const failure = new Error("inner");
    t.model.go(() => atomic([ids.a], ({ set }) => {
      set(ids.a, 1);
      expect(() => atomic([ids.a, ids.b], (access) => {
        access.set(ids.a, 2);
        access.set(ids.b, 3);
        throw failure;
      })).toThrow(failure);
      return true;
    }));
    expect(t.values()).toEqual([1, 0]);
    t.checkUnlocked();
    t.model.dispose();
  });

  it.each([true, false])("defers joined changes to manual root decision %s", (commit) => {
    const t = setup();
    t.model.go(() => {
      const id = Behavon.createId();
      Behavon.transaction.start(id, [ids.a]);
      Behavon.transaction.run(id, ({ set }) => {
        set(ids.a, 1);
        expect(atomic([ids.b], (access) => {
          access.set(ids.b, 2);
          return true;
        })).toBe(true);
      });
      expect(t.values()).toEqual([0, 0]);
      if (commit) Behavon.transaction.commit(id);
      else Behavon.transaction.rollback(id);
    });
    expect(t.values()).toEqual(commit ? [1, 2] : [0, 0]);
    t.checkUnlocked();
    t.model.dispose();
  });

  it.each([true, false])("releases an unfinished manual scope on outer decision %s", (commit) => {
    const t = setup();
    const run = () => t.model.go(() => {
      const result = atomic([ids.a], ({ set }) => {
        set(ids.a, 1);
        Behavon.transaction.start(Behavon.createId(), [ids.b]);
        return commit;
      });
      expect(result).toBe(false);
    });
    if (commit) expect(run).toThrow(/active nested transaction/);
    else run();
    expect(t.values()).toEqual([0, 0]);
    t.checkUnlocked();
    t.model.dispose();
  });

  it("leaves a conflicting root usable and allows a disjoint atomic", () => {
    const t = setup();
    const id = Behavon.createId();
    t.model.go(() => Behavon.transaction.start(id, [ids.a]));
    expect(() => t.model.go(() => atomic([ids.b, ids.a], () => true))).toThrow(/held by another root/);
    t.model.go(() => {
      atomic([ids.b], ({ set }) => {
        set(ids.b, 3);
        return true;
      });
      Behavon.transaction.run(id, ({ set }) => set(ids.a, 2));
      Behavon.transaction.commit(id);
    });
    expect(t.values()).toEqual([2, 3]);
    t.checkUnlocked();
    t.model.dispose();
  });

  it("validates all targets before locking, including sparse and throwing arrays", () => {
    const t = setup();
    const failure = new Error("second target");
    const throwing = [ids.a, ids.b];
    Object.defineProperty(throwing, 1, { get() { throw failure; } });
    const body = vi.fn(() => true);
    for (const states of [null, [ids.a, Behavon.createId()], [ids.a, Behavon.createId({
      missing: Behavon.StateType<number>(),
    }).missing], [ids.a, , ids.b], new Proxy(throwing, {})]) {
      expect(() => t.model.go(() => atomic(states as never, body))).toThrow();
      t.checkUnlocked();
    }
    expectSameError(() => t.model.go(() => atomic(throwing, body)), failure);
    expect(() => t.model.go(() => atomic([ids.a], null as never))).toThrow(/function body/);
    expect(body).not.toHaveBeenCalled();
    t.model.go(() => expect(Reflect.apply(atomic, undefined, [new Proxy([ids.a, ids.a], {}), body])).toBe(true));
    expect(body).toHaveBeenCalledTimes(1);
    t.checkUnlocked();
    t.model.dispose();
  });

  it("rejects unlocked access, direct setters and retained access", () => {
    const t = setup();
    for (const use of [(access: TransactionAccess) => access.get(ids.a),
      (access: TransactionAccess) => access.set(ids.a, 1)]) {
      expect(() => t.model.go(() => atomic([], (access) => {
        use(access);
        return true;
      }))).toThrow(/locked by this transaction.start/);
    }
    for (const states of [[ids.a], []]) {
      expect(() => t.model.go((write) => atomic(states, () => {
        write(1);
        return true;
      }))).toThrow(/useLabelState setter/);
    }
    let saved!: TransactionAccess;
    t.model.go(() => atomic([ids.a], (access) => {
      saved = access;
      return true;
    }));
    expect(() => saved.set(ids.a, 1)).toThrow(/only while its run body executes/);
    expect(() => saved.get(ids.a)).toThrow(/only while its run body executes/);
    expect(t.values()).toEqual([0, 0]);
    t.checkUnlocked();
    t.model.dispose();
  });

  it("requires a live managed callback outside Model evaluation", () => {
    const run = () => atomic([], () => true);
    const outside = /managed callback of a live Model/;
    const evaluating = /while evaluating a Model/;
    expect(run).toThrow(outside);
    expect(() => Behavon.createModel(run, undefined)).toThrow(evaluating);
    const t = setup(undefined, () => expect(run).toThrow(outside));
    expect(() => Behavon.createModel(() => t.model.go(run), undefined)).toThrow(evaluating);
    t.model.dispose();
    expect(() => t.model.go(run)).toThrow(/disposed during endpoint lookup/);
    expect(() => t.callback(run)).toThrow(outside);
  });

  it.each([true, false])("handles disposal during decision %s", (decision) => {
    for (const disposeOwner of [true, false]) {
      const t = setup();
      const child = setup();
      const run = () => t.model.go(() => {
        expect(atomic([ids.a], ({ set }) => {
          set(ids.a, 1);
          child.model.go(() => atomic([ids.a], (access) => {
            access.set(ids.a, 2);
            return true;
          }));
          if (disposeOwner) t.model.dispose();
          else child.model.dispose();
          return decision;
        })).toBe(false);
      });
      if (decision) expect(run).toThrow(/rolled back while its body ran/);
      else run();
      const survivor = disposeOwner ? child : t;
      expect(survivor.values()).toEqual([0, 0]);
      survivor.checkUnlocked();
      survivor.model.dispose();
    }
  });

  it("rolls back evaluation errors but preserves changes after Effect errors", () => {
    const failure = new Error("failure");
    const fail = (a: number) => { if (a === 1) throw failure; };
    const evaluation = setup(fail);
    const effect = setup(undefined, fail);
    const cells = [evaluation, effect].map(({ model }) => inspectModelInstanceForTests(model as object).hooks.find(
      (hook) => (hook as { kind?: string }).kind === "state",
    ) as MutableStateSubject);
    for (const t of [evaluation, effect]) {
      expectSameError(() => t.model.go(() => atomic([ids.a], ({ set }) => {
        set(ids.a, 1);
        return true;
      })), failure);
    }
    expect(() => evaluation.model.go(() => {})).toThrow(/disposed/);
    expect(cells.map((cell) => cell.value)).toEqual([0, 1]);
    expect(cells.map((cell) => inspectMutableStateForTests(cell).status)).toEqual(["released", "released"]);
  });

  it("includes a queued update and supports repeated commits", () => {
    const t = setup();
    t.model.go((write) => {
      write(100);
      for (let i = 0; i < 1000; i++) {
        expect(atomic([ids.a], ({ get, set }) => {
          expect(get(ids.a)).toBe(100 + i);
          set(ids.a, (n) => n + 1);
          return true;
        })).toBe(true);
      }
    });
    expect(t.values()).toEqual([1100, 0]);
    t.model.dispose();
  });

  it("stores a function value and rolls back a throwing updater", () => {
    const t = setup();
    const fn = () => 7;
    t.model.go(() => atomic([ids.fn], ({ set }) => {
      set(ids.fn, () => fn);
      return true;
    }));
    expect(t.read()[2]).toBe(fn);
    const failure = new Error("updater");
    expectSameError(() => t.model.go(() => atomic([ids.a, ids.b], ({ set }) => {
      set(ids.b, 2);
      set(ids.a, () => { throw failure; });
      return true;
    })), failure);
    expect(t.values()).toEqual([0, 0]);
    t.checkUnlocked();
    t.model.dispose();
  });

  it.each([true, false])("defers plain updates until after decision %s", async (commit) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const model = Behavon.createModel<undefined, number[], Port>(() => {
      const [a] = Behavon.useLabelState(ids.a, 0);
      const [array, setAt] = Behavon.useArrayState(() => [0, 0]);
      const [plain, write] = Behavon.useState(0);
      const [reduced, dispatch] = Behavon.useReducer((_n: number, next: number) => next, 0);
      const go = Behavon.useCallback(() => atomic([ids.a], ({ set }) => {
        set(ids.a, 1);
        setAt([0], 2);
        setAt.unsafe((refs) => {
          refs.array[1] = 3;
          refs.dirty.mark(1);
          return refs;
        });
        write(4);
        dispatch(5);
        return commit;
      }), [setAt, write, dispatch]);
      Behavon.useSignal(port, "go", go);
      Behavon.useExport(port, "go");
      return [a, ...array, plain, reduced];
    }, undefined);
    try {
      model.go(() => {});
      expect(outputOf(model as object)).toEqual([Number(commit), 0, 0, 0, 0]);
      expect(warn).toHaveBeenCalledTimes(3);
      await Promise.resolve();
      expect(outputOf(model as object)).toEqual([Number(commit), 2, 3, 4, 5]);
    } finally {
      warn.mockRestore();
      model.dispose();
    }
  });

  it("evaluates the child before its parent once despite unrelated disposal", () => {
    const order: string[] = [];
    const child = setup(() => order.push("child"));
    const recordParent = vi.fn(() => order.push("parent"));
    const unrelated = setup();
    const parent = Behavon.createModel<undefined, number[], Port>(() => {
      const [values] = Behavon.useModel(child.model);
      const [a] = Behavon.useLabelState(ids.a, 0);
      const go = Behavon.useCallback(() => atomic([ids.a], ({ set }) => {
        set(ids.a, 1);
        child.model.go(() => atomic([ids.a], (access) => {
          access.set(ids.a, 2);
          return true;
        }));
        unrelated.model.dispose();
        return true;
      }), []);
      Behavon.useSignal(port, "go", go);
      Behavon.useExport(port, "go");
      recordParent();
      return [a, values[0]];
    }, undefined);
    order.length = 0;
    parent.go(() => {});
    expect(order).toEqual(["child", "parent"]);
    expect(outputOf(parent as object)).toEqual([1, 2]);
    parent.dispose();
    child.model.dispose();
  });
});
