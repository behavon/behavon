import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { BasicMachine } from "./basic-machine";

const settle = () => Promise.resolve();

describe("BasicMachine", () => {
  it("guards open-gate with crl(credits >= 2), applies named rules, and records trace entries", async () => {
    const model = Behavon.createModel(BasicMachine, 0);
    const read = Behavon.getSnapshot(model.view);

    expect(read()).toMatchObject({ gate: "closed", credits: 0, passed: 0 });

    model.applyOpenGate();
    await settle();
    expect(read()?.gate).toBe("closed");
    expect(read()?.lastCommand).toBe("apply(open-gate):stuck");

    model.addCredit();
    model.addCredit();
    await settle();
    expect(read()?.credits).toBe(2);

    model.applyOpenGate();
    await settle();
    expect(read()?.gate).toBe("open");

    model.applyPass();
    await settle();
    expect(read()).toMatchObject({ gate: "closed", credits: 0 });
    expect(read()?.traceLines).toContain("transition:open-gate");
    expect(read()?.traceLines).toContain("transition:pass");

    model.dispose();
  });

  it("distinguishes step() single transition from rewrite(10) multi-step execution", async () => {
    const model = Behavon.createModel(BasicMachine, 0);
    const read = Behavon.getSnapshot(model.view);

    model.stepOnce();
    await settle();
    expect(read()?.credits).toBe(1);
    expect(read()?.lastCommand).toBe("step:applied(add-credit-0)");

    model.rewriteAll();
    await settle();
    expect(read()?.gate).toBe("closed");
    expect(read()?.credits).toBe(0);
    expect(read()?.passed).toBe(1);
    expect(read()?.lastCommand).toBe("rewrite(10):stuck(steps=3)");
    expect(read()?.traceLines).toContain("end:rewrite(stuck,steps=3)");

    model.dispose();
  });
});
