import { describe, expect, it } from "vitest";
import { term, type Term } from "behavon";
import {
  cBang,
  cClause,
  cFact,
  cForall,
  cIntClause,
  cTensor,
  cWith,
  formatObjectTerm,
  gAtom,
  gBang,
  gExists,
  gForall,
  gIntImp,
  gLinImp,
  gOne,
  gPlus,
  gTensor,
  gTop,
  gWith,
  lBVar,
  lConst,
  lFun,
  lVar,
} from "./ast";
import { resolveTerm, runLolliQuery } from "./lolli";
import { solveOracle } from "./reference.test-support";

const a = gAtom("a");
const b = gAtom("b");
const c = gAtom("c");

describe("Lolli Interpreter — Stage A & B & D Semantic Regression Matrix", () => {
  const cases: readonly (readonly [string, readonly Term[], readonly Term[], Term, boolean])[] = [
    // Stage A
    ["A01: Δ={a} ⊢ a", [], [cFact(a)], a, true],
    ["A02: Δ={a} ⊢ a⊗a", [], [cFact(a)], gTensor(a, a), false],
    ["A03: Δ={a,a} ⊢ a⊗a", [], [cFact(a), cFact(a)], gTensor(a, a), true],
    ["A04: Γ={a} ⊢ a⊗a", [cFact(a)], [], gTensor(a, a), true],
    ["A05: Δ={a,b} ⊢ a", [], [cFact(a), cFact(b)], a, false],
    ["A06: Δ={a,b} ⊢ a⊗b", [], [cFact(a), cFact(b)], gTensor(a, b), true],
    ["A07: Δ=∅ ⊢ 1", [], [], gOne(), true],
    ["A08: Δ={a} ⊢ 1", [], [cFact(a)], gOne(), false],
    ["A09: Γ={c:-a⊗b}, Δ={a,b} ⊢ c", [cClause(c, gTensor(a, b))], [cFact(a), cFact(b)], c, true],
    ["A10: Γ={c:-a⊗b}, Δ={a} ⊢ c", [cClause(c, gTensor(a, b))], [cFact(a)], c, false],
    ["A11: Γ={a}, Δ={c:-a} ⊢ c⊗c", [cFact(a)], [cClause(c, a)], gTensor(c, c), false],
    ["A12: Γ={a, c:-a} ⊢ c⊗c", [cFact(a), cClause(c, a)], [], gTensor(c, c), true],
    ["A13: Γ={c:-a, c:-b}, Δ={b} ⊢ c", [cClause(c, a), cClause(c, b)], [cFact(b)], c, true],
    ["A14: Γ={c:-a, c:-b}, Δ={a,b} ⊢ c⊗a", [cClause(c, a), cClause(c, b)], [cFact(a), cFact(b)], gTensor(c, a), true],

    // Stage B
    ["B01: Δ={a} ⊢ a&a", [], [cFact(a)], gWith(a, a), true],
    ["B02: Δ={a} ⊢ a⊗a", [], [cFact(a)], gTensor(a, a), false],
    ["B03: Δ={a,b} ⊢ a&b", [], [cFact(a), cFact(b)], gWith(a, b), false],
    ["B04: Δ={a} ⊢ b⊕a", [], [cFact(a)], gPlus(b, a), true],
    ["B05: Δ={a,b} ⊢ a⊕b", [], [cFact(a), cFact(b)], gPlus(a, b), false],
    ["B06: Δ={a,b} ⊢ ⊤", [], [cFact(a), cFact(b)], gTop(), true],
    ["B07: Δ={a} ⊢ ⊤⊗a", [], [cFact(a)], gTensor(gTop(), a), true],
    ["B08: Δ={a} ⊢ a⊗⊤", [], [cFact(a)], gTensor(a, gTop()), true],
    ["B09: Δ={a} ⊢ !a", [], [cFact(a)], gBang(a), false],
    ["B10: Γ={a} ⊢ !a", [cFact(a)], [], gBang(a), true],
    ["B11: Γ={b}, Δ={a} ⊢ !b⊗a", [cFact(b)], [cFact(a)], gTensor(gBang(b), a), true],
    ["B12: ⊢ a⊸a", [], [], gLinImp(cFact(a), a), true],
    ["B13: ⊢ a⊸(a⊗a)", [], [], gLinImp(cFact(a), gTensor(a, a)), false],
    ["B14: ⊢ a⇒(a⊗a)", [], [], gIntImp(cFact(a), gTensor(a, a)), true],
    ["B15: ⊢ a⊸1", [], [], gLinImp(cFact(a), gOne()), false],
    ["B16: ⊢ a⊸⊤", [], [], gLinImp(cFact(a), gTop()), true],
    ["B17: ⊢ (a⊸a)⊗a", [], [], gTensor(gLinImp(cFact(a), a), a), false],
    ["B18: ⊢ (a⇒a)⊗a", [], [], gTensor(gIntImp(cFact(a), a), a), false],
    ["B19: Γ={b}, Δ={a} ⊢ 1⊗a", [cFact(b)], [cFact(a)], gTensor(gOne(), a), true],

    // Stage D
    ["D01: Δ={a&b} ⊢ a", [], [cWith(cFact(a), cFact(b))], a, true],
    ["D02: Δ={a&b} ⊢ a⊗b", [], [cWith(cFact(a), cFact(b))], gTensor(a, b), false],
    ["D03: Γ={a&b} ⊢ a⊗b", [cWith(cFact(a), cFact(b))], [], gTensor(a, b), true],
    ["D04: Γ={c<=a}, Δ={a} ⊢ c", [cIntClause(c, a)], [cFact(a)], c, false],
    ["D05: Γ={a, c<=a} ⊢ c", [cFact(a), cIntClause(c, a)], [], c, true],
    ["D06: ⊢ (a⊗b)⊸(a⊗b)", [], [], gLinImp(cTensor(cFact(a), cFact(b)), gTensor(a, b)), true],
    ["D07: ⊢ (!a)⊸(a⊗a)", [], [], gLinImp(cBang(cFact(a)), gTensor(a, a)), true],
  ];

  it("has the 40 cases the README counts", () => {
    expect(cases).toHaveLength(40);
  });

  for (const [name, persistent, linear, goal, expected] of cases) {
    it(name, () => {
      const res = runLolliQuery({ persistent, linear, goal });
      expect(res.status).toBe("exhausted");
      expect(res.provable).toBe(expected);
      expect(solveOracle(goal, persistent, linear)).toBe(expected);
    });
  }
});

describe("Lolli Interpreter — Stage C (First-order Unification, Occurs Check, Quantifiers)", () => {
  const eqClause = cForall("Z", cFact(gAtom("eq", lBVar("Z"), lBVar("Z"))));

  it("unifies terms, rejects mismatches and occurs-check cycles, and isolates failed branches", () => {
    // unify(X, f(a))
    const q1 = runLolliQuery({
      persistent: [eqClause],
      linear: [],
      goal: gAtom("eq", lVar(0), lFun("f", lConst("a"))),
    });
    expect(q1.provable).toBe(true);
    expect(resolveTerm(lVar(0), q1.answers[0])).toEqual(lFun("f", lConst("a")));

    // unify(f(X, X), f(a, b)) fails
    const q2 = runLolliQuery({
      persistent: [eqClause],
      linear: [],
      goal: gAtom("eq", lFun("f", lVar(0), lVar(0)), lFun("f", lConst("a"), lConst("b"))),
    });
    expect(q2.provable).toBe(false);

    // unify(X, f(X)) fails occurs check
    const q3 = runLolliQuery({
      persistent: [eqClause],
      linear: [],
      goal: gAtom("eq", lVar(0), lFun("f", lVar(0))),
    });
    expect(q3.provable).toBe(false);

    // Failed branch binding X=a does not leak into alternative branch binding X=b
    const q4 = runLolliQuery({
      persistent: [
        cFact(gAtom("p", lConst("a"))),
        cFact(gAtom("p", lConst("b"))),
        cFact(gAtom("q", lConst("b"))),
      ],
      linear: [],
      goal: gTensor(gAtom("p", lVar(0)), gAtom("q", lVar(0))),
    });
    expect(q4.provable).toBe(true);
    expect(resolveTerm(lVar(0), q4.answers[0])).toEqual(lConst("b"));

    // with requires compatible substitutions: p(X) & q(X) with p(a), q(b) fails
    const q5 = runLolliQuery({
      persistent: [cFact(gAtom("p", lConst("a"))), cFact(gAtom("q", lConst("b")))],
      linear: [],
      goal: gWith(gAtom("p", lVar(0)), gAtom("q", lVar(0))),
    });
    expect(q5.provable).toBe(false);
  });

  it("enforces quantifier scoping and blocks both direct and indirect eigenconstant escape", () => {
    // forall x. exists y. eq(x, y) succeeds
    const ok = runLolliQuery({
      persistent: [eqClause],
      linear: [],
      goal: gForall("x", gExists("y", gAtom("eq", lBVar("x"), lBVar("y")))),
    });
    expect(ok.provable).toBe(true);

    // exists y. forall x. eq(x, y) fails (direct escape)
    const directEscape = runLolliQuery({
      persistent: [eqClause],
      linear: [],
      goal: gExists("y", gForall("x", gAtom("eq", lBVar("x"), lBVar("y")))),
    });
    expect(directEscape.provable).toBe(false);

    // exists y. forall x. exists z. eq(y, z) & eq(z, x) fails (indirect escape via z)
    const indirectEscape = runLolliQuery({
      persistent: [eqClause],
      linear: [],
      goal: gExists(
        "y",
        gForall(
          "x",
          gExists("z", gWith(gAtom("eq", lBVar("y"), lBVar("z")), gAtom("eq", lBVar("z"), lBVar("x")))),
        ),
      ),
    });
    expect(indirectEscape.provable).toBe(false);
  });

  it("blocks an eigenconstant that would reach an outer variable through an inner variable bound later", () => {
    // forall x. exists y. eq(X, f(y)) * eq(y, x): X is older than x, so X = f(y) must keep y from becoming x.
    const eq = (left: Term, right: Term): Term => gAtom("eq", left, right);
    const y = lBVar("y");
    const x = lBVar("x");
    const shapes: readonly Term[] = [
      gForall("x", gExists("y", gTensor(eq(lVar(0), lFun("f", y)), eq(y, x)))),
      gForall("x", gExists("y", gTensor(eq(lVar(0), lFun("f", lFun("g", y))), eq(y, x)))),
      gForall("x", gExists("y", gTensor(eq(lVar(0), lFun("f", y, y)), eq(y, x)))),
      gForall("x", gExists("y", gTensor(eq(lFun("f", y), lVar(0)), eq(y, x)))),
      gForall("x", gExists("y", gWith(eq(lVar(0), lFun("f", y)), eq(y, x)))),
      gForall(
        "x",
        gExists("y", gExists("z", gTensor(eq(lVar(0), lFun("f", y)), gTensor(eq(y, lBVar("z")), eq(lBVar("z"), x))))),
      ),
      gExists("w", gForall("x", gExists("y", gTensor(eq(lBVar("w"), lFun("f", y)), eq(y, x))))),
      gForall("x", gExists("y", gTensor(eq(y, x), eq(lVar(0), lFun("f", y))))),
    ];
    for (const goal of shapes) {
      expect(runLolliQuery({ persistent: [eqClause], linear: [], goal }).provable).toBe(false);
    }

    // Without the second atom the query still succeeds, and X stays f of an unbound variable.
    const open = runLolliQuery({
      persistent: [eqClause],
      linear: [],
      goal: gForall("x", gExists("y", eq(lVar(0), lFun("f", y)))),
    });
    expect(open.provable).toBe(true);
    expect(formatObjectTerm(resolveTerm(lVar(0), open.answers[0]!))).toMatch(/^f\(\?v\d+\)$/);
  });
});

describe("Lolli Interpreter — Exhaustive Differential Check vs Independent Oracle", () => {
  it("matches the independent oracle across generated finite propositional queries", () => {
    const atoms = [a, b];
    const deltas: readonly (readonly Term[])[] = [
      [],
      [cFact(a)],
      [cFact(b)],
      [cFact(a), cFact(a)],
      [cFact(a), cFact(b)],
    ];
    const gammas: readonly (readonly Term[])[] = [
      [],
      [cFact(a)],
      [cClause(b, a)],
    ];
    const goals: Term[] = [
      a,
      b,
      gOne(),
      gTop(),
      gBang(a),
      gLinImp(cFact(a), a),
      gIntImp(cFact(a), gTensor(a, a)),
    ];
    for (const g1 of [a, b, gOne(), gTop()]) {
      for (const g2 of atoms) {
        goals.push(gTensor(g1, g2), gWith(g1, g2), gPlus(g1, g2));
      }
    }

    let checked = 0;
    for (const gamma of gammas) {
      for (const delta of deltas) {
        for (const goal of goals) {
          const interp = runLolliQuery({ persistent: gamma, linear: delta, goal, maxSteps: 50_000 });
          const oracle = solveOracle(goal, gamma, delta);
          expect(interp.status).toBe("exhausted");
          expect(interp.provable).toBe(oracle);
          checked += 1;
        }
      }
    }
    // 3 Γ × 5 Δ × 31 goals, the count the README states.
    expect(checked).toBe(465);
  }, 20_000);
});

describe("Lolli Interpreter — what a run reports", () => {
  it("keeps the answers found before the step limit (plan 7.4)", () => {
    // loop :- loop never ends, so the search reaches the limit after proving the first alternative.
    const loop = gAtom("loop");
    const res = runLolliQuery({
      persistent: [cClause(loop, loop)],
      linear: [cFact(a)],
      goal: gPlus(a, loop),
      maxSteps: 5_000,
    });
    expect(res.status).toBe("limit");
    expect(res.events.filter((event) => event.kind === "answer")).toHaveLength(1);
    expect(res.answers).toHaveLength(1);
    expect(res.provable).toBe(true);
  });

  it("does not let a query variable share its number with a fresh variable", () => {
    // p(X) ⊗ ∃Y. q(Y) with Γ = {p(a), q(b)}: fresh variables start at 10 by default.
    for (const id of [9, 10, 25]) {
      const res = runLolliQuery({
        persistent: [cFact(gAtom("p", lConst("a"))), cFact(gAtom("q", lConst("b")))],
        linear: [],
        goal: gTensor(gAtom("p", lVar(id)), gExists("y", gAtom("q", lBVar("y")))),
      });
      expect(res.provable, `X = lVar(${id})`).toBe(true);
      expect(resolveTerm(lVar(id), res.answers[0]), `X = lVar(${id})`).toEqual(lConst("a"));
    }
  });

  it("keeps the answers found before the interpreter gets stuck", () => {
    const answered = (res: ReturnType<typeof runLolliQuery>) => res.events.filter((e) => e.kind === "answer").length;
    for (const policy of ["dfs", "bfs"] as const) {
      const res = runLolliQuery({
        persistent: [],
        linear: [cFact(a)],
        goal: gPlus(a, gIntImp(cBang(cFact(gAtom("b"))), gAtom("b"))),
        policy,
      });
      expect(res.status, policy).toBe("interpreter-stuck");
      expect(answered(res), policy).toBe(1);
      expect(res.answers, policy).toHaveLength(answered(res));
    }
    const first = runLolliQuery({ persistent: [], linear: [], goal: term("gPar", a, gAtom("b")) });
    expect(first.status).toBe("interpreter-stuck");
    expect(first.answers).toHaveLength(0);
  });
});
