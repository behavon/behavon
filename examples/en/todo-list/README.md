# Todo list

Adds, completes, and deletes tasks, and filters them.

## Learning guide

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `todo-list` · **Tier**: Integrated · Small flow · **Topic**: State and UI
- **When to read**: When separating domain reducer logic from a Presenter Model with fine-grained per-area Snapshots
- **Keywords**: `#State & derivation` `#React & UI binding` `#Model assembly & wiring`
<!-- catalog-meta:end -->

1. **Purpose** — A list where you add tasks, complete them, and filter them.
2. **APIs used** — `useReducer`, `useMemo`, `createPort`, `usePort`, `useExport`, `useSnapshot`
3. **Prerequisites** — [Basic: Reducer transitions (useReducer)](../basic-reducer/), [Basic: Derived memoization (useMemo · useCallback)](../basic-memo/), [Basic: Ports & selective Snapshots (createPort · useSnapshot)](../basic-port-snapshot/)
4. **Run and observe** — Type a task and click Add. Tick a checkbox to complete a task. The 'n left' count below goes down. Click Active and Completed to filter the list. Add a task while Completed is on: it does not show in the list and only 'n left' goes up. Click All to see it. Clear completed removes the completed tasks.
5. **Try changing** — Add a 'Mark all completed' action to TodoDomain's reducer and TodoApp's Port, and observe how the footer child snapshot updates independently.
6. **Related examples** — [Counter](../counter/), [Team board](../team-board/), [MVP vs MVVM vs MVA architecture comparison](../mv-patterns/)

## What it shows

- State transitions with [`useReducer`](../../../docs/en/api/useReducer.md)
- Derived values (remaining count, filtered list) with [`useMemo`](../../../docs/en/api/useMemo.md)
- Publishing the list, footer, and input areas separately as children of [`useSnapshot`](../../../docs/en/api/useSnapshot.md). Typing in the input does not redraw the list or the footer.
- Separating a Domain that holds state from a Presenter that builds screen values; the Domain connects its own Signal to the Presenter's Slot with [`useConnect`](../../../docs/en/api/useConnect.md)
- The screen receives only the App, with the Domain and Presenter hidden. The App forwards commands to the Domain and re-exposes the Presenter's snapshot id with the third argument of [`useExport`](../../../docs/en/api/useExport.md)

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'Todo list' in the demo app (`npm run demo:en`) and try the following.

1. Type a task and click Add.
2. Tick a checkbox to complete a task. The 'n left' count below goes down.
3. Click Active and Completed to filter the list.
4. Add a task while Completed is on: it does not show in the list and only 'n left' goes up. Click All to see it.
5. Clear completed removes the completed tasks.
<!-- demo-guide:end -->

## Files

| File | Role |
| --- | --- |
| [todo-domain.ts](./todo-domain.ts) | `TodoDomain`. Changes state with a reducer and sends it to the Presenter with the `changed` Signal on every change. |
| [todo-presenter.ts](./todo-presenter.ts) | `TodoPresenter`. Builds the list, footer, and input values from the received state and publishes only the areas whose values changed. |
| [todo-app.ts](./todo-app.ts) | `TodoApp` and the assembly function `createTodoList`. Cleanup runs in the reverse order of creation. |
| [todo-view.tsx](./todo-view.tsx) | The input, list, and footer components, each subscribing only to its own snapshot. |
| [todo-list.test.ts](./todo-list.test.ts) | Checks commands, per-area notifications, the hidden Models, and cleanup. |
| [todo-view.test.tsx](./todo-view.test.tsx) | Checks adding, completing, filtering, and cleanup on screen. |

```text
React ──command──▶ TodoApp ──command──▶ TodoDomain
  ▲                                       │ changed (Signal)
  │                                       ▼
  └──── snapshot ◀──── TodoPresenter.show (Slot)
```

## Why `TodoApp` is here

`TodoDomain` (commands) and `TodoPresenter` (view values) are not separate domain concerns, but an internal write/read split of a single todo-list concern. Because the input, list, and footer components all use both sides together, `TodoApp` hides that internal split behind a single boundary for the screen. By contrast, when distinct concerns each pair with their own view area, each component receives only the Model ref for its concern without a forwarding Model, as in [team-board](../team-board/README.md).

## Usage

```tsx
const todos = createTodoList(["Buy milk"])
root.render(<TodoView app={todos.app} />)
// after unmounting the screen
todos.dispose()
```
