import { useState, useSyncExternalStore } from "react";
import Behavon, { type SnapshotId, type TypedModelRef } from "behavon";
import type { MembersScreenPort } from "./members";
import type { SummaryPort } from "./summary";
import type { TasksScreenPort } from "./tasks";

export interface BoardViewProps {
  readonly members: TypedModelRef<MembersScreenPort>;
  readonly tasks: TypedModelRef<TasksScreenPort>;
  readonly summary: TypedModelRef<SummaryPort>;
}

function useView<Value>(id: SnapshotId<Value>): Value | undefined {
  return useSyncExternalStore(Behavon.subscribe(id), Behavon.getSnapshot(id));
}

function MemberList({ members }: { readonly members: TypedModelRef<MembersScreenPort> }) {
  const view = useView(members.view);
  if (view === undefined) return null;
  return (
    <nav aria-label="Members">
      {view.members.map((member) => (
        <button key={member.id} type="button" aria-pressed={view.selectedId === member.id} onClick={() => members.select(member.id)}>
          {member.name}
        </button>
      ))}
    </nav>
  );
}

function TaskList({ tasks }: { readonly tasks: TypedModelRef<TasksScreenPort> }) {
  const view = useView(tasks.view);
  const [title, setTitle] = useState("");
  if (view === undefined) return null;
  return (
    <section aria-label="Tasks">
      <form onSubmit={(event) => { event.preventDefault(); tasks.add(title); setTitle(""); }}>
        <input aria-label="New task" placeholder="New task" value={title} onChange={(event) => setTitle(event.target.value)} />
        <button type="submit" disabled={title.trim() === "" || view.loading}>
          {view.assignee === undefined ? "Add" : `Add for ${view.assignee.name}`}
        </button>
      </form>
      <button type="button" disabled={view.loading} onClick={() => tasks.load()}>Reload from server</button>
      {view.loading && <p role="status">Talking to the server…</p>}
      {view.error !== undefined && <p role="alert">{view.error}</p>}
      <ul>
        {view.tasks.map((task) => (
          <li key={task.id}>
            <label>
              <input type="checkbox" checked={task.completed} onChange={() => tasks.toggle(task.id)} />
              {task.title}
            </label>
            <span>{task.assignee?.name ?? "Unassigned"}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function SummaryBar({ summary }: { readonly summary: TypedModelRef<SummaryPort> }) {
  const view = useView(summary.view);
  if (view === undefined) return null;
  return <p aria-label="Progress">{view.completed}/{view.total} done ({view.progress}%)</p>;
}

export function BoardView({ members, tasks, summary }: BoardViewProps) {
  return (
    <main>
      <MemberList members={members} />
      <TaskList tasks={tasks} />
      <SummaryBar summary={summary} />
    </main>
  );
}
