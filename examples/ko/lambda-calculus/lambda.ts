import Behavon, { type Model, type Signal, type SnapshotRootId, type Term, crl, rl, term, v } from "behavon";

/** A function of one parameter: lam("x", body). */
export const lam = (name: string, body: Term) => term("lam", name, body);
/** A function applied to an argument. */
export const app = (fn: Term, argument: Term) => term("app", fn, argument);
/** A use of a parameter. */
export const ref = (name: string) => term("ref", name);

export interface LambdaView {
  readonly term: string;
  /** "ready" before reducing, "stuck" when nothing is left to reduce, "limit" when the step count ran out. */
  readonly status: "ready" | "stuck" | "limit";
  readonly steps: number;
}

export interface LambdaPort {
  view: SnapshotRootId<LambdaView>;
  reduce: Signal<[maxSteps: number]>;
}

const lambdaPort = Behavon.createPort<LambdaPort>({
  view: Behavon.SnapshotType(),
  reduce: Behavon.SignalType(),
});

const subst = (body: Term, name: Term, value: Term) => term("subst", body, name, value);

// "beta" turns an application of a function into subst(body, parameter, argument).
// The subst rules then push the substitution down through the body, one node at a time.
// A parameter named in the rules is v("N"); ref("x") in a term is data.
const LambdaMachine = Behavon.createMachine<Term>({
  name: "LAMBDA-CALCULUS",
  initial: (expression) => expression,
  rules: [
    rl("beta", app(term("lam", v("N"), v("B")), v("A")), subst(v("B"), v("N"), v("A"))),
    crl("subst-hit", subst(term("ref", v("M")), v("N"), v("A")), v("A"), (b) => b.get("M") === b.get("N")),
    crl("subst-miss", subst(term("ref", v("M")), v("N"), v("A")), term("ref", v("M")), (b) => b.get("M") !== b.get("N")),
    rl("subst-app", subst(app(v("F"), v("X")), v("N"), v("A")), app(subst(v("F"), v("N"), v("A")), subst(v("X"), v("N"), v("A")))),
    // An inner function with the same parameter name hides the outer one.
    crl("subst-shadow", subst(term("lam", v("M"), v("B")), v("N"), v("A")), term("lam", v("M"), v("B")), (b) => b.get("M") === b.get("N")),
    crl("subst-under", subst(term("lam", v("M"), v("B")), v("N"), v("A")), term("lam", v("M"), subst(v("B"), v("N"), v("A"))), (b) => b.get("M") !== b.get("N")),
  ],
});

export function format(expression: Term): string {
  if (typeof expression !== "object" || expression === null || !("args" in expression)) return String(expression);
  const [first, second, third] = expression.args;
  if (expression.op === "ref") return String(first);
  if (expression.op === "lam") return `\\${String(first)}.${format(second)}`;
  if (expression.op === "app") return `(${format(first)} ${format(second)})`;
  return `${format(first)}[${String(second)}:=${format(third)}]`;
}

/** Reduces an untyped lambda term. Some terms never finish, so every call has a step limit. */
export const Lambda: Model<Term, undefined, LambdaPort> = (expression) => {
  const viewId = Behavon.useExport(lambdaPort, "view");
  const [state, machine] = Behavon.useMachine(LambdaMachine, expression);
  const [progress, setProgress] = Behavon.useState<{ status: LambdaView["status"]; steps: number }>({ status: "ready", steps: 0 });

  const [, publish] = Behavon.useSnapshot(viewId);
  Behavon.useEffect(() => {
    publish({ term: format(state.term), status: progress.status, steps: progress.steps });
  }, [state, progress, publish]);

  const reduce = Behavon.useCallback((maxSteps: number) => {
    const result = machine.rewrite(maxSteps);
    setProgress((previous) => ({ status: result.status, steps: previous.steps + result.steps }));
  }, [machine]);
  Behavon.useSignal(lambdaPort, "reduce", reduce);
  Behavon.useExport(lambdaPort, "reduce");

  return undefined;
};
