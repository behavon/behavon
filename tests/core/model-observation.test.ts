import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import type { Model, ModelInstance, Signal, Slot, StateSetter } from "behavon";
import {
  inspectModelInstanceForTests,
  inspectRetainedOperationForTests,
} from "../../src/internal/model-inspection";
import { waitFor } from "../helpers";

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
    await waitFor(() => surfaced !== undefined || true);
    await Promise.resolve();
    await Promise.resolve();
    return surfaced;
  } finally {
    process.emit = originalEmit;
  }
}

describe("independently owned Model observation", () => {
  it("returns the committed output and an input setter that keeps its identity while the relation lasts", async () => {
    const evaluations: number[] = [];
    function Target(input: number): string {
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe records evaluation or dispatch behavior outside supported authoring
      evaluations.push(input);
      return `value:${input}`;
    }
    const target = Behavon.createModel(Target, 1);
    const setters: StateSetter<number>[] = [];
    let latestOutput: string | undefined;
    let consumerEvaluations = 0;
    function Consumer(): undefined {
      const [output, setInput] = Behavon.useModel(target);
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe records evaluation or dispatch behavior outside supported authoring
      if (setters.length === 0) setters.push(setInput);
      expect(setInput).toBe(setters[0]);
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe records evaluation or dispatch behavior outside supported authoring
      latestOutput = output;
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe records evaluation or dispatch behavior outside supported authoring
      consumerEvaluations += 1;
      return undefined;
    }
    const consumer = Behavon.createModel(Consumer, undefined);
    expect(latestOutput).toBe("value:1");
    const firstSetter = setters[0];
    if (firstSetter === undefined) throw new Error("Consumer did not receive the target input setter");

    firstSetter((previous) => previous + 1);
    await waitFor(() => latestOutput === "value:2");
    expect(evaluations).toEqual([1, 2]);
    expect(consumerEvaluations).toBe(2);

    consumer.dispose();
    expect(inspectModelInstanceForTests(target).status).toBe("active");
    target.dispose();
  });

  it("updates a nullable target through null without changing its lifetime", async () => {
    const evaluations: Array<string | null> = [];
    function Target(input: string | null): string {
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe records evaluation or dispatch behavior outside supported authoring
      evaluations.push(input);
      return input ?? "null";
    }
    const target = Behavon.createModel(Target, null);
    let latestOutput: string | undefined;
    let setInput: StateSetter<string | null> | undefined;
    function Consumer(): undefined {
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe retains a Hook result or records synchronous evaluation behavior
      [latestOutput, setInput] = Behavon.useModel(target);
      return undefined;
    }
    const consumer = Behavon.createModel(Consumer, undefined);
    expect(latestOutput).toBe("null");
    if (setInput === undefined) throw new Error("Consumer did not receive the target input setter");

    setInput("value");
    await waitFor(() => latestOutput === "value");
    setInput(null);
    await waitFor(() => evaluations.length === 3);

    expect(evaluations).toEqual([null, "value", null]);
    expect(latestOutput).toBe("null");
    expect(inspectModelInstanceForTests(target).status).toBe("active");
    consumer.dispose();
    expect(inspectModelInstanceForTests(target).status).toBe("active");
    target.dispose();
  });

  it("bails out final Object.is-equal input and only invalidates consumers for changed output", async () => {
    let targetEvaluations = 0;
    function Target(input: number): number {
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe records evaluation or dispatch behavior outside supported authoring
      targetEvaluations += 1;
      return input % 2;
    }
    const target = Behavon.createModel(Target, 1);
    let setTargetInput: StateSetter<number> | undefined;
    let consumerEvaluations = 0;
    function Consumer(): undefined {
      const [, setInput] = Behavon.useModel(target);
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe records evaluation or dispatch behavior outside supported authoring
      setTargetInput = setInput;
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe records evaluation or dispatch behavior outside supported authoring
      consumerEvaluations += 1;
      return undefined;
    }
    const consumer = Behavon.createModel(Consumer, undefined);

    setTargetInput?.(1);
    await Promise.resolve();
    await Promise.resolve();
    expect(targetEvaluations).toBe(2);
    expect(consumerEvaluations).toBe(1);

    setTargetInput?.(3);
    await waitFor(() => targetEvaluations === 3);
    expect(consumerEvaluations).toBe(1);

    setTargetInput?.(4);
    await waitFor(() => consumerEvaluations === 2);
    consumer.dispose();
    target.dispose();
  });

  it("switches targets on commit and leaves the previous observation intact on candidate failure", async () => {
    const first = Behavon.createModel((input: number) => `first:${input}`, 0);
    const second = Behavon.createModel((input: number) => `second:${input}`, 0);
    let observed: ModelInstance<number, string> = first;
    let shouldFail = false;
    let setSelection: StateSetter<number> | undefined;
    function Consumer(input: number): string {
      const [selection, setInput] = Behavon.useState(input);
      const [output] = Behavon.useModel(selection === 0 ? first : second);
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe records evaluation or dispatch behavior outside supported authoring
      setSelection = setInput;
      if (shouldFail) throw new Error("candidate failed");
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe records evaluation or dispatch behavior outside supported authoring
      observed = selection === 0 ? first : second;
      return output;
    }
    const consumer = Behavon.createModel(Consumer, 0);
    expect(inspectModelInstanceForTests(first).observers.size).toBe(1);
    setSelection?.(1);
    await waitFor(() => observed === second);
    expect(inspectModelInstanceForTests(first).observers.size).toBe(0);
    expect(inspectModelInstanceForTests(second).observers.size).toBe(1);

    // A terminal uncaught consumer failure cannot keep a usable committed graph,
    // but it also must not attach its uncommitted candidate edge.
    shouldFail = true;
    const failure = await captureScheduledFailure(() => setSelection?.(0));
    expect(String(failure)).toContain("candidate failed");
    expect(inspectModelInstanceForTests(first).observers.size).toBe(0);
    expect(inspectModelInstanceForTests(second).observers.size).toBe(0);
    first.dispose();
    second.dispose();
    void consumer;
  });

  it("invalidates live consumers when the target terminates and tombstones its retained setter", async () => {
    const target = Behavon.createModel((input: number) => input, 0);
    let setter: StateSetter<number> | undefined;
    function Consumer(): undefined {
      const [, setInput] = Behavon.useModel(target);
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe records evaluation or dispatch behavior outside supported authoring
      setter = setInput;
      return undefined;
    }
    const consumer = Behavon.createModel(Consumer, undefined);
    const retained = setter as StateSetter<number>;
    target.dispose();
    const failure = await captureScheduledFailure(() => undefined);
    expect(String(failure)).toMatch(/disposed during model observation/);
    expect(inspectModelInstanceForTests(consumer).status).toBe("disposed");
    expect(() => retained(1)).toThrow(/input setter is not bound/);
    const operation = inspectRetainedOperationForTests(retained);
    expect(operation.kind).toBe("modelInputSetter");
    expect(operation.instance).toBeUndefined();
  });

  it("rejects updater failure, self observation, cycles, and ownerless creation during evaluation", async () => {
    const target = Behavon.createModel((input: number) => input, 0);
    let setter: StateSetter<number> | undefined;
    function Consumer(): undefined {
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe retains a Hook result or records synchronous evaluation behavior
      [, setter] = Behavon.useModel(target);
      return undefined;
    }
    const consumer = Behavon.createModel(Consumer, undefined);
    const originalFailure = new Error("updater failed");
    const updaterFailure = await captureScheduledFailure(() => setter?.(() => {
      throw originalFailure;
    }));
    expect(updaterFailure).toBe(originalFailure);
    expect(inspectModelInstanceForTests(target).status).toBe("disposed");
    expect(inspectModelInstanceForTests(consumer).status).toBe("disposed");

    expect(() => Behavon.createModel(() => {
      Behavon.createModel(() => undefined, undefined);
      return undefined;
    }, undefined)).toThrow(/cannot create an ownerless Model while evaluating/);

    const base = Behavon.createModel((input: number) => input, 0);
    function Observer(input: ModelInstance<any, any>): undefined {
      // eslint-disable-next-line behavon-hooks/canonical-api -- self/cycle probe needs the observation edge, not the returned handle
      Behavon.useModel(input);
      return undefined;
    }
    const self = Behavon.createModel(Observer, base);
    let setSelfInput: StateSetter<ModelInstance<any, any>> | undefined;
    function Controller(): undefined {
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe retains a Hook result or records synchronous evaluation behavior
      [, setSelfInput] = Behavon.useModel(self);
      return undefined;
    }
    const controller = Behavon.createModel(Controller, undefined);
    const selfFailure = await captureScheduledFailure(() => setSelfInput?.(self));
    expect(String(selfFailure)).toMatch(/cannot observe its own Model/);
    expect(inspectModelInstanceForTests(self).status).toBe("disposed");
    expect(inspectModelInstanceForTests(controller).status).toBe("disposed");

    // first observes base, second observes first. second then points first at second, which closes the cycle.
    const first = Behavon.createModel(Observer, base);
    let setFirstInput: StateSetter<ModelInstance<any, any>> | undefined;
    function SecondObserver(): undefined {
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe retains a Hook result or records synchronous evaluation behavior
      [, setFirstInput] = Behavon.useModel(first);
      return undefined;
    }
    const second = Behavon.createModel(SecondObserver, undefined);
    const cycleFailure = await captureScheduledFailure(() => setFirstInput?.(second));
    expect(String(cycleFailure)).toMatch(/observation cycle detected/);
    expect(inspectModelInstanceForTests(first).status).toBe("disposed");
    expect(inspectModelInstanceForTests(second).status).toBe("disposed");
    base.dispose();
  });

  it.each([
    ["null", null],
    ["undefined", undefined],
    ["0", 0],
    ["an empty string", ""],
    ["false", false],
  ] as const)("reads %s as the committed output of the observed Model", async (_name, value) => {
    type Value = string | number | boolean | null | undefined;
    const Target: Model<Value, Value> = (input) => input;

    // The first output of a newly created instance.
    const created = Behavon.createModel(Target, value);
    const Reader: Model<undefined, Value> = () => {
      const [observed] = Behavon.useModel(created);
      return observed;
    };
    const reader = Behavon.createModel(Reader, undefined);
    expect(inspectModelInstanceForTests(reader).output).toBe(value);

    // An output that a scheduled re-evaluation changes from "a".
    const changing = Behavon.createModel(Target, "a");
    const Changer: Model<undefined, Value> = () => {
      const [observed, setInput] = Behavon.useModel(changing);
      Behavon.useEffect(() => {
        if (observed === "a") setInput(value);
      }, [observed, setInput]);
      return observed;
    };
    const changer = Behavon.createModel(Changer, undefined);
    expect(inspectModelInstanceForTests(changer).output).toBe("a");
    await waitFor(() => Object.is(inspectModelInstanceForTests(changer).output, value));
    expect(inspectModelInstanceForTests(changing).output).toBe(value);

    reader.dispose();
    created.dispose();
    changer.dispose();
    changing.dispose();
  });
});

const exclusiveConflict =/Behavon\.useModel cannot observe Model#\d+/;
const unboundSetter = /input setter is not bound/;

function statusOf(target: object): string {
  return inspectModelInstanceForTests(target).status;
}

function inputOf(target: object): unknown {
  return inspectModelInstanceForTests(target).input;
}

/** A parent that observes one fixed child and hands its setter to the test. */
function createParent<Input, Output>(
  child: ModelInstance<Input, Output>,
  capture?: (setInput: StateSetter<Input>, output: Output) => void,
): ModelInstance<undefined, undefined> {
  function Parent(): undefined {
    const [output, setInput] = Behavon.useModel(child);
    capture?.(setInput, output);
    return undefined;
  }
  return Behavon.createModel(Parent, undefined);
}

/** A parent whose observed child is chosen by its own state. */
function createSwitchingParent(
  select: (selection: number) => ModelInstance<number, number>,
  probe: {
    setSelection?: StateSetter<number>;
    setInput?: StateSetter<number>;
    setters?: StateSetter<number>[];
  },
  body?: (selection: number, setSelection: StateSetter<number>, setInput: StateSetter<number>) => void,
): ModelInstance<undefined, undefined> {
  function Switching(): undefined {
    const [selection, setSelection] = Behavon.useState(0);
    const [, setInput] = Behavon.useModel(select(selection));
    // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe retains Hook results
    probe.setSelection = setSelection;
    // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe retains Hook results
    probe.setInput = setInput;
    // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe retains Hook results
    probe.setters?.push(setInput);
    body?.(selection, setSelection, setInput);
    return undefined;
  }
  return Behavon.createModel(Switching, undefined);
}

const identity = (input: number): number => input;

describe("exclusive Model observation", () => {
  it("rejects a second parent and leaves the first parent observing", async () => {
    const child = Behavon.createModel(identity, 0);
    let setInput: StateSetter<number> | undefined;
    let outputs = 0;
    const first = createParent(child, (setter) => {
      setInput = setter;
      outputs += 1;
    });
    expect(() => createParent(child)).toThrow(exclusiveConflict);
    expect(inspectModelInstanceForTests(child).observers.size).toBe(1);
    expect(statusOf(first)).toBe("active");
    setInput?.(1);
    await waitFor(() => outputs === 2);
    first.dispose();
    child.dispose();
  });

  it("lets different parents observe different instances of one Model definition", () => {
    const one = Behavon.createModel(identity, 1);
    const two = Behavon.createModel(identity, 2);
    const first = createParent(one);
    const second = createParent(two);
    expect(statusOf(first)).toBe("active");
    expect(statusOf(second)).toBe("active");
    first.dispose();
    second.dispose();
    one.dispose();
    two.dispose();
  });

  it("hands a child to a new parent after the previous parent is disposed", async () => {
    const child = Behavon.createModel(identity, 0);
    let firstSetter: StateSetter<number> | undefined;
    let secondSetter: StateSetter<number> | undefined;
    const first = createParent(child, (setter) => { firstSetter = setter; });
    first.dispose();
    expect(() => firstSetter?.(5)).toThrow(unboundSetter);
    expect(inputOf(child)).toBe(0);
    expect(inspectRetainedOperationForTests(firstSetter as Function).instance).toBeUndefined();

    const second = createParent(child, (setter) => { secondSetter = setter; });
    expect(secondSetter).not.toBe(firstSetter);
    secondSetter?.(7);
    await waitFor(() => inputOf(child) === 7);
    expect(() => firstSetter?.(9)).toThrow(unboundSetter);
    second.dispose();
    child.dispose();
  });

  it("lets another parent take a child after the update that released it has completed", async () => {
    const first = Behavon.createModel(identity, 0);
    const second = Behavon.createModel(identity, 0);
    const probe: { setSelection?: StateSetter<number>; setInput?: StateSetter<number> } = {};
    const switching = createSwitchingParent((selection) => (selection === 0 ? first : second), probe);
    const firstSetter = probe.setInput;
    probe.setSelection?.(1);
    await waitFor(() => inspectModelInstanceForTests(second).observers.size === 1);
    expect(statusOf(switching)).toBe("active");

    // The previous child's setter belonged to the relation that ended.
    expect(() => firstSetter?.(3)).toThrow(unboundSetter);
    expect(probe.setInput).not.toBe(firstSetter);
    probe.setInput?.(4);
    await waitFor(() => inputOf(second) === 4);
    expect(inputOf(first)).toBe(0);

    const taker = createParent(first);
    expect(statusOf(taker)).toBe("active");
    taker.dispose();
    switching.dispose();
    first.dispose();
    second.dispose();
  });

  it("terminates a live Model that re-evaluates into an observed child", async () => {
    const child = Behavon.createModel(identity, 0);
    const spare = Behavon.createModel(identity, 0);
    const owner = createParent(child);
    const probe: { setSelection?: StateSetter<number> } = {};
    const intruder = createSwitchingParent((selection) => (selection === 0 ? spare : child), probe);
    const failure = await captureScheduledFailure(() => probe.setSelection?.(1));
    expect(String(failure)).toMatch(exclusiveConflict);
    expect(statusOf(intruder)).toBe("disposed");
    expect(statusOf(owner)).toBe("active");
    expect(statusOf(child)).toBe("active");
    expect(inspectModelInstanceForTests(child).observers.size).toBe(1);
    owner.dispose();
    child.dispose();
    spare.dispose();
  });

  it("keeps usePort and useConnect open to other Models while one parent observes", () => {
    interface ChildPort { fire: Signal; receive: Slot; }
    const childPort = Behavon.createPort<ChildPort>({ fire: Behavon.SignalType(), receive: Behavon.SlotType() });
    let received = 0;
    const Child: Model<number, number, ChildPort> = (input) => {
      const fire = Behavon.useCallback(() => undefined, []);
      Behavon.useSignal(childPort, "fire", fire);
      Behavon.useExport(childPort, "fire");
      const receive = Behavon.useCallback(() => {
        received += 1;
      }, []);
      Behavon.useSlot(childPort, "receive", receive);
      return input;
    };
    const child = Behavon.createModel(Child, 0);
    const parent = createParent(child);
    function User(): undefined {
      const dependency = Behavon.usePort(child);
      Behavon.useConnect(dependency.fire, dependency.receive);
      return undefined;
    }
    const firstUser = Behavon.createModel(User, undefined);
    const secondUser = Behavon.createModel(User, undefined);
    child.fire();
    expect(received).toBe(2);
    firstUser.dispose();
    secondUser.dispose();
    parent.dispose();
    child.dispose();
  });

  it("rejects one parent observing the same child at two Hook positions", async () => {
    const child = Behavon.createModel(identity, 0);
    function Twice(): undefined {
      // eslint-disable-next-line behavon-hooks/canonical-api -- exclusivity probe needs the observation edge, not the returned handle
      Behavon.useModel(child);
      // eslint-disable-next-line behavon-hooks/canonical-api -- exclusivity probe needs the observation edge, not the returned handle
      Behavon.useModel(child);
      return undefined;
    }
    expect(() => Behavon.createModel(Twice, undefined)).toThrow(exclusiveConflict);
    expect(inspectModelInstanceForTests(child).observers.size).toBe(0);

    // Re-evaluating with the same child at the same Hook position is the same relation.
    let setInput: StateSetter<number> | undefined;
    let evaluations = 0;
    const parent = createParent(child, (setter) => {
      setInput = setter;
      evaluations += 1;
    });
    setInput?.(1);
    await waitFor(() => evaluations === 2);
    expect(statusOf(parent)).toBe("active");
    parent.dispose();
    child.dispose();
  });

  for (const order of ["releasing parent first", "taking parent first"] as const) {
    it(`rejects release and take in one update (${order})`, async () => {
      const contested = Behavon.createModel(identity, 0);
      const other = Behavon.createModel(identity, 0);
      const spare = Behavon.createModel(identity, 0);
      const releasing: { setSelection?: StateSetter<number> } = {};
      const taking: { setSelection?: StateSetter<number> } = {};
      const releaser = createSwitchingParent((selection) => (selection === 0 ? contested : other), releasing);
      const taker = createSwitchingParent((selection) => (selection === 0 ? spare : contested), taking);
      const failure = await captureScheduledFailure(() => {
        if (order === "releasing parent first") {
          releasing.setSelection?.(1);
          taking.setSelection?.(1);
        } else {
          taking.setSelection?.(1);
          releasing.setSelection?.(1);
        }
      });
      expect(String(failure)).toMatch(exclusiveConflict);
      expect(statusOf(taker)).toBe("disposed");
      expect(statusOf(releaser)).toBe("active");
      expect(inspectModelInstanceForTests(other).observers.size).toBe(1);
      expect(inspectModelInstanceForTests(contested).observers.size).toBe(0);

      // Once that update is over, the released child can be taken.
      const later = createParent(contested);
      expect(statusOf(later)).toBe("active");
      later.dispose();
      releaser.dispose();
      contested.dispose();
      other.dispose();
      spare.dispose();
    });
  }

  it("rejects a take that the releasing update itself caused", async () => {
    const contested = Behavon.createModel(identity, 0);
    const other = Behavon.createModel(identity, 0);
    const spare = Behavon.createModel(identity, 0);
    const taking: { setSelection?: StateSetter<number> } = {};
    const taker = createSwitchingParent((selection) => (selection === 0 ? spare : contested), taking);
    const releasing: { setSelection?: StateSetter<number> } = {};
    function Releaser(): undefined {
      const [selection, setSelection] = Behavon.useState(0);
      // eslint-disable-next-line behavon-hooks/canonical-api -- exclusivity probe needs the observation edge, not the returned handle
      Behavon.useModel(selection === 0 ? contested : other);
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe retains a Hook result
      releasing.setSelection = setSelection;
      Behavon.useEffect(() => {
        if (selection === 1) taking.setSelection?.(1);
      }, [selection]);
      return undefined;
    }
    const releaser = Behavon.createModel(Releaser, undefined);
    const failure = await captureScheduledFailure(() => releasing.setSelection?.(1));
    expect(String(failure)).toMatch(exclusiveConflict);
    expect(statusOf(taker)).toBe("disposed");
    expect(statusOf(releaser)).toBe("active");
    releaser.dispose();
    contested.dispose();
    other.dispose();
    spare.dispose();
  });

  it("rejects dispose-then-create inside an update and allows it outside", async () => {
    const child = Behavon.createModel(identity, 0);
    let holder = createParent(child);
    let inside: unknown;
    let run: StateSetter<number> | undefined;
    function Driver(): undefined {
      const [step, setStep] = Behavon.useState(0);
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe retains a Hook result
      run = setStep;
      Behavon.useEffect(() => {
        if (step !== 1) return;
        holder.dispose();
        try {
          createParent(child);
        } catch (error: unknown) {
          inside = error;
        }
      }, [step]);
      return undefined;
    }
    const driver = Behavon.createModel(Driver, undefined);
    run?.(1);
    await waitFor(() => inside !== undefined);
    expect(String(inside)).toMatch(exclusiveConflict);

    holder = createParent(child);
    holder.dispose();
    const next = createParent(child);
    expect(statusOf(next)).toBe("active");
    next.dispose();
    driver.dispose();
    child.dispose();
  });

  it("rejects a swap of two children between two Hook positions in one evaluation", async () => {
    const one = Behavon.createModel(identity, 1);
    const two = Behavon.createModel(identity, 2);
    let swap: StateSetter<boolean> | undefined;
    function Swapper(): undefined {
      const [swapped, setSwapped] = Behavon.useState(false);
      // eslint-disable-next-line behavon-hooks/canonical-api -- exclusivity probe needs the observation edge, not the returned handle
      Behavon.useModel(swapped ? two : one);
      // eslint-disable-next-line behavon-hooks/canonical-api -- exclusivity probe needs the observation edge, not the returned handle
      Behavon.useModel(swapped ? one : two);
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe retains a Hook result
      swap = setSwapped;
      return undefined;
    }
    const swapper = Behavon.createModel(Swapper, undefined);
    const failure = await captureScheduledFailure(() => swap?.(true));
    expect(String(failure)).toMatch(exclusiveConflict);
    expect(statusOf(swapper)).toBe("disposed");
    one.dispose();
    two.dispose();
  });

  it("returns to a child at the same Hook position within one update with a new setter", async () => {
    const first = Behavon.createModel(identity, 0);
    const second = Behavon.createModel(identity, 0);
    const probe: { setSelection?: StateSetter<number>; setInput?: StateSetter<number>; setters: StateSetter<number>[] } = {
      setters: [],
    };
    function Returning(): undefined {
      const [selection, setSelection] = Behavon.useState(0);
      const [, setInput] = Behavon.useModel(selection === 1 ? second : first);
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe retains Hook results
      probe.setSelection = setSelection;
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe retains Hook results
      probe.setInput = setInput;
      probe.setters.push(setInput);
      Behavon.useEffect(() => {
        if (selection === 1) setSelection(2);
      }, [selection, setSelection]);
      return undefined;
    }
    const returning = Behavon.createModel(Returning, undefined);
    const original = probe.setInput;
    probe.setSelection?.(1);
    await waitFor(() => probe.setters.length === 3);
    expect(statusOf(returning)).toBe("active");
    expect(inspectModelInstanceForTests(first).observers.size).toBe(1);
    expect(inspectModelInstanceForTests(second).observers.size).toBe(0);
    expect(probe.setInput).not.toBe(original);
    expect(() => original?.(1)).toThrow(unboundSetter);
    probe.setInput?.(2);
    await waitFor(() => inputOf(first) === 2);
    returning.dispose();
    first.dispose();
    second.dispose();
  });

  it("keeps setInput usable inside the parent's cleanup and unbinds it afterwards", async () => {
    const child = Behavon.createModel(identity, 0);
    let retained: StateSetter<number> | undefined;
    function Parent(): undefined {
      const [, setInput] = Behavon.useModel(child);
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe retains a Hook result
      retained = setInput;
      Behavon.useEffect(() => {
        setInput(1);
        return () => setInput(2);
      }, [setInput]);
      return undefined;
    }
    const parent = Behavon.createModel(Parent, undefined);
    await waitFor(() => inputOf(child) === 1);
    parent.dispose();
    await waitFor(() => inputOf(child) === 2);
    expect(() => retained?.(3)).toThrow(unboundSetter);
    child.dispose();
  });

  it("runs the previous child's cleanup with its setter when the parent switches children", async () => {
    const first = Behavon.createModel(identity, 0);
    const second = Behavon.createModel(identity, 0);
    let select: StateSetter<number> | undefined;
    function Parent(): undefined {
      const [selection, setSelection] = Behavon.useState(0);
      const [, setInput] = Behavon.useModel(selection === 0 ? first : second);
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe retains a Hook result
      select = setSelection;
      Behavon.useEffect(() => {
        setInput(1);
        return () => setInput(2);
      }, [setInput]);
      return undefined;
    }
    const parent = Behavon.createModel(Parent, undefined);
    await waitFor(() => inputOf(first) === 1);
    select?.(1);
    await waitFor(() => inputOf(first) === 2 && inputOf(second) === 1);
    expect(statusOf(parent)).toBe("active");
    parent.dispose();
    first.dispose();
    second.dispose();
  });

  it("keeps setInput usable in the cleanup of a parent terminated by an effect failure", async () => {
    const child = Behavon.createModel(identity, 0);
    const effectFailure = new Error("effect failed");
    let fail: StateSetter<boolean> | undefined;
    let retained: StateSetter<number> | undefined;
    function Parent(): undefined {
      const [failing, setFailing] = Behavon.useState(false);
      const [, setInput] = Behavon.useModel(child);
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe retains Hook results
      fail = setFailing;
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe retains Hook results
      retained = setInput;
      Behavon.useEffect(() => {
        setInput(1);
        return () => setInput(2);
      }, [setInput]);
      Behavon.useEffect(() => {
        if (failing) throw effectFailure;
      }, [failing]);
      return undefined;
    }
    const parent = Behavon.createModel(Parent, undefined);
    await waitFor(() => inputOf(child) === 1);
    const failure = await captureScheduledFailure(() => fail?.(true));
    expect(failure).toBe(effectFailure);
    expect(statusOf(parent)).toBe("disposed");
    await waitFor(() => inputOf(child) === 2);
    expect(statusOf(child)).toBe("active");
    expect(() => retained?.(3)).toThrow(unboundSetter);
    child.dispose();
  });

  it("keeps setInput usable while an external store subscription is released", async () => {
    const child = Behavon.createModel(identity, 0);
    let retained: StateSetter<number> | undefined;
    const subscribe = () => () => retained?.(5);
    const getSnapshot = () => 0;
    function Parent(): undefined {
      const [, setInput] = Behavon.useModel(child);
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe retains a Hook result
      retained = setInput;
      const value = Behavon.useSyncExternalStore(subscribe, getSnapshot);
      void value;
      return undefined;
    }
    const parent = Behavon.createModel(Parent, undefined);
    parent.dispose();
    await waitFor(() => inputOf(child) === 5);
    expect(() => retained?.(6)).toThrow(unboundSetter);
    child.dispose();
  });

  it("does not bind a setter that escaped an evaluation that never committed", () => {
    const child = Behavon.createModel(identity, 0);
    let escaped: StateSetter<number> | undefined;
    function Failing(): undefined {
      const [, setInput] = Behavon.useModel(child);
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe retains a Hook result
      escaped = setInput;
      throw new Error("construction failed");
    }
    expect(() => Behavon.createModel(Failing, undefined)).toThrow("construction failed");
    expect(() => escaped?.(1)).toThrow(unboundSetter);
    expect(inputOf(child)).toBe(0);
    expect(inspectModelInstanceForTests(child).observers.size).toBe(0);
    child.dispose();
  });

  it("unbinds the setter of a parent terminated by its own failure and keeps the child alive", async () => {
    const child = Behavon.createModel(identity, 0);
    const parentFailure = new Error("parent failed");
    let fail: StateSetter<boolean> | undefined;
    let retained: StateSetter<number> | undefined;
    function Parent(): undefined {
      const [failing, setFailing] = Behavon.useState(false);
      const [, setInput] = Behavon.useModel(child);
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe retains Hook results
      fail = setFailing;
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe retains Hook results
      retained = setInput;
      if (failing) throw parentFailure;
      return undefined;
    }
    const parent = Behavon.createModel(Parent, undefined);
    const failure = await captureScheduledFailure(() => fail?.(true));
    expect(failure).toBe(parentFailure);
    expect(statusOf(parent)).toBe("disposed");
    expect(statusOf(child)).toBe("active");
    expect(() => retained?.(1)).toThrow(unboundSetter);
    child.dispose();
  });
});

describe("exclusive Model observation: boundaries", () => {
  it("names the holder when the child is observed and the releaser when it was released in this update", async () => {
    const child = Behavon.createModel(identity, 0);
    const holder = createParent(child);
    const holderId = inspectModelInstanceForTests(holder).id;
    const childId = inspectModelInstanceForTests(child).id;
    expect(() => createParent(child)).toThrow(
      `Behavon.useModel cannot observe Model#${childId}: it is already observed by Model#${holderId}`,
    );
    holder.dispose();

    const other = Behavon.createModel(identity, 0);
    const spare = Behavon.createModel(identity, 0);
    const releasing: { setSelection?: StateSetter<number> } = {};
    const taking: { setSelection?: StateSetter<number> } = {};
    const releaser = createSwitchingParent((selection) => (selection === 0 ? child : other), releasing);
    const taker = createSwitchingParent((selection) => (selection === 0 ? spare : child), taking);
    const releaserId = inspectModelInstanceForTests(releaser).id;
    const failure = await captureScheduledFailure(() => {
      releasing.setSelection?.(1);
      taking.setSelection?.(1);
    });
    expect(String(failure)).toContain(
      `Behavon.useModel cannot observe Model#${childId}: Model#${releaserId} released it during this update, ` +
        "and it can be observed once the update has completed",
    );
    expect(statusOf(taker)).toBe("disposed");
    releaser.dispose();
    child.dispose();
    other.dispose();
    spare.dispose();
  });

  it("leaves the child free for another parent when a parent's construction fails", async () => {
    const child = Behavon.createModel(identity, 0);
    function Failing(): undefined {
      // eslint-disable-next-line behavon-hooks/canonical-api -- exclusivity probe needs the observation edge, not the returned handle
      Behavon.useModel(child);
      throw new Error("construction failed");
    }
    expect(() => Behavon.createModel(Failing, undefined)).toThrow("construction failed");
    let setInput: StateSetter<number> | undefined;
    const taker = createParent(child, (setter) => { setInput = setter; });
    expect(statusOf(taker)).toBe("active");
    setInput?.(3);
    await waitFor(() => inputOf(child) === 3);
    taker.dispose();
    child.dispose();
  });

  it("frees the other child of a Model terminated by a conflict and keeps the owner's setter working", async () => {
    const child = Behavon.createModel(identity, 0);
    const spare = Behavon.createModel(identity, 0);
    let ownerSetter: StateSetter<number> | undefined;
    const owner = createParent(child, (setter) => { ownerSetter = setter; });
    const probe: { setSelection?: StateSetter<number>; setInput?: StateSetter<number> } = {};
    const intruder = createSwitchingParent((selection) => (selection === 0 ? spare : child), probe);
    const spareSetter = probe.setInput;
    const failure = await captureScheduledFailure(() => probe.setSelection?.(1));
    expect(String(failure)).toMatch(exclusiveConflict);
    expect(statusOf(intruder)).toBe("disposed");
    expect(() => spareSetter?.(1)).toThrow(unboundSetter);
    expect(inspectModelInstanceForTests(spare).observers.size).toBe(0);

    const taker = createParent(spare);
    expect(statusOf(taker)).toBe("active");
    ownerSetter?.(2);
    await waitFor(() => inputOf(child) === 2);
    expect(statusOf(owner)).toBe("active");
    taker.dispose();
    owner.dispose();
    child.dispose();
    spare.dispose();
  });

  it("frees the child when the parent's first effect fails", async () => {
    const child = Behavon.createModel(identity, 0);
    const effectFailure = new Error("first effect failed");
    function Parent(): undefined {
      // eslint-disable-next-line behavon-hooks/canonical-api -- exclusivity probe needs the observation edge, not the returned handle
      Behavon.useModel(child);
      Behavon.useEffect(() => {
        throw effectFailure;
      }, []);
      return undefined;
    }
    let thrown: unknown;
    const scheduled = await captureScheduledFailure(() => {
      try {
        Behavon.createModel(Parent, undefined);
      } catch (error: unknown) {
        thrown = error;
      }
    });
    expect(thrown ?? scheduled).toBe(effectFailure);
    expect(inspectModelInstanceForTests(child).observers.size).toBe(0);
    expect(statusOf(child)).toBe("active");
    const taker = createParent(child);
    expect(statusOf(taker)).toBe("active");
    taker.dispose();
    child.dispose();
  });

  it("frees the child at once when the parent's cleanup throws during dispose", () => {
    const child = Behavon.createModel(identity, 0);
    const cleanupFailure = new Error("cleanup failed");
    let retained: StateSetter<number> | undefined;
    function Parent(): undefined {
      const [, setInput] = Behavon.useModel(child);
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe retains a Hook result
      retained = setInput;
      Behavon.useEffect(() => () => {
        throw cleanupFailure;
      }, []);
      return undefined;
    }
    const parent = Behavon.createModel(Parent, undefined);
    expect(() => parent.dispose()).toThrow(cleanupFailure);
    expect(statusOf(parent)).toBe("disposed");
    expect(() => retained?.(1)).toThrow(unboundSetter);
    const taker = createParent(child);
    expect(statusOf(taker)).toBe("active");
    taker.dispose();
    child.dispose();
  });

  it("keeps setInput usable while the parent's resource is aborted on dispose", async () => {
    const child = Behavon.createModel(identity, 0);
    let retained: StateSetter<number> | undefined;
    const Resource = Behavon.createResource({
      open: () => ({}),
      close: () => undefined,
      abort: () => {
        retained?.(5);
      },
    });
    function Parent(): string {
      const [, setInput] = Behavon.useModel(child);
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe retains a Hook result
      retained = setInput;
      const [snapshot, controller] = Behavon.useResource(Resource, undefined);
      Behavon.useEffect(() => {
        controller.open();
      }, [controller]);
      return snapshot.phase;
    }
    const parent = Behavon.createModel(Parent, undefined);
    await waitFor(() => inspectModelInstanceForTests(parent).output === "open");
    parent.dispose();
    await waitFor(() => inputOf(child) === 5);
    expect(() => retained?.(6)).toThrow(unboundSetter);
    child.dispose();
  });

  it("keeps the inner relation when only the outer parent of a three-level chain is disposed", async () => {
    const child = Behavon.createModel(identity, 0);
    let childSetter: StateSetter<number> | undefined;
    function Middle(input: number): number {
      const [output, setInput] = Behavon.useModel(child);
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe retains a Hook result
      childSetter = setInput;
      return output + input;
    }
    const middle = Behavon.createModel(Middle, 10);
    let middleSetter: StateSetter<number> | undefined;
    const outer = createParent(middle, (setter) => { middleSetter = setter; });
    expect(() => createParent(child)).toThrow(exclusiveConflict);

    childSetter?.(1);
    await waitFor(() => inspectModelInstanceForTests(middle).output === 11);
    middleSetter?.(20);
    await waitFor(() => inspectModelInstanceForTests(middle).output === 21);

    outer.dispose();
    expect(() => middleSetter?.(30)).toThrow(unboundSetter);
    expect(statusOf(middle)).toBe("active");
    expect(inspectModelInstanceForTests(child).observers.size).toBe(1);
    expect(() => createParent(child)).toThrow(exclusiveConflict);
    childSetter?.(2);
    await waitFor(() => inspectModelInstanceForTests(middle).output === 22);

    const nextOuter = createParent(middle);
    expect(statusOf(nextOuter)).toBe("active");
    nextOuter.dispose();
    middle.dispose();
    child.dispose();
  });

  it("rejects setInput called from the body of the evaluation that returned it", () => {
    const child = Behavon.createModel(identity, 0);
    function Eager(): undefined {
      const [, setInput] = Behavon.useModel(child);
      setInput(1);
      return undefined;
    }
    expect(() => Behavon.createModel(Eager, undefined)).toThrow(unboundSetter);
    expect(inputOf(child)).toBe(0);
    expect(inspectModelInstanceForTests(child).observers.size).toBe(0);
    child.dispose();
  });

  it("gives a new setter each time the parent comes back to a child across separate updates", async () => {
    const first = Behavon.createModel(identity, 0);
    const second = Behavon.createModel(identity, 0);
    const probe: { setSelection?: StateSetter<number>; setInput?: StateSetter<number> } = {};
    const parent = createSwitchingParent((selection) => (selection === 1 ? second : first), probe);
    const original = probe.setInput;
    probe.setSelection?.(1);
    await waitFor(() => inspectModelInstanceForTests(second).observers.size === 1);
    const middle = probe.setInput;
    probe.setSelection?.(2);
    await waitFor(() => inspectModelInstanceForTests(first).observers.size === 1);
    const latest = probe.setInput;

    expect(latest).not.toBe(original);
    expect(latest).not.toBe(middle);
    expect(() => original?.(1)).toThrow(unboundSetter);
    expect(() => middle?.(1)).toThrow(unboundSetter);
    latest?.(4);
    await waitFor(() => inputOf(first) === 4);
    expect(inputOf(second)).toBe(0);
    expect(inspectModelInstanceForTests(second).observers.size).toBe(0);
    parent.dispose();
    first.dispose();
    second.dispose();
  });
});
