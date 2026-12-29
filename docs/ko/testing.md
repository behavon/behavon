# Model 테스트하기

Model은 화면 없이 돌아가므로 View 없이 테스트할 수 있습니다. instance를 만들고, Signal을 부르고, 기다린 다음 발행된 값을 읽고, 마지막에 종료합니다. 이 문서는 그 꼴과 기다리는 법을 설명합니다. 테스트 러너는 무엇을 써도 되고, 아래 예제는 Behavon의 공개 API만 씁니다.

Model과 instance, Signal, snapshot이 무엇인지는 [주요 개념](./core-concepts.md)에 있습니다.

## 기본 꼴

1. [`createModel`](./api/createModel.md)로 instance를 만듭니다. View는 필요 없습니다.
2. [`useExport`](./api/useExport.md)로 연 Signal을 instance에서 이름으로 부릅니다.
3. 다시 평가되기를 기다립니다(다음 절).
4. [`useSnapshot`](./api/useSnapshot.md)으로 발행한 값을 [`getSnapshot`](./api/subscribe.md)으로 읽습니다. Model의 결과값은 instance에서 읽지 않습니다.
5. 테스트가 끝나면 `dispose()`로 종료합니다. instance는 스스로 종료되지 않으므로([수명주기](./lifecycle.md)) 테스트마다 새 instance를 만들고 종료합니다.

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
const before = read() // 0: 아직 다시 평가되기 전
await Promise.resolve()
const after = read() // 5
counter.dispose()
```

## 기다리는 법

무엇을 기다려야 하는지는 Signal 앞뒤에서 일어나는 일에 따라 다릅니다.

- **state 변경으로 일어난 재평가와 Effect**: `await Promise.resolve()` 한 번이면 끝납니다. setter를 부르면 Model은 [다음 microtask에 다시 평가](./scheduling.md#state를-바꾸면)되고, 그 안에서 Effect가 state를 또 바꾸면 [다음 microtask를 기다리지 않고 이어서 평가](./scheduling.md#effect가-state를-바꾸면)됩니다. `useModel`로 관찰하는 Model도 같은 흐름 안에서 이어서 평가됩니다. 위 예제가 이 경우입니다.
- **앞서 평가된 Model이 오류로 종료된 경우**: 기다리던 나머지 Model은 [그다음 microtask에 평가](./scheduling.md#다시-평가하다가-오류가-나면)됩니다. 그 Model들의 결과를 읽으려면 `await Promise.resolve()`를 두 번 합니다.
- **Promise 사슬**: [`useFuture`](./api/useFuture.md), [`useResource`](./api/useResource.md), `async` 함수 안의 `await`, 가짜 소켓·가짜 서버 같은 비동기 입출력은 Promise가 풀린 뒤에 state를 바꿉니다. 몇 번의 microtask가 걸리는지는 그 사슬의 길이에 달려 있어서 microtask를 세어 기다릴 수 없습니다. 매크로태스크 한 번(`setTimeout(0)`)을 기다리거나, 원하는 값이 될 때까지 묻는 반복을 씁니다.

아래 예제의 Future는 `await`를 한 번 거친 뒤 값을 돌려줍니다. microtask 한 번 뒤에는 아직 끝나지 않았고, 매크로태스크를 기다리면 끝나 있습니다.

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

`waitUntil`은 조건을 묻는 반복의 한 예입니다. 테스트 러너에 같은 도구가 있으면 그것을 써도 됩니다.

## 흔한 실수: 통과했다고 microtask로 충분한 것은 아닙니다

기다림을 microtask 한 번으로 바꿔도 테스트가 통과하는지 보고 어느 쪽인지 가르면 안 됩니다. 뒤에 있는 더 긴 기다림이 앞의 짧은 기다림을 가려서, 테스트가 확인하려던 순서가 바뀐 채로 통과할 수 있습니다.

[chat 예제](../../examples/ko/chat/)의 "disconnects on request and connects again" 테스트는 가짜 소켓의 `accept()` 뒤에 매크로태스크를 기다린 다음 `disconnect()`를 부릅니다. 연결이 끝난 뒤에 끊기를 확인하려는 것입니다. `accept()` 뒤의 기다림을 microtask 한 번으로 바꿔도 이 테스트는 통과합니다. 그러나 그때는 연결이 끝나기 전에 `disconnect()`가 불리므로, 테스트가 확인하는 것이 달라집니다.

기다림은 그 앞에서 일어난 일을 읽고 고릅니다. 앞에 setter와 Signal만 있으면 microtask 한 번, Promise를 거치는 일이 있으면 매크로태스크나 조건을 묻는 반복입니다.

## 시간을 다루는 테스트

[`Deadline`과 `Heartbeat`](./api/time.md)는 input의 `scheduler`로 시계를 받습니다. `behavon/time`의 `Scheduler`는 `now()`와, 취소 함수를 반환하고 콜백을 나중에 부르는 `scheduleAt(dueAt, callback)`입니다. 테스트에서는 시각을 직접 움직이는 시계를 넘기면 실제 시간을 기다리지 않아도 됩니다. 규칙에도 같은 시계를 [`useRules`의 `options.clock`](./api/useRules.md#인자)으로 넘깁니다.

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

`expired`는 Signal이라 부른 자리에서 바로 Listener까지 전달됩니다([스케줄링](./scheduling.md#signal과-slot)). Listener가 state를 바꿨다면 그 결과는 microtask 한 번 뒤에 읽습니다.

테스트 러너의 가짜 타이머로 기본 시계를 바꾸는 방법도 있습니다. [Deadline 예제의 테스트](../../examples/ko/basic-deadline/demo.test.tsx)는 `setTimeout`, `clearTimeout`, `performance`를 가짜로 바꿔 시간을 움직입니다.

Inspector 캐시 테스트는 `performance.now()`만 고정해 100·199ms의 같은 버킷 재사용과 200ms의 갱신을 구분합니다. Future 경과 시간은 정수 시각에서는 정확히 비교하고, 분수 시각에서는 소수점 6자리 정밀도로 비교합니다. 4999·5000ms의 stalled 경계와 완료 후 목록 제거도 별도로 확인하며, 실패 정리 중 취소를 놓치지 않도록 `start()`의 반환 Promise를 관측합니다.

배열 unsafe 난수 대조 테스트는 동시 CLI 부하에서 관측된 5671ms 초과를 고려해 해당 사례에만 10초의 유한 예산을 둡니다. 고정 시드 12345, 4000단계, 2500회 대조와 배열 길이 경계는 유지합니다. 이 예산은 스케줄링 지연의 여유이며 성능 기준이 아닙니다. 병목 원인과 더 큰 동시 부하에서의 상한은 확인되지 않았습니다.

## 예제 테스트

Model의 결과값·예약된 오류 포착·가상 시계 구동을 더 간결하게 작성하려면 [`behavon/testing`](./api/testing.md)의 `createTestDriver`, `createVirtualClock`, `drain`을 쓸 수 있습니다.

- [counter 예제](../../examples/ko/counter/counter.test.ts): Signal을 부르고 microtask 한 번 기다린 뒤 발행된 값을 읽는 기본 꼴입니다.
- [bank-transfer 예제](../../examples/ko/bank-transfer/bank-transfer.test.ts): 계좌 Model 여럿과 transaction으로 묶은 이체를 테스트합니다.
- [basic-future-latest 예제](../../examples/ko/basic-future-latest/basic-future-latest.test.ts): Future의 Promise 사슬을 매크로태스크로 기다립니다.
