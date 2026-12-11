import { useSyncExternalStore } from "react";
import Behavon, { type TypedModelRef } from "behavon";
import type { ArrayStatePort } from "./basic-array-state";

export function BasicArrayStateView({
  gridModel,
}: {
  readonly gridModel: TypedModelRef<ArrayStatePort>;
}) {
  const view = useSyncExternalStore(
    Behavon.subscribe(gridModel.view),
    Behavon.getSnapshot(gridModel.view),
  );
  if (view === undefined) return null;

  return (
    <section aria-label="Array state and dirty tracking">
      <table data-grid>
        <tbody>
          {view.grid.map((row, r) => (
            <tr key={r}>
              {row.map((cell, c) => (
                <td key={c} data-cell={`${r}-${c}`}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        Dirty rows (<code>dirty.indices()</code>):{" "}
        <output data-field="dirty-rows">[{view.dirtyRows.join(", ")}]</output>
      </p>
      <p>
        Dirty cells:{" "}
        <output data-field="dirty-cells">
          {view.dirtyCells.length === 0 ? "none" : view.dirtyCells.join(", ")}
        </output>
      </p>
      <p>
        Row count changed (<code>dirty.lengthChanged()</code>):{" "}
        <output data-field="length-changed">{String(view.lengthChanged)}</output>
      </p>
      <p>
        Array untouched (<code>dirty.isEmpty</code>):{" "}
        <output data-field="is-empty">{String(view.isEmpty)}</output> (note count:{" "}
        <output data-field="note-count">{view.noteCount}</output>)
      </p>
      <button type="button" onClick={() => gridModel.incrementCell(0, 1)}>(0, 1) +1</button>
      <button type="button" onClick={() => gridModel.appendRow()}>Append row</button>
      <button type="button" onClick={() => gridModel.touchNote()}>Touch note</button>
      <button type="button" onClick={() => gridModel.reset()}>Reset</button>
    </section>
  );
}
