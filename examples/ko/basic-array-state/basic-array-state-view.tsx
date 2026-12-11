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
    <section aria-label="배열 상태와 dirty 추적">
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
        바뀐 행(<code>dirty.indices()</code>):{" "}
        <output data-field="dirty-rows">[{view.dirtyRows.join(", ")}]</output>
      </p>
      <p>
        바뀐 칸:{" "}
        <output data-field="dirty-cells">
          {view.dirtyCells.length === 0 ? "없음" : view.dirtyCells.join(", ")}
        </output>
      </p>
      <p>
        행 개수 변경(<code>dirty.lengthChanged()</code>):{" "}
        <output data-field="length-changed">{String(view.lengthChanged)}</output>
      </p>
      <p>
        배열 무변경(<code>dirty.isEmpty</code>):{" "}
        <output data-field="is-empty">{String(view.isEmpty)}</output> (메모 횟수:{" "}
        <output data-field="note-count">{view.noteCount}</output>)
      </p>
      <button type="button" onClick={() => gridModel.incrementCell(0, 1)}>(0, 1) +1</button>
      <button type="button" onClick={() => gridModel.appendRow()}>행 추가</button>
      <button type="button" onClick={() => gridModel.touchNote()}>메모 변경</button>
      <button type="button" onClick={() => gridModel.reset()}>초기화</button>
    </section>
  );
}
