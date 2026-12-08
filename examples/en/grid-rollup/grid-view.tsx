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

/** The group table reads only the snapshot of Groups; the cell table reads only the snapshot of Cells. */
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
      <h3>Groups</h3>
      <table aria-label="Groups">
        <thead>
          <tr><th>Group</th><th>Sum</th></tr>
        </thead>
        <tbody>
          {view.titles.map((groupTitle, r) => (
            <tr key={r}>
              <th scope="row">{groupTitle}</th>
              <td><output aria-label={`Row ${r + 1} sum`}>{view.sums[r]}</output></td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr><th scope="row">Total</th><td><output aria-label="Total sum">{view.total}</output></td></tr>
        </tfoot>
      </table>
      <label>Name <input aria-label="Name" value={name} onChange={(event) => setName(event.target.value)} /></label>
      <label>
        Row{" "}
        <select aria-label="Row" value={row} onChange={(event) => setRow(Number(event.target.value))}>
          {view.titles.map((_, r) => <option key={r} value={r}>Row {r + 1}</option>)}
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
        Rename
      </button>
      <button
        type="button"
        disabled={title === ""}
        onClick={() => {
          groups.addGroup(title);
          setName("");
        }}
      >
        Add group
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
      <h3>Cells</h3>
      <p>Click a cell to add 1.</p>
      <table aria-label="Cells">
        <thead>
          <tr><th>Row</th>{columns.map((c) => <th key={c}>Column {c + 1}</th>)}</tr>
        </thead>
        <tbody>
          {view.rows.map((cellsOfRow, r) => (
            <tr key={r}>
              <th scope="row">Row {r + 1}</th>
              {cellsOfRow.map((value, c) => (
                <td key={c}>
                  <button type="button" aria-label={`Row ${r + 1} column ${c + 1}`} onClick={() => cells.editCell(r, c, value + 1)}>
                    {value}
                  </button>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p role="status">Rows added again: {view.resummed.length === 0 ? "none" : view.resummed.map((r) => `row ${r + 1}`).join(", ")}</p>
    </div>
  );
}
