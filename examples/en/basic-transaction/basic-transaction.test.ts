import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { BasicTransaction } from "./basic-transaction";

describe("BasicTransaction", () => {
  it("commits valid transfers synchronously, rolls back overdrafts, and supports transactional Undo/Redo", () => {
    const model = Behavon.createModel(BasicTransaction, 100);
    const read = Behavon.getSnapshot(model.view);

    expect(read()).toMatchObject({ left: 100, right: 0, canUndo: false, canRedo: false });

    model.move(30);
    expect(read()).toMatchObject({ left: 70, right: 30, canUndo: true, canRedo: false, lastOutcome: "commit:30" });

    model.move(200);
    expect(read()).toMatchObject({
      left: 70,
      right: 30,
      undoDepth: 1,
      lastOutcome: "rollback:200(stagedLeft=-130)",
    });

    model.undo();
    expect(read()).toMatchObject({ left: 100, right: 0, canUndo: false, canRedo: true, lastOutcome: "undo" });

    model.redo();
    expect(read()).toMatchObject({ left: 70, right: 30, canUndo: true, canRedo: false, lastOutcome: "redo" });

    model.dispose();
  });
});
