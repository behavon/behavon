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

    // 한 셀을 바꾸면 그 행만 다시 더해지고 합계가 Groups에 올라갑니다.
    grid.cells.editCell(1, 0, 5);
    await settle();
    expect(cellsView()).toEqual({ rows: [[0, 0, 0], [5, 0, 0]], resummed: [1] });
    expect(groupsView()).toEqual({ titles: ["A", "B"], sums: [0, 5], total: 5 });

    // 같은 행에서 +2와 -2: 합계가 그대로이므로 Cells의 결과값이 바뀌지 않고 Groups의 snapshot 객체도 그대로입니다.
    const groupsBefore = groupsView();
    grid.cells.editCell(0, 0, 2);
    grid.cells.editCell(0, 1, -2);
    await settle();
    expect(cellsView()).toEqual({ rows: [[2, -2, 0], [5, 0, 0]], resummed: [0] });
    expect(groupsView()).toBe(groupsBefore);

    // 이름 바꾸기는 Groups의 state만 바꿉니다. Cells의 snapshot 객체는 그대로입니다.
    const cellsBefore = cellsView();
    grid.groups.renameGroup(0, "Alpha");
    await settle();
    expect(groupsView()).toEqual({ titles: ["Alpha", "B"], sums: [0, 5], total: 5 });
    expect(cellsView()).toBe(cellsBefore);

    // 그룹을 더하면 Cells의 행도 늘고, 새 행만 다시 더해집니다.
    grid.groups.addGroup("C");
    await settle();
    expect(cellsView()).toEqual({ rows: [[2, -2, 0], [5, 0, 0], [0, 0, 0]], resummed: [2] });
    expect(groupsView()).toEqual({ titles: ["Alpha", "B", "C"], sums: [0, 5, 0], total: 5 });

    grid.dispose();
  });
});
