import { describe, expect, it } from "vitest";
import Behavon, { type TypedModelRef } from "behavon";
import { ReflectiveWorkflow, type ReflectiveWorkflowPort, type WorkflowView } from "./workflow";

const settle = () => Promise.resolve();

async function viewOf(model: TypedModelRef<ReflectiveWorkflowPort>): Promise<WorkflowView> {
  await settle();
  const view = Behavon.getSnapshot(model.view)();
  expect(view).toBeDefined();
  return view!;
}

describe("Reflective Workflow Engine", () => {
  it("runs the initial workflow order -> pay -> ship", async () => {
    const wf = Behavon.createModel(ReflectiveWorkflow, "ORD-1");
    expect((await viewOf(wf)).stages).toEqual(["order", "pay", "ship"]);
    expect((await viewOf(wf)).activeStage).toBe("order");

    // Cannot skip pay and jump directly to ship.
    wf.advance("ship");
    expect((await viewOf(wf)).activeStage).toBe("order");

    wf.advance("pay");
    expect((await viewOf(wf)).activeStage).toBe("pay");

    wf.advance("ship");
    expect((await viewOf(wf)).activeStage).toBe("ship");

    wf.dispose();
  });

  it("compiles and installs inspect before ship, blocking direct pay -> ship", async () => {
    const wf = Behavon.createModel(ReflectiveWorkflow, "ORD-2");
    wf.advance("pay");
    expect((await viewOf(wf)).activeStage).toBe("pay");

    wf.insertBefore("ship", "inspect");
    let view = await viewOf(wf);
    expect(view.stages).toEqual(["order", "pay", "inspect", "ship"]);
    expect(view.rules).toEqual(["to-pay", "to-inspect", "to-ship"]);
    expect(view.lastRejection).toBeUndefined();

    // Direct ship is now blocked until inspect completes.
    wf.advance("ship");
    expect((await viewOf(wf)).activeStage).toBe("pay");

    wf.advance("inspect");
    expect((await viewOf(wf)).activeStage).toBe("inspect");

    wf.advance("ship");
    view = await viewOf(wf);
    expect(view.activeStage).toBe("ship");
    expect(view.trace.some((line) => line === "rule-added: to-inspect")).toBe(true);
    expect(view.trace.some((line) => line === "transition: to-inspect")).toBe(true);

    wf.dispose();
  });

  it("supports repeated insertBefore and removeStage while rejecting invalid commands", async () => {
    const wf = Behavon.createModel(ReflectiveWorkflow, "ORD-3");
    wf.advance("pay");

    wf.insertBefore("ship", "inspect");
    wf.insertBefore("inspect", "approve");
    expect((await viewOf(wf)).stages).toEqual(["order", "pay", "approve", "inspect", "ship"]);

    // Duplicate insertion is rejected without altering rules.
    wf.insertBefore("inspect", "approve");
    expect((await viewOf(wf)).lastRejection).toBe("duplicate-stage");
    expect((await viewOf(wf)).stages).toEqual(["order", "pay", "approve", "inspect", "ship"]);

    // Inserting before already-active or passed stage is rejected (no retroactive mutation).
    wf.insertBefore("pay", "audit");
    expect((await viewOf(wf)).lastRejection).toBe("target-already-passed");

    // Removing active stage is rejected.
    wf.removeStage("pay");
    expect((await viewOf(wf)).lastRejection).toBe("cannot-remove-active-or-passed");

    // Removing final stage is rejected.
    wf.removeStage("ship");
    expect((await viewOf(wf)).lastRejection).toBe("cannot-remove-final-stage");

    // Removing future non-final stage succeeds and reconnects pay -> inspect.
    wf.removeStage("approve");
    const view = await viewOf(wf);
    expect(view.lastRejection).toBeUndefined();
    expect(view.stages).toEqual(["order", "pay", "inspect", "ship"]);

    wf.advance("inspect");
    expect((await viewOf(wf)).activeStage).toBe("inspect");

    wf.dispose();
  });
});
