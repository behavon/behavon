import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { BasicArrayGrid } from "./basic-array-state";

const settle = () => Promise.resolve();

describe("basic-array-state", () => {
  it("reports initial dirty state on the first commit", () => {
    const gridModel = Behavon.createModel(BasicArrayGrid, undefined);
    const snap = Behavon.getSnapshot(gridModel.view)();
    expect(snap).toEqual({
      grid: [
        [1, 2, 3],
        [4, 5, 6],
      ],
      noteCount: 0,
      isInitial: true,
      isEmpty: false,
      dirtyRows: [0, 1],
      dirtyCells: ["(0,0)", "(0,1)", "(0,2)", "(1,0)", "(1,1)", "(1,2)"],
      lengthChanged: true,
    });
    gridModel.dispose();
  });

  it("tracks single-cell edits, preserves untouched row references, appends rows, and clears dirty on unrelated state updates", async () => {
    const gridModel = Behavon.createModel(BasicArrayGrid, undefined);
    const read = Behavon.getSnapshot(gridModel.view);
    const beforeRow1 = read()?.grid[1];

    gridModel.incrementCell(0, 1);
    await settle();
    const afterCell = read();
    expect(afterCell?.grid).toEqual([
      [1, 3, 3],
      [4, 5, 6],
    ]);
    expect(Object.is(afterCell?.grid[1], beforeRow1)).toBe(true);
    expect(afterCell?.isInitial).toBe(false);
    expect(afterCell?.isEmpty).toBe(false);
    expect(afterCell?.dirtyRows).toEqual([0]);
    expect(afterCell?.dirtyCells).toEqual(["(0,1)"]);
    expect(afterCell?.lengthChanged).toBe(false);

    gridModel.appendRow();
    await settle();
    const afterAppend = read();
    expect(afterAppend?.grid).toEqual([
      [1, 3, 3],
      [4, 5, 6],
      [7, 8, 9],
    ]);
    expect(Object.is(afterAppend?.grid[1], beforeRow1)).toBe(true);
    expect(afterAppend?.dirtyRows).toEqual([2]);
    expect(afterAppend?.dirtyCells).toEqual(["(2,0)", "(2,1)", "(2,2)"]);
    expect(afterAppend?.lengthChanged).toBe(true);

    gridModel.touchNote();
    await settle();
    const afterNote = read();
    expect(afterNote?.noteCount).toBe(1);
    expect(afterNote?.isEmpty).toBe(true);
    expect(afterNote?.dirtyRows).toEqual([]);
    expect(afterNote?.dirtyCells).toEqual([]);
    expect(afterNote?.lengthChanged).toBe(false);

    gridModel.dispose();
  });
});
