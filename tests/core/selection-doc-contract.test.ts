import Behavon from "behavon";
import { expect, it } from "vitest";
import { inspectModelInstanceForTests } from "../../src/internal/model-inspection";

it("uses root predicates separately from per-parent target-list selectors", () => {
  type Row = { id: string; cells: readonly number[] };
  function Table() {
    const tool = Behavon.useSelection<Row, number>();
    return tool;
  }
  const model = Behavon.createModel(Table, undefined);
  const tool = inspectModelInstanceForTests(model).output as ReturnType<typeof Table>;
  try {
    const document = tool.document;
    const rows = document.selectAll().data([
      { id: "A", cells: [10, 20] },
      { id: "B", cells: [30] },
    ]).join(enter => enter.append(row => ({ id: row.id })));
    rows.selectAll().data(row => row.cells).join(enter => enter.append(() => ({})));

    const selected = document.selectAll(row => row.id === "B");
    expect(selected.data()).toEqual([{ id: "B", cells: [30] }]);
    expect(selected.selectAll().data()).toEqual([30]);
    expect(rows.selectAll(function () { return document.children(this); }).data()).toEqual([10, 20, 30]);
    expect(rows.selectAll<number>(function (row) {
      return row.id === "A" ? document.children(this) : null;
    }).data()).toEqual([10, 20]);
    expect(rows.selectAll(() => undefined).empty()).toBe(true);
  } finally {
    model.dispose();
  }
});
