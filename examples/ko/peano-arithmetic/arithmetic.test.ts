import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { Arithmetic } from "./arithmetic";

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("peano arithmetic", () => {
  it("adds by moving one successor at a time", async () => {
    const sum = Behavon.createModel(Arithmetic, { left: 2, right: 3, operator: "plus" });
    const view = Behavon.getSnapshot(sum.view);
    await settle();
    expect(view()).toEqual({ expression: "2 + 3", term: "plus(s(s(zero)), s(s(s(zero))))", result: undefined, steps: 0 });

    sum.calculate(100);
    await settle();
    // Two plus-succ steps and one plus-zero step.
    expect(view()).toEqual({ expression: "2 + 3", term: "s(s(s(s(s(zero)))))", result: 5, steps: 3 });
    sum.dispose();
  });

  it("multiplies by repeated addition", async () => {
    const product = Behavon.createModel(Arithmetic, { left: 3, right: 4, operator: "times" });
    const view = Behavon.getSnapshot(product.view);
    product.calculate(1000);
    await settle();
    expect(view()?.result).toBe(12);
    product.dispose();
  });

  it("has no result until the calculation is finished", async () => {
    const product = Behavon.createModel(Arithmetic, { left: 2, right: 2, operator: "times" });
    const view = Behavon.getSnapshot(product.view);
    product.calculate(2);
    await settle();
    expect(view()).toMatchObject({ expression: "2 * 2", result: undefined, steps: 2 });

    product.calculate(1000);
    await settle();
    expect(view()?.result).toBe(4);
    product.dispose();
  });
});
