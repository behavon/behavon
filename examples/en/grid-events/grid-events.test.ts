import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { createGrid } from "./wiring";

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("grid events", () => {
  it("allocates a row for a new group and tells Groups only the rows whose sum changed", async () => {
    const grid = createGrid(["A", "B"]);
    const groupsView = Behavon.getSnapshot(grid.groups.view);
    const cellsView = Behavon.getSnapshot(grid.cells.view);
    expect(groupsView()).toEqual({ groups: [{ title: "A", sum: 0 }, { title: "B", sum: 0 }], received: [] });
    expect(cellsView()).toEqual([[0, 0, 0], [0, 0, 0]]);

    // groupAdded → allocateRow: one more group means one more row in Cells. The sum is still 0, so there is no notice.
    grid.groups.addGroup("C");
    await settle();
    expect(cellsView()).toEqual([[0, 0, 0], [0, 0, 0], [0, 0, 0]]);
    expect(groupsView()).toEqual({ groups: [{ title: "A", sum: 0 }, { title: "B", sum: 0 }, { title: "C", sum: 0 }], received: [] });

    // rowsChanged → applyRowDeltas: only the sum of the changed row is told.
    grid.cells.editCell(2, 1, 15);
    await settle();
    expect(groupsView()?.groups[2]).toEqual({ title: "C", sum: 15 });
    expect(groupsView()?.received).toEqual([{ row: 2, sum: 15 }]);

    // +4 and -4 in the same row: the cells change but the sum stays, so there is no notice.
    grid.cells.editCell(0, 0, 4);
    grid.cells.editCell(0, 1, -4);
    await settle();
    expect(cellsView()?.[0]).toEqual([4, -4, 0]);
    expect(groupsView()?.received).toEqual([{ row: 2, sum: 15 }]);

    // Two rows changed at once go out in one notice.
    grid.cells.editCell(0, 2, 1);
    grid.cells.editCell(1, 0, 7);
    await settle();
    expect(groupsView()?.groups.map((group) => group.sum)).toEqual([1, 7, 15]);
    expect(groupsView()?.received).toEqual([{ row: 2, sum: 15 }, { row: 0, sum: 1 }, { row: 1, sum: 7 }]);

    grid.dispose();
  });
});
