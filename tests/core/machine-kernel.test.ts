import { describe, expect, it } from "vitest";
import { bag, crl, q, rl, term, unquote, v, type MatchCandidate, type RuleTerm, type Term } from "behavon";
import { instantiate } from "../../src/internal/machine/instantiate";
import { matchTerm, matchTop } from "../../src/internal/machine/match";
import { createMachineRuntime } from "../../src/internal/machine/runtime";
import { equalTerms } from "../../src/internal/machine/terms";

function machine(initial: Term, rules: readonly RuleTerm[]) {
  return createMachineRuntime({ initial, rules }, undefined, undefined).controller;
}

function bindingsOf(candidate: { bindings: ReadonlyMap<string, Term> }): Record<string, Term> {
  return Object.fromEntries(candidate.bindings);
}

describe("machine terms", () => {
  it("compares primitives with Object.is and structures by operator and arguments", () => {
    expect(equalTerms(Number.NaN, Number.NaN)).toBe(true);
    expect(equalTerms(0, -0)).toBe(false);
    expect(equalTerms(term("item", "book", 1), term("item", "book", 1))).toBe(true);
    expect(equalTerms(term("item", "book", 1), term("item", "book", 2))).toBe(false);
    expect(equalTerms(term("item", "book"), term("item", "book", 1))).toBe(false);
    expect(equalTerms(q(term("a", v("X"))), q(term("a", v("X"))))).toBe(true);
    expect(equalTerms(v("X"), v("Y"))).toBe(false);
  });

  it("compares bags without order and with duplicate counts", () => {
    expect(equalTerms(bag("a", "b", "a"), bag("a", "a", "b"))).toBe(true);
    expect(equalTerms(bag("a", "b"), bag("a", "a", "b"))).toBe(false);
    expect(equalTerms(bag("a", "a", "b"), bag("a", "b", "b"))).toBe(false);
    expect(equalTerms(bag(bag("a"), "b"), bag("b", "a"))).toBe(true);
    expect(equalTerms(term("box", bag("a", "b")), term("box", bag("b", "a")))).toBe(true);
    expect(equalTerms(bag("a"), "a")).toBe(false);
  });

  it("rejects values that are not terms and reserved operator names", () => {
    expect(() => term("__bag__", "a")).toThrow(/reserved operator/);
    expect(() => term("__meta-step__", "a")).toThrow(/reserved operator/);
    expect(() => term("box", { value: 1 } as unknown as Term)).toThrow(/not a term node/);
    expect(() => term("box", (() => true) as unknown as Term)).toThrow(/function is not a term/);
    const cyclic: { op: string; args: unknown[] } = { op: "loop", args: [] };
    cyclic.args.push(cyclic);
    expect(() => bag(cyclic as unknown as Term)).toThrow(/cannot contain itself/);
    expect(() => unquote(term("a"))).toThrow(/quoted term/);
  });

  it("does not modify the terms it is given", () => {
    const item = term("item", "book", 1);
    const start = bag("pending", item);
    const controller = machine(start, [rl("pay", bag("pending", v("X")), bag("paid", v("X")))]);
    controller.step();
    expect(equalTerms(start, bag("pending", item))).toBe(true);
    expect(Object.isFrozen(start)).toBe(true);
    expect(Object.isFrozen(item.args)).toBe(true);
  });
});

describe("machine matching", () => {
  it("binds variables structurally and requires repeated variables to agree", () => {
    const pattern = term("pair", v("X"), v("X"));
    expect([...matchTerm(pattern, term("pair", "a", "a"), new Map())].map((bindings) => Object.fromEntries(bindings))).toEqual([{ X: "a" }]);
    expect([...matchTerm(pattern, term("pair", "a", "b"), new Map())]).toEqual([]);
    expect([...matchTerm(term("pair", v("X")), term("pair", "a", "b"), new Map())]).toEqual([]);
    expect([...matchTerm(term("pair", v("X"), v("X")), term("pair", bag("a", "b"), bag("b", "a")), new Map())]).toHaveLength(1);
  });

  it("treats a quote as data on both sides", () => {
    expect([...matchTerm(q(v("X")), q("a"), new Map())]).toEqual([]);
    expect([...matchTerm(q(v("X")), q(v("X")), new Map())]).toHaveLength(1);
    expect(equalTerms(instantiate(q(v("X")), new Map([["X", "a"]])), q(v("X")))).toBe(true);
  });

  it("consumes distinct occurrences of equal resources and keeps the rest", () => {
    const matches = [...matchTop(bag("a", "a"), bag("a", "b", "a", "a"))];
    expect(matches.map((match) => match.consumed)).toEqual([[0, 2], [0, 3], [0, 2], [2, 3], [0, 3], [2, 3]]);
    expect(matches[0].rest).toEqual(["b", "a"]);
    expect([...matchTop(bag("a", "a"), bag("a", "b"))]).toEqual([]);
  });

  it("enumerates bag variable bindings smallest first in stored order", () => {
    const matches = [...matchTop(bag("pending", v("X")), bag("pending", "a", "b"))];
    expect(matches.map(bindingsOf)).toEqual([{ X: "a" }, { X: "b" }, { X: bag("a", "b") }]);
    expect(matches.map((match) => match.rest)).toEqual([["b"], ["a"], []]);
    expect([...matchTop(bag("pending", v("X")), bag("pending"))]).toEqual([]);
  });

  it("splits a bag between several bag variables", () => {
    const partial = [...matchTop(bag(v("X"), v("Y")), bag("a", "b"))].map(bindingsOf);
    expect(partial).toEqual([{ X: "a", Y: "b" }, { X: "b", Y: "a" }]);
    const whole = [...matchTerm(term("box", bag(v("X"), v("Y"))), term("box", bag("a", "b", "c")), new Map())];
    expect(whole.map((bindings) => Object.fromEntries(bindings))).toEqual([
      { X: "a", Y: bag("b", "c") },
      { X: "b", Y: bag("a", "c") },
      { X: "c", Y: bag("a", "b") },
      { X: bag("a", "b"), Y: "c" },
      { X: bag("a", "c"), Y: "b" },
      { X: bag("b", "c"), Y: "a" },
    ]);
  });

  it("matches a nested bag pattern against its whole subject bag", () => {
    expect([...matchTop(term("box", bag("a")), term("box", bag("a", "b")))]).toEqual([]);
    expect([...matchTop(term("box", bag("a")), term("box", bag("a")))]).toHaveLength(1);
    const withRest = [...matchTop(term("box", bag("a", v("R"))), term("box", bag("a", "b", "c")))];
    expect(withRest.map(bindingsOf)).toEqual([{ R: bag("b", "c") }]);
    expect([...matchTop(bag("a"), "a")]).toEqual([]);
  });

  it("splices bag bindings back into a bag and keeps them wrapped elsewhere", () => {
    const bindings = new Map<string, Term>([["X", bag("a", "b")]]);
    expect(equalTerms(instantiate(bag("paid", v("X")), bindings), bag("paid", "a", "b"))).toBe(true);
    expect(equalTerms(instantiate(term("box", v("X")), bindings), term("box", bag("a", "b")))).toBe(true);
    expect(() => instantiate(term("box", v("Y")), bindings)).toThrow(/unbound variable 'Y'/);
  });
});

describe("machine transitions", () => {
  it("applies A, B => C and keeps unrelated resources", () => {
    const controller = machine(bag("A", "x", "B", "y"), [rl("join", bag("A", "B"), "C")]);
    const result = controller.step();
    expect(result).toMatchObject({ status: "applied", ruleLabel: "join" });
    expect(equalTerms(controller.get().term, bag("C", "x", "y"))).toBe(true);
    expect(controller.step()).toEqual({ status: "stuck", term: controller.get().term });
  });

  it("consumes as many equal resources as the pattern names", () => {
    const controller = machine(bag("coin", "coin", "coin"), [rl("buy", bag("coin", "coin"), "tea")]);
    expect(controller.rewrite(10)).toMatchObject({ status: "stuck", steps: 1 });
    expect(equalTerms(controller.get().term, bag("tea", "coin"))).toBe(true);
  });

  it("rewrites subterms root first and does not look inside a quote", () => {
    const rule = rl("inc", term("n", v("X")), term("done", v("X")));
    const controller = machine(term("pair", term("n", 1), q(term("n", 2))), [rule]);
    expect(controller.rewrite(10)).toMatchObject({ status: "stuck", steps: 1 });
    expect(equalTerms(controller.get().term, term("pair", term("done", 1), q(term("n", 2))))).toBe(true);
  });

  it("flattens a bag produced inside a bag", () => {
    const controller = machine(bag(term("split", "a", "b"), "c"), [rl("split", term("split", v("X"), v("Y")), bag(v("X"), v("Y")))]);
    controller.step();
    expect(equalTerms(controller.get().term, bag("a", "b", "c"))).toBe(true);
  });

  it("orders candidates by position, then rule order, then match order, and lets a strategy choose", () => {
    const rules = [rl("first", term("n", v("X")), "one"), rl("second", term("n", v("X")), "two")];
    const seen: MatchCandidate[][] = [];
    const controller = machine(term("pair", term("n", 1), term("n", 2)), rules);
    const result = controller.step((candidates) => {
      seen.push([...candidates]);
      return candidates.length - 1;
    });
    expect(seen[0].map((candidate) => [candidate.ruleLabel, candidate.path])).toEqual([
      ["first", [0]], ["second", [0]], ["first", [1]], ["second", [1]],
    ]);
    expect(result).toMatchObject({ status: "applied", ruleLabel: "second" });
    expect(equalTerms(controller.get().term, term("pair", term("n", 1), "two"))).toBe(true);
    expect(controller.step()).toMatchObject({ status: "applied", ruleLabel: "first" });
    expect(() => machine(term("n", 1), rules).step(() => 7)).toThrow(/index of one of the given candidates/);
  });

  it("does not call the strategy without candidates", () => {
    const controller = machine("idle", []);
    expect(controller.step(() => { throw new Error("must not be called"); })).toEqual({ status: "stuck", term: "idle" });
  });

  it("applies only the labeled rule and reports stuck for a missing or inapplicable label", () => {
    const controller = machine("a", [rl("ab", "a", "b"), rl("ac", "a", "c"), rl("xy", "x", "y")]);
    expect(controller.apply("missing")).toEqual({ status: "stuck", term: "a" });
    expect(controller.apply("xy")).toEqual({ status: "stuck", term: "a" });
    expect(controller.apply("ac")).toEqual({ status: "applied", term: "c", ruleLabel: "ac" });
  });

  it("distinguishes stuck from limit and counts a rule that rebuilds the same term", () => {
    const loop = machine("a", [rl("loop", "a", "a")]);
    expect(loop.rewrite(0)).toEqual({ status: "limit", term: "a", steps: 0 });
    expect(loop.rewrite(3)).toEqual({ status: "limit", term: "a", steps: 3 });
    const chain = machine("a", [rl("ab", "a", "b"), rl("bc", "b", "c")]);
    expect(chain.rewrite(2)).toEqual({ status: "limit", term: "c", steps: 2 });
    expect(chain.rewrite(2)).toEqual({ status: "stuck", term: "c", steps: 0 });
    for (const invalid of [-1, 1.5, Number.POSITIVE_INFINITY, Number.NaN]) {
      expect(() => chain.rewrite(invalid)).toThrow(/non-negative integer/);
    }
  });

  it("checks conditions synchronously with the bindings and keeps earlier steps when one throws", () => {
    const failure = new Error("condition failed");
    const controller = machine(bag(term("n", 1), term("n", 5), term("n", 9)), [
      crl("small", term("n", v("X")), "small", (bindings) => {
        const value = bindings.get("X");
        if (value === 9) throw failure;
        return typeof value === "number" && value < 3;
      }),
    ]);
    expect(() => controller.rewrite(10)).toThrow(failure);
    expect(equalTerms(controller.get().term, bag("small", term("n", 5), term("n", 9)))).toBe(true);
    const asyncRule = crl("async", "a", "b", (() => Promise.resolve(true)) as unknown as () => boolean);
    expect(() => machine("a", [asyncRule]).step()).toThrow(/must return a boolean synchronously/);
  });

  it("reduces untyped lambda terms with capture-avoiding substitution kept in the example rules", () => {
    // subst(body, name, value) is rewritten by the rules below; the kernel's own variables are only pattern variables.
    const lam = (name: Term, body: Term) => term("lam", name, body);
    const app = (fn: Term, arg: Term) => term("app", fn, arg);
    const ref = (name: string) => term("ref", name);
    const rules = [
      rl("beta", app(lam(v("N"), v("B")), v("A")), term("subst", v("B"), v("N"), v("A"))),
      crl("subst-hit", term("subst", term("ref", v("M")), v("N"), v("A")), v("A"), (b) => b.get("M") === b.get("N")),
      crl("subst-miss", term("subst", term("ref", v("M")), v("N"), v("A")), term("ref", v("M")), (b) => b.get("M") !== b.get("N")),
      rl("subst-app", term("subst", app(v("F"), v("X")), v("N"), v("A")), app(term("subst", v("F"), v("N"), v("A")), term("subst", v("X"), v("N"), v("A")))),
      crl("subst-shadow", term("subst", lam(v("M"), v("B")), v("N"), v("A")), lam(v("M"), v("B")), (b) => b.get("M") === b.get("N")),
      crl("subst-under", term("subst", lam(v("M"), v("B")), v("N"), v("A")), lam(v("M"), term("subst", v("B"), v("N"), v("A"))), (b) => b.get("M") !== b.get("N")),
    ];
    const identity = lam("x", ref("x"));
    const constant = lam("x", lam("y", ref("x")));
    const controller = machine(app(app(constant, identity), ref("z")), rules);
    expect(controller.rewrite(50).status).toBe("stuck");
    expect(equalTerms(controller.get().term, identity)).toBe(true);
    const omega = lam("x", app(ref("x"), ref("x")));
    expect(machine(app(omega, omega), rules).rewrite(30)).toMatchObject({ status: "limit", steps: 30 });
  });
});
