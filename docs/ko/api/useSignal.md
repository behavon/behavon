# `useSignal(port, name, callback)`

[useListen](./useListen.md) — Signal을 같은 Model의 비공개 콜백으로 받습니다.

Signal을 만듭니다. Signal을 부르면 `callback`을 실행하고, 연결된 Listener와 Slot에 같은 인자를 전달합니다.

```ts
function useSignal<Port>(port: PortDescriptor<Port>, name: keyof Port, callback: (...args: Args) => unknown): Signal<Args>
```

## 인자

- `port`, `name`: [`createPort`](./createPort.md)에 `SignalType()`으로 선언한 항목.
- `callback`: 같은 Model에서 [`useCallback`](./useCallback.md)으로 만든 함수. 인자 타입은 선언과 맞아야 합니다.

## 반환값

Signal. 부르면 다음을 그 자리에서 실행하고 `undefined`를 반환합니다.

1. 같은 이름으로 등록한 `callback`을 등록 순서대로 실행합니다.
2. [`useRules`](./useRules.md)에 연결된 Fact에 호출을 적재합니다. 이 단계에서 규칙을 판단하지는 않습니다.
3. [`useListen`](./useListen.md)의 Listener와 [`useConnect`](./useConnect.md)의 Slot에 연결 등록순으로 같은 인자를 전달합니다. 전달 중 새로 등록한 Listener는 다음 호출부터 받습니다.

## 동작

- 선언한 Signal은 [`useExport`](./useExport.md)로 열어야 합니다. 열면 instance와 [`usePort`](./usePort.md)의 결과에서 부를 수 있습니다.
- `callback`, Listener, Slot이 동기적으로 throw하면 이후 단계를 중단하고, 그 오류가 Signal을 부른 쪽으로 throw됩니다. 이미 적재된 Fact는 취소되지 않습니다. Promise의 reject는 동기 throw와 다르며 뒤의 연결 전달을 중단하지 않습니다.
- `callback`에서 state를 바꾸면 Model은 Signal이 반환한 뒤 다음 microtask에 다시 평가됩니다.
- Signal 호출은 `callback`의 반환값을 돌려주지 않습니다. 결과를 받아야 하면 부르는 쪽이 함수를 인자로 넘기고, `callback`이 결과를 그 함수로 돌려줍니다. `callback`이 `async`이면 `await`한 뒤의 결과나 실패도 같은 방법으로 돌려줍니다. 돌려주지 않은 Promise가 reject되면 받는 쪽이 없어 `unhandledRejection`이 되고, Model은 종료되지 않습니다.
- Model 본문에서 부르지 말고 [`useEffect`](./useEffect.md)나 callback 안에서 부릅니다. 개발 모드에서는 본문에서 부르면 경고를 출력합니다.

## 예제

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
readCount() // 0: 아직 다시 평가되기 전
await Promise.resolve()
readCount() // 2
```
