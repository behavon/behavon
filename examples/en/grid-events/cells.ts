import Behavon, { type Model, type Signal, type Slot, type SnapshotRootId } from "behavon";
import type { RowDelta } from "./row-delta";

export type Rows = readonly (readonly number[])[];

export interface CellsPort {
  view: SnapshotRootId<Rows>;
  editCell: Signal<[row: number, col: number, value: number]>;
  /** After the commit, tells only the rows whose sum really changed, in one batch. */
  rowsChanged: Signal<[deltas: readonly RowDelta[]]>;
  /** Adds one row. Who calls it is unknown here. */
  allocateRow: Slot;
}

const cellsPort = Behavon.createPort<CellsPort>({
  view: Behavon.SnapshotType(),
  editCell: Behavon.SignalType(),
  rowsChanged: Behavon.SignalType(),
  allocateRow: Behavon.SlotType(),
});

export const columnCount = 3;

function emptyRow(): readonly number[] {
  return Array.from({ length: columnCount }, () => 0);
}

function sumRow(row: readonly number[]): number {
  let sum = 0;
  for (const value of row) sum += value;
  return sum;
}

/** A grid of numbers. The input is the row count at the start. */
export const Cells: Model<number, undefined, CellsPort> = (rowCount) => {
  const viewId = Behavon.useExport(cellsPort, "view");
  const [rows, setAt, dirty] = Behavon.useArrayState<Rows>(() => Array.from({ length: rowCount }, emptyRow));
  // The row sums told last. They are not shown, so they live in useMutable.
  const lastSums = Behavon.useMutable<number[]>(Array.from({ length: rowCount }, () => 0));
  const [, publish] = Behavon.useSnapshot(viewId);
  Behavon.useEffect(() => publish(rows), [publish, rows]);

  const rowsChangedBody = Behavon.useCallback((_deltas: readonly RowDelta[]) => undefined, []);
  const rowsChanged = Behavon.useSignal(cellsPort, "rowsChanged", rowsChangedBody);
  Behavon.useExport(cellsPort, "rowsChanged");

  // After the commit, only the changed rows are added again, and a notice goes out only when some sum differs.
  Behavon.useEffect(() => {
    if (dirty.isInitial || !dirty.has()) return;
    const sums = lastSums.get();
    while (sums.length < rows.length) sums.push(0);
    sums.length = rows.length;
    const deltas: RowDelta[] = [];
    for (const r of dirty.indices()) {
      const sum = sumRow(rows[r]);
      if (sums[r] !== sum) {
        sums[r] = sum;
        deltas.push({ row: r, sum });
      }
    }
    if (deltas.length > 0) rowsChanged(deltas);
  }, [dirty, lastSums, rows, rowsChanged]);

  const editCell = Behavon.useCallback((row: number, col: number, value: number) => {
    setAt([row, col], value);
  }, [setAt]);
  Behavon.useSignal(cellsPort, "editCell", editCell);
  Behavon.useExport(cellsPort, "editCell");

  const allocateRow = Behavon.useCallback(() => {
    setAt([], (current) => [...current, emptyRow()]);
  }, [setAt]);
  Behavon.useSlot(cellsPort, "allocateRow", allocateRow);

  return undefined;
};
