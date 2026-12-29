# 시간 Model · `behavon/time`

절대 시각으로 예약하거나 일정 주기로 Signal을 발행하는 Model입니다.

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

## 인자

- `Deadline`: `{ scheduler? }`를 입력합니다. `armAt(dueAt)`의 `dueAt`은 같은 시계의 유한한 절대 시각입니다.
- `Heartbeat`: `{ intervalMs, scheduler? }`를 입력합니다. `intervalMs`는 양의 유한한 밀리초입니다.
- `scheduler`: 생략하면 `performance.now()` 기반 시계를 사용합니다. `now()`는 유한한 밀리초를 반환하고 역행하지 않아야 합니다. `scheduleAt`은 콜백을 비동기로 예약하고 예약을 해제하는 취소 함수를 반환합니다.

## 반환값

두 Model의 출력은 `undefined`입니다. `createModel`이 반환하는 참조는 각각 `DeadlinePort`와 `HeartbeatPort`의 Signal을 공개합니다.

- `DeadlinePort`: `armAt`·`cancel`로 예약을 제어하고 `expired`에서 `{ dueAt, now }`를 받습니다.
- `HeartbeatPort`: `start`·`stop`으로 주기를 제어하고 `tick`에서 `{ scheduledAt, sequence, now }`를 받습니다.

## 동작

`Heartbeat`는 `intervalMs`로 생성하고 `start()`와 `stop()`으로 제어합니다. 지연되면 가장 최근 `tick`만 보냅니다. `Deadline`은 `armAt(dueAt)`로 재예약하며 `cancel()`로 취소합니다. 지난 기한도 비동기로 `expired`를 보냅니다. 기본 시각은 `performance.now()`의 밀리초입니다. 사용자 `scheduler`는 같은 시계의 `now()`와 취소 함수를 반환하는 비동기 `scheduleAt`을 제공합니다. 규칙에도 같은 시계를 [`useRules`의 `options.clock`](./useRules.md#인자)으로 넘기세요.

두 Model은 `behavon/time`에서 이름으로 가져옵니다. 기본 시계로 3초 뒤에 만료하려면 `timer.armAt(performance.now() + 3000)`을 호출하세요. `dueAt`은 같은 시계의 절대 시각입니다. `Date.now()`는 기준점이 다릅니다.

- [Deadline 예제](../../../examples/ko/basic-deadline/)에서처럼 `Behavon.createModel(Deadline, {})`으로 생성합니다. `expired`는 예약 시각과 실제 실행 시각을 `{ dueAt, now }`로 전달합니다.
- [Heartbeat 예제](../../../examples/ko/basic-heartbeat/)에서처럼 `Behavon.createModel(Heartbeat, { intervalMs: 1000 })`으로 생성합니다. `tick`은 `{ scheduledAt, sequence, now }`를 전달합니다. 시작 후 3.2초에 첫 콜백이 실행되면 예정 시각은 시작 후 3초이고 순번은 3입니다. 중지 후 다시 시작하면 순번은 1부터 시작합니다.

실행 중에는 `tick` 리스너 안에서 `start()`를 다시 호출해도 주기와 순번이 유지됩니다. 1000ms 주기로 시작하고 첫 전달이 1210ms에 이뤄지면 다음 예정 시각은 시작 후 2000ms입니다. 리스너에서 `stop()` 후 `start()`를 호출하면 다음 예정 시각은 2210ms이고 순번은 1입니다.

`intervalMs`는 양의 유한수여야 합니다. `dueAt`과 `scheduler.now()`는 유한해야 하며 시계가 뒤로 가면 `RangeError`가 발생합니다.

실행 중인 Heartbeat의 `intervalMs`나 `scheduler` 입력을 바꾸면 새 입력으로 다시 시작합니다. 중지 후 다시 시작한 것과 같아서, 바뀐 시점이 새 시작 시각이 되고 순번은 1부터 시작합니다. 멈춰 있을 때 바꾸면 시작하지 않습니다. 예약이 걸린 Deadline의 `scheduler`를 바꾸면 같은 `dueAt`으로 새 scheduler에 다시 예약합니다.

Heartbeat는 JavaScript에서 계산한 `시작 시각 + sequence × intervalMs`가 현재 시각 이하인 마지막 순번만 보냅니다. 시작 시각이 0이고 주기가 0.1ms이면 4.3ms에 순번 43을 보냅니다. 반면 1.7ms에는 순번 16을 보냅니다. 순번 17의 예정 시각은 `17 * 0.1`의 계산값인 1.7000000000000002ms이므로 아직 이릅니다. 실제 콜백은 늦어질 수 있습니다. 시계 정밀도 때문에 다음 예정 시각이 현재 시각보다 커지지 않으면 `RangeError`가 발생합니다.

이벤트를 비공개로 받으려면 [useListen](./useListen.md)을 사용하세요. 공유 타이머는 생성한 쪽에서 `dispose()`로 종료하세요. 수신자 하나를 종료해도 다른 수신자는 계속 이벤트를 받습니다. 테스트용 가상 시계는 [`behavon/testing`](./testing.md)의 `createVirtualClock`을 사용할 수 있습니다.

## 예제

`Deadline`을 만들고 `armAt`으로 10ms 뒤에 예약합니다. 관찰하는 Model이 `expired`의 `{ dueAt, now }`를 받아 기록합니다. `now`는 `dueAt` 이상입니다.

```ts
import Behavon, { type Model, type TypedModelRef } from "behavon"
import { Deadline, type DeadlinePort } from "behavon/time"

const expirations: { dueAt: number; now: number }[] = []

const Observer: Model<TypedModelRef<DeadlinePort>, undefined> = (timer) => {
  const source = Behavon.usePort(timer)
  const record = Behavon.useCallback((event: { dueAt: number; now: number }) => {
    expirations.push(event) // 만료를 기록합니다
  }, [])
  Behavon.useListen(source.expired, record)
  return undefined
}

const timer = Behavon.createModel(Deadline, {})
const observer = Behavon.createModel(Observer, timer)
const dueAt = performance.now() + 10
timer.armAt(dueAt)
```

## 예제: 응답이 먼저 오면 타이머를 풀고, 늦게 온 쪽은 버리기

요청을 보낼 때 `Deadline`을 3초 뒤로 예약하고, 응답과 만료 가운데 먼저 온 쪽만 받습니다. Signal 전달은 동기라서 먼저 불린 쪽의 `settle`이 먼저 실행되어 `waiting`을 끄고, 뒤에 온 쪽은 `waiting`이 꺼져 있어 버려집니다. 응답이 먼저 오면 `timer.cancel()`로 남은 예약을 바로 풉니다. `waiting`은 `useMutable`이라 Hook 자리에 남으므로 Model이 다시 평가되어도 유지됩니다. `useListen` 연결은 Model이 종료되면 끝나므로 따로 끊지 않습니다.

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
// 다음 microtask 뒤: 결과값 "response: ok". 예약이 풀렸으므로 3초가 지나도 "timeout"이 되지 않습니다
```
