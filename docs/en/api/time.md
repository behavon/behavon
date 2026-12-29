# Time Models · `behavon/time`

Models that schedule an absolute deadline or emit periodic Signals.

```ts
interface Scheduler {
  now(): number
  scheduleAt(dueAt: number, callback: () => void): () => void
}
interface DeadlinePort {
  armAt: Signal<readonly [number]>
  cancel: Signal<readonly []>
  expired: Signal<readonly [{ dueAt: number; now: number }]>
}
interface HeartbeatPort {
  start: Signal<readonly []>
  stop: Signal<readonly []>
  tick: Signal<readonly [{ scheduledAt: number; sequence: number; now: number }]>
}
const Deadline: Model<{ scheduler?: Scheduler }, undefined, DeadlinePort>
const Heartbeat: Model<{ intervalMs: number; scheduler?: Scheduler }, undefined, HeartbeatPort>
```

## Parameters

- `Deadline`: input is `{ scheduler? }`. The `dueAt` argument of `armAt(dueAt)` is a finite absolute reading on the same clock.
- `Heartbeat`: input is `{ intervalMs, scheduler? }`. `intervalMs` is positive finite milliseconds.
- `scheduler`: defaults to a clock based on `performance.now()`. `now()` returns finite milliseconds and must not move backwards. `scheduleAt` schedules the callback asynchronously and returns a function that cancels that reservation.

## Return value

Both Models output `undefined`. The reference returned by `createModel` exposes the Signals in `DeadlinePort` or `HeartbeatPort`, respectively.

- `DeadlinePort`: control scheduling with `armAt` and `cancel`; receive `{ dueAt, now }` through `expired`.
- `HeartbeatPort`: control ticks with `start` and `stop`; receive `{ scheduledAt, sequence, now }` through `tick`.

## Behavior

Create `Heartbeat` with `intervalMs`, then call `start()` and `stop()`. Only the latest missed `tick` fires. `Deadline` replaces a reservation with `armAt(dueAt)` and clears it with `cancel()`. Even past deadlines emit `expired` asynchronously. The default clock uses `performance.now()` in milliseconds. A custom `scheduler` provides `now()` and asynchronous `scheduleAt` returning a cancellation function. Pass the same clock to the rules through [`options.clock` of `useRules`](./useRules.md#parameters).

Import both Models by name from `behavon/time`. With the default clock, call `timer.armAt(performance.now() + 3000)` to expire in three seconds. `dueAt` is an absolute reading on that clock. `Date.now()` uses a different origin.

- Create a timer with `Behavon.createModel(Deadline, {})` as in the [Deadline example](../../../examples/en/basic-deadline/). The `expired` Signal sends the requested and actual times as `{ dueAt, now }`.
- Use `Behavon.createModel(Heartbeat, { intervalMs: 1000 })` as in the [Heartbeat example](../../../examples/en/basic-heartbeat/). The `tick` Signal sends `{ scheduledAt, sequence, now }`. If the first callback runs 3.2 seconds after starting, the scheduled time is three seconds after the start and the sequence is 3. Stopping and restarting resets the sequence to 1.

Calling `start()` again while running preserves the schedule and sequence, even inside a `tick` listener. With a 1000ms interval and first delivery at 1210ms, the next tick is due at 2000ms from the original start. Calling `stop()` then `start()` in that listener schedules sequence 1 at 2210ms.

`intervalMs` must be positive and finite. Both `dueAt` and `scheduler.now()` must be finite. A clock that moves backwards triggers a `RangeError`.

Changing the `intervalMs` or `scheduler` input of a running Heartbeat restarts it with the new input. This matches stopping and starting again: the moment of the change becomes the new start time and the sequence starts from 1. A stopped Heartbeat stays stopped. Changing the `scheduler` of an armed Deadline arms the same `dueAt` on the new scheduler.

Heartbeat sends only the latest tick whose JavaScript value of `start time + sequence × intervalMs` is at or before the current time. With a start time of zero and a 0.1 ms interval, a callback at 4.3 ms sends tick 43. A callback at 1.7 ms sends tick 16 because `17 * 0.1` evaluates to 1.7000000000000002 ms, still in the future. Callbacks can run late. If clock precision prevents the next scheduled time from advancing past the current time, Heartbeat throws a `RangeError`.

Receive events privately with [useListen](./useListen.md). Call `dispose()` in the Model or application that created the shared timer. Disposing one listener leaves other listeners connected. For a virtual test clock, see `createVirtualClock` in [`behavon/testing`](./testing.md).

## Example

Create a `Deadline` and arm it 10ms ahead with `armAt`. An observing Model records the `{ dueAt, now }` of `expired`. `now` is at or after `dueAt`.

```ts
import Behavon, { type Model, type TypedModelRef } from "behavon"
import { Deadline, type DeadlinePort } from "behavon/time"

const expirations: { dueAt: number; now: number }[] = []

const Observer: Model<TypedModelRef<DeadlinePort>, undefined> = (timer) => {
  const source = Behavon.usePort(timer)
  const record = Behavon.useCallback((event: { dueAt: number; now: number }) => {
    expirations.push(event) // records the expiration
  }, [])
  Behavon.useListen(source.expired, record)
  return undefined
}

const timer = Behavon.createModel(Deadline, {})
const observer = Behavon.createModel(Observer, timer)
const dueAt = performance.now() + 10
timer.armAt(dueAt)
```

## Example: releasing the timer when the response comes first, and dropping the late one

When the request is sent, a `Deadline` is armed for 3 seconds later, and only the first of the response and the expiration is taken. Signal delivery is synchronous, so the `settle` of the first call runs first and turns `waiting` off; the later one finds `waiting` off and is dropped. When the response comes first, `timer.cancel()` releases the remaining wait at once. `waiting` is a `useMutable`, so it stays in its Hook slot and keeps its value when the Model is evaluated again. The `useListen` connections end when the Model is disposed, so they need no separate disconnect.

```ts
import Behavon, { type Model, type Signal, type TypedModelRef } from "behavon"
import { Deadline, type DeadlinePort } from "behavon/time"

interface BackendPort {
  responded: Signal<[value: string]>
}

const backendPort = Behavon.createPort<BackendPort>({ responded: Behavon.SignalType() })

const Backend: Model<undefined, undefined, BackendPort> = () => {
  const responded = Behavon.useCallback((_value: string) => undefined, [])
  Behavon.useSignal(backendPort, "responded", responded)
  Behavon.useExport(backendPort, "responded")
  return undefined
}

interface RequestPort {
  send: Signal
}

const requestPort = Behavon.createPort<RequestPort>({ send: Behavon.SignalType() })

type RequestInput = { backend: TypedModelRef<BackendPort>; timer: TypedModelRef<DeadlinePort> }

const Request: Model<RequestInput, string, RequestPort> = (input) => {
  const backend = Behavon.usePort(input.backend)
  const timer = Behavon.usePort(input.timer)
  const [outcome, setOutcome] = Behavon.useState("idle")
  const waiting = Behavon.useMutable(false)

  const settle = Behavon.useCallback((next: string) => {
    if (!waiting.get()) return
    waiting.set(false)
    timer.cancel()
    setOutcome(next)
  }, [setOutcome, timer, waiting])
  const onResponse = Behavon.useCallback((value: string) => settle(`response: ${value}`), [settle])
  const onExpired = Behavon.useCallback(() => settle("timeout"), [settle])
  Behavon.useListen(backend.responded, onResponse)
  Behavon.useListen(timer.expired, onExpired)

  const send = Behavon.useCallback(() => {
    waiting.set(true)
    setOutcome("waiting")
    timer.armAt(performance.now() + 3000)
  }, [setOutcome, timer, waiting])
  Behavon.useSignal(requestPort, "send", send)
  Behavon.useExport(requestPort, "send")

  return outcome
}

const backend = Behavon.createModel(Backend, undefined)
const timer = Behavon.createModel(Deadline, {})
const request = Behavon.createModel(Request, { backend, timer })

request.send()
backend.responded("ok")
// After the next microtask: result "response: ok". The wait was released, so it does not become "timeout" after 3 seconds
```