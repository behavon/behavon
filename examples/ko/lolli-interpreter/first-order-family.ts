import { type Term } from "behavon";
import { cClause, cFact, cForall, formatObjectTerm, gAtom, gExists, gForall, gPlus, gTensor, gWith, lBVar, lConst, lFun, lVar } from "./ast";
import { canonicalAnswer, solveFirstOrderOracle } from "./first-order-oracle";
import { resolveTerm, runLolliQuery, type LolliRunResult, type QueryRunner } from "./lolli";

/**
 * A finite family of first-order queries (stage C) and the comparison of the interpreter with the independent
 * oracle on one query. The stage C tests check every query of the family; the lolli-verification example
 * compares one drawn query or the whole family on screen.
 */

/** The query variables X and Y. */
export const X = lVar(0);
export const Y = lVar(1);
export const QUERY_VAR_NAMES = ["X", "Y"] as const;
const QUERY_VARS = [0, 1];

const a = lConst("a");
const b = lConst("b");
const f = (arg: Term) => lFun("f", arg);
const eq = (left: Term, right: Term) => gAtom("eq", left, right);
const p = (arg: Term) => gAtom("p", arg);
const q = (arg: Term) => gAtom("q", arg);
const r = (arg: Term) => gAtom("r", arg);

export const FAMILY_GAMMAS: readonly (readonly Term[])[] = [
  [],
  [cForall("Z", cFact(eq(lBVar("Z"), lBVar("Z"))))],
  [cFact(p(a)), cFact(p(b)), cFact(q(b))],
  [cFact(p(a)), cForall("Z", cClause(r(f(lBVar("Z"))), p(lBVar("Z"))))],
];

export const FAMILY_DELTAS: readonly (readonly Term[])[] = [
  [],
  [cFact(p(a))],
  [cFact(q(b))],
  [cFact(p(a)), cFact(q(b))],
  [cForall("Z", cFact(q(lBVar("Z"))))],
];

export const FAMILY_GOALS: readonly Term[] = (() => {
  const goals: Term[] = [
    p(X),
    q(X),
    p(a),
    r(X),
    r(f(a)),
    eq(X, f(Y)),
    eq(f(X), f(a)),
    eq(X, f(X)),
    eq(X, Y),
    gExists("y", p(lBVar("y"))),
    gExists("y", eq(X, f(lBVar("y")))),
    gForall("x", eq(lBVar("x"), lBVar("x"))),
    gForall("x", gExists("y", eq(lBVar("x"), lBVar("y")))),
    gExists("y", gForall("x", eq(lBVar("x"), lBVar("y")))),
    gForall("x", eq(X, lBVar("x"))),
  ];
  for (const g1 of [p(X), q(X), eq(X, a), gExists("y", p(lBVar("y")))]) {
    for (const g2 of [p(X), q(b), eq(X, b)]) {
      goals.push(gTensor(g1, g2), gWith(g1, g2), gPlus(g1, g2));
    }
  }
  return goals;
})();

/** 4 Γ × 5 Δ × 51 goals = 1,020 queries. */
export const FAMILY_SIZE = FAMILY_GAMMAS.length * FAMILY_DELTAS.length * FAMILY_GOALS.length;

export interface FamilyQuery {
  /** Position in the family, 0 to FAMILY_SIZE - 1. */
  readonly index: number;
  /** Text naming the query by its parts, such as "Γ#1 Δ#0 goal#12". */
  readonly label: string;
  readonly gamma: readonly Term[];
  readonly delta: readonly Term[];
  readonly goal: Term;
}

export function familyQuery(index: number): FamilyQuery {
  const goalCount = FAMILY_GOALS.length;
  const deltaCount = FAMILY_DELTAS.length;
  const qi = index % goalCount;
  const di = Math.floor(index / goalCount) % deltaCount;
  const gi = Math.floor(index / (goalCount * deltaCount));
  return { index, label: `Γ#${gi} Δ#${di} goal#${qi}`, gamma: FAMILY_GAMMAS[gi], delta: FAMILY_DELTAS[di], goal: FAMILY_GOALS[qi] };
}

export interface OracleComparison {
  /** How the interpreter's run ended; only "exhausted" runs are compared. */
  readonly status: LolliRunResult["status"];
  readonly steps: number;
  /** Canonical answers of the interpreter (values of X and Y), without duplicates, sorted. */
  readonly interpreter: readonly string[];
  /** Canonical answers of the oracle, in the same form. */
  readonly oracle: readonly string[];
  readonly agree: boolean;
  /**
   * Whether the oracle reached its depth limit. Its answers may then be incomplete, so the query is not compared
   * and `agree` is false even when the answers happen to be equal.
   */
  readonly oracleTruncated: boolean;
  /**
   * Set when the interpreter's answers could not be read, such as a cyclic binding (X bound to f(X)) that the
   * occurs check should have refused. The answers then do not agree.
   */
  readonly error?: string;
}

/**
 * Runs one query on the interpreter and on the oracle, and compares their answers for X and Y. `runner` runs the
 * interpreter side: the interpreter's own rules by default.
 */
export function compareWithOracle(
  goal: Term,
  gamma: readonly Term[],
  delta: readonly Term[],
  runner: QueryRunner = runLolliQuery,
): OracleComparison {
  const run = runner({ persistent: gamma, linear: delta, goal, maxSteps: 200_000 });
  const { answers: oracle, truncated: oracleTruncated } = solveFirstOrderOracle(goal, gamma, delta, QUERY_VARS);
  let interpreter: string[];
  try {
    interpreter = [
      ...new Set(run.answers.map((answer) => canonicalAnswer(QUERY_VARS.map((id) => resolveTerm(lVar(id), answer))))),
    ].sort();
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      status: run.status, steps: run.steps, interpreter: [], oracle, agree: false, oracleTruncated,
      error: `answers unreadable: ${message}`,
    };
  }
  const agree = run.status === "exhausted" && !oracleTruncated && JSON.stringify(interpreter) === JSON.stringify(oracle);
  return { status: run.status, steps: run.steps, interpreter, oracle, agree, oracleTruncated };
}

export interface FamilyReport {
  readonly total: number;
  /** Queries the interpreter finished (status "exhausted"), and so compared. */
  readonly checked: number;
  /** Compared queries with at least one oracle answer. */
  readonly provable: number;
  /** Queries the interpreter did not finish, with their status. */
  readonly limited: readonly string[];
  /** Queries the interpreter finished but the oracle cut at its depth limit, and so not compared. */
  readonly oracleTruncated: readonly string[];
  /** Compared queries whose answers differ. */
  readonly mismatches: readonly string[];
}

/** Compares the interpreter (run by `runner`) with the oracle on every query of the family. */
export function compareFamily(runner: QueryRunner = runLolliQuery): FamilyReport {
  let checked = 0;
  let provable = 0;
  const limited: string[] = [];
  const mismatches: string[] = [];
  const oracleTruncated: string[] = [];
  for (let index = 0; index < FAMILY_SIZE; index += 1) {
    const query = familyQuery(index);
    const result = compareWithOracle(query.goal, query.gamma, query.delta, runner);
    if (result.status !== "exhausted") {
      limited.push(`${query.label}: ${result.status}`);
      continue;
    }
    if (result.oracleTruncated) {
      oracleTruncated.push(`${query.label}: oracle depth limit`);
      continue;
    }
    checked += 1;
    if (result.oracle.length > 0) provable += 1;
    if (!result.agree) {
      const interpreterText = result.error ?? JSON.stringify(result.interpreter);
      mismatches.push(`${query.label}: interpreter ${interpreterText} oracle ${JSON.stringify(result.oracle)}`);
    }
  }
  return { total: FAMILY_SIZE, checked, provable, limited, oracleTruncated, mismatches };
}

/** A goal or clause of the family as text, with the query variables written X and Y. */
export function formatQueryTerm(node: Term): string {
  // formatObjectTerm writes a query variable lVar(n) as ?vn, and nothing else that way.
  return formatObjectTerm(node).replace(/\?v0\b/g, "X").replace(/\?v1\b/g, "Y");
}

/** "f(a) ; _0" as "X = f(a), Y = _0"; `_n` is a variable the answer leaves unbound. */
export function formatAnswer(answer: string): string {
  return answer
    .split(" ; ")
    .map((value, index) => `${QUERY_VAR_NAMES[index]} = ${value}`)
    .join(", ");
}
