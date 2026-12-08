import Behavon, { type Model, type TypedModelRef } from "behavon";
import { Cells, type CellsPort } from "./cells";
import { Groups, type GroupsPort } from "./groups";

export interface WiringInput {
  readonly groups: TypedModelRef<GroupsPort>;
  readonly cells: TypedModelRef<CellsPort>;
}

/** Connects the Signal of each Model to the Slot of the other. Cells and Groups do not know each other. */
export const Wiring: Model<WiringInput, undefined> = (input) => {
  const g = Behavon.usePort(input.groups);
  const c = Behavon.usePort(input.cells);
  Behavon.useConnect(g.groupAdded, c.allocateRow);
  Behavon.useConnect(c.rowsChanged, g.applyRowDeltas);
  return undefined;
};

/** Creates Groups, Cells, and the wiring. The connections have no hierarchy, so the release order is free. */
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
