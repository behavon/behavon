import Behavon, { type Model, type Signal, type SnapshotRootId } from "behavon";

export type GridRows = readonly (readonly number[])[];

export interface ArrayStateView {
  readonly grid: GridRows;
  readonly noteCount: number;
  readonly isInitial: boolean;
  readonly isEmpty: boolean;
  readonly dirtyRows: readonly number[];
  readonly dirtyCells: readonly string[];
  readonly lengthChanged: boolean;
}

export interface ArrayStatePort {
  view: SnapshotRootId<ArrayStateView>;
  incrementCell: Signal<[row: number, col: number]>;
  appendRow: Signal;
  touchNote: Signal;
  reset: Signal;
}

const arrayStatePort = Behavon.createPort<ArrayStatePort>({
  view: Behavon.SnapshotType(),
  incrementCell: Behavon.SignalType(),
  appendRow: Behavon.SignalType(),
  touchNote: Behavon.SignalType(),
  reset: Behavon.SignalType(),
});

const INITIAL_GRID: GridRows = [
  [1, 2, 3],
  [4, 5, 6],
];

/** Tracks a 2D number grid with `useArrayState` and publishes `dirty` metadata from each commit. */
export const BasicArrayGrid: Model<undefined, GridRows, ArrayStatePort> = () => {
  const viewId = Behavon.useExport(arrayStatePort, "view");
  const [grid, setAt, dirty] = Behavon.useArrayState<GridRows>(INITIAL_GRID);
  const [noteCount, setNoteCount] = Behavon.useState(0);
  const [, publish] = Behavon.useSnapshot(viewId);

  Behavon.useEffect(() => {
    const dirtyCells: string[] = [];
    for (const r of dirty.indices()) {
      for (const c of dirty.indices(r)) {
        if (dirty.has(r, c)) {
          dirtyCells.push(`(${r},${c})`);
        }
      }
    }
    publish({
      grid,
      noteCount,
      isInitial: dirty.isInitial,
      isEmpty: dirty.isEmpty,
      dirtyRows: dirty.indices(),
      dirtyCells,
      lengthChanged: dirty.lengthChanged(),
    });
  }, [dirty, grid, noteCount, publish]);

  const incrementCell = Behavon.useCallback((row: number, col: number) => {
    setAt([row, col], (n) => n + 1);
  }, [setAt]);
  Behavon.useSignal(arrayStatePort, "incrementCell", incrementCell);
  Behavon.useExport(arrayStatePort, "incrementCell");

  const appendRow = Behavon.useCallback(() => {
    setAt([], (rows) => {
      const base = rows.length * 3 + 1;
      return [...rows, [base, base + 1, base + 2]];
    });
  }, [setAt]);
  Behavon.useSignal(arrayStatePort, "appendRow", appendRow);
  Behavon.useExport(arrayStatePort, "appendRow");

  const touchNote = Behavon.useCallback(() => {
    setNoteCount((n) => n + 1);
  }, [setNoteCount]);
  Behavon.useSignal(arrayStatePort, "touchNote", touchNote);
  Behavon.useExport(arrayStatePort, "touchNote");

  const reset = Behavon.useCallback(() => {
    setAt([], INITIAL_GRID);
    setNoteCount(0);
  }, [setAt, setNoteCount]);
  Behavon.useSignal(arrayStatePort, "reset", reset);
  Behavon.useExport(arrayStatePort, "reset");

  return grid;
};
