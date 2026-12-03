import Behavon, { type Model, type Signal, type SnapshotRootId, type Term, rl, term, v } from "behavon";

export const not = (value: Term) => term("not", value);
export const and = (left: Term, right: Term) => term("and", left, right);
export const or = (left: Term, right: Term) => term("or", left, right);

export interface SimplifierView {
  readonly expression: string;
  /** One line for each rule that was applied: the rule and the expression after it. */
  readonly steps: readonly string[];
  /** True once no rule matches any more. */
  readonly done: boolean;
}

export interface SimplifierPort {
  view: SnapshotRootId<SimplifierView>;
  step: Signal;
  simplify: Signal;
}

const simplifierPort = Behavon.createPort<SimplifierPort>({
  view: Behavon.SnapshotType(),
  step: Behavon.SignalType(),
  simplify: Behavon.SignalType(),
});

// Each rule is one law of propositional logic, read from left to right.
// A name such as "p" is a proposition whose value is not known, so it is left as it is.
const SimplifierMachine = Behavon.createMachine<Term>({
  name: "BOOLEAN-SIMPLIFIER",
  initial: (expression) => expression,
  rules: [
    rl("not-true", not(true), false),
    rl("not-false", not(false), true),
    rl("not-not", not(not(v("P"))), v("P")),
    rl("and-true-left", and(true, v("P")), v("P")),
    rl("and-true-right", and(v("P"), true), v("P")),
    rl("and-false-left", and(false, v("P")), false),
    rl("and-false-right", and(v("P"), false), false),
    rl("or-false-left", or(false, v("P")), v("P")),
    rl("or-false-right", or(v("P"), false), v("P")),
    rl("or-true-left", or(true, v("P")), true),
    rl("or-true-right", or(v("P"), true), true),
    // The same variable twice: both sides are the same expression.
    rl("and-same", and(v("P"), v("P")), v("P")),
    rl("or-same", or(v("P"), v("P")), v("P")),
  ],
});

export function format(expression: Term): string {
  if (typeof expression !== "object" || expression === null || !("args" in expression)) return String(expression);
  const [left, right] = expression.args;
  if (expression.op === "not") return `!${format(left)}`;
  return `(${format(left)} ${expression.op === "and" ? "&" : "|"} ${format(right)})`;
}

/** Simplifies a true/false expression by applying logic laws wherever they match, inside the expression too. */
export const Simplifier: Model<Term, undefined, SimplifierPort> = (expression) => {
  const viewId = Behavon.useExport(simplifierPort, "view");
  const [state, machine] = Behavon.useMachine(SimplifierMachine, expression, { trace: true });
  const [done, setDone] = Behavon.useState(false);

  const [, publish] = Behavon.useSnapshot(viewId);
  Behavon.useEffect(() => {
    const steps: string[] = [];
    for (const entry of machine.trace.read()) {
      if (entry.kind === "transition") steps.push(`${entry.ruleLabel}: ${format(entry.after)}`);
    }
    publish({ expression: format(state.term), steps, done });
  }, [state, done, machine, publish]);

  const step = Behavon.useCallback(() => {
    setDone(machine.step().status === "stuck");
  }, [machine]);
  Behavon.useSignal(simplifierPort, "step", step);
  Behavon.useExport(simplifierPort, "step");

  const simplify = Behavon.useCallback(() => {
    setDone(machine.rewrite(100).status === "stuck");
  }, [machine]);
  Behavon.useSignal(simplifierPort, "simplify", simplify);
  Behavon.useExport(simplifierPort, "simplify");

  return undefined;
};
