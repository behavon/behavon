# Testing Models

A Model runs without a screen, so you can test it without a View. Create an instance, call a Signal, wait, read the published value, and dispose of the instance at the end. This page describes that shape and how to wait. Any test runner works; the examples below use only Behavon's public API.

What a Model, an instance, a Signal and a snapshot are is in [Core concepts](./core-concepts.md).

## The basic shape

1. Create an instance with [`createModel`](./api/createModel.md). No View is needed.
2. Call the Signals opened with [`useExport`](./api/useExport.md) by name on the instance.
3. Wait for the re-evaluation (next section).
4. Read the value published with [`useSnapshot`](./api/useSnapshot.md) through [`getSnapshot`](./api/subscribe.md). You do not read a Model's output from the instance.
5. When the test ends, terminate the instance with `dispose()`. An instance does not terminate by itself ([Lifecycle](./lifecycle.md)), so each test creates a new instance and disposes of it.

```ts
import Behavon, { type Model, type Signal, type SnapshotRootId } from "behavon"

interface CounterPort {
  view: SnapshotRootId<number>
  add: Signal<[amount: number]>
}

const counterPort = Behavon.createPort<CounterPort>({
  view: Behavon.SnapshotType(),
  add: Behavon.SignalType(),
})

const Counter: Model<number, number, CounterPort> = (start) => {
  const viewId = Behavon.useExport(counterPort, "view")
  const [count, setCount] = Behavon.useState(start)
  const [, publish] = Behavon.useSnapshot(viewId)
  Behavon.useEffect(() => {
    publish(count)
  }, [count, publish])
  const add = Behavon.useCallback((amount: number) => setCount(n => n + amount), [setCount])
  Behavon.useSignal(counterPort, "add", add)
  Behavon.useExport(counterPort, "add")
  return count
}

const counter = Behavon.createModel(Counter, 0)
const read = Behavon.getSnapshot(counter.view)
counter.add(2)
counter.add(3)
const before = read() // 0: not evaluated again yet
await Promise.resolve()
const after = read() // 5
counter.dispose()
```

## How to wait

What you wait for depends on what happens around the Signal.

- **Re-evaluation and Effects caused by state changes**: one `await Promise.resolve()` is enough. After you call a setter, the Model is [evaluated again in the next microtask](./scheduling.md#when-you-change-state), and if an Effect changes state again inside it, the Model is [evaluated again right away without waiting for another microtask](./scheduling.md#when-an-effect-changes-state). A Model observing it through `useModel` is evaluated in the same run. The example above is this case.
- **When a Model evaluated earlier terminated with an error**: the remaining waiting Models are [evaluated in the microtask after that](./scheduling.md#when-an-error-happens-during-re-evaluation). To read their results, `await Promise.resolve()` twice.
- **Promise chains**: [`useFuture`](./api/useFuture.md), [`useResource`](./api/useResource.md), an `await` inside an `async` function, and asynchronous I/O such as a fake socket or a fake server change state after a Promise resolves. How many microtasks that takes depends on the length of the chain, so you cannot wait by counting microtasks. Wait for one macrotask (`setTimeout(0)`), or use a loop that asks until the value you want appears.

The Future in the example below returns its value after one `await`. After one microtask it has not finished yet; after waiting for a macrotask it has.

```ts
import Behavon, { type Model, type SnapshotRootId } from "behavon"

interface LoaderPort {
  view: SnapshotRootId<string>
}

const loaderPort = Behavon.createPort<LoaderPort>({ view: Behavon.SnapshotType() })

const Loader: Model<undefined, undefined, LoaderPort> = () => {
  const viewId = Behavon.useExport(loaderPort, "view")
  const [, publish] = Behavon.useSnapshot(viewId)
  const load = Behavon.useFuture(async () => {
    await Promise.resolve()
    return "loaded"
  }, { concurrency: "latest" })
  const result = load.snapshot()
  const status = result.status === "fulfilled" ? result.value : result.status
  Behavon.useEffect(() => {
    void load.start(undefined).catch(() => undefined)
  }, [load])
  Behavon.useEffect(() => {
    publish(status)
  }, [status, publish])
  return undefined
}

async function waitUntil(check: () => boolean): Promise<void> {
  for (let tries = 0; tries < 100 && !check(); tries += 1) {
    await new Promise<void>(resolve => setTimeout(resolve, 0))
  }
  if (!check()) throw new Error("waitUntil: the condition did not hold")
}

const loader = Behavon.createModel(Loader, undefined)
const readLoader = Behavon.getSnapshot(loader.view)
await Promise.resolve()
const afterMicrotask = readLoader() // "pending"
await new Promise<void>(resolve => setTimeout(resolve, 0))
const afterMacrotask = readLoader() // "loaded"
loader.dispose()
```

`waitUntil` is one example of a loop that asks for a condition. If your test runner has the same tool, you can use that instead.

## A common mistake: passing does not prove one microtask is enough

Do not decide which wait a test needs by swapping in one microtask and checking whether the test still passes. A longer wait later in the test can hide a shorter one earlier, so the test can pass while the order it meant to check has changed.

The "disconnects on request and connects again" test of the [chat example](../../examples/en/chat/) waits for a macrotask after the fake socket's `accept()` and then calls `disconnect()`. It means to check disconnecting after the connection has finished. If you replace the wait after `accept()` with one microtask, the test still passes. But then `disconnect()` is called before the connection finishes, so the test checks something else.

Choose the wait by reading what happened before it. If only setters and Signals came before, one microtask; if something goes through a Promise, a macrotask or a loop that asks for a condition.

## Tests that deal with time

[`Deadline` and `Heartbeat`](./api/time.md) take a clock through the `scheduler` input. The `Scheduler` of `behavon/time` is `now()` plus `scheduleAt(dueAt, callback)`, which returns a cancellation function and calls the callback later. In a test, pass a clock whose time you move yourself, and you do not wait for real time. Pass the same clock to rules through [`options.clock` of `useRules`](./api/useRules.md#parameters).

```ts
import Behavon, { type Model, type TypedModelRef } from "behavon"
import { Deadline, type DeadlinePort, type Scheduler } from "behavon/time"

let now = 0
const tasks: { dueAt: number; callback: () => void }[] = []

const scheduler: Scheduler = {
  now: () => now,
  scheduleAt(dueAt, callback) {
    const task = { dueAt, callback }
    tasks.push(task)
    return () => {
      const index = tasks.indexOf(task)
      if (index >= 0) tasks.splice(index, 1)
    }
  },
}

function advanceTo(time: number): void {
  now = time
  for (const task of tasks.filter(item => item.dueAt <= time)) {
    tasks.splice(tasks.indexOf(task), 1)
    task.callback()
  }
}

const expirations: { dueAt: number; now: number }[] = []

const Observer: Model<TypedModelRef<DeadlinePort>, undefined> = (timer) => {
  const source = Behavon.usePort(timer)
  const record = Behavon.useCallback((event: { dueAt: number; now: number }) => {
    expirations.push(event)
  }, [])
  Behavon.useListen(source.expired, record)
  return undefined
}

const timer = Behavon.createModel(Deadline, { scheduler })
const observer = Behavon.createModel(Observer, timer)
timer.armAt(1000)
advanceTo(999)
const beforeDue = expirations.length // 0
advanceTo(1000)
const afterDue = expirations.length // 1: { dueAt: 1000, now: 1000 }
observer.dispose()
timer.dispose()
```

`expired` is a Signal, so it reaches the Listener right where it is called ([Scheduling](./scheduling.md#signal-and-slot)). If the Listener changed state, read the result after one microtask.

You can also replace the default clock with your test runner's fake timers. The [test of the Deadline example](../../examples/en/basic-deadline/demo.test.tsx) fakes `setTimeout`, `clearTimeout` and `performance` to move time.

Inspector cache tests freeze only `performance.now()` to distinguish reuse within the bucket at 100 and 199 ms from refresh at 200 ms. Future elapsed times use exact comparisons for integer timestamps and six-decimal precision for fractional timestamps. Separate checks cover the stalled boundary at 4999 and 5000 ms and removal after completion. Observe the Promise returned by `start()` so cancellation during failure cleanup is handled.

The array unsafe randomized oracle has a finite 10-second budget for that case alone, allowing headroom over the observed 5671 ms under concurrent CLI load. Seed 12345, all 4000 steps, 2500 comparisons, and array length boundaries remain unchanged. This budget allows scheduling headroom and is not a performance threshold. The bottleneck and the upper bound under heavier concurrent load remain unverified.

## Example tests

For concise step-by-step output assertions, scheduled error capture, and virtual-clock timer driving, see `createTestDriver`, `createVirtualClock`, and `drain` in [`behavon/testing`](./api/testing.md).

- [counter example](../../examples/en/counter/counter.test.ts): the basic shape: call a Signal, wait one microtask, read the published value.
- [bank-transfer example](../../examples/en/bank-transfer/bank-transfer.test.ts): tests several account Models and a transfer grouped in a transaction.
- [basic-future-latest example](../../examples/en/basic-future-latest/basic-future-latest.test.ts): waits for a Future's Promise chain with a macrotask.
