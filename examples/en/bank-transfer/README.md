# Atomic multi-account bank transfer

Moves money between accounts and charges a fee. If the balance is short, the whole transfer is undone.

## Learning guide

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `bank-transfer` · **Tier**: Integrated · Small flow · **Topic**: Multi-Model changes and recovery
- **When to read**: When updating balances across multiple independent Account Models in one atomic transaction with full rollback
- **Keywords**: `#Transactions & Undo/Redo` `#Model assembly & wiring`
<!-- catalog-meta:end -->

1. **Purpose** — Moves money between accounts. The withdrawal, the deposit, the fee, and the record are committed together or undone together.
2. **APIs used** — `useLabelState`, `StateType`, `createId`, `transaction`, `createModel`
3. **Prerequisites** — [Basic: Atomic commit, rollback & Undo (transaction)](../basic-transaction/)
4. **Run and observe** — Send 1000 from Kim to Lee. Kim goes down by 1500 (the amount and the fee of 500) and the Fees account goes up by 500. Send 10000 from Kim to Lee. The balance does not cover it with the fee, so it fails and all three accounts stay as they were. Send 1000 again. It goes through and the failure message disappears. The Fees account cannot be the sender or the receiver. A transfer that names it is refused.
5. **Try changing** — Change the flat 500 fee to a 5% percentage fee and verify that all three accounts and the transfer log still roll back atomically when funds fall short.
6. **Related examples** — [Basic: Atomic commit, rollback & Undo (transaction)](../basic-transaction/), [Library circulation & Undo/Redo history](../library-circulation/), [Role-Oriented (ROP) dynamic bank context](../role-oriented-bank/), [Multi-trader market exchange simulation](../market-simulation/)

## What it shows

- Committing the withdrawal, deposit, fee, and record at once with [`useLabelState` and `transaction`](../../../docs/en/api/transaction.md)
- Deposits and withdrawals of an account (`Account`) each start their own transaction. Called alone, they commit right away; called inside `Bank`'s `transaction.run`, they join `Bank`'s transaction.
- When a withdrawal throws an insufficient-funds error, the error leaves `run` and the whole transaction is rolled back, including the other account's deposit and the transfer record made earlier.
- Failure records that must not be rolled back are kept separately with `useState` and recorded outside `run`

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'Atomic multi-account bank transfer' in the demo app (`npm run demo:en`) and try the following.

1. Send 1000 from Kim to Lee. Kim goes down by 1500 (the amount and the fee of 500) and the Fees account goes up by 500.
2. Send 10000 from Kim to Lee. The balance does not cover it with the fee, so it fails and all three accounts stay as they were.
3. Send 1000 again. It goes through and the failure message disappears.
4. The Fees account cannot be the sender or the receiver. A transfer that names it is refused.
<!-- demo-guide:end -->

## Files

| File | Role |
| --- | --- |
| [account.ts](./account.ts) | The `Account` Model. Its balance is a `useLabelState`, and its commands are `deposit` and `withdraw`. Insufficient funds is an `InsufficientFundsError`. |
| [bank.ts](./bank.ts) | The `Bank` Model (command `transfer`) and the assembly function `createBank`. |
| [bank-view.tsx](./bank-view.tsx) | Account balances, the transfer form, the last failure, and the transfer log. |
| [bank-transfer.test.ts](./bank-transfer.test.ts) | Checks transfers, rolling back everything on insufficient funds, two transfers in the same tick, invalid input, and using an account alone. |
| [bank-view.test.tsx](./bank-view.test.tsx) | Checks a transfer and a refused transfer on screen. |

## Note

- An account's changes that joined an outer transaction are committed only when `Bank` calls `commit`. The account's own `commit` only marks it finished.

## Usage

```tsx
const { bank, accounts, dispose } = createBank({
  accounts: { kim: { name: "Kim", balance: 10_000 }, lee: { name: "Lee", balance: 0 }, bank: { name: "Fees", balance: 0 } },
  feeAccount: "bank",
  fee: 500,
})
root.render(<BankView bank={bank} accounts={accounts} />)
// after unmounting the screen
dispose()
```
