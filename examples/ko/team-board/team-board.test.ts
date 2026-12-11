import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { createTeamBoard } from "./board";
import { createFakeTransport } from "./fake-transport";

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const members = [
  { id: "kim", name: "김" },
  { id: "lee", name: "이" },
];

describe("team-board", () => {
  it("assigns new tasks to the selected member", async () => {
    const server = createFakeTransport();
    const team = createTeamBoard({ members, transport: server.transport });
    const tasks = Behavon.getSnapshot(team.tasks.view);

    team.tasks.add("회의록 정리");
    await settle();
    expect(tasks()?.tasks.map((task) => task.assignee)).toEqual([undefined]);

    team.members.select("lee");
    await settle();
    expect(Behavon.getSnapshot(team.members.view)()?.selectedId).toBe("lee");
    expect(tasks()?.assignee).toEqual({ id: "lee", name: "이" });

    team.tasks.add("발표 준비");
    await settle();
    expect(tasks()?.tasks.map((task) => [task.title, task.assignee?.name])).toEqual([
      ["회의록 정리", undefined],
      ["발표 준비", "이"],
    ]);
    team.dispose();
  });

  it("ignores an unknown member", async () => {
    const server = createFakeTransport();
    const team = createTeamBoard({ members, transport: server.transport });
    team.members.select("nobody");
    await settle();
    expect(Behavon.getSnapshot(team.members.view)()?.selectedId).toBeUndefined();
    team.dispose();
  });

  it("uses the assignee committed when add was registered", async () => {
    const server = createFakeTransport();
    const team = createTeamBoard({ members, transport: server.transport });
    team.members.select("kim");
    team.tasks.add("바로 추가");
    await settle();
    expect(Behavon.getSnapshot(team.tasks.view)()?.tasks[0].assignee).toBeUndefined();
    team.dispose();
  });

  it("shows loading while the server works and the error when it fails", async () => {
    const server = createFakeTransport();
    const team = createTeamBoard({ members, transport: server.transport });
    const tasks = Behavon.getSnapshot(team.tasks.view);

    server.hold();
    team.tasks.add("보고서");
    await settle();
    expect(tasks()?.loading).toBe(true);
    server.release();
    await settle();
    expect(tasks()?.loading).toBe(false);
    expect(tasks()?.tasks).toHaveLength(1);

    server.failNext("서버 오류");
    team.tasks.add("실패할 일");
    await settle();
    expect(tasks()).toMatchObject({ loading: false, error: "서버 오류" });
    expect(tasks()?.tasks).toHaveLength(1);

    team.tasks.add("다시 시도");
    await settle();
    expect(tasks()?.error).toBeUndefined();
    team.dispose();
  });

  it("loads the stored tasks", async () => {
    const server = createFakeTransport([{ id: "t1", title: "저장된 일", completed: true, assignee: undefined }]);
    const team = createTeamBoard({ members, transport: server.transport });
    team.tasks.load();
    await settle();
    expect(Behavon.getSnapshot(team.tasks.view)()?.tasks.map((task) => task.title)).toEqual(["저장된 일"]);
    team.dispose();
  });

  it("derives the progress from the tasks", async () => {
    const server = createFakeTransport();
    const team = createTeamBoard({ members, transport: server.transport });
    const summary = Behavon.getSnapshot(team.summary.view);
    expect(summary()).toEqual({ total: 0, completed: 0, progress: 0 });

    team.tasks.add("하나");
    team.tasks.add("둘");
    team.tasks.add("셋");
    await settle();
    const [first] = Behavon.getSnapshot(team.tasks.view)()?.tasks ?? [];
    team.tasks.toggle(first.id);
    await settle();
    expect(summary()).toEqual({ total: 3, completed: 1, progress: 33 });
    team.dispose();
  });

  it("cleans up the previous report before the next one and on dispose", async () => {
    const log: string[] = [];
    const server = createFakeTransport();
    const team = createTeamBoard({
      members,
      transport: server.transport,
      reportTo: (report) => {
        log.push(`show ${report}`);
        return () => log.push(`hide ${report}`);
      },
    });
    team.tasks.add("하나");
    await settle();
    team.dispose();
    expect(log).toEqual(["show 남은 일 0개", "hide 남은 일 0개", "show 남은 일 1개", "hide 남은 일 1개"]);
  });

  it("releases every view on dispose", () => {
    const server = createFakeTransport();
    const team = createTeamBoard({ members, transport: server.transport });
    const ids = [team.members.view, team.tasks.view, team.summary.view];
    team.dispose();
    for (const id of ids) expect(() => Behavon.getSnapshot(id)).toThrow(/no live owner/);
  });
});
