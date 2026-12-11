# `useLabelState(id, initial)` / `transaction`

Commits or rolls back several state changes at once.

```ts
function useLabelState<State>(id: StateId<State>, initial: State | (() => State)): readonly [State, StateSetter<State>]

const transaction: {
  atomic(states: readonly StateId<unknown>[], body: (access: { get, set }) => boolean): boolean
  start(id: TransactionId, states: readonly StateId<unknown>[]): void
  run<Result>(id: TransactionId, body: (access: { get, set }) => Result): Result
  commit(id: TransactionId): void
  rollback(id: TransactionId): void
}
```

## `useLabelState(id, initial)`

The same as [`useState`](./useState.md), but attaches a `StateId` made with [`createId({ name: Behavon.StateType<T>() })`](./createId.md) to the state. Transactions handle only states with a `StateId`. The same `StateId` is separate for each instance.

## `transaction`

| Call | What it does |
| --- | --- |
| `atomic(states, body)` | Locks the states, runs the body synchronously and commits only on `true`. No separate `TransactionId` is needed. |
| `start(id, states)` | Starts with a `TransactionId` made by [`createId()`](./createId.md) and locks `states`. |
| `run(id, body)` | Runs `body` synchronously and returns its result. `body` reads the current value inside the transaction with `get(stateId)` and changes it at once with `set(stateId, next)`. |
| `commit(id)` | Commits the changed values at once and evaluates the Model again right there. |
| `rollback(id)` | Discards the changed values. |

## Behavior

- Call `atomic`, `start`, `run`, `commit`, and `rollback` inside a callback made with [`useCallback`](./useCallback.md).
- Use `atomic` for work that fits in one callback to avoid leaving locks open between calls. Its `get` and `set` follow the rules of `run`. Only a literal `true` makes `atomic` return `true`. Any other synchronous result, including a missing return, discards the changes and returns `false`. Store any additional result in an outer variable.
- In a nested call, `true` joins the outer commit. Returning `false` discards only the inner changes. A coordinator can call `atomic([], body)` with `let ok = false` and return that flag so the whole operation rolls back if no synchronous reply arrives.
- A thrown body error rolls back that scope and propagates. Returning a Promise rolls back and throws a synchronous-body error. Evaluation failures follow the `commit` rules below. Errors from Effects or Snapshot subscribers can reach the caller after the state has already committed.
- If an error leaves `run`, the transaction is rolled back and ended, and the error is thrown as is.
- If an error is thrown outside `run` after `start` so that `commit` or `rollback` is never reached, the transaction stays open and its `states` stay locked. They are released only by `rollback` with that id or by terminating the Model. Put code that can throw inside `run`, or wrap the code after `start` in `try`/`catch` and call `rollback`.
- Subscribers of a [Snapshot](./useSnapshot.md) published from an Effect of a Model re-evaluated by `commit` are called after all Effects of that `commit` have finished. A subscriber sees the values committed together either all unchanged or all changed.
- If the evaluation of `commit` fails, the Model that raised the error is terminated and `commit` throws the error. Other Models that joined the same transaction are not terminated. Only the values changed in the transaction are discarded, and changes queued by a setter before it are applied in the next microtask.
- Locked states are changed only with `set` inside `run`. Calling a locked `useLabelState` setter throws an error regardless of where it is called (inside `run`, in another callback, or during Model evaluation). Calling an unlocked `useLabelState` setter inside `run` also throws an error.
- A `useState` setter, a `useArrayState` `setAt` (including `setAt.unsafe`), or a `useReducer` dispatch called inside `run` is not part of the transaction and applies separately after it ends. In development mode, it prints a warning.
- When another Model starts its own transaction inside `run`, it joins the outer transaction and is committed together at the outermost `commit`.
- If the Model is terminated without ending the transaction, the changes are discarded.
- One `TransactionId` is one transaction per Model instance. Calling `start` again with the same id on the same instance after the transaction has ended (`commit` or `rollback`) throws an error. Create a new id with `createId()` for each transaction.

## Example

```ts
import Behavon, { type Model, type Signal } from "behavon"

const states = Behavon.createId({
  from: Behavon.StateType<number>(),
  to: Behavon.StateType<number>(),
})

interface AccountsPort {
  transfer: Signal<[amount: number]>
}

const accountsPort = Behavon.createPort<AccountsPort>({ transfer: Behavon.SignalType() })

const Accounts: Model<undefined, string, AccountsPort> = () => {
  const [from] = Behavon.useLabelState(states.from, 100)
  const [to] = Behavon.useLabelState(states.to, 0)

  const transfer = Behavon.useCallback((amount: number) => {
    const id = Behavon.createId()
    Behavon.transaction.start(id, [states.from, states.to])
    const enough = Behavon.transaction.run(id, ({ get, set }) => {
      set(states.from, n => n - amount)
      set(states.to, n => n + amount)
      return get(states.from) >= 0
    })
    if (enough) Behavon.transaction.commit(id)
    else Behavon.transaction.rollback(id)
  }, [])
  Behavon.useSignal(accountsPort, "transfer", transfer)
  Behavon.useExport(accountsPort, "transfer")

  return `${from} / ${to}`
}

const accounts = Behavon.createModel(Accounts, undefined)
accounts.transfer(30) // result: "70 / 30"
accounts.transfer(100) // not enough balance, rolled back. The result stays "70 / 30"
```

## Example 2. Transferring in one call

```ts
import Behavon, { type Model, type Signal } from "behavon"

const states = Behavon.createId({
  from: Behavon.StateType<number>(),
  to: Behavon.StateType<number>(),
})

interface AccountsPort {
  transfer: Signal<[amount: number]>
}

const accountsPort = Behavon.createPort<AccountsPort>({ transfer: Behavon.SignalType() })

const Accounts: Model<undefined, string, AccountsPort> = () => {
  const [from] = Behavon.useLabelState(states.from, 100)
  const [to] = Behavon.useLabelState(states.to, 0)

  const transfer = Behavon.useCallback((amount: number) => {
    Behavon.transaction.atomic([states.from, states.to], ({ get, set }) => {
      set(states.from, n => n - amount)
      set(states.to, n => n + amount)
      return get(states.from) >= 0
    })
  }, [])
  Behavon.useSignal(accountsPort, "transfer", transfer)
  Behavon.useExport(accountsPort, "transfer")

  return `${from} / ${to}`
}

const accounts = Behavon.createModel(Accounts, undefined)
accounts.transfer(30) // result: "70 / 30"
accounts.transfer(100) // not enough balance, rolled back. The result stays "70 / 30"
```
