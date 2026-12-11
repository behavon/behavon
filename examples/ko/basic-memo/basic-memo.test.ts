import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { BasicMemo } from "./basic-memo";

const settle = () => Promise.resolve();

describe("basic-memo", () => {
  it("preserves the memoized list reference when unrelated state changes", async () => {
    const model = Behavon.createModel(BasicMemo, ["apple", "apricot", "berry", "melon"]);
    const read = Behavon.getSnapshot(model.view);
    await settle();

    const firstView = read();
    expect(firstView?.matches).toEqual(["apple", "apricot", "berry", "melon"]);
    expect(firstView?.listRevisions).toBe(1);

    model.bumpNote();
    await settle();
    const afterNote = read();
    expect(afterNote?.noteCount).toBe(1);
    expect(afterNote?.listRevisions).toBe(1);
    expect(Object.is(firstView?.matches, afterNote?.matches)).toBe(true);

    model.setQuery("ap");
    await settle();
    const afterFilter = read();
    expect(afterFilter?.matches).toEqual(["apple", "apricot"]);
    expect(afterFilter?.listRevisions).toBe(2);
    expect(Object.is(afterNote?.matches, afterFilter?.matches)).toBe(false);

    model.dispose();
  });
});
