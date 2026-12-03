import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { Simplifier, and, not, or } from "./simplifier";

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("boolean simplifier", () => {
  it("simplifies one law at a time, inside the expression too", async () => {
    const simplifier = Behavon.createModel(Simplifier, and(or(false, "p"), not(not(true))));
    const view = Behavon.getSnapshot(simplifier.view);
    await settle();
    expect(view()).toEqual({ expression: "((false | p) & !!true)", steps: [], done: false });

    simplifier.step();
    await settle();
    expect(view()).toEqual({ expression: "(p & !!true)", steps: ["or-false-left: (p & !!true)"], done: false });

    simplifier.simplify();
    await settle();
    expect(view()).toEqual({
      expression: "p",
      steps: ["or-false-left: (p & !!true)", "not-not: (p & true)", "and-true-right: p"],
      done: true,
    });
    simplifier.dispose();
  });

  it("leaves what no law can decide", async () => {
    const simplifier = Behavon.createModel(Simplifier, or(and("p", "p"), and("q", not("r"))));
    const view = Behavon.getSnapshot(simplifier.view);
    simplifier.simplify();
    await settle();
    expect(view()?.expression).toBe("(p | (q & !r))");
    expect(view()?.steps).toEqual(["and-same: (p | (q & !r))"]);
    expect(view()?.done).toBe(true);
    simplifier.dispose();
  });

  it("decides an expression that does not depend on its propositions", async () => {
    const simplifier = Behavon.createModel(Simplifier, or("p", not(and("q", false))));
    const view = Behavon.getSnapshot(simplifier.view);
    simplifier.simplify();
    await settle();
    expect(view()?.expression).toBe("true");
    simplifier.dispose();
  });
});
