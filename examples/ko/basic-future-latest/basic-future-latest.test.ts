import { describe, expect, it } from "vitest";
import Behavon, { FutureCancellationError } from "behavon";
import { BasicFutureLatest, createManualFutureDriver } from "./basic-future-latest";

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("BasicFutureLatest", () => {
  it("keeps B as the final snapshot when A is superseded by B and finishes after B", async () => {
    const driver = createManualFutureDriver();
    const model = Behavon.createModel(BasicFutureLatest, driver);
    const read = Behavon.getSnapshot(model.view);

    expect(read()?.snapshot).toEqual({ status: "idle" });

    model.requestA();
    await settle();
    expect(read()?.snapshot).toEqual({ status: "pending" });
    expect(read()?.runs[0]?.signalAborted).toBe(false);

    model.requestB();
    await settle();
    expect(read()?.runs[0]).toMatchObject({
      task: "A",
      phase: "aborted",
      signalAborted: true,
      cancellationKind: "superseded",
    });
    expect(read()?.runs[1]).toMatchObject({
      task: "B",
      phase: "running",
      signalAborted: false,
    });

    model.resolveB();
    await settle();
    expect(read()?.snapshot).toEqual({ status: "fulfilled", value: "B#2" });

    model.resolveA();
    await settle();
    expect(read()?.snapshot).toEqual({ status: "fulfilled", value: "B#2" });

    model.dispose();
  });

  it("records explicit abort and reports late rejections through futureDiagnostics without altering snapshot", async () => {
    const driver = createManualFutureDriver();
    const model = Behavon.createModel(BasicFutureLatest, driver);
    const read = Behavon.getSnapshot(model.view);

    model.requestA();
    await settle();
    model.abortActive();
    await settle();

    const snap = read()?.snapshot;
    expect(snap?.status).toBe("rejected");
    if (snap?.status === "rejected") {
      expect(snap.reason).toBeInstanceOf(FutureCancellationError);
      expect((snap.reason as FutureCancellationError).kind).toBe("explicit");
    }

    model.requestB();
    await settle();
    model.resolveB();
    await settle();
    expect(read()?.snapshot).toEqual({ status: "fulfilled", value: "B#2" });

    model.rejectCancelledLate();
    await settle();
    expect(read()?.snapshot).toEqual({ status: "fulfilled", value: "B#2" });
    expect(read()?.lateRejections).toEqual(["late-rejection:A(explicit):late failure from A#1"]);

    model.dispose();
  });
});
