import Behavon, { type RuleTerm, type Term, rl, term, v } from "behavon";
import { NIL } from "./ast";
import { runLolliQuery, type LolliMachineDefinition, type QueryRunner } from "./lolli";
import { lolliRules } from "./semantics";

/**
 * Deliberately broken interpreters (mutants) for checking the checks. Each mutant replaces one rule of the
 * interpreter with a wrong one; a check that passes on the real interpreter should fail on a mutant. A mutant
 * that no check catches shows a gap in the checks, not a proof that the mutant is right.
 */

export interface InterpreterMutant {
  readonly id: string;
  /** The rule replaced. */
  readonly rule: string;
  /** What the broken rule does wrong. */
  readonly fault: string;
  readonly rules: readonly RuleTerm[];
  readonly machine: LolliMachineDefinition;
}

// Rule parts shared by the replacements, written as in semantics.ts.
const ls = (state: Term, k: Term) => term("ls", state, k, v("F"), v("P"), v("Ans"));
const solve = (goal: Term, delta: Term) => term("solve", goal, v("G"), delta, v("S"), v("Cont"), v("Lvl"), v("Sup"));
const proved = () => term("proved", v("G"), v("S"), v("Cont"), v("Lvl"), v("Sup"));

function replacing(label: string, replacement: RuleTerm): RuleTerm[] {
  const index = lolliRules.findIndex((rule) => rule.args[0] === label);
  if (index < 0 || lolliRules.findIndex((rule, at) => at > index && rule.args[0] === label) >= 0) {
    throw new Error(`Expected exactly one rule ${label}`);
  }
  return lolliRules.map((rule, at) => (at === index ? replacement : rule));
}

interface MutantSpec {
  readonly id: string;
  readonly rule: string;
  readonly fault: string;
  readonly rules: readonly RuleTerm[];
}

function mutant(id: string, rule: string, fault: string, replacement: RuleTerm): MutantSpec {
  return { id, rule, fault, rules: replacing(rule, replacement) };
}

const SPECS = [
  mutant(
    "one-ignores-leftover",
    "goal-one-fail",
    "1 succeeds even when linear facts are left over",
    rl("goal-one-fail", ls(solve(term("gOne"), v("D")), term("kTop")), ls(proved(), term("kTop"))),
  ),
  mutant(
    "top-always-fails",
    "goal-top",
    "⊤ never succeeds",
    rl("goal-top", ls(solve(term("gTop"), v("D")), term("kTop")), ls(term("nextBranch"), term("kTop"))),
  ),
  mutant(
    "with-second-gets-nothing",
    "goal-with",
    "the right side of & gets an empty linear context instead of the same one",
    rl(
      "goal-with",
      ls(solve(term("gWith", v("A"), v("B")), v("D")), term("kTop")),
      ls(term("solve", v("A"), v("G"), v("D"), v("S"), term("cSecond", v("B"), NIL, v("Cont")), v("Lvl"), v("Sup")), term("kTop")),
    ),
  ),
  mutant(
    "plus-left-only",
    "goal-plus",
    "⊕ tries only its left side",
    rl(
      "goal-plus",
      ls(solve(term("gPlus", v("A"), v("B")), v("D")), term("kTop")),
      ls(term("enqueue", term("cons", term("branch", v("A"), v("G"), v("D"), v("S"), v("Cont"), v("Lvl"), v("Sup")), NIL)), term("kTop")),
    ),
  ),
  mutant(
    "bang-allows-linear",
    "goal-bang-fail",
    "! accepts a nonempty linear context",
    rl("goal-bang-fail", ls(solve(term("gBang", v("A")), v("D")), term("kTop")), ls(solve(v("A"), v("D")), term("kTop"))),
  ),
  mutant(
    "fact-ignores-leftover",
    "focus-fact-nonempty",
    "a fact closes its branch even when linear facts are left over",
    rl(
      "focus-fact-nonempty",
      ls(solve(term("gFocus", term("cFact", v("Head")), v("Target")), v("D")), term("kTop")),
      ls(term("unifyAtom", v("Head"), v("Target"), v("S"), v("Sup")), term("k-fact-unified", v("G"), v("Cont"), v("Lvl"), v("Sup"))),
    ),
  ),
  mutant(
    "linear-fact-kept",
    "pick-lin-rest-done",
    "a linear fact stays in the linear context after it is used",
    rl(
      "pick-lin-rest-done",
      ls(term("list", v("RestD")), term("k-pick-rest", v("H"), v("T"), v("Pref"), v("K"))),
      ls(term("pickLinear", v("T"), term("cons", v("H"), v("Pref"))), term("k-pick-join", term("pick", v("H"), term("cons", v("H"), v("RestD"))), v("K"))),
    ),
  ),
  mutant(
    "lin-imp-persistent",
    "decomp-other",
    "the assumption of ⊸ goes to the persistent context",
    rl(
      "decomp-other",
      ls(term("decompD", v("DClause"), v("G"), v("D")), v("K")),
      ls(term("decompRes", term("cons", v("DClause"), v("G")), v("D")), v("K")),
    ),
  ),
  mutant(
    "int-imp-linear",
    "goal-int-imp",
    "the assumption of ⇒ goes to the linear context",
    rl(
      "goal-int-imp",
      ls(solve(term("gIntImp", v("R"), v("Body")), v("D")), term("kTop")),
      ls(term("solve", v("Body"), v("G"), term("cons", v("R"), v("D")), v("S"), term("cRestoreGamma", v("G"), v("Cont")), v("Lvl"), v("Sup")), term("kTop")),
    ),
  ),
  mutant(
    "no-occurs-check",
    "chk-var-occurs",
    "a variable may be bound to a term containing itself",
    rl(
      "chk-var-occurs",
      ls(term("bool", true), term("k-chk-var-occ", v("Oid"), v("OLvl"), v("MaxL"), v("S"), v("Sup"), v("K"))),
      ls(term("chkOk", v("S"), v("Sup")), v("K")),
    ),
  ),
  mutant(
    "eigen-escape",
    "chk-rigid-fail",
    "a variable may be bound to an eigenconstant created after it",
    rl("chk-rigid-fail", ls(term("bool", false), term("k-chk-rigid", v("S"), v("Sup"), v("K"))), ls(term("chkOk", v("S"), v("Sup")), v("K"))),
  ),
  mutant(
    "constants-all-equal",
    "eq-atom-diff",
    "two different names compare equal",
    rl("eq-atom-diff", ls(term("eqAtom", v("A"), v("B")), v("K")), ls(term("bool", true), v("K"))),
  ),
] as const satisfies readonly MutantSpec[];

// One machine per mutant, declared at module scope as machine definitions must be.
const OneIgnoresLeftoverMachine = Behavon.createMachine<Term>({ name: "lolli-mutant-one-ignores-leftover", initial: (input) => input, rules: SPECS[0].rules });
const TopAlwaysFailsMachine = Behavon.createMachine<Term>({ name: "lolli-mutant-top-always-fails", initial: (input) => input, rules: SPECS[1].rules });
const WithSecondGetsNothingMachine = Behavon.createMachine<Term>({ name: "lolli-mutant-with-second-gets-nothing", initial: (input) => input, rules: SPECS[2].rules });
const PlusLeftOnlyMachine = Behavon.createMachine<Term>({ name: "lolli-mutant-plus-left-only", initial: (input) => input, rules: SPECS[3].rules });
const BangAllowsLinearMachine = Behavon.createMachine<Term>({ name: "lolli-mutant-bang-allows-linear", initial: (input) => input, rules: SPECS[4].rules });
const FactIgnoresLeftoverMachine = Behavon.createMachine<Term>({ name: "lolli-mutant-fact-ignores-leftover", initial: (input) => input, rules: SPECS[5].rules });
const LinearFactKeptMachine = Behavon.createMachine<Term>({ name: "lolli-mutant-linear-fact-kept", initial: (input) => input, rules: SPECS[6].rules });
const LinImpPersistentMachine = Behavon.createMachine<Term>({ name: "lolli-mutant-lin-imp-persistent", initial: (input) => input, rules: SPECS[7].rules });
const IntImpLinearMachine = Behavon.createMachine<Term>({ name: "lolli-mutant-int-imp-linear", initial: (input) => input, rules: SPECS[8].rules });
const NoOccursCheckMachine = Behavon.createMachine<Term>({ name: "lolli-mutant-no-occurs-check", initial: (input) => input, rules: SPECS[9].rules });
const EigenEscapeMachine = Behavon.createMachine<Term>({ name: "lolli-mutant-eigen-escape", initial: (input) => input, rules: SPECS[10].rules });
const ConstantsAllEqualMachine = Behavon.createMachine<Term>({ name: "lolli-mutant-constants-all-equal", initial: (input) => input, rules: SPECS[11].rules });
const MACHINES: readonly LolliMachineDefinition[] = [OneIgnoresLeftoverMachine, TopAlwaysFailsMachine, WithSecondGetsNothingMachine, PlusLeftOnlyMachine, BangAllowsLinearMachine, FactIgnoresLeftoverMachine, LinearFactKeptMachine, LinImpPersistentMachine, IntImpLinearMachine, NoOccursCheckMachine, EigenEscapeMachine, ConstantsAllEqualMachine];

if (MACHINES.length !== SPECS.length) throw new Error("Declare one machine per mutant, in the order of SPECS.");
export const INTERPRETER_MUTANTS: readonly InterpreterMutant[] = SPECS.map((spec, index) => ({ ...spec, machine: MACHINES[index] }));

const runners = new WeakMap<InterpreterMutant, QueryRunner>();

/** Runs queries with the mutant's rules instead of the interpreter's. */
export function mutantRunner(target: InterpreterMutant): QueryRunner {
  let runner = runners.get(target);
  if (runner === undefined) {
    const machine = target.machine;
    runner = (query) => runLolliQuery(query, { machine });
    runners.set(target, runner);
  }
  return runner;
}
