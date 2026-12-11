import { type Term } from "behavon";
import { cClause, cFact, gAtom, gBang, gOne, gPlus, gTensor, gTop, gWith } from "./ast";

/**
 * Seeded generators for the property checks (plan section 10.2). No dependency: a small deterministic PRNG,
 * so a failing case is reproduced by its seed.
 */

/** The default seed of the property checks, used by the tests and the lolli-verification example. */
export const DEFAULT_PROPERTY_SEED = 20261211;

export interface Rng {
  /** A float in [0, 1). */
  next(): number;
  /** An integer in [0, bound). */
  int(bound: number): number;
  pick<T>(items: readonly T[]): T;
  shuffle<T>(items: readonly T[]): T[];
}

/** mulberry32. */
export function createRng(seed: number): Rng {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (bound: number): number => Math.floor(next() * bound);
  return {
    next,
    int,
    pick: (items) => items[int(items.length)],
    shuffle: (items) => {
      const copy = [...items];
      for (let index = copy.length - 1; index > 0; index -= 1) {
        const other = int(index + 1);
        [copy[index], copy[other]] = [copy[other], copy[index]];
      }
      return copy;
    },
  };
}

export const ATOMS = ["a", "b"] as const;
export type AtomName = (typeof ATOMS)[number];

export const atom = (name: string): Term => gAtom(name);
export const fact = (name: string): Term => cFact(gAtom(name));

/** A propositional goal of at most `depth` connectives over `a`, `b`, `1`, `⊤`, `⊗`, `&`, `⊕`, `!`. */
export function genGoal(rng: Rng, depth: number): Term {
  if (depth <= 0 || rng.next() < 0.3) {
    const leaf = rng.int(10);
    if (leaf < 4) return atom("a");
    if (leaf < 8) return atom("b");
    return leaf === 8 ? gOne() : gTop();
  }
  const kind = rng.int(7);
  if (kind === 6) return gBang(genGoal(rng, depth - 1));
  const left = genGoal(rng, depth - 1);
  const right = genGoal(rng, depth - 1);
  if (kind < 3) return gTensor(left, right);
  if (kind < 5) return gWith(left, right);
  return gPlus(left, right);
}

/** A goal made only of atoms joined by `⊗`, with its atoms in order. */
export function genTensorOfAtoms(rng: Rng, count: number): { readonly goal: Term; readonly atoms: AtomName[] } {
  const atoms = Array.from({ length: count }, () => rng.pick(ATOMS));
  let goal = atom(atoms[0]);
  for (const name of atoms.slice(1)) goal = gTensor(goal, atom(name));
  return { goal, atoms };
}

/** A linear context of 0 to `max` facts over `a`, `b`, as names. */
export function genDeltaNames(rng: Rng, max: number): AtomName[] {
  return Array.from({ length: rng.int(max + 1) }, () => rng.pick(ATOMS));
}

/** A persistent context: a subset of `a`, `b :- a`. Non-recursive, so every query terminates. */
export function genGamma(rng: Rng): Term[] {
  const gamma: Term[] = [];
  if (rng.next() < 0.4) gamma.push(fact("a"));
  if (rng.next() < 0.4) gamma.push(cClause(gAtom("b"), atom("a")));
  return gamma;
}

/** Text of a multiset of atom names, for comparing contexts. */
export const multiset = (names: readonly string[]): string => [...names].sort().join(",");
