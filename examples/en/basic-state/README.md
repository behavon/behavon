# Basic: State updates (useState)

Reads an initial value with `useState` and compares direct value replacement against functional accumulation within a single batch.

## Learning guide

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `basic-state` · **Tier**: Basic · Single feature · **Topic**: State and derivation
- **When to read**: When learning how to declare Model state outside React and compare direct replacement vs functional batching
- **Keywords**: `#State & derivation`
<!-- catalog-meta:end -->

1. **Purpose** — Distinguish initial state setup, direct value replacement (`setCount(initial)`), and functional accumulation (`setCount((n) => n + step)`) by observing live results.
2. **APIs used** — [`useState`](../../../docs/en/api/useState.md) manages both `count` and `step`. Commands arrive through `useSignal`, `useCallback` and are published with `useExport`, `useSnapshot`.
3. **Prerequisites** — None. This is the first introductory `Basic` exercise.
4. **Run and observe** — From `0`, click **Increment once** to get `1`, then click **Set step to 2 and restart** followed by **Increment once** to get `2`. Next, compare **Direct value twice** (replaces twice with `count + step` from the same snapshot, adding `step` once) against **Functional twice** (chains pending updates, adding `2 * step`).
5. **Try changing** — Pass a different starting value such as `Behavon.createModel(BasicState, 10)` or call `setStepAndRestart(5)` to verify how initial value and step size interact.
6. **Related examples** — Compare explicit action transitions in [`basic-reducer`](../basic-reducer/), then move to the integrated [`counter`](../counter/) and [`todo-list`](../todo-list/) examples.

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'Basic: State updates (useState)' in the demo app (`npm run demo:en`) and try the following.

1. Click 'Increment once' to advance from the initial 0 to 1.
2. Click 'Set step to 2 and restart', then click 'Increment once' to get 2.
3. Click 'Reset' (count 0, step 1), then 'Direct value twice': count 1. Reset again before 'Functional twice': count 2. Each comparison starts from 0.
<!-- demo-guide:end -->

## Files

| File | Role |
| --- | --- |
| [basic-state.ts](./basic-state.ts) | `BasicState` Model and `BasicStatePort` exposing direct and functional state updates. |
| [basic-state-view.tsx](./basic-state-view.tsx) | `BasicStateScreen` React component rendering `count`, `step`, and comparison buttons. |
| [basic-state.test.ts](./basic-state.test.ts) | Verifies restarting with a new step and direct vs functional batching. |
| [basic-state-view.test.tsx](./basic-state-view.test.tsx) | Verifies DOM updates when clicking each button. |

## Usage

```tsx
const model = Behavon.createModel(BasicState, 0)
root.render(<BasicStateScreen model={model} />)
// after unmounting the screen
model.dispose()
```
