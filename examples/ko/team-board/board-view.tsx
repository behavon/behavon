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
    <nav aria-label="팀원">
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
    <section aria-label="할 일">
      <form onSubmit={(event) => { event.preventDefault(); tasks.add(title); setTitle(""); }}>
        <input aria-label="새 할 일" placeholder="새 할 일" value={title} onChange={(event) => setTitle(event.target.value)} />
        <button type="submit" disabled={title.trim() === "" || view.loading}>
          {view.assignee === undefined ? "추가" : `${view.assignee.name}에게 추가`}
        </button>
      </form>
      <button type="button" disabled={view.loading} onClick={() => tasks.load()}>서버에서 다시 불러오기</button>
      {view.loading && <p role="status">서버와 통신 중…</p>}
      {view.error !== undefined && <p role="alert">{view.error}</p>}
      <ul>
        {view.tasks.map((task) => (
          <li key={task.id}>
            <label>
              <input type="checkbox" checked={task.completed} onChange={() => tasks.toggle(task.id)} />
              {task.title}
            </label>
            <span>{task.assignee?.name ?? "담당자 없음"}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function SummaryBar({ summary }: { readonly summary: TypedModelRef<SummaryPort> }) {
  const view = useView(summary.view);
  if (view === undefined) return null;
  return <p aria-label="진행률">{view.completed}/{view.total} 완료 ({view.progress}%)</p>;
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
