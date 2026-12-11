import { type Term, term } from "behavon";
import { arrayFromList, decodeNat, isCompound, listFromArray, lVar } from "./ast";

/**
 * Independent exact-context first-order Lolli reference oracle (plan sections 8 and 10.1). The stage C tests
 * and the lolli-verification example compare the interpreter with it.
 *
 * It shares no matching, splitting, unification, or search code with the term-rewriting interpreter. Plain
 * recursion over immutable states enumerates every proof; each proof's substitution is projected onto the
 * query variables. Eigenconstant escape is prevented by creation order rather than by the interpreter's
 * levels: a logic variable may only be bound to a term whose eigenconstants were created before it, and a
 * variable bound inside such a term inherits that limit.
 */

interface OracleState {
  readonly subst: ReadonlyMap<string, Term>;
  /** For each logic variable, how many eigenconstants existed when it was created (after inheritance). */
  readonly limit: ReadonlyMap<string, number>;
  readonly eigenCount: number;
  readonly varCount: number;
}

const freshVar = (state: OracleState): [Term, OracleState] => {
  const node = term("oracleVar", state.varCount);
  const limit = new Map(state.limit);
  limit.set(`v${state.varCount}`, state.eigenCount);
  return [node, { ...state, limit, varCount: state.varCount + 1 }];
};

const freshEigen = (state: OracleState): [Term, OracleState] => [
  term("oracleEigen", state.eigenCount),
  { ...state, eigenCount: state.eigenCount + 1 },
];

/** The key of a logic variable (a query variable `lVar` or an oracle variable), or undefined. */
function varKey(node: Term): string | undefined {
  if (!isCompound(node)) return undefined;
  if (node.op === "lVar") return `q${decodeNat(node.args[0])}`;
  if (node.op === "oracleVar") return `v${String(node.args[0])}`;
  return undefined;
}

function deref(node: Term, state: OracleState): Term {
  let current = node;
  for (;;) {
    const key = varKey(current);
    const bound = key === undefined ? undefined : state.subst.get(key);
    if (bound === undefined) return current;
    current = bound;
  }
}

function limitOf(key: string, state: OracleState): number {
  // Query variables exist before any eigenconstant.
  return state.limit.get(key) ?? 0;
}

/** Binds variable `key` to `value`, or undefined on occurs check or eigenconstant escape. */
function bind(key: string, value: Term, state: OracleState): OracleState | undefined {
  const maxEigen = limitOf(key, state);
  const limit = new Map(state.limit);
  const visit = (node: Term): boolean => {
    const current = deref(node, state);
    const inner = varKey(current);
    if (inner !== undefined) {
      if (inner === key) return false;
      limit.set(inner, Math.min(limitOf(inner, state), maxEigen));
      return true;
    }
    if (!isCompound(current)) return true;
    if (current.op === "oracleEigen") return Number(current.args[0]) < maxEigen;
    if (current.op === "lConst") return true;
    if (current.op === "lFun") return arrayFromList(current.args[1]).every(visit);
    throw new Error(`Oracle cannot bind to ${current.op}`);
  };
  if (!visit(value)) return undefined;
  const subst = new Map(state.subst);
  subst.set(key, value);
  return { ...state, subst, limit };
}

function unify(left: Term, right: Term, state: OracleState): OracleState | undefined {
  const l = deref(left, state);
  const r = deref(right, state);
  const lk = varKey(l);
  const rk = varKey(r);
  if (lk !== undefined && lk === rk) return state;
  if (lk !== undefined) return bind(lk, r, state);
  if (rk !== undefined) return bind(rk, l, state);
  if (!isCompound(l) || !isCompound(r) || l.op !== r.op) return undefined;
  if (l.op === "lConst" || l.op === "oracleEigen") return l.args[0] === r.args[0] ? state : undefined;
  if (l.op === "lFun") {
    if (l.args[0] !== r.args[0]) return undefined;
    return unifyLists(arrayFromList(l.args[1]), arrayFromList(r.args[1]), state);
  }
  throw new Error(`Oracle cannot unify ${l.op}`);
}

function unifyLists(left: readonly Term[], right: readonly Term[], state: OracleState): OracleState | undefined {
  if (left.length !== right.length) return undefined;
  let current: OracleState | undefined = state;
  for (let index = 0; index < left.length && current !== undefined; index += 1) {
    current = unify(left[index], right[index], current);
  }
  return current;
}

/** Replaces the bound variable `name` by `replacement`, stopping at binders of the same name. */
function substituteBound(node: Term, name: string, replacement: Term): Term {
  if (!isCompound(node)) return node;
  if (node.op === "lBVar") return node.args[0] === name ? replacement : node;
  if ((node.op === "gForall" || node.op === "gExists" || node.op === "cForall") && node.args[0] === name) return node;
  return term(node.op, ...node.args.map((arg) => substituteBound(arg, name, replacement)));
}

function allSplits<T>(items: readonly T[]): [T[], T[]][] {
  let acc: [T[], T[]][] = [[[], []]];
  for (const item of items) {
    const next: [T[], T[]][] = [];
    for (const [l, r] of acc) {
      next.push([[...l, item], r]);
      next.push([l, [...r, item]]);
    }
    acc = next;
  }
  return acc;
}

function decomposeD(d: Term, gamma: readonly Term[], delta: readonly Term[]): [Term[], Term[]] {
  if (isCompound(d) && d.op === "cTensor") {
    const [g1, d1] = decomposeD(d.args[0], gamma, delta);
    return decomposeD(d.args[1], g1, d1);
  }
  if (isCompound(d) && d.op === "cBang") return [[...gamma, d.args[0]], [...delta]];
  return [[...gamma], [...delta, d]];
}

function unifyAtoms(head: Term, goal: Term, state: OracleState): OracleState | undefined {
  if (!isCompound(head) || head.op !== "gAtom" || !isCompound(goal) || goal.op !== "gAtom") return undefined;
  if (head.args[0] !== goal.args[0]) return undefined;
  return unifyLists(arrayFromList(head.args[1]), arrayFromList(goal.args[1]), state);
}

/** Set when the search hit the depth limit somewhere, so the answers found may be incomplete. */
interface DepthCut {
  reached: boolean;
}

function* focus(
  clause: Term,
  goal: Term,
  gamma: readonly Term[],
  delta: readonly Term[],
  state: OracleState,
  depth: number,
  cut: DepthCut,
): Generator<OracleState> {
  if (depth <= 0) {
    cut.reached = true;
    return;
  }
  if (!isCompound(clause)) return;
  switch (clause.op) {
    case "cForall": {
      const [fresh, next] = freshVar(state);
      yield* focus(substituteBound(clause.args[1], String(clause.args[0]), fresh), goal, gamma, delta, next, depth - 1, cut);
      return;
    }
    case "cFact": {
      if (delta.length !== 0) return;
      const unified = unifyAtoms(clause.args[0], goal, state);
      if (unified !== undefined) yield unified;
      return;
    }
    case "cClause": {
      const unified = unifyAtoms(clause.args[0], goal, state);
      if (unified !== undefined) yield* solve(clause.args[1], gamma, delta, unified, depth - 1, cut);
      return;
    }
    case "cIntClause": {
      if (delta.length !== 0) return;
      const unified = unifyAtoms(clause.args[0], goal, state);
      if (unified !== undefined) yield* solve(clause.args[1], gamma, [], unified, depth - 1, cut);
      return;
    }
    case "cWith":
      yield* focus(clause.args[0], goal, gamma, delta, state, depth - 1, cut);
      yield* focus(clause.args[1], goal, gamma, delta, state, depth - 1, cut);
      return;
    default:
      return;
  }
}

function* solve(
  goal: Term,
  gamma: readonly Term[],
  delta: readonly Term[],
  state: OracleState,
  depth: number,
  cut: DepthCut,
): Generator<OracleState> {
  if (depth <= 0) {
    cut.reached = true;
    return;
  }
  if (!isCompound(goal)) return;
  switch (goal.op) {
    case "gOne":
      if (delta.length === 0) yield state;
      return;
    case "gTop":
      yield state;
      return;
    case "gTensor":
      for (const [d1, d2] of allSplits(delta)) {
        for (const s1 of solve(goal.args[0], gamma, d1, state, depth - 1, cut)) {
          yield* solve(goal.args[1], gamma, d2, s1, depth - 1, cut);
        }
      }
      return;
    case "gWith":
      for (const s1 of solve(goal.args[0], gamma, delta, state, depth - 1, cut)) {
        yield* solve(goal.args[1], gamma, delta, s1, depth - 1, cut);
      }
      return;
    case "gPlus":
      yield* solve(goal.args[0], gamma, delta, state, depth - 1, cut);
      yield* solve(goal.args[1], gamma, delta, state, depth - 1, cut);
      return;
    case "gBang":
      if (delta.length === 0) yield* solve(goal.args[0], gamma, [], state, depth - 1, cut);
      return;
    case "gLinImp": {
      const [g2, d2] = decomposeD(goal.args[0], gamma, delta);
      yield* solve(goal.args[1], g2, d2, state, depth - 1, cut);
      return;
    }
    case "gIntImp":
      yield* solve(goal.args[1], [...gamma, goal.args[0]], delta, state, depth - 1, cut);
      return;
    case "gExists": {
      const [fresh, next] = freshVar(state);
      yield* solve(substituteBound(goal.args[1], String(goal.args[0]), fresh), gamma, delta, next, depth - 1, cut);
      return;
    }
    case "gForall": {
      const [eigen, next] = freshEigen(state);
      yield* solve(substituteBound(goal.args[1], String(goal.args[0]), eigen), gamma, delta, next, depth - 1, cut);
      return;
    }
    case "gAtom":
      for (let index = 0; index < delta.length; index += 1) {
        const rest = delta.filter((_, position) => position !== index);
        yield* focus(delta[index], goal, gamma, rest, state, depth - 1, cut);
      }
      for (const clause of gamma) yield* focus(clause, goal, gamma, delta, state, depth - 1, cut);
      return;
    default:
      return;
  }
}

/**
 * A canonical text for the values of the query variables: variables left unbound are renamed `_0`, `_1`, …
 * in order of first appearance, so two answers that differ only in fresh variable names are equal.
 */
export function canonicalAnswer(values: readonly Term[]): string {
  const names = new Map<string, string>();
  const show = (node: Term): string => {
    if (!isCompound(node)) return String(node);
    const key = varKey(node);
    if (key !== undefined) {
      if (!names.has(key)) names.set(key, `_${names.size}`);
      return names.get(key)!;
    }
    if (node.op === "lConst") return String(node.args[0]);
    if (node.op === "lFun") {
      const args = arrayFromList(node.args[1]).map(show);
      return args.length === 0 ? String(node.args[0]) : `${String(node.args[0])}(${args.join(",")})`;
    }
    // An eigenconstant in an answer would be an escape; keep it visible.
    if (node.op === "oracleEigen" || node.op === "lRigid") return "#eigen";
    return `${node.op}?`;
  };
  return values.map(show).join(" ; ");
}

function resolveDeep(node: Term, state: OracleState): Term {
  const current = deref(node, state);
  if (isCompound(current) && current.op === "lFun") {
    const args = arrayFromList(current.args[1]).map((arg) => resolveDeep(arg, state));
    return term("lFun", current.args[0], listFromArray(args));
  }
  return current;
}

export interface FirstOrderOracleResult {
  readonly provable: boolean;
  /** Canonical answers (see `canonicalAnswer`), without duplicates, sorted. */
  readonly answers: readonly string[];
  /** Whether the search reached the depth limit; the answers may then be incomplete. */
  readonly truncated: boolean;
}

/** Every proof of `Γ ; Δ ⊢ goal`, projected onto the query variables `lVar(id)` for the given ids. */
export function solveFirstOrderOracle(
  goal: Term,
  gamma: readonly Term[],
  delta: readonly Term[],
  queryVarIds: readonly number[],
  depth = 16,
): FirstOrderOracleResult {
  const initial: OracleState = { subst: new Map(), limit: new Map(), eigenCount: 0, varCount: 0 };
  const answers = new Set<string>();
  const cut: DepthCut = { reached: false };
  for (const state of solve(goal, gamma, delta, initial, depth, cut)) {
    answers.add(canonicalAnswer(queryVarIds.map((id) => resolveDeep(lVar(id), state))));
  }
  return { provable: answers.size > 0, answers: [...answers].sort(), truncated: cut.reached };
}

