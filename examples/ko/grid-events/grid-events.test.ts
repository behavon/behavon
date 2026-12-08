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

    // groupAdded → allocateRow: 그룹이 늘면 Cells의 행도 늡니다. 합계는 0 그대로라 알림은 없습니다.
    grid.groups.addGroup("C");
    await settle();
    expect(cellsView()).toEqual([[0, 0, 0], [0, 0, 0], [0, 0, 0]]);
    expect(groupsView()).toEqual({ groups: [{ title: "A", sum: 0 }, { title: "B", sum: 0 }, { title: "C", sum: 0 }], received: [] });

    // rowsChanged → applyRowDeltas: 바뀐 행의 합계만 알립니다.
    grid.cells.editCell(2, 1, 15);
    await settle();
    expect(groupsView()?.groups[2]).toEqual({ title: "C", sum: 15 });
    expect(groupsView()?.received).toEqual([{ row: 2, sum: 15 }]);

    // 같은 행에서 +4와 -4: 셀은 바뀌지만 합계가 그대로라 알림이 없습니다.
    grid.cells.editCell(0, 0, 4);
    grid.cells.editCell(0, 1, -4);
    await settle();
    expect(cellsView()?.[0]).toEqual([4, -4, 0]);
    expect(groupsView()?.received).toEqual([{ row: 2, sum: 15 }]);

    // 두 행을 한 번에 바꾸면 한 알림에 두 행이 담깁니다.
    grid.cells.editCell(0, 2, 1);
    grid.cells.editCell(1, 0, 7);
    await settle();
    expect(groupsView()?.groups.map((group) => group.sum)).toEqual([1, 7, 15]);
    expect(groupsView()?.received).toEqual([{ row: 2, sum: 15 }, { row: 0, sum: 1 }, { row: 1, sum: 7 }]);

    grid.dispose();
  });
});
