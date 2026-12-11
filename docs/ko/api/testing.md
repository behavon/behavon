# 테스트 도구 · `behavon/testing`

View 없이 Model을 단계별로 구동하고, 예약된 재평가·Effect·오류를 검증하며, 시간 Model을 결정적으로 진행하는 테스트 보조 도구입니다. `behavon/testing`에서 이름으로 가져옵니다.

## `createTestDriver(model, input)`

```ts
function createTestDriver<Input, Output, Port extends object = object>(
  model: Model<Input, Output, Port>,
  input: Input,
): TestDriver<Input, Output, Port>
```

대상 Model을 생성하고 내부 관찰 Model(`BehavonTestProbe`)을 [`useModel`](./useModel.md)로 붙여 확정된 `output`을 추적합니다.

- `ref`: 생성된 대상 instance입니다. 공개한 Signal이나 snapshot id에 그대로 접근합니다.
- `output`: 마지막으로 확정된 결과값입니다.
- `alive`: 대상 instance가 아직 살아 있으면 `true`, 종료되었으면 `false`입니다.
- `setInput(next)`: 대상 Model의 입력을 갱신합니다. 대상이 이미 종료되었으면 오류를 던집니다.
  - 값 대신 `setInput((previous) => next)`처럼 함수를 넘기면 앞서 호출한 갱신까지 반영된 입력을 받아 다음 입력을 계산합니다. 입력 자체가 함수인 Model에는 `setInput(() => fn)`으로 감싸 넘깁니다.
  - 갱신은 다음 microtask에 적용되므로 호출 직후의 `output`은 이전 값입니다. `step()`으로 기다린 뒤 결과를 확인합니다.
  - `setInput` 뒤 `step()` 밖에서 먼저 기다리면, 그사이 재평가된 Model의 오류는 이후의 `step()`에 잡히지 않고 미처리 오류로 보고됩니다.
- `step(action?)`: 선택적 `action`을 실행한 뒤 `drain()`으로 매크로태스크 한 번을 기다려 `{ output, previous, changed }`를 반환합니다.
  - `previous`는 직전에 성공한 `step()`의 `output`이며, 첫 `step()`에서는 생성 때의 `output`입니다. `changed`는 그 `previous` 이후 이번 `step()`이 끝날 때까지 `output`이 한 번이라도 바뀌었는지를 나타냅니다. 바뀌었다가 원래 값으로 돌아온 경우에도 `true`입니다.
  - 이 `step()` 구간 동안 발생한 예약 재평가·Effect의 미처리 오류를 잡아 해당 오류로 reject합니다(서로 다른 오류가 둘 이상이면 `AggregateError`). `async` Signal 함수나 연결된 `async` Slot 함수가 돌려준 Promise의 reject는 잡지 않습니다. 이 reject는 호스트의 `unhandledRejection`이 되고 `step()`은 정상으로 resolve됩니다. 테스트에서 이 실패를 확인하려면 [`useSlot`](./useSlot.md)의 안내대로 함수를 인자로 넘겨 `callback`이 실패를 그 함수로 돌려주게 합니다.
  - `action`이 동기/비동기 오류를 던지면 그 오류로 reject하며, 대상 Model이 살아 있는 한 다음 `step()`을 계속할 수 있습니다. 같은 구간에 그와 다른 미처리 오류도 잡혔으면 `action`의 오류를 `errors`의 첫째로 둔 `AggregateError`로 reject합니다.
  - 대상 Model이 종료되었거나 다른 `step()`이 이미 진행 중이면 reject합니다.
- `dispose()`: 내부 관찰 Model과 대상 Model을 안전하게 종료합니다. 여러 번 불러도 오류를 던지지 않습니다.

### 알아 둘 점

- `createTestDriver`는 내부적으로 [`useModel`](./useModel.md)을 사용하므로, 드라이버가 붙어 있는 동안 같은 대상 instance를 다른 `useModel`로 동시에 관찰할 수 없습니다.
- 개발·QA 빌드에서는 [`runtimeInspector.getModels()`](./inspector.md)나 collector의 Model 목록에 내부 `BehavonTestProbe`가 1개 포함됩니다.

## `createVirtualClock(start = 0)`

```ts
function createVirtualClock(start?: number): VirtualClock
```

[`behavon/time`](./time.md)의 `Scheduler`를 구현한 가상 시계를 만듭니다. `Deadline`과 `Heartbeat`의 `scheduler` 입력이나 [`useRules`](./useRules.md)의 `options.clock`에 넘겨 씁니다.

- `now()`: 현재 가상 시각을 반환합니다.
- `scheduleAt(dueAt, callback)`: `dueAt`에 실행할 작업을 예약하고 멱등 취소 함수를 반환합니다. `dueAt <= now()`여도 동기 실행하지 않습니다.
- `advanceBy(ms)` / `advanceTo(time)`: 시각을 앞으로 옮기며 만기된 작업을 예정 시각 순(같은 시각이면 예약 순)으로 실행하고, 각 작업 사이에 `drain()`을 기다립니다. 실행한 작업 수를 반환합니다.
- `jumpTo(time)`: 예약된 작업을 실행하지 않고 시계 시각만 앞으로 옮깁니다. 밀린 작업은 다음 `advanceBy(0)`이나 `advanceTo(...)`에서 실행됩니다.
- `nextDue()`: 살아 있는 예약 가운데 가장 이른 `dueAt`, 없으면 `undefined`입니다.
- `pending`: 취소되지 않고 남아 있는 예약 수입니다.

유한하지 않은 시각이나 시계를 뒤로 돌리는 호출은 `RangeError`를 던집니다.

## `drain()`

```ts
function drain(): Promise<void>
```

실제 매크로태스크 한 번을 기다려 보류 중인 microtask, 예약된 Model 재평가, Effect, 짧은 `await` 사슬이 모두 끝나게 합니다. 테스트 러너의 가짜 타이머(`vi.useFakeTimers()`)가 켜져 있어도 동작합니다.

## 예제

`createVirtualClock`과 `createTestDriver`로 `Deadline`을 사용하는 Model을 단계별로 검증합니다.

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
