import { describe, expect, it, vi } from "vitest";
import Behavon, { bag, crl, metaAddRule, metaStep, q, rl, term, v } from "behavon";
import type { MachineController, MachineMeta, MachineRef, Model, ModelInstance } from "behavon";
import { inspectModelInstanceForTests, inspectRetainedOperationForTests } from "../../src/internal/model-inspection";
import { equalTerms } from "../../src/internal/machine/terms";
import { waitFor } from "../helpers";

function outputOf<Value>(ref: object): Value {
  return inspectModelInstanceForTests(ref).output as Value;
}

interface Observed {
  readonly meta: MachineMeta;
  readonly machine: MachineController;
}

const initialCalls: unknown[] = [];
const Chain = Behavon.createMachine<string>({
  initial: (input) => {
    initialCalls.push(input);
    return input;
  },
  rules: [rl("ab", "a", "b"), rl("bc", "b", "c"), rl("cd", "c", "d")],
});
const Other = Behavon.createMachine({ initial: "a", rules: [] });
const evaluations = { onCommit: 0 };

function OnCommit(input: string): Observed {
  // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe counts reevaluations
  evaluations.onCommit += 1;
  const [meta, machine] = Behavon.useMachine(Chain, input);
  return { meta, machine };
}

function Manual(input: string): Observed {
  const [meta, machine] = Behavon.useMachine(Chain, input, { notify: "manual" });
  return { meta, machine };
}

describe("useMachine", () => {
  it("keeps one controller, reads the latest state with get, and observes the published state", async () => {
    initialCalls.length = 0;
    evaluations.onCommit = 0;
    const root = Behavon.createModel(OnCommit, "a");
    const first = outputOf<Observed>(root);
    expect(first.meta.term).toBe("a");
    expect(Object.isFrozen(first.machine)).toBe(true);

    expect(first.machine.rewrite(10)).toEqual({ status: "stuck", term: "d", steps: 3 });
    expect(first.machine.get().term).toBe("d");
    expect(outputOf<Observed>(root).meta.term).toBe("a");
    await waitFor(() => outputOf<Observed>(root).meta.term === "d");
    // Three transitions in one command are one publication and one reevaluation.
    expect(evaluations.onCommit).toBe(2);
    const second = outputOf<Observed>(root);
    expect(second.machine).toBe(first.machine);
    expect(second.machine.get).toBe(first.machine.get);
    expect(second.meta).toBe(first.machine.get());
    expect(initialCalls).toEqual(["a"]);
    root.dispose();
  });

  it("does not change the observed state under manual until publish is called", async () => {
    const root = Behavon.createModel(Manual, "a");
    const { machine } = outputOf<Observed>(root);
    machine.step();
    machine.addRule(rl("extra", "x", "y"));
    await Promise.resolve();
    expect(machine.get().term).toBe("b");
    expect(outputOf<Observed>(root).meta.term).toBe("a");
    machine.publish();
    await waitFor(() => outputOf<Observed>(root).meta.term === "b");
    expect(outputOf<Observed>(root).meta.rules).toHaveLength(4);
    root.dispose();
  });

  it("publishes what completed before an error and keeps it", async () => {
    const failure = new Error("stop");
    const Failing = Behavon.createMachine({
      initial: "a",
      rules: [rl("ab", "a", "b"), crl("bc", "b", "c", () => { throw failure; })],
    });
    function Model(): Observed {
      const [meta, machine] = Behavon.useMachine(Failing, undefined);
      return { meta, machine };
    }
    const root = Behavon.createModel(Model, undefined);
    expect(() => outputOf<Observed>(root).machine.rewrite(5)).toThrow(failure);
    await waitFor(() => outputOf<Observed>(root).meta.term === "b");
    root.dispose();
  });

  it("initializes once per Hook position and ignores later input and option changes", async () => {
    initialCalls.length = 0;
    function Child(input: string): Observed {
      const [meta, machine] = Behavon.useMachine(Chain, input, { notify: input === "a" ? "manual" : "every-step" });
      return { meta, machine };
    }
    const child = Behavon.createModel(Child, "a");
    function Parent(): (next: string) => void {
      const [, setInput] = Behavon.useModel(child);
      return setInput;
    }
    const parent = Behavon.createModel(Parent, undefined);
    outputOf<(next: string) => void>(parent)("zzz");
    await waitFor(() => inspectModelInstanceForTests(child).input === "zzz");
    const { machine } = outputOf<Observed>(child);
    expect(initialCalls).toEqual(["a"]);
    expect(machine.get().term).toBe("a");
    machine.step();
    await Promise.resolve();
    // notify stays manual: it was read when the instance was created.
    expect(outputOf<Observed>(child).meta.term).toBe("a");
    parent.dispose();
    child.dispose();
  });

  it("rejects a definition created or swapped at the wrong place", () => {
    function Creates(): undefined {
      Behavon.createMachine({ initial: "a", rules: [] });
      return undefined;
    }
    expect(() => Behavon.createModel(Creates, undefined)).toThrow(/createMachine must be called at module scope/);
    function Foreign(): unknown {
      const value = Behavon.useMachine({} as typeof Other, undefined);
      return value;
    }
    expect(() => Behavon.createModel(Foreign, undefined)).toThrow(/requires a MachineType created by Behavon.createMachine/);
    function Swaps(): boolean {
      const [flipped, setFlipped] = Behavon.useState(false);
      const value = Behavon.useMachine(flipped ? Other : (Chain as unknown as typeof Other), undefined);
      if (!flipped) setFlipped(true);
      return flipped && value !== undefined;
    }
    expect(() => Behavon.createModel(Swaps, undefined)).toThrow(/MachineType changed at the same Hook position/);
    expect(() => Behavon.createMachine({ rules: [] } as never)).toThrow(/initial term/);
    expect(() => Behavon.createMachine({ initial: "a", rules: [rl("x", "a", "b"), rl("x", "b", "c")] })).toThrow(/more than once/);
  });

  it("retains one provisional machine through a render-phase retry until commit", () => {
    initialCalls.length = 0;
    const controllers: object[] = [];
    function Model(): Observed {
      const [attempt, setAttempt] = Behavon.useState(0);
      const [meta, machine] = Behavon.useMachine(Chain, "a");
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe records provisional identity across retry
      controllers.push(machine);
      if (attempt === 0) setAttempt(1);
      return { meta, machine };
    }
    const root = Behavon.createModel(Model, undefined);
    expect(controllers).toHaveLength(2);
    expect(controllers[1]).toBe(controllers[0]);
    expect(initialCalls).toEqual(["a"]);
    expect(outputOf<Observed>(root).machine.step().status).toBe("applied");
    root.dispose();
  });

  it("disposes a provisional machine when construction fails", () => {
    const failure = new Error("construction failed");
    let escaped: MachineController | undefined;
    function Broken(): never {
      const [, machine] = Behavon.useMachine(Chain, "a");
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe retains a failed-construction controller
      escaped = machine;
      throw failure;
    }
    expect(() => Behavon.createModel(Broken, undefined)).toThrow(failure);
    expect(() => escaped?.get()).toThrow(/machine is disposed during useMachine get/);
    expect(() => escaped?.step()).toThrow(/machine is disposed during useMachine step/);
  });

  it("warns once when a command or get runs while the Model is evaluating", () => {
    const warning = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    function Impure(): unknown {
      const [, machine] = Behavon.useMachine(Chain, "a");
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- invalid reproduction verifies the development diagnostic
      machine.step();
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- invalid reproduction verifies the development diagnostic
      machine.step();
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- invalid reproduction verifies the development diagnostic
      machine.get();
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- invalid reproduction verifies the development diagnostic
      return machine.get().term;
    }
    const root = Behavon.createModel(Impure, undefined);
    const messages = warning.mock.calls.map((call) => String(call[0]));
    expect(messages.filter((message) => /called useMachine command 'step' while evaluating/.test(message))).toHaveLength(1);
    expect(messages.filter((message) => /called useMachine read 'get' while evaluating/.test(message))).toHaveLength(1);
    expect(warning).toHaveBeenCalledTimes(2);
    warning.mockRestore();
    root.dispose();
  });

  it("releases the machine when the owner Model is disposed and keeps referenced machines alive", async () => {
    interface OrderOutput extends Observed {
      readonly ref: MachineRef;
    }
    const Order: Model<undefined, OrderOutput> = () => {
      const [meta, machine] = Behavon.useMachine(Chain, "a", { trace: true });
      const ref = Behavon.useMemo(() => [machine.get, machine] as const, [machine]);
      return { meta, machine, ref };
    };
    const Policy = Behavon.createMachine({
      initial: bag("push", "push"),
      rules: [rl("push", bag("push"), metaStep("target")), rl("teach", "teach", metaAddRule("target", q(rl("dz", "d", "z"))))],
    });
    const PolicyModel: Model<ModelInstance<undefined, OrderOutput>, Observed> = (target) => {
      const [order] = Behavon.useModel(target);
      const [meta, machine] = Behavon.useMachine(Policy, undefined, { modules: { target: order.ref } });
      return { meta, machine };
    };
    const order = Behavon.createModel(Order, undefined);
    const policy = Behavon.createModel(PolicyModel, order);
    const policyMachine = outputOf<Observed>(policy).machine;
    const orderMachine = outputOf<OrderOutput>(order).machine;

    expect(policyMachine.rewrite(10)).toMatchObject({ status: "stuck", steps: 2 });
    expect(orderMachine.get().term).toBe("c");
    await waitFor(() => outputOf<OrderOutput>(order).meta.term === "c");
    expect(equalTerms(policyMachine.get().term, bag(term("applied", "ab"), term("applied", "bc")))).toBe(true);
    policyMachine.replaceTerm("teach");
    policyMachine.step();
    expect(orderMachine.rewrite(10)).toMatchObject({ term: "z", steps: 2 });

    const stop = orderMachine.trace.subscribe(() => undefined);
    const target = inspectRetainedOperationForTests(policyMachine.step);
    expect(target.kind).toBe("machineController");
    policy.dispose();
    expect(target.cell).toBeUndefined();
    expect(target.owner).toBeUndefined();
    expect(inspectModelInstanceForTests(policy).retainedOperationTargets.size).toBe(0);
    expect(() => policyMachine.get()).toThrow(/machine is disposed during useMachine get/);
    expect(() => policyMachine.addRule(rl("x", "a", "b"))).toThrow(/machine is disposed during useMachine addRule/);
    expect(() => policyMachine.trace.read()).toThrow(/machine is disposed during useMachine trace.read/);
    // The referenced machine belongs to another Model and keeps running.
    orderMachine.replaceTerm("a");
    expect(orderMachine.step().status).toBe("applied");
    stop();

    const second = Behavon.createModel(PolicyModel, order);
    const secondMachine = outputOf<Observed>(second).machine;
    order.dispose();
    expect(() => secondMachine.step()).toThrow(/machine is disposed during useMachine step/);
    second.dispose();
  });

  it("is not part of a Behavon transaction: rollback keeps machine changes", async () => {
    const states = Behavon.createId({ count: Behavon.StateType<number>() });
    interface Output extends Observed {
      readonly count: number;
      readonly run: () => void;
    }
    function Model(): Output {
      const [count] = Behavon.useLabelState(states.count, 0);
      const [meta, machine] = Behavon.useMachine(Chain, "a");
      const run = Behavon.useCallback(() => {
        const id = Behavon.createId();
        Behavon.transaction.start(id, [states.count]);
        Behavon.transaction.run(id, ({ set }) => {
          set(states.count, 5);
          machine.step();
        });
        Behavon.transaction.rollback(id);
      }, [machine]);
      return { count, meta, machine, run };
    }
    const root = Behavon.createModel(Model, undefined);
    outputOf<Output>(root).run();
    await waitFor(() => outputOf<Output>(root).meta.term === "b");
    expect(outputOf<Output>(root).count).toBe(0);
    expect(outputOf<Output>(root).machine.get().term).toBe("b");
    root.dispose();
  });

  it("delivers the publication to the owner Model when a trace listener throws, and reports the failure", async () => {
    const listenerFailure = new Error("trace listener failed");
    function Traced(input: string): Observed {
      const [meta, machine] = Behavon.useMachine(Chain, input, { trace: true });
      return { meta, machine };
    }
    const root = Behavon.createModel(Traced, "a");
    const { machine } = outputOf<Observed>(root);
    const seenByLater: string[] = [];
    machine.trace.subscribe((entry) => {
      if (entry.kind === "publish") throw listenerFailure;
    });
    machine.trace.subscribe((entry) => seenByLater.push(entry.kind));
    const originalEmit = process.emit;
    const failures: unknown[] = [];
    process.emit = ((event: string | symbol, ...args: unknown[]) => {
      if (event !== "uncaughtException") return Reflect.apply(originalEmit, process, [event, ...args]) as boolean;
      failures.push(args[0]);
      return true;
    }) as typeof process.emit;
    try {
      expect(machine.rewrite(10)).toEqual({ status: "stuck", term: "d", steps: 3 });
      await waitFor(() => outputOf<Observed>(root).meta.term === "d");
      expect(failures).toEqual([listenerFailure]);
      expect(seenByLater).toContain("publish");

      machine.replaceTerm("a");
      expect(machine.step()).toMatchObject({ status: "applied", term: "b" });
      await waitFor(() => outputOf<Observed>(root).meta.term === "b");
      expect(failures).toHaveLength(3);
    } finally {
      process.emit = originalEmit;
      root.dispose();
    }
  });

  it("matches a bag variable in the order example without losing resources", () => {
    const Order = Behavon.createMachine<{ itemId: string; quantity: number }>({
      name: "ORDER-FLOW",
      initial: (input) => bag("pending", term("item", input.itemId, input.quantity)),
      rules: [rl("pay", bag("pending", v("X")), bag("paid", v("X")))],
    });
    function Model(input: { itemId: string; quantity: number }): Observed {
      const [meta, machine] = Behavon.useMachine(Order, input);
      return { meta, machine };
    }
    const root = Behavon.createModel(Model, { itemId: "book", quantity: 2 });
    const { machine } = outputOf<Observed>(root);
    expect(machine.apply("pay").status).toBe("applied");
    expect(equalTerms(machine.get().term, bag("paid", term("item", "book", 2)))).toBe(true);
    expect(machine.apply("pay").status).toBe("stuck");
    root.dispose();
  });
});
