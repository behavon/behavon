import { describe, expect, it } from "vitest";
import { type Term } from "behavon";
import { cClause, cFact, cForall, gAtom, gExists, gForall, gTensor, lBVar, lConst, lFun } from "./ast";
import { FAMILY_SIZE, X, Y, compareFamily, compareWithOracle } from "./first-order-family";
import { solveFirstOrderOracle } from "./first-order-oracle";

const a = lConst("a");
const b = lConst("b");
const f = (arg: Term) => lFun("f", arg);
const eq = (left: Term, right: Term) => gAtom("eq", left, right);
const p = (arg: Term) => gAtom("p", arg);
const q = (arg: Term) => gAtom("q", arg);

describe("Lolli Interpreter — first-order fragment vs independent oracle (stage C)", () => {
  it("agrees with the oracle on the required cases of plan section 8", () => {
    const eqRefl = [cForall("Z", cFact(eq(lBVar("Z"), lBVar("Z"))))];
    const cases: readonly [string, Term, readonly Term[], readonly string[]][] = [
      ["unify(X, f(a))", eq(X, f(a)), eqRefl, ["f(a) ; _0"]],
      ["unify(f(X,X), f(a,b))", eq(lFun("f", X, X), lFun("f", a, b)), eqRefl, []],
      ["unify(X, f(X))", eq(X, f(X)), eqRefl, []],
      ["unify(f(X), g(X))", eq(f(X), lFun("g", X)), eqRefl, []],
      ["forall x. exists y. eq(x, y)", gForall("x", gExists("y", eq(lBVar("x"), lBVar("y")))), eqRefl, ["_0 ; _1"]],
      ["exists y. forall x. eq(x, y)", gExists("y", gForall("x", eq(lBVar("x"), lBVar("y")))), eqRefl, []],
      [
        "failed branch X = a, then X = b",
        gTensor(p(X), q(X)),
        [cFact(p(a)), cFact(p(b)), cFact(q(b))],
        ["b ; _0"],
      ],
    ];
    for (const [name, goal, gamma, expected] of cases) {
      const result = compareWithOracle(goal, gamma, []);
      expect(result.status, name).toBe("exhausted");
      expect(result.oracle, `${name} (oracle)`).toEqual(expected);
      expect(result.interpreter, `${name} (interpreter)`).toEqual(expected);
    }
  });

  it("gives independent fresh variables to two calls of the same universal clause", () => {
    // ∀Z. s(Z, Z) used twice: X and Y are each tied to their own fresh variable, not to each other.
    const gamma = [cForall("Z", cFact(gAtom("s", lBVar("Z"), lBVar("Z"))))];
    const result = compareWithOracle(gTensor(gAtom("s", X, f(a)), gAtom("s", Y, f(b))), gamma, []);
    expect(result.oracle).toEqual(["f(a) ; f(b)"]);
    expect(result.interpreter).toEqual(["f(a) ; f(b)"]);
  });

  it("reports a chain longer than the oracle depth as not compared, not as a disagreement", () => {
    for (const n of [9, 10]) {
      const gamma = Array.from({ length: n }, (_, i) => (i === n - 1 ? cFact(gAtom(`p${i}`)) : cClause(gAtom(`p${i}`), gAtom(`p${i + 1}`))));
      const result = compareWithOracle(gAtom("p0"), gamma, []);
      expect(result.status, `${n} clauses`).toBe("exhausted");
      expect(result.oracleTruncated, `${n} clauses`).toBe(true);
      expect(result.agree, `${n} clauses`).toBe(false);
    }
    const short = compareWithOracle(gAtom("p0"), [cClause(gAtom("p0"), gAtom("p1")), cFact(gAtom("p1"))], []);
    expect(short.oracleTruncated).toBe(false);
    expect(short.agree).toBe(true);
  });

  it("marks the oracle result of p :- p as truncated", () => {
    const result = solveFirstOrderOracle(gAtom("p"), [cClause(gAtom("p"), gAtom("p"))], [], []);
    expect(result).toEqual({ provable: false, answers: [], truncated: true });
  });

  it("matches the oracle on every query of a finite first-order family", () => {
    const report = compareFamily();
    // 4 Γ × 5 Δ × 51 goals = 1,020 queries, every one finished by the interpreter.
    expect(report.mismatches).toEqual([]);
    expect(report.limited).toEqual([]);
    expect(report.oracleTruncated).toEqual([]);
    expect(report.total).toBe(1_020);
    expect(report.checked).toBe(FAMILY_SIZE);
    expect(report.provable).toBe(207);
  }, 120_000);
});
