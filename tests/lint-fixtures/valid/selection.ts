import Behavon from "behavon";

export function SelectionModel(rows: readonly number[]) {
  const tool = Behavon.useSelection<number>();
  const apply = Behavon.useCallback(() => {
    tool.document.selectAll().data(rows).join(e => e.append(() => ({})));
  }, [rows]);
  return apply;
}

const lookalike = { selectAll: () => ({ data: (rows: readonly number[]) => rows }) };

export function SelectionReadModel(rows: readonly number[]) {
  const tool = Behavon.useSelection<number>();
  const { document } = tool;
  const detached = Behavon.useMutable(tool.createDocument<number>());
  const local = tool.createDocument<number>();
  const selected = document.selectAll();
  const reads = {
    nodes: document.selectAll().nodes(),
    data: selected.data(),
    size: local.selectAll().size(),
    empty: selected.merge(selected.enter()).selection().empty(),
    exits: selected.exit().node(),
    total: document.size,
    lookalike: lookalike.selectAll().data(rows),
  };
  Behavon.useEffect(() => {
    document.selectAll().data(rows).join(e => e.append(() => ({})));
    detached.get().selectAll().data(rows);
  }, [rows, document, detached]);
  const clear = Behavon.useCallback(() => {
    document.selectAll().remove();
  }, [document]);
  const onClick = () => {
    selected.filter(d => d > 1).remove();
  };
  return { reads, clear, onClick };
}
