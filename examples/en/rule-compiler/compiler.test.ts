import { describe, expect, it } from "vitest";
import Behavon, { bag, crl, q, rl, term, v, type TypedModelRef } from "behavon";
import { RuleCompilerModel, type CompilerView, type RuleCompilerPort } from "./compiler";

const settle = () => Promise.resolve();

async function viewOf(model: TypedModelRef<RuleCompilerPort>): Promise<CompilerView> {
  await settle();
  const view = Behavon.getSnapshot(model.view)();
  expect(view).toBeDefined();
  return view!;
}

describe("Rule Compiler (en)", () => {
  it("reverses forward: f(X) -> g(X) into undo: g(X) -> f(X) and runs it on target", async () => {
    const model = Behavon.createModel(RuleCompilerModel, term("g", 42));
    const forward = rl("forward", term("f", v("X")), term("g", v("X")));

    model.compileReverse(forward, "undo");
    let view = await viewOf(model);
    expect(view.outcome.kind).toBe("compiled");
    expect(view.targetRules).toEqual(["undo"]);

    model.stepTarget();
    view = await viewOf(model);
    expect(view.targetTerm).toEqual(term("f", 42));

    model.dispose();
  });

  it("isolates compiler meta variables from target rule variables with the same names", async () => {
    const model = Behavon.createModel(RuleCompilerModel, term("triple", "b", "c", "a"));
    // Non-self-inverse target rule using compiler meta variable names (L, R, OutLabel).
    const sameNames = rl(
      "shift",
      term("triple", v("L"), v("R"), v("OutLabel")),
      term("triple", v("R"), v("OutLabel"), v("L")),
    );

    model.compileReverse(sameNames, "unshift");
    let view = await viewOf(model);
    expect(view.outcome.kind).toBe("compiled");

    model.stepTarget();
    view = await viewOf(model);
    expect(view.targetTerm).toEqual(term("triple", "a", "b", "c"));

    model.dispose();
  });

  it("rejects non-reversible and unbound-RHS rules without mutating target rules", async () => {
    const model = Behavon.createModel(RuleCompilerModel, term("g", 1));
    model.compileReverse(rl("lossy", term("f", v("X"), v("Y")), term("g", v("X"))), "undo-lossy");
    expect((await viewOf(model)).outcome).toEqual({ kind: "rejected", reason: "unbound-reversed-variable" });

    model.compileReverse(rl("bad", term("f", v("X")), term("g", v("X"), v("Y"))), "undo-bad");
    expect((await viewOf(model)).outcome).toEqual({ kind: "rejected", reason: "unbound-source-rhs-variable" });
    expect((await viewOf(model)).targetRules).toEqual([]);

    model.dispose();
  });

  it("distinguishes unsupported constructs (crl, bag, quote) from rejected rules", async () => {
    const model = Behavon.createModel(RuleCompilerModel, "a");

    model.compileReverse(crl("cond", "a", "b", () => true), "u1");
    expect((await viewOf(model)).outcome).toEqual({ kind: "unsupported", reason: "conditional-rule-unsupported" });

    model.compileReverse(rl("bag-rule", bag("a"), bag("b")), "u2");
    expect((await viewOf(model)).outcome).toEqual({ kind: "unsupported", reason: "bag-unsupported" });

    model.compileReverse(rl("quote-rule", q("a"), "b"), "u3");
    expect((await viewOf(model)).outcome).toEqual({ kind: "unsupported", reason: "quote-unsupported" });

    expect((await viewOf(model)).targetRules).toEqual([]);
    model.dispose();
  });

  it("supports specialization, composition, and duplicate-label replacement", async () => {
    const model = Behavon.createModel(RuleCompilerModel, term("add", 0, 5));
    const general = rl("add-zero", term("add", v("A"), v("B")), term("result", v("A"), v("B")));

    model.compileSpecialize(general, "add-zero-left", "A", 0);
    expect((await viewOf(model)).outcome.kind).toBe("compiled");
    model.stepTarget();
    expect((await viewOf(model)).targetTerm).toEqual(term("result", 0, 5));

    // Specialized rule must not match when A !== 0.
    model.setTargetTerm(term("add", 1, 5));
    model.stepTarget();
    expect((await viewOf(model)).targetTerm).toEqual(term("add", 1, 5));

    const step1 = rl("ab", term("p", v("X")), term("q", v("X")));
    const step2 = rl("bc", term("q", v("X")), term("r", v("X")));
    model.compileCompose(step1, step2, "ac");
    expect((await viewOf(model)).outcome.kind).toBe("compiled");
    model.setTargetTerm(term("p", 99));
    model.stepTarget();
    expect((await viewOf(model)).targetTerm).toEqual(term("r", 99));

    model.compileCompose(step1, step2, "ac");
    expect((await viewOf(model)).outcome).toEqual({ kind: "rejected", reason: "duplicate-label" });

    model.dispose();
  });
});
