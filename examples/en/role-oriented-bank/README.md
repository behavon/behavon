# Role-Oriented (ROP) dynamic bank context

A bank account example that builds the dynamic role binding and unbinding, multi-Context participation, role switching and atomic behavior composition of Role-Oriented Programming (ROP / Compartment-Role-Player) with Behavon's Context Weaving Models. The account (Player) does not know its roles; Contexts create and dispose role Models and attach them to the account.

The code is shared with the Korean example: [bank.ts](./bank.ts) re-exports `account.ts`, `roles.ts`, `transaction-context.ts` and `bank-context.ts` from `../../ko/role-oriented-bank/`.

## Problem and design choice

Accounts and balances must survive unbinding a savings role. Separate Account and Role lifetimes: BankContext manages savings roles and a temporary TransactionContext manages transfer roles. The Context creates and disposes Roles while Accounts retain their balances. Observe 1000?1100 with 10% interest, then 800/800 after transferring 300; unbinding savings removes only the role. Transfer roles live for the operation, and a limit breach rolls back atomically.

## Learning guide

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `role-oriented-bank` · **Tier**: Showcase · Domain theme · **Topic**: Editors and role composition
- **When to read**: When Accounts and balances must survive savings-role unbinding while transfer roles live only for one operation
- **Keywords**: `#Architecture & benchmarks` `#Transactions & Undo/Redo`
<!-- catalog-meta:end -->

1. **Purpose** — Pure Account Players know no roles; BankContext and TransactionContext dynamically bind, switch, and compose Savings, Source, and Target Roles.
2. **APIs used** — `useLabelState`, `transaction`, `useMutable`, `subscribe`, `getSnapshot`, `createModel`
3. **Prerequisites** — [Basic: Atomic commit, rollback & Undo (transaction)](../basic-transaction/), [Basic: Imperative mutable buffer (useMutable)](../basic-mutable/), [Atomic multi-account bank transfer](../bank-transfer/)
4. **Run and observe** — Click 'Bind savings (10%)' then 'Apply interest' to raise account A-1 from 1000 to 1100. Click 'Run role transfer' to move 300 from A-1 to B-1 so both accounts settle at 800. Lower Limit to 100 and click 'Run role transfer' to see atomic rollback on limit breach, then click 'Unbind savings' while preserving balance.
5. **Try changing** — Challenge: Define a new `CashbackRole` crediting 1% rewards and bind it dynamically in `BankContext` without modifying the `Account` Player Model.
6. **Related examples** — [Atomic multi-account bank transfer](../bank-transfer/), [Subject-Oriented (SOP) document editor](../subject-oriented-editor/), [MVP vs MVVM vs MVA architecture comparison](../mv-patterns/)

## What it shows

- **Player (`Account`)**: holds only its intrinsic identity (`id`, `owner`) and core balance (`balance`), and knows no Role or Context. `deposit` and `withdraw` each change the balance in one `Behavon.transaction`.
- **Roles (`SourceRole`, `TargetRole`, `SavingsRole`)**: subscribe to the Player's public `Snapshot` (`Behavon.subscribe` / `Behavon.getSnapshot`) and provide role-specific state (daily limit, incoming statistics, interest rate) and behavior.
- **Contexts (`BankContext`, `TransactionContext`)**
  - `BankContext`: binds and unbinds `SavingsRole` dynamically with `bindSavings` / `unbindSavings` (`createModel` / `dispose`). On each `transfer` it binds `SourceRole`/`TargetRole` for the moment through a `TransactionContext`, which switches roles.
  - `TransactionContext`: composes `SourceRole` and `TargetRole` into one `Behavon.transaction`. When the limit is exceeded (`DailyLimitExceededError`) or funds are short (`InsufficientFundsError`), everything, the deposit included, rolls back atomically.
  - The same `Account` Player keeps a consistent identity and balance while it takes part in `BankContext`'s `SavingsRole` and `TransactionContext`'s `SourceRole` at the same time.
- When `BankContext` is disposed, it disposes every `SavingsRole` it bound. The `Account`s stay.

## Behavon API boundaries

- **Single observer (`useModel`) restriction**: `Behavon.useModel(child)` forbids two or more parent Models from observing one `ModelInstance` at the same time (`already observed`). So for one Player to take part in several Contexts/Roles at once, it must be connected through a `Snapshot` (`Behavon.subscribe`/`Behavon.getSnapshot`), which allows many subscribers, and a `TypedModelRef` instead of `useModel`.
- **Static Port surface**: a `ModelInstance` exposes only the Port members declared when it is created, so an `applyInterest()` method cannot be attached to or removed from the `Account` object itself at runtime. Instead the Context Weaving Model manages the binding and delegates role behavior.
- **Static Hook order**: `useModel` cannot be called conditionally a dynamic number of times, so the set of Role instances that are added and removed dynamically (`SavingsRole`) has its lifetime managed inside the Context with `createModel` + `dispose()`.

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'Role-Oriented (ROP) dynamic bank context' in the demo app (`npm run demo:en`) and try the following.

1. Click 'Bind savings (10%)' then 'Apply interest' to raise account A-1 from 1000 to 1100.
2. Click 'Run role transfer' to move 300 from A-1 to B-1 so both accounts settle at 800.
3. Lower Limit to 100 and click 'Run role transfer': transfer-failed is shown, balances stay 800/800 and committed history stays at one entry. Click 'Unbind savings': the savings marker disappears while A-1 stays 800 and B-1 stays 800.
<!-- demo-guide:end -->

## Files

| File | Role |
| --- | --- |
| [bank.ts](./bank.ts) | Re-exports everything from the four Korean source files below. |
| [bank-view.tsx](./bank-view.tsx) | The English `RoleBankView` React component. |
| [bank.test.ts](./bank.test.ts) | English test suite covering `SavingsRole`, multi-context participation, and atomic transfer rollback. |
| [bank-view.test.tsx](./bank-view.test.tsx) | Checks dynamic `SavingsRole` binding and limit-breach rollback on screen. |

The Korean folder holds the shared source and the Korean tests:

| File | Role |
| --- | --- |
| [account.ts](../../ko/role-oriented-bank/account.ts) | The Player `Account` Model, `AccountPort` (`view`, `deposit`, `withdraw`) and `InsufficientFundsError` |
| [roles.ts](../../ko/role-oriented-bank/roles.ts) | `SourceRole` (withdraws within a daily limit), `TargetRole` (deposits and counts incoming transfers and their total), `SavingsRole` (applies interest), `DailyLimitExceededError` and the `AccountRef` type |
| [transaction-context.ts](../../ko/role-oriented-bank/transaction-context.ts) | The `TransactionContext` Model and `createTransactionContext(source account, target account, { dailyLimit, onOutcome })`, which creates the two roles and the Context together and disposes them together |
| [bank-context.ts](../../ko/role-oriented-bank/bank-context.ts) | The `BankContext` Model and `BankContextPort` (`bindSavings`, `unbindSavings`, `applyInterest`, `transfer`). Results are left in `lastMessage`, `savingsAccounts` and `transfers` of `view`. |
| [bank.test.ts](../../ko/role-oriented-bank/bank.test.ts) | Checks interest before and after binding `SavingsRole` and the balance kept after unbinding, the same account taking part in `SavingsRole` and `SourceRole` at once, and role switching for the same account with rollback on an exceeded limit and on short funds (only successful transfers are recorded). |

## Caveats

- The daily limit is counted per `SourceRole` instance. `BankContext.transfer` creates a new `SourceRole` for each transfer, so the limit applies to one transfer, not to a day's total.
- On screen, a blank limit means no limit, and a limit of 0 or below refuses every transfer.
- Interest is `Math.floor(balance × interest rate)`. When it is 0 or less nothing is deposited, but `lastMessage` still becomes `interest-applied:<id>`.
- When the transfer amount is 0 or less or `NaN`, `Account.deposit` throws `Error("Deposit amount must be positive")`. `TransactionContext` does not catch that error, so it is not recorded as `transfer-failed`; it comes out of the `bank.transfer(...)` call.

## Usage

```ts
const alice = Behavon.createModel(Account, { id: "A-1", owner: "Alice", initialBalance: 1000 })
const bob = Behavon.createModel(Account, { id: "B-1", owner: "Bob", initialBalance: 500 })
const bank = Behavon.createModel(BankContext, { accounts: { "A-1": alice, "B-1": bob } })

bank.bindSavings("A-1", 0.1)
bank.transfer("A-1", "B-1", 300, 400) // source account, target account, amount, daily limit
bank.applyInterest("A-1")

bank.dispose()
bob.dispose()
alice.dispose()
```
