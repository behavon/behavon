import Behavon, { type Model, type ModelInstance, type Signal, type SnapshotRootId } from "behavon";
import type { CellsInput, CellsPort } from "./cells";

export interface GroupsView {
  readonly titles: readonly string[];
  /** The sum of each group: the result of Cells as it is. */
  readonly sums: readonly number[];
  readonly total: number;
}

export interface GroupsPort {
  view: SnapshotRootId<GroupsView>;
  renameGroup: Signal<[row: number, title: string]>;
  addGroup: Signal<[title: string]>;
}

const groupsPort = Behavon.createPort<GroupsPort>({
  view: Behavon.SnapshotType(),
  renameGroup: Behavon.SignalType(),
  addGroup: Behavon.SignalType(),
});

export interface GroupsInput {
  readonly titles: readonly string[];
  readonly cells: ModelInstance<CellsInput, readonly number[], CellsPort>;
}

/** Keeps the group names and reads the row sums of Cells. Changes the row count of Cells only when the number of groups changes. */
export const Groups: Model<GroupsInput, undefined, GroupsPort> = (input) => {
  const viewId = Behavon.useExport(groupsPort, "view");
  const [titles, setTitleAt] = Behavon.useArrayState<readonly string[]>(input.titles);
  const [rowSums, setCellsInput] = Behavon.useModel(input.cells);

  // A name has nothing to do with Cells, so setCellsInput is not called. Cells is not evaluated again.
  const renameGroup = Behavon.useCallback((row: number, title: string) => {
    setTitleAt([row], title);
  }, [setTitleAt]);
  Behavon.useSignal(groupsPort, "renameGroup", renameGroup);
  Behavon.useExport(groupsPort, "renameGroup");

  // One more group needs one more row in Cells, so only here the input changes.
  const addGroup = Behavon.useCallback((title: string) => {
    setCellsInput((previous) => ({ seq: previous.seq + 1, rowCount: previous.rowCount + 1 }));
    setTitleAt([], (current) => [...current, title]);
  }, [setCellsInput, setTitleAt]);
  Behavon.useSignal(groupsPort, "addGroup", addGroup);
  Behavon.useExport(groupsPort, "addGroup");

  const view = Behavon.useMemo<GroupsView>(() => {
    const sums = titles.map((_, i) => rowSums[i] ?? 0);
    return { titles, sums, total: sums.reduce((a, b) => a + b, 0) };
  }, [rowSums, titles]);
  const [, publish] = Behavon.useSnapshot(viewId);
  Behavon.useEffect(() => publish(view), [publish, view]);

  return undefined;
};
