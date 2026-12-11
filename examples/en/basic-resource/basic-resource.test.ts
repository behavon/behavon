import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { BasicResourceDemo, createManualResourceHarness } from "./basic-resource";

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("basic-resource", () => {
  it("waits for an in-flight action before running close, and supersedes an in-flight action with ResourceActionSupersededError on abort", async () => {
    const harness = createManualResourceHarness();
    const demo = Behavon.createModel(BasicResourceDemo, harness);
    const read = Behavon.getSnapshot(demo.view);

    expect(read()).toEqual({
      phase: "closed",
      closedBy: "initial",
      reason: undefined,
      actionOutcome: "idle",
      actionDetail: "-",
    });

    // 1. Open lifecycle: closed -> opening -> open
    demo.requestOpen();
    await settle();
    expect(read()?.phase).toBe("opening");

    demo.completeOpen();
    await settle();
    expect(read()?.phase).toBe("open");

    // 2. Graceful close waits for active action to complete before calling driver close!
    demo.startAction("job-1");
    await settle();
    expect(read()?.actionOutcome).toBe("running");

    demo.requestClose();
    await settle();
    expect(read()?.phase).toBe("closing");
    expect(harness.driverEvents).not.toContain("driver:close-start");

    demo.completeAction();
    await settle();
    expect(read()?.actionOutcome).toBe("resolved");
    expect(read()?.actionDetail).toBe("done:job-1");
    expect(harness.driverEvents).toContain("driver:close-start");

    demo.completeClose();
    await settle();
    expect(read()).toEqual({
      phase: "closed",
      closedBy: "close",
      reason: "graceful",
      actionOutcome: "resolved",
      actionDetail: "done:job-1",
    });

    // 3. Reopen, start action, and force abort -> ResourceActionSupersededError!
    demo.requestOpen();
    await settle();
    demo.completeOpen();
    await settle();
    expect(read()?.phase).toBe("open");

    demo.startAction("job-2");
    await settle();
    expect(read()?.actionOutcome).toBe("running");

    demo.requestAbort();
    await settle();
    expect(read()).toEqual({
      phase: "closed",
      closedBy: "abort",
      reason: "forced",
      actionOutcome: "superseded",
      actionDetail: "ResourceActionSupersededError",
    });

    demo.dispose();
  });

  it("finishes every started action and closes after two actions run at once", async () => {
    const harness = createManualResourceHarness();
    const demo = Behavon.createModel(BasicResourceDemo, harness);
    const read = Behavon.getSnapshot(demo.view);

    demo.requestOpen();
    await settle();
    demo.completeOpen();
    await settle();

    demo.startAction("job-1");
    demo.startAction("job-2");
    await settle();
    demo.completeAction();
    await settle();
    demo.completeAction();
    await settle();

    demo.requestClose();
    await settle();
    demo.completeClose();
    await settle();
    expect(read()?.phase).toBe("closed");
    expect(read()?.closedBy).toBe("close");

    demo.dispose();
  });

  it("supersedes every pending action on abort and leaves nothing to finish", async () => {
    const harness = createManualResourceHarness();
    const demo = Behavon.createModel(BasicResourceDemo, harness);
    const read = Behavon.getSnapshot(demo.view);

    demo.requestOpen();
    await settle();
    demo.completeOpen();
    await settle();

    demo.startAction("job-1");
    demo.startAction("job-2");
    await settle();
    demo.requestAbort();
    await settle();
    expect(read()?.actionOutcome).toBe("superseded");
    expect(read()?.actionDetail).toBe("ResourceActionSupersededError");
    expect(harness.finishTask()).toBe(false);

    demo.dispose();
  });
});
