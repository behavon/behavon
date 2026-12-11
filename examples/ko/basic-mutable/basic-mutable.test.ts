import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { BasicMutable } from "./basic-mutable";

const settle = () => Promise.resolve();

describe("basic-mutable", () => {
  it("does not publish or notify subscribers until flush updates state", async () => {
    const model = Behavon.createModel(BasicMutable, undefined);
    const read = Behavon.getSnapshot(model.view);
    let notifications = 0;
    const unsubscribe = Behavon.subscribe(model.view)(() => {
      notifications += 1;
    });

    expect(read()).toEqual({ flushTick: 0, visibleEntries: [] });

    model.recordDraft("a");
    model.recordDraft("b");
    await settle();
    expect(notifications).toBe(0);
    expect(read()?.visibleEntries).toEqual([]);

    model.flush();
    await settle();
    expect(notifications).toBe(1);
    expect(read()).toEqual({ flushTick: 1, visibleEntries: ["#1:a", "#2:b"] });

    model.clear();
    await settle();
    expect(read()).toEqual({ flushTick: 0, visibleEntries: [] });

    unsubscribe();
    model.dispose();
  });
});
