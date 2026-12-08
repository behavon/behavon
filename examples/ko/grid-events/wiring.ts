import Behavon, { type Model, type TypedModelRef } from "behavon";
import { Cells, type CellsPort } from "./cells";
import { Groups, type GroupsPort } from "./groups";

export interface WiringInput {
  readonly groups: TypedModelRef<GroupsPort>;
  readonly cells: TypedModelRef<CellsPort>;
}

/** 두 Model의 Signal을 상대의 Slot에 잇습니다. Cells와 Groups는 서로를 모릅니다. */
export const Wiring: Model<WiringInput, undefined> = (input) => {
  const g = Behavon.usePort(input.groups);
  const c = Behavon.usePort(input.cells);
  Behavon.useConnect(g.groupAdded, c.allocateRow);
  Behavon.useConnect(c.rowsChanged, g.applyRowDeltas);
  return undefined;
};

/** Groups, Cells, 배선을 만듭니다. 연결에는 위계가 없어 정리 순서에 제약이 없습니다. */
export function createGrid(titles: readonly string[]) {
  const groups = Behavon.createModel(Groups, titles);
  const cells = Behavon.createModel(Cells, titles.length);
  const wiring = Behavon.createModel(Wiring, { groups, cells });
  return {
    groups,
    cells,
    dispose() {
      wiring.dispose();
      cells.dispose();
      groups.dispose();
    },
  };
}
