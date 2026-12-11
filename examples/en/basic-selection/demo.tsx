import { useSyncExternalStore } from "react";
import Behavon, { type Model, type SelectionTool, type Signal, type SnapshotRootId, type TypedModelRef } from "behavon";

interface Row { readonly id: string; readonly x: number }
class Circle {
  x = 0;
  selected = false;
  get cx() { return 30 + this.x * 8; }
}

const matrix = [
  [11975, 5871, 8916, 2868],
  [1951, 10048, 2060, 6171],
  [8010, 16145, 8090, 8045],
  [1013, 990, 940, 6907],
] as const;

interface Port {
  table: SnapshotRootId<SelectionTool<readonly number[], number>["document"]>;
  setMatrix: Signal<[rows: readonly (readonly number[])[]]>;
  view: SnapshotRootId<SelectionTool<Row, Row, Circle>["document"]>;
  apply: Signal<[rows: readonly Row[]]>;
  publish: Signal;
}
const port = Behavon.createPort<Port>({
  table: Behavon.SnapshotType(),
  setMatrix: Behavon.SignalType(),
  view: Behavon.SnapshotType(),
  apply: Behavon.SignalType(),
  publish: Behavon.SignalType(),
});

export const Lines: Model<undefined, undefined, Port> = () => {
  const id = Behavon.useExport(port, "view");
  const [, publish] = Behavon.useSnapshot(id);
  const tool = Behavon.useSelection<Row, Row, Circle>();
  const apply = Behavon.useCallback((rows: readonly Row[]) => {
    tool.document.selectAll().data(rows, row => row.id)
      .join(enter => enter.append(() => new Circle()))
      .property("selected", row => row.id === "B")
      .each(function (row) { this.x = row.x; });
  }, [tool]);
  const show = Behavon.useCallback(() => publish(tool.document), [publish, tool]);
  Behavon.useSignal(port, "apply", apply);
  Behavon.useSignal(port, "publish", show);
  Behavon.useExport(port, "apply");
  Behavon.useExport(port, "publish");
  const table = Behavon.useExport(port, "table");
  const [, publishTable] = Behavon.useSnapshot(table);
  const grid = Behavon.useSelection<readonly number[], number>();
  const setMatrix = Behavon.useCallback((rows: readonly (readonly number[])[]) => {
    const joined = grid.document.selectAll().data(rows).join(enter => enter.append(() => ({})));
    joined.selectAll().data(row => row).join(enter => enter.append(() => ({})));
    publishTable(grid.document);
  }, [grid, publishTable]);
  Behavon.useSignal(port, "setMatrix", setMatrix);
  Behavon.useExport(port, "setMatrix");
  Behavon.useEffect(() => { setMatrix(matrix); }, [setMatrix]);
  return undefined;
};

export function SelectionDemo({ model }: { readonly model: TypedModelRef<Port> }) {
  const view = useSyncExternalStore(Behavon.subscribe(model.view), Behavon.getSnapshot(model.view));
  const table = useSyncExternalStore(Behavon.subscribe(model.table), Behavon.getSnapshot(model.table));
  return <section data-selection-demo="">
    <h3>Keyed SVG circles</h3>
    <button onClick={() => model.apply([{ id: "A", x: 0 }, { id: "B", x: 10 }])}>A, B</button>
    <button onClick={() => model.apply([{ id: "B", x: 20 }, { id: "C", x: 30 }])}>B, C</button>
    <button onClick={() => model.publish()}>Publish</button>
    <button onClick={() => model.apply([{ id: "C", x: 5 }, { id: "B", x: 25 }])}>C, B</button>
    <svg viewBox="0 0 310 56" width="310" role="img" aria-label="Position by key">
      {view && Array.from(view.selection, ({ __data__: datum, cx, selected }) =>
        <g key={datum.id} data-id={datum.id}>
          <circle cx={cx} cy={25} r={18} fill={selected ? "#12665d" : "#394fa1"} />
          <text x={cx} y={30} fill="white" textAnchor="middle">{datum.id}</text>
        </g>)}
    </svg>
    <ul>{view && Array.from(view.selection, ({ __data__: datum }) => <li key={datum.id}>{datum.id} {datum.x}</li>)}</ul>
    <h3>D3 matrix by row</h3>
    <button onClick={() => model.setMatrix([[11975, 42], [], matrix[2], [...matrix[3], 7]])}>Change cells</button>
    <button onClick={() => model.setMatrix(matrix)}>Restore matrix</button>
    <table>
      <caption>Rows and cells matched by index</caption>
      <tbody>{table && Array.from(table.selection, (row, i) =>
        <tr key={i}>{Array.from(table.children(row), (cell, j) =>
          <td key={j} style={{ padding: "4px 10px", textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{cell.__data__}</td>)}</tr>)}</tbody>
    </table>
  </section>;
}
