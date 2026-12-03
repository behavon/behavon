import type { MachineModules, MachineStrategy, MatchCandidate, Term } from "../../index.js";
import { instantiate, type MetaExecutor } from "./instantiate.js";
import { matchTop } from "./match.js";
import type { ParsedRule } from "./rules.js";
import { isBag, isCompound, isQuote, makeBag, makeReserved } from "./terms.js";

export interface Candidate extends MatchCandidate {
  readonly rule: ParsedRule;
}

function* positions(term: Term, path: readonly number[]): Generator<readonly [Term, readonly number[]]> {
  yield [term, path];
  // A quote is a boundary: ordinary transitions do not look inside it.
  if (isQuote(term)) return;
  const children = isBag(term) ? term.items : isCompound(term) ? term.args : undefined;
  if (children === undefined) return;
  for (let index = 0; index < children.length; index += 1) yield* positions(children[index], [...path, index]);
}

function holds(rule: ParsedRule, candidate: MatchCandidate, modules: MachineModules): boolean {
  if (rule.condition === undefined) return true;
  const result: unknown = rule.condition(candidate.bindings, modules);
  if (typeof result !== "boolean") {
    throw new Error(`Behavon machine rule '${rule.label}' condition must return a boolean synchronously`);
  }
  return result;
}

/**
 * Applicable candidates in the fixed default order: position (root first, depth first), then rule order,
 * then the matcher's enumeration order. Candidates are produced lazily.
 */
export function* candidates(
  term: Term,
  rules: readonly ParsedRule[],
  modules: MachineModules,
): Generator<Candidate> {
  for (const [subject, path] of positions(term, [])) {
    for (const rule of rules) {
      for (const match of matchTop(rule.lhs, subject)) {
        const candidate: Candidate = Object.freeze({ ruleLabel: rule.label, path, rule, ...match });
        if (holds(rule, candidate, modules)) yield candidate;
      }
    }
  }
}

export function selectCandidate(
  available: Generator<Candidate>,
  strategy: MachineStrategy | undefined,
): Candidate | undefined {
  if (strategy === undefined) {
    const first = available.next();
    return first.done === true ? undefined : first.value;
  }
  const all = [...available];
  if (all.length === 0) return undefined;
  const index: unknown = strategy(all);
  if (typeof index !== "number" || !Number.isInteger(index) || index < 0 || index >= all.length) {
    throw new Error("Behavon machine strategy must return the index of one of the given candidates");
  }
  return all[index];
}

function replaceAt(term: Term, path: readonly number[], depth: number, replacement: Term): Term {
  if (depth === path.length) return replacement;
  const index = path[depth];
  if (isBag(term)) {
    return makeBag(term.items.map((item, position) => position === index ? replaceAt(item, path, depth + 1, replacement) : item));
  }
  if (isCompound(term)) {
    return makeReserved(
      term.op,
      term.args.map((arg, position) => position === index ? replaceAt(arg, path, depth + 1, replacement) : arg),
    );
  }
  throw new Error("Behavon machine candidate path does not address a position of the term");
}

/** Builds the term that results from applying the selected candidate. Does not change `term`. */
export function applyCandidate(term: Term, candidate: Candidate, executeMeta?: MetaExecutor): Term {
  const produced = instantiate(candidate.rule.rhs, candidate.bindings, executeMeta);
  const replacement = candidate.rest === undefined ? produced : makeBag([produced, ...candidate.rest]);
  return replaceAt(term, candidate.path, 0, replacement);
}
