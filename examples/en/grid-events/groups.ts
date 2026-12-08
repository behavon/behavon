import Behavon, { type Model, type Signal, type Slot, type SnapshotRootId } from "behavon";
import type { RowDelta } from "./row-delta";

export interface Group {
  readonly title: string;
  readonly sum: number;
}

export interface GroupsView {
  readonly groups: readonly Group[];
  /** Every notice received so far, in the order received. */
  readonly received: readonly RowDelta[];
}

export interface GroupsPort {
  view: SnapshotRootId<GroupsView>;
  addGroup: Signal<[title: string]>;
  /** Tells that one group was added. Who receives it is unknown here. */
  groupAdded: Signal;
  /** Receives row sums and changes the sum of those groups. */
  applyRowDeltas: Slot<[deltas: readonly RowDelta[]]>;
}

const groupsPort = Behavon.createPort<GroupsPort>({
  view: Behavon.SnapshotType(),
  addGroup: Behavon.SignalType(),
  groupAdded: Behavon.SignalType(),
  applyRowDeltas: Behavon.SlotType(),
});

/** Group names and sums. The input is the group names at the start. */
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

  // Only the rows received are changed. The other groups keep their references.
  const applyRowDeltas = Behavon.useCallback((deltas: readonly RowDelta[]) => {
    for (const delta of deltas) setAt([delta.row], (previous) => ({ ...previous, sum: delta.sum }));
    setReceived((previous) => [...previous, ...deltas]);
  }, [setAt, setReceived]);
  Behavon.useSlot(groupsPort, "applyRowDeltas", applyRowDeltas);

  return undefined;
};
