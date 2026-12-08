import Behavon, { type Model, type Signal, type Slot, type SnapshotRootId } from "behavon";
import type { RowDelta } from "./row-delta";

export type Rows = readonly (readonly number[])[];

export interface CellsPort {
  view: SnapshotRootId<Rows>;
  editCell: Signal<[row: number, col: number, value: number]>;
  /** 확정 뒤, 합계가 실제로 달라진 행만 묶어 알립니다. */
  rowsChanged: Signal<[deltas: readonly RowDelta[]]>;
  /** 행을 하나 늘립니다. 누가 부르는지는 모릅니다. */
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

/** 숫자 격자. input은 처음 행 개수입니다. */
export const Cells: Model<number, undefined, CellsPort> = (rowCount) => {
  const viewId = Behavon.useExport(cellsPort, "view");
  const [rows, setAt, dirty] = Behavon.useArrayState<Rows>(() => Array.from({ length: rowCount }, emptyRow));
  // 마지막으로 알린 행별 합계. 화면에 보이지 않으므로 useMutable에 둡니다.
  const lastSums = Behavon.useMutable<number[]>(Array.from({ length: rowCount }, () => 0));
  const [, publish] = Behavon.useSnapshot(viewId);
  Behavon.useEffect(() => publish(rows), [publish, rows]);

  const rowsChangedBody = Behavon.useCallback((_deltas: readonly RowDelta[]) => undefined, []);
  const rowsChanged = Behavon.useSignal(cellsPort, "rowsChanged", rowsChangedBody);
  Behavon.useExport(cellsPort, "rowsChanged");

  // 확정 뒤 바뀐 행만 다시 더하고, 합계가 달라진 행이 있을 때만 알립니다.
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
