import Behavon, { type Model, type ModelInstance, type Signal, type SnapshotRootId } from "behavon";
import type { CellsInput, CellsPort } from "./cells";

export interface GroupsView {
  readonly titles: readonly string[];
  /** 그룹별 합계. Cells의 결과값을 그대로 씁니다. */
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

/** 그룹 이름을 관리하고 Cells의 행별 합계를 읽습니다. 그룹 개수가 바뀔 때만 Cells의 행 개수를 함께 바꿉니다. */
export const Groups: Model<GroupsInput, undefined, GroupsPort> = (input) => {
  const viewId = Behavon.useExport(groupsPort, "view");
  const [titles, setTitleAt] = Behavon.useArrayState<readonly string[]>(input.titles);
  const [rowSums, setCellsInput] = Behavon.useModel(input.cells);

  // 이름은 Cells와 무관하므로 setCellsInput을 부르지 않습니다. Cells는 다시 평가되지 않습니다.
  const renameGroup = Behavon.useCallback((row: number, title: string) => {
    setTitleAt([row], title);
  }, [setTitleAt]);
  Behavon.useSignal(groupsPort, "renameGroup", renameGroup);
  Behavon.useExport(groupsPort, "renameGroup");

  // 그룹이 늘면 Cells의 행도 늘어야 하므로 이때만 input을 바꿉니다.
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
