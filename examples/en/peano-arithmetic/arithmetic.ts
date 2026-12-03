import Behavon, { type Model, type Signal, type SnapshotRootId, type Term, rl, term, v } from "behavon";

export interface ArithmeticInput {
  readonly left: number;
  readonly right: number;
  readonly operator: "plus" | "times";
}

export interface ArithmeticView {
  readonly expression: string;
  /** The term as it is now, such as plus(s(zero), zero). */
  readonly term: string;
  /** The number, once the term has become a plain numeral. */
  readonly result: number | undefined;
  /** How many rules were applied so far. */
  readonly steps: number;
}

export interface ArithmeticPort {
  view: SnapshotRootId<ArithmeticView>;
  calculate: Signal<[maxSteps: number]>;
}

const arithmeticPort = Behavon.createPort<ArithmeticPort>({
  view: Behavon.SnapshotType(),
  calculate: Behavon.SignalType(),
});

// A number is "zero" or s(number): 2 is s(s(zero)).
const succ = (value: Term) => term("s", value);

function numeral(value: number): Term {
  let result: Term = "zero";
  for (let index = 0; index < value; index += 1) result = succ(result);
  return result;
}

function toNumber(value: Term): number | undefined {
  let count = 0;
  let current = value;
  while (typeof current === "object" && current !== null && "args" in current && current.op === "s") {
    count += 1;
    current = current.args[0];
  }
  return current === "zero" ? count : undefined;
}

function format(value: Term): string {
  if (typeof value !== "object" || value === null || !("args" in value)) return String(value);
  return `${value.op}(${value.args.map(format).join(", ")})`;
}

// Addition and multiplication are defined by what they do to "zero" and to s(M). Nothing else is needed.
const ArithmeticMachine = Behavon.createMachine<ArithmeticInput>({
  name: "PEANO-ARITHMETIC",
  initial: (input) => term(input.operator, numeral(input.left), numeral(input.right)),
  rules: [
    rl("plus-zero", term("plus", "zero", v("N")), v("N")),
    rl("plus-succ", term("plus", succ(v("M")), v("N")), succ(term("plus", v("M"), v("N")))),
    rl("times-zero", term("times", "zero", v("N")), "zero"),
    rl("times-succ", term("times", succ(v("M")), v("N")), term("plus", v("N"), term("times", v("M"), v("N")))),
  ],
});

/** Adds and multiplies natural numbers by rewriting, without using the numbers of the language. */
export const Arithmetic: Model<ArithmeticInput, undefined, ArithmeticPort> = (input) => {
  const viewId = Behavon.useExport(arithmeticPort, "view");
  const [state, machine] = Behavon.useMachine(ArithmeticMachine, input);
  const [steps, setSteps] = Behavon.useState(0);

  const [, publish] = Behavon.useSnapshot(viewId);
  Behavon.useEffect(() => {
    publish({
      expression: `${input.left} ${input.operator === "plus" ? "+" : "*"} ${input.right}`,
      term: format(state.term),
      result: toNumber(state.term),
      steps,
    });
  }, [state, steps, input, publish]);

  const calculate = Behavon.useCallback((maxSteps: number) => {
    const applied = machine.rewrite(maxSteps).steps;
    setSteps((previous) => previous + applied);
  }, [machine]);
  Behavon.useSignal(arithmeticPort, "calculate", calculate);
  Behavon.useExport(arithmeticPort, "calculate");

  return undefined;
};
