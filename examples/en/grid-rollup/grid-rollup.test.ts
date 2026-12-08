import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { createGrid } from "./grid";

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("grid rollup", () => {
  it("adds only the changed row again, and leaves Groups alone while the sums stay", async () => {
    const grid = createGrid(["A", "B"]);
    const groupsView = Behavon.getSnapshot(grid.groups.view);
    const cellsView = Behavon.getSnapshot(grid.cells.view);
    expect(groupsView()).toEqual({ titles: ["A", "B"], sums: [0, 0], total: 0 });
    expect(cellsView()).toEqual({ rows: [[0, 0, 0], [0, 0, 0]], resummed: [] });

    // Changing one cell adds only that row again, and the sum reaches Groups.
    grid.cells.editCell(1, 0, 5);
    await settle();
    expect(cellsView()).toEqual({ rows: [[0, 0, 0], [5, 0, 0]], resummed: [1] });
    expect(groupsView()).toEqual({ titles: ["A", "B"], sums: [0, 5], total: 5 });

    // +2 and -2 in the same row: the sum stays, so the result of Cells does not change and the snapshot object of Groups is the same.
    const groupsBefore = groupsView();
    grid.cells.editCell(0, 0, 2);
    grid.cells.editCell(0, 1, -2);
    await settle();
    expect(cellsView()).toEqual({ rows: [[2, -2, 0], [5, 0, 0]], resummed: [0] });
    expect(groupsView()).toBe(groupsBefore);

    // Renaming changes only the state of Groups. The snapshot object of Cells is the same.
    const cellsBefore = cellsView();
    grid.groups.renameGroup(0, "Alpha");
    await settle();
    expect(groupsView()).toEqual({ titles: ["Alpha", "B"], sums: [0, 5], total: 5 });
    expect(cellsView()).toBe(cellsBefore);

    // Adding a group adds a row to Cells, and only the new row is added again.
    grid.groups.addGroup("C");
    await settle();
    expect(cellsView()).toEqual({ rows: [[2, -2, 0], [5, 0, 0], [0, 0, 0]], resummed: [2] });
    expect(groupsView()).toEqual({ titles: ["Alpha", "B", "C"], sums: [0, 5, 0], total: 5 });

    grid.dispose();
  });
});
