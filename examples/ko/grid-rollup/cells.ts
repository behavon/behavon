import Behavon, { type Model, type Signal, type SnapshotRootId } from "behavon";

/** 행 개수를 정하는 쪽(Groups)이 넘기는 input. `seq`가 바뀐 평가에서만 행 개수를 맞춥니다. */
export interface CellsInput {
  readonly seq: number;
  readonly rowCount: number;
}

export type Rows = readonly (readonly number[])[];

export interface CellsView {
  readonly rows: Rows;
  /** 마지막 확정에서 합계를 다시 더한 행. 처음에는 비어 있습니다. */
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

/** 숫자 격자. 결과값은 행별 합계이고, 바뀐 행만 다시 더합니다. */
export const Cells: Model<CellsInput, readonly number[], CellsPort> = (input) => {
  const viewId = Behavon.useExport(cellsPort, "view");
  const [appliedSeq, setAppliedSeq] = Behavon.useState(input.seq);
  const [rows, setAt, dirty] = Behavon.useArrayState<Rows>(() => Array.from({ length: input.rowCount }, emptyRow));
  const [rowSums, setRowSums] = Behavon.useState<readonly number[]>(() => rows.map(sumRow));
  const [resummed, setResummed] = Behavon.useState<readonly number[]>([]);

  // Groups가 input을 바꾼 평가에서만 행 개수를 맞춥니다. 자기 setAt을 불렀으므로 그 자리에서 다시 평가됩니다.
  if (appliedSeq !== input.seq) {
    setAppliedSeq(input.seq);
    if (rows.length < input.rowCount) {
      const added = Array.from({ length: input.rowCount - rows.length }, emptyRow);
      setAt([], (current) => [...current, ...added]);
    } else if (rows.length > input.rowCount) {
      setAt([], (current) => current.slice(0, input.rowCount));
    }
  }

  // 확정 뒤 바뀐 행만 다시 더합니다. 합계가 모두 그대로면 이전 배열을 돌려줘 결과값이 바뀌지 않습니다.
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
