import type { BagTerm, Term } from "../../index.js";
import { equalTerms, isBag, isCompound, isNative, isQuote, isVar, makeBag } from "./terms.js";

export type Bindings = ReadonlyMap<string, Term>;

export interface BagMatch {
  readonly bindings: Bindings;
  /** Positions of the subject bag occurrences this match consumes, ascending. */
  readonly consumed: readonly number[];
}

export interface TopMatch {
  readonly bindings: Bindings;
  readonly consumed?: readonly number[];
  readonly rest?: readonly Term[];
}

function bind(bindings: Bindings, name: string, value: Term): Bindings | undefined {
  const existing = bindings.get(name);
  if (bindings.has(name)) return equalTerms(existing, value) ? bindings : undefined;
  const next = new Map(bindings);
  next.set(name, value);
  return next;
}

/** Index combinations of the given size, in lexicographic order of position. */
function* combinations(pool: readonly number[], size: number, start = 0): Generator<number[]> {
  if (size === 0) {
    yield [];
    return;
  }
  for (let index = start; index <= pool.length - size; index += 1) {
    for (const tail of combinations(pool, size - 1, index + 1)) yield [pool[index], ...tail];
  }
}

/**
 * Matches a bag pattern against a bag subject.
 * Elements that are not variables are matched first, in pattern order, against subject occurrences in stored order.
 * Variables that sit directly in the pattern then bind non-empty sub-multisets, smallest first.
 * In `exact` mode every subject occurrence has to be consumed.
 */
export function* matchBag(
  pattern: BagTerm,
  subject: BagTerm,
  bindings: Bindings,
  exact: boolean,
): Generator<BagMatch> {
  const elements = pattern.items.filter((item) => !isVar(item));
  const variables = pattern.items.filter(isVar);
  const items = subject.items;
  const used = new Array<boolean>(items.length).fill(false);

  function* matchVariables(position: number, current: Bindings): Generator<BagMatch> {
    const free: number[] = [];
    for (let index = 0; index < items.length; index += 1) if (!used[index]) free.push(index);
    if (position === variables.length) {
      if (exact && free.length > 0) return;
      const consumed: number[] = [];
      for (let index = 0; index < items.length; index += 1) if (used[index]) consumed.push(index);
      yield { bindings: current, consumed };
      return;
    }
    const name = variables[position].var;
    const take = function* (chosen: readonly number[], next: Bindings): Generator<BagMatch> {
      for (const index of chosen) used[index] = true;
      yield* matchVariables(position + 1, next);
      for (const index of chosen) used[index] = false;
    };
    if (current.has(name)) {
      const bound = current.get(name);
      const wanted = isBag(bound) ? bound.items : [bound];
      const chosen: number[] = [];
      for (const item of wanted) {
        const index = free.find((candidate) => !chosen.includes(candidate) && equalTerms(item, items[candidate]));
        if (index === undefined) return;
        chosen.push(index);
      }
      yield* take(chosen, current);
      return;
    }
    // In exact mode the last variable has to take everything that is left.
    const takeAll = exact && position === variables.length - 1;
    for (let size = takeAll ? Math.max(free.length, 1) : 1; size <= free.length; size += 1) {
      for (const chosen of combinations(free, size)) {
        const value = chosen.length === 1 ? items[chosen[0]] : makeBag(chosen.map((index) => items[index]));
        const next = new Map(current);
        next.set(name, value);
        yield* take(chosen, next);
      }
    }
  }

  function* matchElements(position: number, current: Bindings): Generator<BagMatch> {
    if (position === elements.length) {
      yield* matchVariables(0, current);
      return;
    }
    for (let index = 0; index < items.length; index += 1) {
      if (used[index]) continue;
      for (const next of matchTerm(elements[position], items[index], current)) {
        used[index] = true;
        yield* matchElements(position + 1, next);
        used[index] = false;
      }
    }
  }

  if (elements.length > items.length) return;
  yield* matchElements(0, bindings);
}

const singleMatchPatterns = new WeakMap<object, boolean>();

/**
 * Whether a pattern can match a subject in at most one way: it has no bag below it. Only bag patterns
 * enumerate several matches; everything else either matches or does not.
 */
export function matchesAtMostOnce(pattern: Term): boolean {
  if (isVar(pattern)) return true;
  if (isBag(pattern)) return false;
  if (isQuote(pattern) || isNative(pattern) || !isCompound(pattern)) return true;
  const cached = singleMatchPatterns.get(pattern);
  if (cached !== undefined) return cached;
  const result = pattern.args.every(matchesAtMostOnce);
  singleMatchPatterns.set(pattern, result);
  return result;
}

/**
 * The single match of a pattern without bags, written into `bindings` in the same left-to-right order as
 * `matchTerm`. Returns false when there is none; `bindings` is then to be discarded.
 */
function matchOnce(pattern: Term, subject: Term, bindings: Map<string, Term>): boolean {
  if (isVar(pattern)) {
    if (bindings.has(pattern.var)) return equalTerms(bindings.get(pattern.var), subject);
    bindings.set(pattern.var, subject);
    return true;
  }
  if (isQuote(pattern) || isNative(pattern) || !isCompound(pattern)) return equalTerms(pattern, subject);
  if (!isCompound(subject) || subject.op !== pattern.op || subject.args.length !== pattern.args.length) return false;
  for (let index = 0; index < pattern.args.length; index += 1) {
    if (!matchOnce(pattern.args[index], subject.args[index], bindings)) return false;
  }
  return true;
}

/**
 * The single match of a pattern for which `matchesAtMostOnce` holds, or undefined. Gives the same bindings
 * as the one match `matchTerm` and `matchTop` would enumerate.
 */
export function matchSingle(pattern: Term, subject: Term): Bindings | undefined {
  if (isCompound(pattern) && !isQuote(pattern)) {
    if (!isCompound(subject) || subject.op !== pattern.op || subject.args.length !== pattern.args.length) return undefined;
  }
  const bindings = new Map<string, Term>();
  return matchOnce(pattern, subject, bindings) ? bindings : undefined;
}

/** Matches a pattern against a whole term. A bag pattern below the top has to match its whole subject bag. */
export function* matchTerm(pattern: Term, subject: Term, bindings: Bindings): Generator<Bindings> {
  if (isCompound(pattern) && !isQuote(pattern) && matchesAtMostOnce(pattern)) {
    // Fails fast on the outer shape before copying the bindings.
    if (!isCompound(subject) || subject.op !== pattern.op || subject.args.length !== pattern.args.length) return;
    const next = new Map(bindings);
    if (matchOnce(pattern, subject, next)) yield next;
    return;
  }
  if (isVar(pattern)) {
    const next = bind(bindings, pattern.var, subject);
    if (next !== undefined) yield next;
    return;
  }
  if (isBag(pattern)) {
    if (!isBag(subject)) return;
    for (const match of matchBag(pattern, subject, bindings, true)) yield match.bindings;
    return;
  }
  if (isQuote(pattern) || isNative(pattern) || !isCompound(pattern)) {
    // A quote is compared as data: variables inside it are not pattern variables.
    if (equalTerms(pattern, subject)) yield bindings;
    return;
  }
  if (!isCompound(subject) || subject.op !== pattern.op || subject.args.length !== pattern.args.length) return;
  function* matchArgs(position: number, current: Bindings): Generator<Bindings> {
    if (position === (pattern as { args: readonly Term[] }).args.length) {
      yield current;
      return;
    }
    const patternArg = (pattern as { args: readonly Term[] }).args[position];
    const subjectArg = (subject as { args: readonly Term[] }).args[position];
    for (const next of matchTerm(patternArg, subjectArg, current)) yield* matchArgs(position + 1, next);
  }
  yield* matchArgs(0, bindings);
}

/**
 * Matches a rule's left-hand side at the position where the rule is applied.
 * Only here a bag pattern matches part of the subject bag; what it does not consume is returned as `rest`.
 */
export function* matchTop(lhs: Term, subject: Term): Generator<TopMatch> {
  const empty: Bindings = new Map();
  if (isBag(lhs)) {
    if (!isBag(subject)) return;
    for (const match of matchBag(lhs, subject, empty, false)) {
      const consumed = new Set(match.consumed);
      yield {
        bindings: match.bindings,
        consumed: match.consumed,
        rest: subject.items.filter((_, index) => !consumed.has(index)),
      };
    }
    return;
  }
  for (const bindings of matchTerm(lhs, subject, empty)) yield { bindings };
}
