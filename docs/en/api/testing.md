# Testing utilities · `behavon/testing`

Helpers for driving a Model step by step without a View, asserting scheduled re-evaluations, Effects, and failures, and advancing time Models deterministically. Import them by name from `behavon/testing`.

## `createTestDriver(model, input)`

```ts
function createTestDriver<Input, Output, Port extends object = object>(
  model: Model<Input, Output, Port>,
  input: Input,
): TestDriver<Input, Output, Port>
```

Creates the target Model and attaches an internal observer Model (`BehavonTestProbe`) via [`useModel`](./useModel.md) to track committed outputs.

- `ref`: the created target instance. Use it to call exported Signals and read snapshot ids.
- `output`: the latest committed output.
- `alive`: `true` while the target instance is alive, `false` after it terminates or is disposed.
- `setInput(next)`: updates the target Model's input. Throws if the target is already disposed.
  - Pass a function instead of a value, as in `setInput((previous) => next)`, to compute the next input from the input with earlier updates already applied. If the Model's input is itself a function, wrap it as `setInput(() => fn)`.
  - The update is applied in the next microtask, so `output` still holds the old value right after the call. Wait with `step()` before checking the result.
  - If you wait outside `step()` first after `setInput`, an error thrown by the Model's re-evaluation in the meantime is reported as an uncaught error and is not captured by a later `step()`.
- `step(action?)`: runs the optional `action`, waits one macrotask with `drain()`, and resolves to `{ output, previous, changed }`.
  - `previous` is the `output` of the last successful `step()`, or the `output` at creation for the first `step()`. `changed` tells whether `output` changed at least once between that `previous` and the end of this `step()`. It is `true` even if `output` changed and then returned to its original value.
  - Captures uncaught errors reported during the step window (scheduled re-evaluations, Effects) and rejects with that error (or `AggregateError` if multiple distinct errors occurred). It does not capture the rejection of a Promise returned by an `async` Signal function or a connected `async` Slot function: that rejection becomes an `unhandledRejection` on the host, and `step()` resolves normally. To check such a failure in a test, pass a function as an argument and have `callback` hand the failure to that function, as described in [`useSlot`](./useSlot.md).
  - If `action` throws or rejects, `step()` rejects with that error, and you can keep stepping as long as the target is alive. If a different uncaught error was also captured during the same step, it rejects with an `AggregateError` whose `errors` starts with the `action` error.
  - Rejects if the target is already disposed or another `step()` is already running.
- `dispose()`: disposes the internal observer and the target safely. Calling it more than once is a no-op.

### Notes

- Because `createTestDriver` observes the target with [`useModel`](./useModel.md), a second `useModel` cannot observe the same target instance at the same time.
- In development and QA builds, [`runtimeInspector.getModels()`](./inspector.md) and collectors include the internal `BehavonTestProbe` Model (`+1` Model).

## `createVirtualClock(start = 0)`

```ts
function createVirtualClock(start?: number): VirtualClock
```

Creates a virtual clock implementing `Scheduler` from [`behavon/time`](./time.md). Pass it as the `scheduler` input to `Deadline` and `Heartbeat`, or as `options.clock` to [`useRules`](./useRules.md).

- `now()`: returns the current virtual time.
- `scheduleAt(dueAt, callback)`: schedules a job at `dueAt` and returns an idempotent cancel function. Never runs `callback` synchronously, even when `dueAt <= now()`.
- `advanceBy(ms)` / `advanceTo(time)`: advances the clock, running due jobs in due-time order (tie-broken by scheduling order) and awaiting `drain()` between jobs. Returns the number of fired jobs.
- `jumpTo(time)`: moves the clock reading forward without firing due jobs; pending jobs fire on the next `advanceBy(0)` or `advanceTo(...)`.
- `nextDue()`: earliest `dueAt` among live jobs, or `undefined` if none.
- `pending`: number of live scheduled jobs.

Non-finite times or moving backwards throw `RangeError`.

## `drain()`

```ts
function drain(): Promise<void>
```

Waits one real macrotask so pending microtasks, scheduled Model re-evaluations, Effects, and short `await` chains finish. Continues to resolve even when fake timers (`vi.useFakeTimers()`) are enabled.

## Example

Drive a Model that uses `Deadline` step by step with `createVirtualClock` and `createTestDriver`.

```ts
import Behavon, { type Model, type Signal, type TypedModelRef } from "behavon"
import { Deadline, type DeadlinePort, type Scheduler } from "behavon/time"
import { createTestDriver, createVirtualClock } from "behavon/testing"

interface ReminderPort {
  schedule: Signal<[delayMs: number]>
}

const reminderPort = Behavon.createPort<ReminderPort>({
  schedule: Behavon.SignalType(),
})

const Reminder: Model<{ scheduler: Scheduler; timer: TypedModelRef<DeadlinePort> }, number, ReminderPort> = (input) => {
  const [fired, setFired] = Behavon.useState(0)
  const timerPort = Behavon.usePort(input.timer)
  const onExpired = Behavon.useCallback(() => {
    setFired((n) => n + 1)
  }, [])
  Behavon.useListen(timerPort.expired, onExpired)

  const schedule = Behavon.useCallback((delayMs: number) => {
    input.timer.armAt(input.scheduler.now() + delayMs)
  }, [input.scheduler, input.timer])
  Behavon.useSignal(reminderPort, "schedule", schedule)
  Behavon.useExport(reminderPort, "schedule")
  return fired
}

const clock = createVirtualClock(100)
const timer = Behavon.createModel(Deadline, { scheduler: clock })
const driver = createTestDriver(Reminder, { scheduler: clock, timer })
const first = await driver.step(async () => {
  driver.ref.schedule(250)
  await clock.advanceBy(250)
})
driver.dispose()
timer.dispose()
```
