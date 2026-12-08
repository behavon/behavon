import Behavon, { type Model, type Signal, type Slot, type SnapshotRootId } from "behavon";
import type { RowDelta } from "./row-delta";

export interface Group {
  readonly title: string;
  readonly sum: number;
}

export interface GroupsView {
  readonly groups: readonly Group[];
  /** 지금까지 받은 알림. 받은 순서대로입니다. */
  readonly received: readonly RowDelta[];
}

export interface GroupsPort {
  view: SnapshotRootId<GroupsView>;
  addGroup: Signal<[title: string]>;
  /** 그룹이 하나 늘었음을 알립니다. 누가 받는지는 모릅니다. */
  groupAdded: Signal;
  /** 행별 합계 알림을 받아 그 그룹의 합계를 바꿉니다. */
  applyRowDeltas: Slot<[deltas: readonly RowDelta[]]>;
}

const groupsPort = Behavon.createPort<GroupsPort>({
  view: Behavon.SnapshotType(),
  addGroup: Behavon.SignalType(),
  groupAdded: Behavon.SignalType(),
  applyRowDeltas: Behavon.SlotType(),
});

/** 그룹 이름과 합계. input은 처음 그룹 이름들입니다. */
export const Groups: Model<readonly string[], undefined, GroupsPort> = (titles) => {
  const viewId = Behavon.useExport(groupsPort, "view");
  const [groups, setAt] = Behavon.useArrayState<readonly Group[]>(() => titles.map((title) => ({ title, sum: 0 })));
  const [received, setReceived] = Behavon.useState<readonly RowDelta[]>([]);
  const [, publish] = Behavon.useSnapshot(viewId);
  Behavon.useEffect(() => publish({ groups, received }), [groups, publish, received]);

  const groupAddedBody = Behavon.useCallback(() => undefined, []);
  const groupAdded = Behavon.useSignal(groupsPort, "groupAdded", groupAddedBody);
  Behavon.useExport(groupsPort, "groupAdded");

  const addGroup = Behavon.useCallback((title: string) => {
    setAt([], (current) => [...current, { title, sum: 0 }]);
    groupAdded();
  }, [groupAdded, setAt]);
  Behavon.useSignal(groupsPort, "addGroup", addGroup);
  Behavon.useExport(groupsPort, "addGroup");

  // 받은 행만 고칩니다. 다른 그룹의 참조는 그대로입니다.
  const applyRowDeltas = Behavon.useCallback((deltas: readonly RowDelta[]) => {
    for (const delta of deltas) setAt([delta.row], (previous) => ({ ...previous, sum: delta.sum }));
    setReceived((previous) => [...previous, ...deltas]);
  }, [setAt, setReceived]);
  Behavon.useSlot(groupsPort, "applyRowDeltas", applyRowDeltas);

  return undefined;
};
