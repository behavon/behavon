import Behavon from "behavon";
import { Cells } from "./cells";
import { Groups } from "./groups";

/** Cells와 그 합계를 읽는 Groups를 만듭니다. `dispose`는 관찰하는 Groups를 먼저 정리합니다. */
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
