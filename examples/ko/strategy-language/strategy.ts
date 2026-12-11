import Behavon, {
  type CompoundTerm,
  type Model,
  type RuleTerm,
  type Term,
  metaApply,
  metaStep,
  q,
  rl,
  term,
  unquote,
  v,
} from "behavon";
import { NIL, cons } from "../rule-compiler/encoding";
import { ZERO, decodeNat, encodeNat } from "../reflective-interpreter/interpreter";

// Strategy AST constructors
export const sApply = (label: string): CompoundTerm => term("apply", label);
export const sStep = (): CompoundTerm => term("step");
export const sSeq = (a: Term, b: Term): CompoundTerm => term("seq", a, b);
export const sOrElse = (a: Term, b: Term): CompoundTerm => term("orElse", a, b);
export const sTry = (a: Term): CompoundTerm => term("try", a);
export const sRepeat = (a: Term): CompoundTerm => term("repeat", a);
export const sLimit = (n: number, a: Term): CompoundTerm => term("limit", encodeNat(n), a);
export const sSkip = (): CompoundTerm => term("skip");

/**
 * Pure `rl` strategy interpreter rules.
 * State shape: `sm(cmd, budgets, appliedCount, continuation)`
 *  - `budgets`: cons-list of Peano fuels (innermost active `limit` at head, top-level fuel at tail).
 *  - Entering any strategy constructor decrements ALL active budgets by 1; if any is `zero`,
 *    evaluation immediately terminates with `exhausted` (never caught by `orElse`/`try`/`repeat`).
 */
export const strategyRules: readonly RuleTerm[] = [
  // --- Budget stack decrement: decBudgets(Budgets, AccRev) ---
  rl(
    "eval-enter",
    term("sm", term("eval", v("Strat")), v("Budgets"), v("Applied"), v("K")),
    term("sm", term("decBudgets", v("Budgets"), NIL), v("Budgets"), v("Applied"), term("k-exec", v("Strat"), v("K"))),
  ),
  rl(
    "dec-budget-zero",
    term("sm", term("decBudgets", term("cons", ZERO, v("Rest")), v("AccRev")), v("Orig"), v("Applied"), v("K")),
    term("done", "exhausted", v("Applied")),
  ),
  rl(
    "dec-budget-succ",
    term("sm", term("decBudgets", term("cons", term("succ", v("N")), v("Rest")), v("AccRev")), v("Orig"), v("Applied"), v("K")),
    term("sm", term("decBudgets", v("Rest"), term("cons", v("N"), v("AccRev"))), v("Orig"), v("Applied"), v("K")),
  ),
  rl(
    "dec-budget-nil",
    term("sm", term("decBudgets", NIL, v("AccRev")), v("Orig"), v("Applied"), v("K")),
    term("sm", term("revBudgets", v("AccRev"), NIL), v("Orig"), v("Applied"), v("K")),
  ),
  rl(
    "rev-budget-cons",
    term("sm", term("revBudgets", term("cons", v("H"), v("T")), v("Acc")), v("Orig"), v("Applied"), v("K")),
    term("sm", term("revBudgets", v("T"), term("cons", v("H"), v("Acc"))), v("Orig"), v("Applied"), v("K")),
  ),
  rl(
    "rev-budget-nil",
    term("sm", term("revBudgets", NIL, v("NextBudgets")), v("Orig"), v("Applied"), term("k-exec", v("Strat"), v("K"))),
    term("sm", term("exec", v("Strat")), v("NextBudgets"), v("Applied"), v("K")),
  ),

  // --- Strategy constructors ---
  rl(
    "exec-skip",
    term("sm", term("exec", term("skip")), v("Budgets"), v("Applied"), v("K")),
    term("sm", term("res", "success"), v("Budgets"), v("Applied"), v("K")),
  ),
  rl(
    "exec-apply",
    term("sm", term("exec", term("apply", v("Label"))), v("Budgets"), v("Applied"), v("K")),
    term("sm", term("metaRes", metaApply("target", v("Label"))), v("Budgets"), v("Applied"), v("K")),
  ),
  rl(
    "exec-step",
    term("sm", term("exec", term("step")), v("Budgets"), v("Applied"), v("K")),
    term("sm", term("metaRes", metaStep("target")), v("Budgets"), v("Applied"), v("K")),
  ),
  rl(
    "meta-applied",
    term("sm", term("metaRes", term("applied", v("Label"))), v("Budgets"), v("Applied"), v("K")),
    term("sm", term("res", "success"), v("Budgets"), term("succ", v("Applied")), v("K")),
  ),
  rl(
    "meta-stuck",
    term("sm", term("metaRes", term("stuck")), v("Budgets"), v("Applied"), v("K")),
    term("sm", term("res", "failure"), v("Budgets"), v("Applied"), v("K")),
  ),
  rl(
    "exec-seq",
    term("sm", term("exec", term("seq", v("A"), v("B"))), v("Budgets"), v("Applied"), v("K")),
    term("sm", term("eval", v("A")), v("Budgets"), v("Applied"), term("k-seq", v("B"), v("K"))),
  ),
  rl(
    "exec-orelse",
    term("sm", term("exec", term("orElse", v("A"), v("B"))), v("Budgets"), v("Applied"), v("K")),
    term("sm", term("eval", v("A")), v("Budgets"), v("Applied"), term("k-orelse", v("B"), v("K"))),
  ),
  rl(
    "exec-try",
    term("sm", term("exec", term("try", v("A"))), v("Budgets"), v("Applied"), v("K")),
    term("sm", term("eval", v("A")), v("Budgets"), v("Applied"), term("k-try", v("K"))),
  ),
  rl(
    "exec-repeat",
    term("sm", term("exec", term("repeat", v("A"))), v("Budgets"), v("Applied"), v("K")),
    term("sm", term("eval", v("A")), v("Budgets"), v("Applied"), term("k-repeat", v("A"), v("K"))),
  ),
  rl(
    "exec-limit",
    term("sm", term("exec", term("limit", v("N"), v("A"))), v("Budgets"), v("Applied"), v("K")),
    term("sm", term("eval", v("A")), term("cons", v("N"), v("Budgets")), v("Applied"), term("k-pop-budget", v("K"))),
  ),

  // --- Continuations ---
  rl(
    "k-seq-ok",
    term("sm", term("res", "success"), v("Budgets"), v("Applied"), term("k-seq", v("B"), v("K"))),
    term("sm", term("eval", v("B")), v("Budgets"), v("Applied"), v("K")),
  ),
  rl(
    "k-seq-fail",
    term("sm", term("res", "failure"), v("Budgets"), v("Applied"), term("k-seq", v("B"), v("K"))),
    term("sm", term("res", "failure"), v("Budgets"), v("Applied"), v("K")),
  ),
  rl(
    "k-orelse-ok",
    term("sm", term("res", "success"), v("Budgets"), v("Applied"), term("k-orelse", v("B"), v("K"))),
    term("sm", term("res", "success"), v("Budgets"), v("Applied"), v("K")),
  ),
  rl(
    "k-orelse-fail",
    term("sm", term("res", "failure"), v("Budgets"), v("Applied"), term("k-orelse", v("B"), v("K"))),
    term("sm", term("eval", v("B")), v("Budgets"), v("Applied"), v("K")),
  ),
  rl(
    "k-try-ok",
    term("sm", term("res", "success"), v("Budgets"), v("Applied"), term("k-try", v("K"))),
    term("sm", term("res", "success"), v("Budgets"), v("Applied"), v("K")),
  ),
  rl(
    "k-try-fail",
    term("sm", term("res", "failure"), v("Budgets"), v("Applied"), term("k-try", v("K"))),
    term("sm", term("res", "success"), v("Budgets"), v("Applied"), v("K")),
  ),
  rl(
    "k-repeat-ok",
    term("sm", term("res", "success"), v("Budgets"), v("Applied"), term("k-repeat", v("A"), v("K"))),
    term("sm", term("eval", term("repeat", v("A"))), v("Budgets"), v("Applied"), v("K")),
  ),
  rl(
    "k-repeat-fail",
    term("sm", term("res", "failure"), v("Budgets"), v("Applied"), term("k-repeat", v("A"), v("K"))),
    term("sm", term("res", "success"), v("Budgets"), v("Applied"), v("K")),
  ),
  rl(
    "k-pop-budget",
    term("sm", term("res", v("Status")), term("cons", v("Head"), v("Rest")), v("Applied"), term("k-pop-budget", v("K"))),
    term("sm", term("res", v("Status")), v("Rest"), v("Applied"), v("K")),
  ),
  rl(
    "k-done",
    term("sm", term("res", v("Status")), v("Budgets"), v("Applied"), term("kDone")),
    term("done", v("Status"), v("Applied")),
  ),
];

// Strategy optimizer rules (meaning-preserving under sufficient top-level fuel for final term + success/failure).
// Intentionally omits `repeat(skip) -> skip` because `repeat(skip)` exhausts fuel instead of succeeding.
// They never rewrite inside a `limit` body: every constructor entered there is charged to that local budget,
// so removing one would change the result. `optimizeStrategy` seals each body in a quote, which rules do not enter.
export const strategyOptimizerRules: readonly RuleTerm[] = [
  rl("opt-seq-skip-left", term("seq", term("skip"), v("S")), v("S")),
  rl("opt-seq-skip-right", term("seq", v("S"), term("skip")), v("S")),
  rl("opt-try-skip", term("try", term("skip")), term("skip")),
  rl("opt-orelse-skip", term("orElse", term("skip"), v("S")), term("skip")),
];

const StrategyMachine = Behavon.createMachine<Term>({
  name: "strategy-machine",
  initial: (input) => input,
  rules: strategyRules,
});

const StrategyOptimizerMachine = Behavon.createMachine<Term>({
  name: "strategy-optimizer",
  initial: (input) => input,
  rules: strategyOptimizerRules,
});

const TargetObjectMachine = Behavon.createMachine<Term>({
  name: "strategy-target",
  initial: (input) => input,
  rules: [],
});

export type StrategyOutcome =
  | { readonly status: "success" | "failure" | "exhausted"; readonly term: Term; readonly appliedCount: number }
  | { readonly status: "error"; readonly term: Term; readonly error: unknown }
  | { readonly status: "driver-limit"; readonly term: Term };

interface StrategyRunnerInput {
  readonly objectRules: readonly RuleTerm[];
  readonly objectInitial: Term;
  readonly strategy: Term;
  readonly topFuel: number;
  readonly driverMaxSteps: number;
  readonly onResult: (outcome: StrategyOutcome) => void;
}

const StrategyRunner: Model<StrategyRunnerInput, undefined> = (input) => {
  const [, targetMachine] = Behavon.useMachine(TargetObjectMachine, input.objectInitial, {
    notify: "manual",
  });
  const targetRef = Behavon.useMemo(() => [targetMachine.get, targetMachine] as const, [targetMachine]);
  const initialState = term(
    "sm",
    term("eval", input.strategy),
    cons(encodeNat(input.topFuel), NIL),
    ZERO,
    term("kDone"),
  );
  const [, strategyMachine] = Behavon.useMachine(StrategyMachine, initialState, {
    modules: { target: targetRef },
    notify: "manual",
  });

  Behavon.useEffect(() => {
    for (const rule of input.objectRules) targetMachine.addRule(rule);
    try {
      const res = strategyMachine.rewrite(input.driverMaxSteps);
      const finalTarget = targetMachine.get().term;
      if (res.status === "limit") {
        input.onResult({ status: "driver-limit", term: finalTarget });
        return;
      }
      const out = res.term;
      if (typeof out === "object" && out !== null && "op" in out && out.op === "done" && "args" in out) {
        const status = out.args[0] as "success" | "failure" | "exhausted";
        const appliedCount = decodeNat(out.args[1]);
        input.onResult({ status, term: finalTarget, appliedCount });
      } else {
        input.onResult({ status: "error", term: finalTarget, error: new Error("Unexpected strategy end state") });
      }
    } catch (error: unknown) {
      input.onResult({ status: "error", term: targetMachine.get().term, error });
    }
  }, [targetMachine, strategyMachine, input]);

  return undefined;
};

export function runStrategy(
  objectRules: readonly RuleTerm[],
  objectInitial: Term,
  strategy: Term,
  options?: { readonly topFuel?: number; readonly driverMaxSteps?: number },
): StrategyOutcome {
  let outcome: StrategyOutcome = { status: "driver-limit", term: objectInitial };
  const instance = Behavon.createModel(StrategyRunner, {
    objectRules,
    objectInitial,
    strategy,
    topFuel: options?.topFuel ?? 50,
    driverMaxSteps: options?.driverMaxSteps ?? 5_000,
    onResult: (res) => {
      outcome = res;
    },
  });
  instance.dispose();
  return outcome;
}

interface OptimizeRunnerInput {
  readonly strategy: Term;
  readonly onResult: (optimized: Term) => void;
}

const StrategyOptimizeRunner: Model<OptimizeRunnerInput, undefined> = (input) => {
  const [, optimizer] = Behavon.useMachine(StrategyOptimizerMachine, input.strategy, { notify: "manual" });
  Behavon.useEffect(() => {
    const res = optimizer.rewrite(200);
    input.onResult(res.term);
  }, [optimizer, input]);
  return undefined;
};

const isCompoundTerm = (value: Term): value is CompoundTerm =>
  typeof value === "object" && value !== null && "op" in value && "args" in value;

/** `limit(N, A)` becomes `limit(N, q(A))`; the quote also covers limits nested in `A`. */
function sealLimitBodies(strategy: Term): Term {
  if (!isCompoundTerm(strategy)) return strategy;
  if (strategy.op === "limit") return term("limit", strategy.args[0], q(strategy.args[1]));
  return term(strategy.op, ...strategy.args.map(sealLimitBodies));
}

function unsealLimitBodies(strategy: Term): Term {
  if (!isCompoundTerm(strategy)) return strategy;
  if (strategy.op === "limit") return term("limit", strategy.args[0], unquote(strategy.args[1]));
  return term(strategy.op, ...strategy.args.map(unsealLimitBodies));
}

export function optimizeStrategy(strategy: Term): Term {
  let optimized: Term = strategy;
  const instance = Behavon.createModel(StrategyOptimizeRunner, {
    strategy: sealLimitBodies(strategy),
    onResult: (res) => {
      optimized = unsealLimitBodies(res);
    },
  });
  instance.dispose();
  return optimized;
}
