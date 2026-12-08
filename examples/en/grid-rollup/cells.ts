import Behavon, { type Model, type Signal, type SnapshotRootId } from "behavon";

/** The input given by the side that decides the row count (Groups). The row count is matched only in an evaluation where `seq` changed. */
export interface CellsInput {
  readonly seq: number;
  readonly rowCount: number;
}

export type Rows = readonly (readonly number[])[];

export interface CellsView {
  readonly rows: Rows;
  /** The rows whose sum was added again in the last commit. Empty at first. */
  readonly resummed: readonly number[];
}

export interface CellsPort {
  view: SnapshotRootId<CellsView>;
  editCell: Signal<[row: number, col: number, value: number]>;
}

const cellsPort = Behavon.createPort<CellsPort>({
  view: Behavon.SnapshotType(),
  editCell: Behavon.SignalType(),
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

/** A grid of numbers. The result is the sum of each row, and only the rows that changed are added again. */
export const Cells: Model<CellsInput, readonly number[], CellsPort> = (input) => {
  const viewId = Behavon.useExport(cellsPort, "view");
  const [appliedSeq, setAppliedSeq] = Behavon.useState(input.seq);
  const [rows, setAt, dirty] = Behavon.useArrayState<Rows>(() => Array.from({ length: input.rowCount }, emptyRow));
  const [rowSums, setRowSums] = Behavon.useState<readonly number[]>(() => rows.map(sumRow));
  const [resummed, setResummed] = Behavon.useState<readonly number[]>([]);

  // The row count is matched only in the evaluation where Groups changed the input. Calling our own setAt evaluates again right here.
  if (appliedSeq !== input.seq) {
    setAppliedSeq(input.seq);
    if (rows.length < input.rowCount) {
      const added = Array.from({ length: input.rowCount - rows.length }, emptyRow);
      setAt([], (current) => [...current, ...added]);
    } else if (rows.length > input.rowCount) {
      setAt([], (current) => current.slice(0, input.rowCount));
    }
  }

  // After the commit, only the changed rows are added again. If every sum stays, the previous array is returned and the result does not change.
  Behavon.useEffect(() => {
    if (dirty.isInitial || !dirty.has()) return;
    setResummed(dirty.indices());
    setRowSums((previous) => {
      const next = previous.slice(0, rows.length);
      for (const r of dirty.indices()) next[r] = sumRow(rows[r]);
      const same = next.length === previous.length && next.every((sum, i) => Object.is(sum, previous[i]));
      return same ? previous : next;
    });
  }, [dirty, rows, setResummed, setRowSums]);

  const [, publish] = Behavon.useSnapshot(viewId);
  Behavon.useEffect(() => publish({ rows, resummed }), [publish, resummed, rows]);

  const editCell = Behavon.useCallback((row: number, col: number, value: number) => {
    setAt([row, col], value);
  }, [setAt]);
  Behavon.useSignal(cellsPort, "editCell", editCell);
  Behavon.useExport(cellsPort, "editCell");

  return rowSums;
};
