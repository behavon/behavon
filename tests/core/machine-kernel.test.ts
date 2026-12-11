import { describe, expect, it } from "vitest";
import { bag, crl, q, rl, term, unquote, v, type MatchCandidate, type RuleTerm, type Term } from "behavon";
import { instantiate } from "../../src/internal/machine/instantiate";
import { matchTerm, matchTop } from "../../src/internal/machine/match";
import { createMachineRuntime } from "../../src/internal/machine/runtime";
import { assertTerm, equalTerms } from "../../src/internal/machine/terms";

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

  it("reads the children of a deep node through the array's iterator, as it does for a shallow node", () => {
    const chain = (depth: number, innermost: unknown): Term => {
      let node: unknown = innermost;
      for (let i = 0; i < depth; i++) node = { op: "w", args: [node] };
      return node as Term;
    };
    let closed = 0;
    const args = (): unknown[] =>
      Object.assign([1, 2], {
        [Symbol.iterator]: function* () {
          try {
            yield () => true;
          } finally {
            closed += 1;
          }
        },
      });
    for (const depth of [10, 300]) {
      closed = 0;
      expect(() => q(chain(depth, { op: "x", args: args() }))).toThrow(/function is not a term/);
      expect(closed).toBe(1);
    }
  });

  it("validates a deep hand-made term without exhausting the call stack", () => {
    const chain = (depth: number, innermost: unknown): Term => {
      let node: unknown = innermost;
      for (let i = 0; i < depth; i++) node = { op: "cons", args: [i, node] };
      return node as Term;
    };
    const deep = chain(20000, { op: "nil", args: [] });
    let quoted: Term | undefined;
    expect(() => { quoted = q(deep); }).not.toThrow();
    expect(unquote(quoted!)).toBe(deep);
    expect(() => bag(deep)).not.toThrow();
    expect(() => term("box", deep)).not.toThrow();
    expect(() => q(chain(20000, () => true))).toThrow(/function is not a term/);
    expect(() => q(chain(20000, { value: 1 }))).toThrow(/not a term node/);
    const loop: { op: string; args: unknown[] } = { op: "loop", args: [] };
    loop.args.push(chain(20000, loop));
    expect(() => q(loop as unknown as Term)).toThrow(/cannot contain itself/);
    // A wide node below the recursion levels: every child is still visited, in order.
    const wide = chain(300, { op: "row", args: [1, { op: "a", args: [] }, 2, { op: "b", args: [{ value: 1 }] }, () => true] });
    expect(() => q(wide)).toThrow(/not a term node/);
    expect(() => q(chain(300, { op: "row", args: [{ op: "a", args: [] }, () => true] }))).toThrow(/function is not a term/);
    expect(() => q(chain(300, { op: "row", args: [{ op: "a", args: [{ op: "b", args: [1] }] }, { var: "" }] }))).toThrow(/invalid variable term/);
    expect(() => q(chain(300, { op: "row", args: [{ op: "a", args: [1] }, 2, { op: "b", args: [] }] }))).not.toThrow();
    const shared = { op: "n", args: [] };
    expect(() => q(chain(300, { op: "pair", args: [shared, shared, { op: "in", args: [shared] }] }))).not.toThrow();
  });

  it("does not walk again a subterm that term, bag, q, and v built", () => {
    // Each step wraps everything built so far. Walking the whole term at every step would visit about
    // 1.8 billion nodes here and run for minutes; skipping built subterms visits one node per step.
    let list: Term = term("nil");
    for (let index = 0; index < 60_000; index += 1) list = term("cons", index, list);
    let tower: Term = term("x", v("X"));
    for (let index = 0; index < 60_000; index += 1) tower = q(tower);
    let nest: Term = term("z");
    for (let index = 0; index < 60_000; index += 1) nest = term("s", bag(nest, index));
    expect(() => assertTerm(term("all", list, tower, nest), "probe")).not.toThrow();
  });

  it("keeps the mark of a built term out of sight and does not accept a stand-in for it", () => {
    const built = term("f", v("X"), bag(1, q(term("g"))));
    expect(Reflect.ownKeys(built)).toEqual(["op", "args"]);
    expect(Reflect.ownKeys(v("X"))).toEqual(["var"]);
    expect(built).toStrictEqual({ op: "f", args: [{ var: "X" }, bag(1, q(term("g")))] });
    expect(JSON.parse(JSON.stringify(term("f", 1, term("g"))))).toEqual({ op: "f", args: [1, { op: "g", args: [] }] });
    // An object that inherits from a built term and a copy of one are checked in full, like any object made by hand.
    const own: unknown[] = [];
    const heir = Object.create(built, { args: { value: own, enumerable: true } }) as Term;
    expect(() => term("h", heir)).not.toThrow();
    own.push(() => true);
    expect(() => term("h", heir)).toThrow(/function is not a term/);
    const copy = structuredClone(built) as unknown as { args: unknown[] };
    expect(() => term("h", copy as unknown as Term)).not.toThrow();
    copy.args.push({ value: 1 });
    expect(() => term("h", copy as unknown as Term)).toThrow(/not a term node/);
  });

  it("validates again whatever a built term holds that was made by hand", () => {
    const raw: { op: string; args: unknown[] } = { op: "x", args: [] };
    const built = term("f", raw as unknown as Term);
    expect(Object.isFrozen(built)).toBe(true);
    expect(Object.isFrozen(built.args)).toBe(true);
    expect(Object.isFrozen(raw)).toBe(false);
    expect(Object.isFrozen(raw.args)).toBe(false);
    expect(() => term("g", built)).not.toThrow();
    raw.args.push(() => true);
    expect(() => term("g", built)).toThrow(/function is not a term/);
    expect(() => bag("a", built)).toThrow(/function is not a term/);
    expect(() => q(built)).toThrow(/function is not a term/);
    expect(() => q(term("h", bag(q(built))))).toThrow(/function is not a term/);
    raw.args.pop();
    const outer = q(bag(term("h", built)));
    raw.args.push(built);
    expect(() => term("g", outer)).toThrow(/cannot contain itself/);
    // A frozen object that only looks like a built node is still checked in full.
    const frozenFake = Object.freeze({ op: "f", args: Object.freeze([Object.freeze({ value: 1 })]) });
    expect(() => term("g", frozenFake as unknown as Term)).toThrow(/not a term node/);
    const shared = term("n", v("X"));
    expect(() => term("pair", shared, shared)).not.toThrow();
    const rawShared = { op: "n", args: [] } as unknown as Term;
    expect(() => term("pair", rawShared, rawShared, bag(rawShared, rawShared))).not.toThrow();
  });

  it("builds and rejects random terms exactly as the recursive validation did", () => {
    // Reference: assertTerm, term, bag, and q as they were before REVIEW-116 (recursion only).
    const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
    const refAssert = (value: unknown, where: string): void => {
      const ancestors = new Set<object>();
      const visit = (node: unknown): void => {
        if (typeof node === "function") {
          throw new Error(`Behavon machine ${where}: a function is not a term; conditions are attached with crl`);
        }
        if (!isObject(node)) return;
        if (ancestors.has(node)) throw new Error(`Behavon machine ${where}: a term cannot contain itself`);
        if (typeof node.var === "string") {
          if (node.var.length === 0 || "op" in node || "native" in node || "items" in node || "args" in node) {
            throw new Error(`Behavon machine ${where}: invalid variable term`);
          }
          return;
        }
        if (typeof node.native === "function") {
          if ("op" in node || "var" in node || "items" in node || "args" in node) {
            throw new Error(`Behavon machine ${where}: invalid native condition term`);
          }
          return;
        }
        let children: unknown;
        if (node.op === "__bag__") children = node.items;
        else if (typeof node.op === "string") children = node.args;
        if (!Array.isArray(children)) {
          throw new Error(`Behavon machine ${where}: an object that is not a term node cannot be used as a term`);
        }
        if (node.op === "__quote__" && children.length !== 1) {
          throw new Error(`Behavon machine ${where}: a quote holds exactly one term`);
        }
        ancestors.add(node);
        for (const child of children) visit(child);
        ancestors.delete(node);
      };
      visit(value);
    };
    const refCompound = (op: string, args: readonly unknown[]) => Object.freeze({ op, args: Object.freeze(args.slice()) });
    const refTerm = (op: string, ...args: unknown[]) => {
      for (const arg of args) refAssert(arg, `term '${op}'`);
      return refCompound(op, args);
    };
    const refBag = (...items: unknown[]) => {
      for (const item of items) refAssert(item, "bag");
      const flat: unknown[] = [];
      for (const item of items) {
        if (isObject(item) && item.op === "__bag__") flat.push(...(item.items as unknown[]));
        else flat.push(item);
      }
      return Object.freeze({ op: "__bag__", items: Object.freeze(flat) });
    };
    const refQ = (quoted: unknown) => {
      refAssert(quoted, "q");
      return refCompound("__quote__", [quoted]);
    };
    // Same shape, same leaves by identity, and the same frozen state at every object and array.
    const same = (left: unknown, right: unknown, seen = new Map<object, object>()): boolean => {
      if (!isObject(left) || !isObject(right)) return Object.is(left, right);
      if (left === right) return true;
      if (seen.get(left) === right) return true;
      seen.set(left, right);
      if (Object.isFrozen(left) !== Object.isFrozen(right)) return false;
      if (Array.isArray(left) !== Array.isArray(right)) return false;
      const leftKeys = Reflect.ownKeys(left), rightKeys = Reflect.ownKeys(right);
      if (leftKeys.length !== rightKeys.length) return false;
      return leftKeys.every((key, i) => key === rightKeys[i] &&
        same((left as Record<PropertyKey, unknown>)[key], (right as Record<PropertyKey, unknown>)[key], seen));
    };
    const outcome = (run: () => unknown): { value?: unknown; error?: string } => {
      try {
        return { value: run() };
      } catch (error: unknown) {
        return { error: (error as Error).message };
      }
    };

    let seed = 116;
    const random = (bound: number) => {
      seed = (seed + 0x6d2b79f5) | 0;
      let mixed = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
      return ((mixed ^ (mixed >>> 14)) >>> 0) % bound;
    };
    const condition = () => true;
    const errors = new Set<string>();
    const probeErrors = new Set<string>();
    let built = 0;
    let deepProbes = 0;
    for (let round = 0; round < 400; round++) {
      // The pool grows with values made by the real constructors, by hand, and broken on purpose.
      const pool: unknown[] = [1, "a", null, undefined, true, 2n, v("X"), term("leaf"), bag(), q("a")];
      const mutable: { args?: unknown[]; items?: unknown[] }[] = [];
      const pick = () => pool[random(pool.length)];
      const picks = (max: number) => Array.from({ length: random(max + 1) }, pick);
      const steps = 6 + random(30);
      for (let step = 0; step < steps; step++) {
        const kind = random(22);
        let made: unknown;
        if (kind <= 5) {
          const args = picks(3);
          const op = ["f", "g", "pair"][random(3)];
          const actual = outcome(() => term(op, ...(args as Term[])));
          const expected = outcome(() => refTerm(op, ...args));
          expect(actual.error).toBe(expected.error);
          expect(same(actual.value, expected.value)).toBe(true);
          made = actual.value;
        } else if (kind <= 9) {
          const items = picks(4);
          const actual = outcome(() => bag(...(items as Term[])));
          const expected = outcome(() => refBag(...items));
          expect(actual.error).toBe(expected.error);
          expect(same(actual.value, expected.value)).toBe(true);
          made = actual.value;
        } else if (kind <= 12) {
          const quoted = pick();
          const actual = outcome(() => q(quoted as Term));
          const expected = outcome(() => refQ(quoted));
          expect(actual.error).toBe(expected.error);
          expect(same(actual.value, expected.value)).toBe(true);
          made = actual.value;
        } else if (kind === 13) {
          const node = { op: ["raw", "__quote__", "__meta-step__"][random(3)], args: picks(2) };
          mutable.push(node);
          made = node;
        } else if (kind === 14) {
          const node = { op: "__bag__", items: picks(3) };
          mutable.push(node);
          made = node;
        } else if (kind === 15) {
          made = [() => true, { value: 1 }, { var: "" }, { var: "X", op: "f" }, { native: condition }, { native: condition, args: [] },
            { op: "f" }, { op: "__bag__", args: [] }, Object.freeze({ op: "f", args: Object.freeze([{ value: 2 }]) }), [1], { var: "Y" }][random(11)];
        } else if (kind === 16 && mutable.length > 0) {
          // Change a hand-made node that built terms may already hold: push a value, or close a cycle.
          const target = mutable[random(mutable.length)];
          const list = target.args ?? target.items!;
          if (random(3) === 0) list.pop();
          else list.push(random(2) === 0 ? pick() : target);
          continue;
        } else if (kind === 17) {
          const node = { op: "shared", args: [] as unknown[] };
          const shared = pick();
          node.args.push(shared, shared);
          made = node;
        } else {
          // Half of the probes sit under a hand-made chain, deeper than the levels walked by recursion.
          let value = pick();
          if (random(2) === 0) {
            const depth = 250 + random(40);
            for (let i = 0; i < depth; i++) value = { op: "wrap", args: random(4) === 0 ? [pick(), value, pick()] : [value] };
            deepProbes++;
          }
          const actual = outcome(() => assertTerm(value, "probe"));
          const expected = outcome(() => refAssert(value, "probe"));
          expect(actual).toEqual(expected);
          if (expected.error !== undefined) probeErrors.add(expected.error.replace(/^Behavon machine probe: /, ""));
          continue;
        }
        if (made !== undefined) {
          pool.push(made);
          built++;
        }
        const last = outcome(() => refTerm("check", made));
        if (last.error !== undefined) errors.add(last.error.replace(/^Behavon machine term 'check': /, ""));
      }
    }
    expect(built).toBeGreaterThan(3000);
    expect(deepProbes).toBeGreaterThan(500);
    expect(probeErrors.size).toBe(6);
    // Every rejection of the reference was reached by some round.
    expect([...errors].sort()).toEqual([
      "a function is not a term; conditions are attached with crl",
      "a quote holds exactly one term",
      "a term cannot contain itself",
      "an object that is not a term node cannot be used as a term",
      "invalid native condition term",
      "invalid variable term",
    ]);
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

  it("reduces untyped lambda terms with shadowing-aware substitution kept in the example rules", () => {
    // subst(body, name, value) is rewritten by the rules below (shadowing-aware, without alpha-renaming); the kernel's own variables are only pattern variables.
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
