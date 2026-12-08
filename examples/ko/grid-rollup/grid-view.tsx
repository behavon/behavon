import { useState, useSyncExternalStore } from "react";
import Behavon, { type SnapshotId, type TypedModelRef } from "behavon";
import { columnCount, type CellsPort } from "./cells";
import type { GroupsPort } from "./groups";

function useView<Value>(id: SnapshotId<Value>): Value | undefined {
  return useSyncExternalStore(Behavon.subscribe(id), Behavon.getSnapshot(id));
}

export interface GridViewProps {
  readonly cells: TypedModelRef<CellsPort>;
  readonly groups: TypedModelRef<GroupsPort>;
}

/** 그룹 표는 Groups의 snapshot만, 셀 표는 Cells의 snapshot만 읽습니다. */
export function GridView({ cells, groups }: GridViewProps) {
  return (
    <section>
      <GroupsPanel groups={groups} />
      <CellsPanel cells={cells} />
    </section>
  );
}

function GroupsPanel({ groups }: { readonly groups: TypedModelRef<GroupsPort> }) {
  const view = useView(groups.view);
  const [name, setName] = useState("");
  const [row, setRow] = useState(0);
  if (view === undefined) return null;
  const title = name.trim();
  return (
    <div>
      <h3>그룹</h3>
      <table aria-label="그룹">
        <thead>
          <tr><th>그룹</th><th>합계</th></tr>
        </thead>
        <tbody>
          {view.titles.map((groupTitle, r) => (
            <tr key={r}>
              <th scope="row">{groupTitle}</th>
              <td><output aria-label={`${r + 1}행 합계`}>{view.sums[r]}</output></td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr><th scope="row">전체</th><td><output aria-label="전체 합계">{view.total}</output></td></tr>
        </tfoot>
      </table>
      <label>이름 <input aria-label="이름" value={name} onChange={(event) => setName(event.target.value)} /></label>
      <label>
        행{" "}
        <select aria-label="행" value={row} onChange={(event) => setRow(Number(event.target.value))}>
          {view.titles.map((_, r) => <option key={r} value={r}>{r + 1}행</option>)}
        </select>
      </label>
      <button
        type="button"
        disabled={title === ""}
        onClick={() => {
          groups.renameGroup(row, title);
          setName("");
        }}
      >
        이름 바꾸기
      </button>
      <button
        type="button"
        disabled={title === ""}
        onClick={() => {
          groups.addGroup(title);
          setName("");
        }}
      >
        그룹 추가
      </button>
    </div>
  );
}

function CellsPanel({ cells }: { readonly cells: TypedModelRef<CellsPort> }) {
  const view = useView(cells.view);
  if (view === undefined) return null;
  const columns = Array.from({ length: columnCount }, (_, c) => c);
  return (
    <div>
      <h3>셀</h3>
      <p>셀을 누르면 1이 더해집니다.</p>
      <table aria-label="셀">
        <thead>
          <tr><th>행</th>{columns.map((c) => <th key={c}>{c + 1}열</th>)}</tr>
        </thead>
        <tbody>
          {view.rows.map((cellsOfRow, r) => (
            <tr key={r}>
              <th scope="row">{r + 1}행</th>
              {cellsOfRow.map((value, c) => (
                <td key={c}>
                  <button type="button" aria-label={`${r + 1}행 ${c + 1}열`} onClick={() => cells.editCell(r, c, value + 1)}>
                    {value}
                  </button>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p role="status">다시 더한 행: {view.resummed.length === 0 ? "없음" : view.resummed.map((r) => `${r + 1}행`).join(", ")}</p>
    </div>
  );
}
