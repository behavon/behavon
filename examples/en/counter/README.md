# Counter

Counts up and down, adds any amount, and resets to the starting value.

## Learning guide

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `counter` · **Tier**: Integrated · Small flow · **Topic**: State and UI
- **When to read**: When wiring your first standalone Model to a React screen through a public Port and Snapshot
- **Keywords**: `#State & derivation` `#React & UI binding`
<!-- catalog-meta:end -->

1. **Purpose** — The smallest Model: one number that goes up and down.
2. **APIs used** — `useState`, `createPort`, `useSignal`, `useExport`, `useSnapshot`, `subscribe`, `getSnapshot`
3. **Prerequisites** — [Basic: State updates (useState)](../basic-state/), [Basic: Ports & selective Snapshots (createPort · useSnapshot)](../basic-port-snapshot/)
4. **Run and observe** — Click +1 and -1 to change the number. +5 adds five at once. Reset goes back to the starting value, 0.
5. **Try changing** — Change the amount passed by the +5 button or the starting input, or guard the decrement callback so the count never drops below zero.
6. **Related examples** — [Basic: State updates (useState)](../basic-state/), [Todo list](../todo-list/), [MVP vs MVVM vs MVA architecture comparison](../mv-patterns/)

## What it shows

- Managing a value with [`useState`](../../../docs/en/api/useState.md)
- Declaring the snapshot and Signals to expose with [`createPort`](../../../docs/en/api/createPort.md) and opening them with [`useExport`](../../../docs/en/api/useExport.md)
- Publishing the values the screen needs (`count`, `isZero`) at once with [`useSnapshot`](../../../docs/en/api/useSnapshot.md)
- React reads them with [`subscribe` / `getSnapshot`](../../../docs/en/api/subscribe.md), and the buttons call only the exposed Signals

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'Counter' in the demo app (`npm run demo:en`) and try the following.

1. Click +1: 0 becomes 1. Click -1: it returns to 0.
2. Click +5: 0 becomes 5.
3. Reset goes back to the starting value, 0.
<!-- demo-guide:end -->

## Files

| File | Role |
| --- | --- |
| [counter.ts](./counter.ts) | The `Counter` Model and `CounterPort`. Its input is the starting value. |
| [counter-view.tsx](./counter-view.tsx) | The `CounterView` React component. It receives a `TypedModelRef<CounterPort>`. |
| [counter.test.ts](./counter.test.ts) | Checks that each command changes the snapshot. |
| [counter-view.test.tsx](./counter-view.test.tsx) | Checks that pressing buttons on screen changes the value. |

## Usage

```tsx
const counter = Behavon.createModel(Counter, 0)
root.render(<CounterView counter={counter} />)
// after unmounting the screen
counter.dispose()
```
