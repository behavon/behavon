# Basic: Commit or roll back a transfer with transaction.atomic

## Learning guide

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `basic-transaction-atomic` · **Tier**: Basic · Single feature · **Topic**: Consistency and history
- **When to read**: When coordinating a transfer across Models using synchronous replies
- **Keywords**: `#Transactions & Undo/Redo`
<!-- catalog-meta:end -->

1. **Purpose** — A coordinator uses both accounts’ replies to commit or roll back a transfer without locking any states of its own.
2. **APIs used** — [`transaction.atomic`](../../../docs/en/api/transaction.md), `useLabelState`, `useSignal`, `useSnapshot`, `createModel`.
3. **Prerequisites** — [Basic: State updates (useState)](../basic-state/) and synchronous Signal calls.
4. **Run and observe** — Click 'Transfer 30' to change the balances from 100 and 0 to 70 and 30. Click 'Transfer 200'. The deposit returns true, but the withdrawal returns false, so both balances stay at 70 and 30. Without a reply, ok stays false. A joined deposit returns true when its body succeeds. An outer false still discards that deposit.
5. **Try changing** — Change the withdrawal condition to get(states.balance) >= 50 and try two transfers of 30.
6. **Related examples** — [Basic: Atomic commit, rollback & Undo (transaction)](../basic-transaction/), [Atomic multi-account bank transfer](../bank-transfer/).

## Usage

```tsx
const model = createTransfer()
root.render(<AtomicTransferView model={model} />)
// After unmounting the screen
model.dispose()
```

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'Basic: Commit or roll back a transfer with transaction.atomic' in the demo app (`npm run demo:en`) and try the following.

1. Click 'Transfer 30' to change the balances from 100 and 0 to 70 and 30.
2. Click 'Transfer 200'. The deposit returns true, but the withdrawal returns false, so both balances stay at 70 and 30.
<!-- demo-guide:end -->
