import Behavon from "behavon";
import { expect, it } from "vitest";
import { SelectionLab } from "./selection-lab";

it("keeps selection across missing readings and publishes one coherent five-reading frame", () => {
  const model = Behavon.createModel(SelectionLab, undefined);
  const read = Behavon.getSnapshot(model.frame);
  try {
    expect(read()!.cursor).toBe(0);
    model.select("B");
    const b = [...read()!.sites][1];
    const expected = [
      ["ABC", [160, 50], ["A-B", "B-C"]],
      ["BDA", [140, 80], ["A-B"]],
      ["DBC", [60, 140], ["B-C", "C-D"]],
      ["DCA", [45, 130], ["C-D"]],
      ["DBA", [115, 80], ["A-B"]],
    ];
    expected.forEach(([order, totals, links], cursor) => {
      const frame = read()!;
      expect(frame.cursor).toBe(cursor);
      expect(frame.time).toBe(cursor * 1200);
      expect(frame.selectedId).toBe("B");
      expect(Array.from(frame.sites, node => node.__data__.id).join("")).toBe(order);
      expect(Array.from(frame.tree.selection, node => node.__data__.total)).toEqual(totals);
      expect(Array.from(frame.links, node => node.__data__.id)).toEqual(links);
      expect(frame.missing).toEqual(cursor === 3 ? ["B"] : []);
      if (cursor === 4) expect([...frame.sites][1]).not.toBe(b);
      if (cursor < 4) model.next();
    });
    model.select(null);
    expect(read()!.cursor).toBe(4);
    expect(read()!.selectedId).toBeNull();
    model.next();
    expect(read()!.cursor).toBe(0);
    expect(read()!.time).toBe(0);
  } finally { model.dispose(); }
});
