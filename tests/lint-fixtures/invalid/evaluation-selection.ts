import Behavon from "behavon";

export function EvaluationSelectionModel(values: readonly number[]) {
  const tool = Behavon.useSelection<number>();
  const { document, createDocument } = tool;
  const rows = document.selectAll();
  const { selectAll } = tool.document;
  tool.document.selectAll().data([1]).join(e => e.append(() => ({})));
  document.selectAll().data([2]);
  tool.createDocument<number>().selectAll().data([3]);
  createDocument<number>().selectAll().data([4]);
  rows.data(values);
  selectAll().data([5]);
  tool.document.selectAll(d => d > 1);
  document?.selectAll()?.filter(d => d > 1);
  rows.call(() => {});
  rows.property("score", 1);
  rows.datum(1);
  rows.exit().remove();
  let merged = rows;
  merged = merged.merge(rows.enter());
  merged.order();
  const sorted = Behavon.useMemo(() => document.selectAll().sort().size(), [document]);
  function edit() {
    document.selectAll().each(() => {});
  }
  edit();
  rows.selectAll();
  return sorted;
}
