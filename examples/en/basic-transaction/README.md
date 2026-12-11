# Basic: Atomic commit, rollback & Undo (transaction)

Locks multiple `useLabelState` cells to commit or roll them back together, and drives an Undo/Redo stack of committed `(before, after)` pairs inside transactions.

## Learning guide

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `basic-transaction` · **Tier**: Basic · Single feature · **Topic**: Consistency and history
- **When to read**: When locking multiple states to commit atomically, roll back on invariant failure, and track Undo/Redo
- **Keywords**: `#Transactions & Undo/Redo`
<!-- catalog-meta:end -->

1. **Purpose** — See how `get` inside `transaction.run` immediately reads uncommitted writes, how `rollback` discards every staged write when an invariant fails, and how Undo/Redo updates balances and history atomically.
2. **APIs used** — [`createId`](../../../docs/en/api/createId.md) (`StateType<T>()` for `StateId`s and zero-arg `createId()` for `TransactionId`), [`useLabelState`](../../../docs/en/api/transaction.md), and `Behavon.transaction` (`start`, `run`, `commit`, `rollback`).
3. **Prerequisites** — Basic familiarity with [`useState`](../../../docs/en/api/useState.md) and [`useCallback`](../../../docs/en/api/useCallback.md); no prior example is required.
4. **Run and observe** — Starting at `left: 100 / right: 0`, click `Move 30 (commit)` to commit `70 / 30` synchronously and enable `Undo`. Click `Try move 200 (rollback — insufficient)`: `run` observes `stagedLeft=-130` via `get`, rolls back, and leaves both balances at `70 / 30`. Click `Undo` and `Redo` to step backward and forward.
5. **Try changing** — Change `nextLeft < 0` in [basic-transaction.ts](./basic-transaction.ts) to `nextLeft < 50` to enforce a minimum balance of 50, or start the Model with `50` instead of `100` so a second `Move 30 (commit)` rolls back.
6. **Related examples** — See multi-Model transactions joining across separate Models in [`bank-transfer`](../bank-transfer/README.md) and [`library-circulation`](../library-circulation/README.md).

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'Basic: Atomic commit, rollback & Undo (transaction)' in the demo app (`npm run demo:en`) and try the following.

1. Click 'Move 30 (commit)' to update left to 70 and right to 30 together and record one history entry.
2. Click 'Try move 200 (rollback — insufficient)' to trigger rollback and confirm both balances stay 70 and 30.
3. Click 'Undo' and 'Redo' to revert and reapply the committed transaction atomically.
<!-- demo-guide:end -->

## Files

| File | Role |
| --- | --- |
| [basic-transaction.ts](./basic-transaction.ts) | `StateId` definitions and the `BasicTransaction` Model with transactional move, Undo, and Redo. |
| [basic-transaction-view.tsx](./basic-transaction-view.tsx) | React view displaying `left`/`right` balances and commit/rollback/Undo/Redo buttons. |
| [basic-transaction.test.ts](./basic-transaction.test.ts) | Verifies synchronous `commit`, overdraft `rollback`, and Undo/Redo stack transitions. |
| [basic-transaction-view.test.tsx](./basic-transaction-view.test.tsx) | Verifies rendered balances and outcome labels across button clicks. |

## Usage

```tsx
const model = Behavon.createModel(BasicTransaction, 100)
root.render(<BasicTransactionView model={model} />)
// after unmounting the screen
model.dispose()
```
