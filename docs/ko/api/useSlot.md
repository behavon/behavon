# `useSlot(port, name, callback)`

[useListen](./useListen.md) — Signal을 같은 Model의 비공개 콜백으로 받습니다.

다른 Model의 Signal을 받는 Slot을 만듭니다.

```ts
function useSlot<Port>(port: PortDescriptor<Port>, name: keyof Port, callback: (...args: Args) => unknown): Slot<Args>
```

## 인자

- `port`, `name`: [`createPort`](./createPort.md)에 `SlotType()`으로 선언한 항목.
- `callback`: 같은 Model에서 [`useCallback`](./useCallback.md)으로 만든 함수. Signal이 보낸 인자를 받습니다.

## 반환값

Slot. 다른 Model이 [`useConnect`](./useConnect.md)로 연결해 부르게 하는 값입니다. Slot을 직접 부르는 것은 잘못된 사용이며, 개발 빌드에서 처음 한 번 경고합니다. 같은 Model 안에서 그 일을 하려면 `callback`을 직접 부릅니다.

## 동작

- 다른 Model이 [`usePort`](./usePort.md)로 이 Slot을 꺼내 [`useConnect`](./useConnect.md)로 연결하면, 연결된 Signal이 불릴 때마다 `callback`이 실행됩니다.
- Slot은 instance에서 부를 수 없습니다.
- 연결을 거쳐 불리면 `callback`은 마지막 인자로 연결 정보를 하나 더 받습니다. Slot을 직접 부른 경우의 이 값은 정하지 않으니 기대지 마세요.
- `callback`이 동기로 throw하면 그 뒤 연결로의 전달은 멈추고, 오류는 Signal을 부른 쪽으로 throw됩니다.
- Slot 호출은 `callback`의 반환값을 돌려주지 않습니다. 결과를 받아야 하면 부르는 쪽이 함수를 인자로 넘기고, `callback`이 결과를 그 함수로 돌려줍니다. `callback`이 `async`이면 `await`한 뒤의 결과나 실패도 같은 방법으로 돌려줍니다. 돌려주지 않은 Promise가 reject되면 받는 쪽이 없어 `unhandledRejection`이 되고, Model은 종료되지 않습니다.

```ts
interface ConnectionMeta {
  source: TypedModelRef<object>      // 보낸 instance
  signal: string                     // 보낸 Signal 이름
  destination: TypedModelRef<object> // 받은 instance
  slot: string                       // 받은 Slot 이름
  connection: Connection
}
```

## 예제

```ts
import Behavon, { type Model, type Signal, type Slot } from "behavon"

interface LoggerPort {
  log: Slot<[value: number]>
  emit: Signal<[value: number]>
}

const loggerPort = Behavon.createPort<LoggerPort>({
  log: Behavon.SlotType(),
  emit: Behavon.SignalType(),
})

const Logger: Model<undefined, undefined, LoggerPort> = () => {
  const log = Behavon.useCallback((value: number) => console.log(value), [])
  const slot = Behavon.useSlot(loggerPort, "log", log)
  const emitBody = Behavon.useCallback((_value: number) => undefined, [])
  const emit = Behavon.useSignal(loggerPort, "emit", emitBody)
  Behavon.useExport(loggerPort, "emit")
  Behavon.useConnect(emit, slot)
  Behavon.useEffect(() => {
    emit(1)
  }, [emit])
  return undefined
}

const logger = Behavon.createModel(Logger, undefined) // 1 출력
```

다른 Model의 Signal과 연결하는 방법은 [`useConnect`](./useConnect.md) 예제를 보세요.
