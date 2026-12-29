---
name: behavon-authoring
description: Write and review Behavon Models (Behavon.useState, useArrayState, useSignal, useSlot, useConnect, useModel, usePort, useFuture, useResource, useLabelState/transaction, useMachine, useListen, useRules/Fact, transaction.atomic, behavon/time, behavon/testing). Use when code imports "behavon", or when asked to move state or behavior out of React components into Behavon Models.
---

# Writing Behavon Models

Behavon runs Models outside React. A Model is a function that calls Hooks with React's names and returns a value. The Hook rules are React's, but a Model renders nothing, and several Hooks exist only in Behavon. Do not carry React habits over without checking the rules below. The full documentation is in `llms-full.txt` next to this folder (in the npm package: `node_modules/behavon/llms-full.txt`).

## Rules that differ from React

- An instance exists only after `Behavon.createModel(Model, input)`, and it lives until the code that created it calls `dispose()`. It does not belong to a screen: a React component that reads it must not dispose it, and dropping the variable does not stop its timers. Take the React screen down first, then call `dispose()`.
- Each instance is evaluated on its own, in the next microtask after a state change. A successful outer `transaction.atomic` or `transaction.commit` evaluates several instances together.
- Call Hooks directly as `Behavon.useX(...)` at the top level, in a fixed order, and keep their results in variables. The Model body does no outside work: no Signal calls, no `publish`, no machine commands. Do side effects in `useEffect`, Signals, `useFuture` or `useResource`.
- Keep the definitions passed to `createModel` and `createPort` at module top level. A `createModel` call may instantiate a static Model inside a function; the creator owns disposal. Call `createResource`, `createRules` and `createMachine` directly at module top level. Do not define Models dynamically or perform instance creation as outside work during Model evaluation.
- A Model receives other instances as its input. There is no `useContext`. Read another instance's result with `useModel` (one observer per instance), use what it exposes with `usePort`.
- Everything created in an Effect (timers, sockets, listeners) must be removed by its cleanup function. A setter called after the Model is disposed does nothing, so a forgotten timer fails silently.
- Errors: a Signal or Slot that throws throws to its caller; an error while evaluating again after a state change terminates the Model and is reported like an unhandled React render error.

## Creating a static Model inside a function

```ts
function Counter() {
  const [count] = Behavon.useState(0)
  return count
}

function runCounter() {
  const counter = Behavon.createModel(Counter, undefined)
  try {
    // Use the instance here.
  } finally {
    counter.dispose()
  }
}
```

## Choosing state

| Need | Hook |
| --- | --- |
| A value that changes and causes evaluation | `useState`, or `useReducer` for actions |
| An array changed by index path | `useArrayState` |
| A value that changes without causing evaluation | `useMutable` |
| Grouped key joins and explicit publication of live targets | `useSelection` |
| Several states, possibly in several Models, committed or rolled back together | `createId` + `useLabelState` + `transaction.atomic` (return `true` to commit) or manual `transaction` |
| Async work with a state (pending, fulfilled, rejected) | `useFuture` |
| Something opened and closed (a connection, a subscription) | `createResource` + `useResource` |
| State changed by rewrite rules | `createMachine` + `useMachine` |
| Receive a Signal without exposing a receiving endpoint | `useListen` with a `useCallback` owned by the receiving Model |
| Stage Signal facts and explicitly ask or decide rules | `createRules` + `Fact` + `useRules` |
| Deadlines and periodic ticks | `Deadline`, `Heartbeat` from `behavon/time` |
| Drive Models and virtual time in tests | `createTestDriver`, `createVirtualClock`, `drain` from `behavon/testing` |

See [useListen](../../docs/en/api/useListen.md), [useRules and Fact](../../docs/en/api/useRules.md), [time Models](../../docs/en/api/time.md), and [testing](../../docs/en/testing.md). `ask` does not consume facts; `decide` can consume the facts selected with `take`. Signal delivery stages facts but does not automatically decide rules.

## Array state by index path (`useArrayState`)

Use `Behavon.useArrayState(initial)` for grids, matrices, nested arrays, or TypedArrays where updates target index paths and downstream calculations should inspect only changed indices via `dirty` (`dirty.isInitial`, `dirty.has(...path)`, `dirty.indices(...prefix)`, `dirty.lengthChanged(...prefix)`).
- Standard copy-on-write updates: `setAt([row, col], nextValue)` or `setAt([row, col], prev => prev + 1)`; `setAt([], nextArray)` replaces the root array. Plain value updates replace that range with the value already computed at call time; functional updaters receive the latest value after earlier updates in the same batch.
- High-throughput in-place updates (such as large `Float32Array` columns): `setAt.unsafe(({ array, dirty }) => { array[i] = v; dirty.mark(i); return { array, dirty }; })`. Because `setAt.unsafe` mutates in place, array references do not change (`Object.is` stays true) — Effects and memos that react to in-place changes must include `dirty` in their dependency arrays and read `dirty.indices(...)` / `dirty.has(...)`.

## Ports, Signals and Slots

Declare what a Model exposes with `createPort`. Fill a Signal with `useSignal` and open it with `useExport`; another Model takes Slots and Signals out with `usePort` and joins them with `useConnect`. Calling a Signal runs its function, stages bound Facts, then delivers to Listeners and Slots synchronously in connection registration order. Synchronous exceptions stop later delivery.

<!-- docs-example: api/useSignal.md#Example -->
```ts
import Behavon, { type Model, type Signal, type SnapshotRootId } from "behavon"

interface CounterPort {
  count: SnapshotRootId<number>
  increment: Signal<[by: number]>
}

const counterPort = Behavon.createPort<CounterPort>({
  count: Behavon.SnapshotType(),
  increment: Behavon.SignalType(),
})

const Counter: Model<undefined, number, CounterPort> = () => {
  const countId = Behavon.useExport(counterPort, "count")
  const [count, setCount] = Behavon.useState(0)
  const [, publish] = Behavon.useSnapshot(countId)
  Behavon.useEffect(() => publish(count), [count, publish])

  const increment = Behavon.useCallback((by: number) => setCount(n => n + by), [setCount])
  Behavon.useSignal(counterPort, "increment", increment)
  Behavon.useExport(counterPort, "increment")
  return count
}

const counter = Behavon.createModel(Counter, undefined)
const readCount = Behavon.getSnapshot(counter.count)

counter.increment(2)
readCount() // 0: not evaluated again yet
await Promise.resolve()
readCount() // 2
```
<!-- /docs-example -->

<!-- docs-example: api/useConnect.md#Example -->
```ts
import Behavon, { type Model, type Signal, type Slot, type TypedModelRef } from "behavon"

interface LoggerPort {
  log: Slot<[value: number]>
}

const loggerPort = Behavon.createPort<LoggerPort>({ log: Behavon.SlotType() })

const Logger: Model<undefined, undefined, LoggerPort> = () => {
  const log = Behavon.useCallback((value: number) => console.log(value), [])
  Behavon.useSlot(loggerPort, "log", log)
  return undefined
}

interface CounterPort {
  increment: Signal
  changed: Signal<[value: number]>
}

const counterPort = Behavon.createPort<CounterPort>({
  increment: Behavon.SignalType(),
  changed: Behavon.SignalType(),
})

const Counter: Model<TypedModelRef<LoggerPort>, number, CounterPort> = (loggerRef) => {
  const [count, setCount] = Behavon.useState(0)
  const changedBody = Behavon.useCallback((_value: number) => undefined, [])
  const changed = Behavon.useSignal(counterPort, "changed", changedBody)
  Behavon.useExport(counterPort, "changed")
  const logger = Behavon.usePort(loggerRef)
  Behavon.useConnect(changed, logger.log)

  Behavon.useEffect(() => {
    changed(count)
  }, [changed, count])

  const increment = Behavon.useCallback(() => setCount(n => n + 1), [setCount])
  Behavon.useSignal(counterPort, "increment", increment)
  Behavon.useExport(counterPort, "increment")
  return count
}

const logger = Behavon.createModel(Logger, undefined)
const counter = Behavon.createModel(Counter, logger) // logs 0
counter.increment() // logs 1 after evaluating again
```
<!-- /docs-example -->

## Showing values to React

A Model publishes a value with `useSnapshot`; React reads it with `subscribe` / `getSnapshot` (for example through `useSyncExternalStore`). Server rendering and hydration are not supported.

<!-- docs-example: api/useSnapshot.md#Example -->
```ts
const weather = Behavon.createId({
  $: Behavon.SnapshotType<{ readonly city: string }>(),
  temperature: Behavon.SnapshotType<number>(),
})

function Weather(city: string): undefined {
  const [, publish] = Behavon.useSnapshot(weather)
  Behavon.useEffect(() => {
    publish({ city })
    publish(weather.temperature, 21)
    publish(weather.temperature, previous => (previous ?? 0) + 1)
  }, [city, publish])
  return undefined
}

const seoul = Behavon.createModel(Weather, "Seoul")
Behavon.getSnapshot(weather)() // { city: "Seoul" }
Behavon.getSnapshot(weather.temperature)() // 22
```
<!-- /docs-example -->

## Async work

<!-- docs-example: api/useFuture.md#Example -->
```ts
function Search(query: string): string {
  const search = Behavon.useFuture(async (text: string, { signal }) => {
    const response = await fetch(`/search?q=${encodeURIComponent(text)}`, { signal })
    return (await response.json()) as readonly string[]
  }, { concurrency: "latest" })
  const result = search.snapshot()

  Behavon.useEffect(() => {
    void search.start(query).catch(() => undefined)
  }, [query, search])

  Behavon.useEffect(() => {
    return search.rejected.subscribe(({ input, reason }) => console.warn(input, reason))
  }, [search])

  return result.status === "fulfilled" ? result.value.join(", ") : result.status
}

const search = Behavon.createModel(Search, "behavon")
// result: "idle" at first, "pending" after start, then the response array joined with ", " when the response arrives
```
<!-- /docs-example -->

## Transactions

Use [transaction.atomic](../../docs/en/api/transaction.md) for a synchronous transfer. Only literal `true` commits; `false` or a thrown exception rolls back, and the exception propagates. Keep manual `start`/`run`/`commit` for transactions spanning callbacks.

<!-- docs-example: api/transaction.md#Example 2. Transferring in one call -->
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
<!-- /docs-example -->

## Checking your code

Set up ESLint with `behavon/eslint` (`react-hooks/rules-of-hooks` plus `behavon-hooks/canonical-api`, `evaluation-purity`, `exhaustive-deps`, `static-model-definition` and `atomic-body-return` (warning)); see the "Lint setup" page in `llms-full.txt`. Run it after every change to a Model.
