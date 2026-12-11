import { type Term } from "behavon";
import { cClause, cFact, cForall, gAtom, gBang, gExists, gForall, gIntImp, gLinImp, gOne, gPlus, gTensor, gTop, gWith, lBVar, lConst, lVar } from "./ast";
import { canonicalAnswer } from "./first-order-oracle";
import { resolveTerm, runLolliQuery, type QueryRunner } from "./lolli";
import {
  atom,
  createRng,
  fact,
  genDeltaNames,
  genGamma,
  genGoal,
  genTensorOfAtoms,
  multiset,
  type Rng,
} from "./property-generators";

/**
 * Plan section 10.2: properties of linear logic checked on generated queries. Each property draws its cases
 * from its own seeded generator (the run seed plus the property's offset), so a failure is reproduced by the
 * seed. A pass is not a proof of correctness. "IO equivalence" does not apply: the interpreter has no I/O
 * optimization. The property tests and the lolli-verification example run these same checks.
 */

export type LolliPropertyId =
  | "exchange"
  | "multiplicity"
  | "linear-use"
  | "persistent-use"
  | "tensor-split"
  | "additive-sharing"
  | "scope"
  | "failure-isolation"
  | "bang"
  | "alpha-invariance";

export interface LolliProperty {
  readonly id: LolliPropertyId;
  readonly name: string;
  /** Added to the run seed to get this property's generator seed. */
  readonly offset: number;
  /** Checks one generated case with `run`; throws `PropertyViolation` when the property does not hold. */
  readonly checkCase: (rng: Rng, run: QueryRunner) => void;
}

export class PropertyViolation extends Error {}

export interface PropertyCheckResult {
  readonly id: LolliPropertyId;
  /** The generator seed: run seed + offset. */
  readonly seed: number;
  /** Cases checked, the failing one included. */
  readonly cases: number;
  readonly failure?: { readonly caseIndex: number; readonly detail: string };
}

function provesWith(run: QueryRunner): (gamma: readonly Term[], delta: readonly Term[], goal: Term) => boolean {
  return (gamma, delta, goal) => {
    const result = run({ persistent: gamma, linear: delta, goal, maxSteps: 200_000 });
    if (result.status !== "exhausted") throw new Error(`query did not finish: ${result.status}`);
    return result.provable;
  };
}

const facts = (names: readonly string[]): Term[] => names.map(fact);

function check(condition: boolean, detail: () => string): void {
  if (!condition) throw new PropertyViolation(detail());
}

const X = lVar(0);

// Failure isolation, first-order part: the answers of G1 ⊕ G2 are those of G1 together with those of G2.
const isolationGamma = [cFact(gAtom("p", lConst("a"))), cFact(gAtom("p", lConst("b"))), cFact(gAtom("q", lConst("b")))];
const isolationParts = [gAtom("p", X), gAtom("q", X), gTensor(gAtom("p", X), gAtom("q", X)), gAtom("q", lConst("a"))];

function answersOfX(run: QueryRunner, gamma: readonly Term[], goal: Term): string[] {
  const result = run({ persistent: gamma, linear: [], goal });
  if (result.status !== "exhausted") throw new Error(`query did not finish: ${result.status}`);
  return [...new Set(result.answers.map((ans) => canonicalAnswer([resolveTerm(X, ans)])))].sort();
}

// Alpha invariance: goals and programs written with binder names chosen by the generator.
function buildAlpha(y: string, x: string, z: string) {
  return {
    gamma: [cForall(z, cFact(gAtom("eq", lBVar(z), lBVar(z)))), cForall(z, cClause(gAtom("r", lBVar(z)), gAtom("eq", lBVar(z), lConst("a"))))],
    goals: [
      gExists(y, gAtom("eq", X, lBVar(y))),
      gForall(x, gExists(y, gAtom("eq", lBVar(x), lBVar(y)))),
      gExists(y, gForall(x, gAtom("eq", lBVar(x), lBVar(y)))),
      gTensor(gAtom("r", X), gExists(y, gAtom("eq", lBVar(y), X))),
      gForall(x, gAtom("eq", X, lBVar(x))),
    ],
  };
}
const alphaBase = new WeakMap<QueryRunner, string[][]>();
function alphaBaseAnswers(run: QueryRunner): string[][] {
  let answers = alphaBase.get(run);
  if (answers === undefined) {
    const base = buildAlpha("y", "x", "Z");
    answers = base.goals.map((goal) => answersOfX(run, base.gamma, goal));
    alphaBase.set(run, answers);
  }
  return answers;
}

export const LOLLI_PROPERTIES: readonly LolliProperty[] = [
  {
    id: "exchange",
    name: "Exchange: the order of the linear and persistent contexts does not matter",
    offset: 1,
    checkCase(rng, run) {
      const proves = provesWith(run);
      const gamma = genGamma(rng);
      const delta = facts(genDeltaNames(rng, 3));
      const goal = genGoal(rng, 3);
      const expected = proves(gamma, delta, goal);
      check(proves(rng.shuffle(gamma), rng.shuffle(delta), goal) === expected, () => "shuffled contexts changed the result");
    },
  },
  {
    id: "multiplicity",
    name: "Multiplicity: two copies of a resource differ from one",
    offset: 2,
    checkCase(rng, run) {
      const proves = provesWith(run);
      const have = rng.int(4);
      const want = 1 + rng.int(3);
      let goal = atom("a");
      for (let count = 1; count < want; count += 1) goal = gTensor(goal, atom("a"));
      check(proves([], facts(Array(have).fill("a")), goal) === (have === want), () => `Δ = ${have}×a, goal = ${want}×a`);
    },
  },
  {
    id: "linear-use",
    name: "Linear use: a tensor of atoms uses exactly the linear facts, and ⊤ is the only way to erase",
    offset: 3,
    checkCase(rng, run) {
      const proves = provesWith(run);
      const { goal, atoms } = genTensorOfAtoms(rng, 1 + rng.int(3));
      const delta = genDeltaNames(rng, 4);
      check(
        proves([], facts(delta), goal) === (multiset(delta) === multiset(atoms)),
        () => `Δ = {${multiset(delta)}}, goal atoms = {${multiset(atoms)}}`,
      );
      // goal ⊗ ⊤ succeeds exactly when the goal's atoms are a sub-multiset of Δ.
      const remaining = [...delta];
      const fits = atoms.every((name) => {
        const index = remaining.indexOf(name);
        if (index < 0) return false;
        remaining.splice(index, 1);
        return true;
      });
      check(proves([], facts(delta), gTensor(goal, gTop())) === fits, () => `with ⊤: Δ = {${multiset(delta)}}, goal atoms = {${multiset(atoms)}}`);
    },
  },
  {
    id: "persistent-use",
    name: "Persistent use: a persistent clause may be left unused or used many times",
    offset: 4,
    checkCase(rng, run) {
      const proves = provesWith(run);
      const gamma = genGamma(rng);
      const delta = facts(genDeltaNames(rng, 2));
      const goal = genGoal(rng, 3);
      const withA = [...gamma, fact("a")];
      if (proves(gamma, delta, goal)) check(proves(withA, delta, goal), () => "adding persistent a broke a proof");
      if (proves(withA, delta, goal)) {
        check(proves(withA, delta, gTensor(goal, gTensor(atom("a"), atom("a")))), () => "persistent a was not reusable");
      }
    },
  },
  {
    id: "tensor-split",
    name: "Tensor split: G1 ⊗ G2 holds exactly when Δ splits into parts proving each",
    offset: 5,
    checkCase(rng, run) {
      const proves = provesWith(run);
      const gamma = genGamma(rng);
      const names = genDeltaNames(rng, 3);
      const g1 = genGoal(rng, 2);
      const g2 = genGoal(rng, 2);
      let someSplit = false;
      for (let mask = 0; mask < 1 << names.length && !someSplit; mask += 1) {
        const left = names.filter((_, index) => (mask & (1 << index)) !== 0);
        const right = names.filter((_, index) => (mask & (1 << index)) === 0);
        someSplit = proves(gamma, facts(left), g1) && proves(gamma, facts(right), g2);
      }
      check(proves(gamma, facts(names), gTensor(g1, g2)) === someSplit, () => `Δ = {${multiset(names)}}`);
    },
  },
  {
    id: "additive-sharing",
    name: "Additive sharing: G1 & G2 gives the same linear context to both",
    offset: 6,
    checkCase(rng, run) {
      const proves = provesWith(run);
      const gamma = genGamma(rng);
      const delta = facts(genDeltaNames(rng, 3));
      const g1 = genGoal(rng, 2);
      const g2 = genGoal(rng, 2);
      check(
        proves(gamma, delta, gWith(g1, g2)) === (proves(gamma, delta, g1) && proves(gamma, delta, g2)),
        () => "G1 & G2 differs from G1 and G2",
      );
    },
  },
  {
    id: "scope",
    name: "Scope: an assumption holds only inside its implication",
    offset: 7,
    checkCase(rng, run) {
      const proves = provesWith(run);
      const gamma = genGamma(rng);
      const names = genDeltaNames(rng, 2);
      const goal = genGoal(rng, 2);
      check(proves(gamma, facts(names), gLinImp(fact("a"), goal)) === proves(gamma, facts([...names, "a"]), goal), () => "a ⊸ G");
      check(proves(gamma, facts(names), gIntImp(fact("a"), goal)) === proves([...gamma, fact("a")], facts(names), goal), () => "a ⇒ G");
      // The assumption of (a ⇒ 1) does not reach G beside it.
      check(proves(gamma, facts(names), gTensor(gIntImp(fact("a"), gOne()), goal)) === proves(gamma, facts(names), goal), () => "(a ⇒ 1) ⊗ G");
    },
  },
  {
    id: "failure-isolation",
    name: "Failure isolation: a failed alternative leaves no resources or bindings behind",
    offset: 8,
    checkCase(rng, run) {
      const proves = provesWith(run);
      const gamma = genGamma(rng);
      const delta = facts(genDeltaNames(rng, 3));
      const g1 = genGoal(rng, 2);
      const g2 = genGoal(rng, 2);
      check(proves(gamma, delta, gPlus(g1, g2)) === (proves(gamma, delta, g1) || proves(gamma, delta, g2)), () => "G1 ⊕ G2");
      const p1 = rng.pick(isolationParts);
      const p2 = rng.pick(isolationParts);
      const union = [...new Set([...answersOfX(run, isolationGamma, p1), ...answersOfX(run, isolationGamma, p2)])].sort();
      check(JSON.stringify(answersOfX(run, isolationGamma, gPlus(p1, p2))) === JSON.stringify(union), () => "answers of G1 ⊕ G2");
    },
  },
  {
    id: "bang",
    name: "Bang: !G holds exactly when Δ is empty and G holds with an empty Δ",
    offset: 9,
    checkCase(rng, run) {
      const proves = provesWith(run);
      const gamma = genGamma(rng);
      const names = genDeltaNames(rng, 2);
      const goal = genGoal(rng, 2);
      const expected = names.length === 0 && proves(gamma, [], goal);
      check(proves(gamma, facts(names), gBang(goal)) === expected, () => `Δ = {${multiset(names)}}, !G`);
    },
  },
  {
    id: "alpha-invariance",
    name: "Alpha invariance: renaming bound variables keeps the answers",
    offset: 10,
    checkCase(rng, run) {
      const base = alphaBaseAnswers(run);
      check(base.some((list) => list.length > 0), () => "the base goals have no answers to compare");
      const names = ["y", "x", "Z", "w", "v", "U"];
      const [y, x, z] = rng.shuffle(names).map((name) => `${name}${rng.int(3)}`);
      if (y === x) return;
      const renamed = buildAlpha(y, x, z);
      renamed.goals.forEach((goal, index) => {
        check(JSON.stringify(answersOfX(run, renamed.gamma, goal)) === JSON.stringify(base[index]), () => `goal ${index} with y=${y}, x=${x}, Z=${z}`);
      });
    },
  },
];

/**
 * Checks `property` on `cases` cases generated from `runSeed + property.offset`; stops at the first failure.
 * `run` runs the queries: the interpreter's own rules by default.
 */
export function checkLolliProperty(
  property: LolliProperty,
  runSeed: number,
  cases: number,
  run: QueryRunner = runLolliQuery,
): PropertyCheckResult {
  const seed = runSeed + property.offset;
  const rng = createRng(seed);
  for (let index = 0; index < cases; index += 1) {
    try {
      property.checkCase(rng, run);
    } catch (error: unknown) {
      const detail = error instanceof Error ? error.message : String(error);
      return { id: property.id, seed, cases: index + 1, failure: { caseIndex: index, detail } };
    }
  }
  return { id: property.id, seed, cases };
}
