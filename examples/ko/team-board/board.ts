import Behavon, { type TypedModelRef } from "behavon";
import { Members, type Member, type MembersScreenPort } from "./members";
import { Summary, type SummaryPort } from "./summary";
import { Tasks, type TasksScreenPort, type TaskTransport } from "./tasks";

export interface TeamBoardOptions {
  readonly members: readonly Member[];
  readonly transport: TaskTransport;
  readonly reportTo?: (report: string) => void | (() => void);
}

/** Creates Tasks, Members, and Summary. `dispose` releases them in reverse order. */
export function createTeamBoard(options: TeamBoardOptions) {
  const tasks = Behavon.createModel(Tasks, { transport: options.transport, reportTo: options.reportTo });
  const members = Behavon.createModel(Members, { members: options.members, listener: tasks });
  const summary = Behavon.createModel(Summary, tasks);
  const screen: {
    readonly members: TypedModelRef<MembersScreenPort>;
    readonly tasks: TypedModelRef<TasksScreenPort>;
    readonly summary: TypedModelRef<SummaryPort>;
  } = { members, tasks, summary };
  return {
    ...screen,
    dispose() {
      summary.dispose();
      members.dispose();
      tasks.dispose();
    },
  };
}
