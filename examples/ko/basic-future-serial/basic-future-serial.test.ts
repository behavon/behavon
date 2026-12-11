import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { BasicFutureSerial, createManualSerialDriver } from "./basic-future-serial";

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("BasicFutureSerial", () => {
  it("does not invoke factory for B until A completes", async () => {
    const driver = createManualSerialDriver();
    const model = Behavon.createModel(BasicFutureSerial, driver);
    const read = Behavon.getSnapshot(model.view);

    model.enqueueA();
    model.enqueueB();
    await settle();

    expect(read()?.started).toEqual(["A#1"]);
    expect(read()?.queued).toEqual(["B#2"]);
    expect(read()?.active).toBe("A#1");

    // Trying to resolve B early has no effect because B's factory has not even started yet.
    model.resolveB();
    await settle();
    expect(read()?.started).toEqual(["A#1"]);
    expect(read()?.queued).toEqual(["B#2"]);

    model.resolveA();
    await settle();
    expect(read()?.completed).toEqual(["A#1"]);
    expect(read()?.started).toEqual(["A#1", "B#2"]);
    expect(read()?.queued).toEqual([]);
    expect(read()?.active).toBe("B#2");

    model.resolveB();
    await settle();
    expect(read()?.completed).toEqual(["A#1", "B#2"]);
    expect(read()?.snapshot).toEqual({ status: "fulfilled", value: "B#2:ok" });

    model.dispose();
  });

  it("handles abortCurrent on active run in serial mode", async () => {
    const driver = createManualSerialDriver();
    const model = Behavon.createModel(BasicFutureSerial, driver);
    const read = Behavon.getSnapshot(model.view);

    model.enqueueA();
    model.enqueueB();
    await settle();
    expect(read()?.started).toEqual(["A#1"]);

    model.abortCurrent();
    await settle();
    expect(read()?.cancelled).toContain("A#1");

    model.dispose();
  });
});
