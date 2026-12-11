import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { BasicState } from "./basic-state";

const settle = () => Promise.resolve();

describe("basic-state", () => {
  it("increments by 1 initially, then restarts with step 2 and increments to 2", async () => {
    const model = Behavon.createModel(BasicState, 0);
    const read = Behavon.getSnapshot(model.view);
    expect(read()).toEqual({ count: 0, step: 1 });

    model.increment();
    await settle();
    expect(read()).toEqual({ count: 1, step: 1 });

    model.setStepAndRestart(2);
    await settle();
    expect(read()).toEqual({ count: 0, step: 2 });

    model.increment();
    await settle();
    expect(read()).toEqual({ count: 2, step: 2 });

    model.dispose();
  });

  it("distinguishes direct value replacement from functional accumulation in one batch", async () => {
    const model = Behavon.createModel(BasicState, 0);
    const read = Behavon.getSnapshot(model.view);

    model.setStepAndRestart(2);
    await settle();
    expect(read()?.count).toBe(0);

    model.doubleDirect();
    await settle();
    expect(read()?.count).toBe(2);

    model.setStepAndRestart(2);
    await settle();
    model.doubleFunctional();
    await settle();
    expect(read()?.count).toBe(4);

    model.reset();
    await settle();
    expect(read()).toEqual({ count: 0, step: 1 });

    model.dispose();
  });
});
