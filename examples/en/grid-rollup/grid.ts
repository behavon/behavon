import Behavon from "behavon";
import { Cells } from "./cells";
import { Groups } from "./groups";

/** Creates Cells and the Groups that reads its sums. `dispose` releases the observing Groups first. */
export function createGrid(titles: readonly string[]) {
  const cells = Behavon.createModel(Cells, { seq: 0, rowCount: titles.length });
  const groups = Behavon.createModel(Groups, { titles, cells });
  return {
    cells,
    groups,
    dispose() {
      groups.dispose();
      cells.dispose();
    },
  };
}
