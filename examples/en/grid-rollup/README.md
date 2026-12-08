# Grid rollup

The group table `Groups` reads the row sums of the number grid `Cells`. Changing a cell adds only that row again, and renaming a group does not evaluate `Cells` again. Adding a group makes `Groups` grow the row count of `Cells` with it.

## What it shows

- Keeping a two-dimensional array as state with [`useArrayState`](../../../docs/en/api/useArrayState.md) and changing one place with `setAt([row, col], value)`
- Adding again, in the Effect after the commit, only the rows that `dirty.indices()` names; skipping the first evaluation with `dirty.isInitial`
- Returning the previous array when every sum stays, so the result does not change; a result that is the same by `Object.is` does not evaluate the reader with `useModel` again
- `Groups` reading the result of `Cells` with [`useModel`](../../../docs/en/api/useModel.md) and calling `setInput` only for a change that alters the row count, which controls what goes down
- `Cells` calling its own `setAt` in the evaluation where `seq` of the input changed, to match the row count
- A screen where the group table reads only the snapshot of `Groups` and the cell table only the snapshot of `Cells`
- Release order: the observing `Groups` first, the observed `Cells` last

## Files

| File | Role |
| --- | --- |
| [cells.ts](./cells.ts) | `Cells`. An `n × 3` grid of numbers. The result is the sum of each row; the rows added again last are in the snapshot. |
| [groups.ts](./groups.ts) | `Groups`. Shows the group names and the sums of `Cells` in one snapshot. Adding a group grows the row count of `Cells`. |
| [grid.ts](./grid.ts) | The assembly function `createGrid`. Releases `Groups` first, then `Cells`. |
| [grid-view.tsx](./grid-view.tsx) | `GridView`: the group table and the cell table. Clicking a cell adds 1. |
| [grid-rollup.test.ts](./grid-rollup.test.ts) | Checks that only the changed row is added again, that the `Groups` snapshot stays when the sums stay, that renaming does not reach `Cells`, and that adding a group adds a row. |
| [grid-view.test.tsx](./grid-view.test.tsx) | Follows the same flow on the screen. |

```text
React ──editCell──▶ Cells ──row sums (result)──▶ Groups (useModel) ──▶ React
React ──addGroup──▶ Groups ──setInput({ seq, rowCount })──▶ Cells
```

## Usage

```tsx
const grid = createGrid(["A", "B"])
root.render(<GridView cells={grid.cells} groups={grid.groups} />)
// after the screen is gone
grid.dispose()
```
