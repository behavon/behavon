# Team board

Manages members and tasks separately, and makes the selected member the assignee of new tasks. Tasks are saved to a server.

## Learning guide

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `team-board` · **Tier**: Integrated · Small flow · **Topic**: Model assembly and data flow
- **When to read**: When assembling Member, Task, and Summary Models with Signal/Slot wiring and background persistence
- **Keywords**: `#Model assembly & wiring` `#React & UI binding` `#Async, network & resources`
<!-- catalog-meta:end -->

1. **Purpose** — A board where you pick a member and give them tasks. The members, the tasks, and the progress are separate Models.
2. **APIs used** — `useModel`, `usePort`, `useSignal`, `useSlot`, `useConnect`, `useEffect`
3. **Prerequisites** — [Basic: Child Model observation (useModel)](../basic-model-hierarchy/), [Basic: Signal/Slot wiring & event rules (useConnect · useListen · useRules)](../basic-connect/), [Basic: Effect setup & cleanup order (useEffect)](../basic-effect/)
4. **Run and observe** — Click a member. The add button changes to 'Add for Kim'. Once someone is picked you cannot go back to nobody. Type a task and add it. Tick it and the progress below changes. Reload from server goes back to the list stored on the server. Ticks are not stored there, so they are all cleared.
5. **Try changing** — Modify the Members Model so clicking the selected member again clears the selection, or include completion ticks in the saved transport payload.
6. **Related examples** — [Todo list](../todo-list/), [Grid row-delta event wiring](../grid-events/), [Concurrent multi-supplier quote aggregation](../quote-request/)

## What it shows

- Assembling several Models with [`createModel`](../../../docs/en/api/createModel.md) and passing them to each other as input
- Connecting the `selected` Signal that Members declares in its Port and opens to a Slot of Tasks with [`useConnect`](../../../docs/en/api/useConnect.md)
- A derived Model: Summary observes the result of Tasks with [`useModel`](../../../docs/en/api/useModel.md) and computes the progress
- Notifying the outside of reports (`reportTo`) with [`useEffect`](../../../docs/en/api/useEffect.md), running the cleanup before the next report and on termination
- Async commands that go through a server, keeping whether one is in progress and its error as state and showing them through snapshots
- Each view component receives only the Model ref for its own concern (`members`, `tasks`, `summary`) and connects to the snapshot and commands it needs

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'Team board' in the demo app (`npm run demo:en`) and try the following.

1. Click Kim. The add button changes to 'Add for Kim'. Once someone is picked you cannot go back to nobody.
2. Type a task and add it: one task assigned to Kim appears, progress 0/1 done (0%).
3. Tick it: progress becomes 1/1 done (100%).
4. Reload from server goes back to the list stored on the server. Ticks are not stored there, so they are all cleared.
<!-- demo-guide:end -->

## Files

| File | Role |
| --- | --- |
| [members.ts](./members.ts) | `Members`. The member list and selection. Selecting notifies Tasks through `selected`. |
| [tasks.ts](./tasks.ts) | `Tasks`. Tasks, assignee, in-progress flag, and error. Adding and loading go through a `TaskTransport`. |
| [summary.ts](./summary.ts) | `Summary`. Computes the total, completed count, and progress from the result of Tasks. |
| [board.ts](./board.ts) | The assembly function `createTeamBoard`. Creates the three Models, returns screen refs, and cleans up in the reverse order of creation. |
| [board-view.tsx](./board-view.tsx) | The member, task, and progress components. |
| [fake-transport.ts](./fake-transport.ts) | An in-memory server for tests and the demo. It can hold responses or make them fail. |
| [team-board.test.ts](./team-board.test.ts) | Checks assignment, in-progress and error state, loading, progress, report cleanup, and termination. |
| [board-view.test.tsx](./board-view.test.tsx) | Checks selecting a member, adding, completing, and progress on screen. |

```text
React ──▶ Members ──selected (Signal)──▶ Tasks.memberSelected (Slot)
      ├──▶ Tasks ──result──▶ Summary (useModel)
      └──▶ Summary
```

## Note

A callback registered on a Signal uses the values of the last committed evaluation. If you select a member and call `add` right away in the same flow, the previous assignee is used because the Model has not been evaluated again yet. This is the same as a React event handler using the values of the previous render.

## Usage

```tsx
declare const members: readonly Member[] // the team members
declare const transport: TaskTransport // the task server connection
const team = createTeamBoard({ members, transport })
root.render(<BoardView members={team.members} tasks={team.tasks} summary={team.summary} />)
// after unmounting the screen
team.dispose()
```
