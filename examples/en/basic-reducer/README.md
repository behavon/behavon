# Basic: Reducer transitions (useReducer)

Initializes state lazily with `useReducer(reducer, initialArg, init)` and transitions balance and last-action status through explicit actions.

## Learning guide

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `basic-reducer` · **Tier**: Basic · Single feature · **Topic**: State and derivation
- **When to read**: When centralizing multiple action transitions and invariants inside a single pure reducer
- **Keywords**: `#State & derivation`
<!-- catalog-meta:end -->

1. **Purpose** — See how `useReducer` centralizes multi-field updates and guard rules (such as rejecting overdrafts) inside a pure `reducer` and lazy `init` function.
2. **APIs used** — [`useReducer`](../../../docs/en/api/useReducer.md) receives `ledgerReducer`, `startingBalance`, and `initLedgerState`. Commands arrive through `useSignal`, `useCallback`.
3. **Prerequisites** — Review [`basic-state`](../basic-state/) first to compare direct state setters against action dispatch.
4. **Run and observe** — Starting at `10`, click **Deposit 10** (`20`), then **Withdraw 5** (`15`). Clicking **Withdraw 20** keeps the balance at `15` while recording `Insufficient balance (rejected 20)`. Clicking **Reset** restores `10`.
5. **Try changing** — Change `ledgerReducer` to clamp withdrawals down to `0` instead of rejecting, or pass `-5` to `Behavon.createModel(BasicReducer, -5)` to see `initLedgerState` clamp negative inputs to `0`.
6. **Related examples** — Compare single-value setters in [`basic-state`](../basic-state/), and explore larger transition flows in [`todo-list`](../todo-list/) and [`vending-machine`](../vending-machine/).

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'Basic: Reducer transitions (useReducer)' in the demo app (`npm run demo:en`) and try the following.

1. Click 'Deposit 10' to bring the balance to 20.
2. Click 'Withdraw 5' to bring the balance to 15.
3. Click 'Withdraw 20' to trigger an overdraft refusal and verify the balance stays at 15.
<!-- demo-guide:end -->

## Files

| File | Role |
| --- | --- |
| [basic-reducer.ts](./basic-reducer.ts) | `initLedgerState`, `ledgerReducer`, `BasicReducer` Model, and `BasicReducerPort`. |
| [basic-reducer-view.tsx](./basic-reducer-view.tsx) | `BasicReducerScreen` React component rendering balance, last action, and action buttons. |
| [basic-reducer.test.ts](./basic-reducer.test.ts) | Verifies lazy initialization and deposit, withdraw, rejection, and reset transitions. |
| [basic-reducer-view.test.tsx](./basic-reducer-view.test.tsx) | Verifies DOM updates for every dispatched action button. |

## Usage

```tsx
const model = Behavon.createModel(BasicReducer, 10)
root.render(<BasicReducerScreen model={model} />)
// after unmounting the screen
model.dispose()
```
