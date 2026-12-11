# `useExport(port, name, existing?)`

Port에 선언한 Signal이나 snapshot id를 instance에 엽니다. 연 이름은 바깥에서 `instance.name`으로, 다른 Model에서 [`usePort`](./usePort.md)의 결과로 씁니다.

```ts
function useExport<Port>(port: PortDescriptor<Port>, name: keyof Port): Port[typeof name]
function useExport<Port>(port: PortDescriptor<Port>, name: keyof Port, existing: Port[typeof name]): Port[typeof name]
```

## 인자

- `port`, `name`: [`createPort`](./createPort.md)에 선언한 Signal이나 snapshot 항목.
- `existing`: snapshot 항목에만 씁니다. 새 id를 만들지 않고, 이미 있는 `SnapshotRootId`를 이 Model의 Port 이름으로 다시 엽니다. `view.input` 같은 하위 `SnapshotId`는 넘길 수 없으며, `port`의 `name`에 선언된 `SnapshotRootId` 타입과 일치해야 합니다.

## 반환값

| 항목 | 반환값 |
| --- | --- |
| Signal | 같은 이름의 [`useSignal`](./useSignal.md)이 만든 Signal. `useSignal`을 모두 부른 뒤에 엽니다. |
| snapshot (`existing` 생략) | 이 instance만의 새 snapshot id. [`useSnapshot`](./useSnapshot.md)에 넘겨 발행합니다. |
| snapshot (`existing` 전달) | 넘긴 `existing` 그대로. 이 Model이 `useSnapshot`으로 발행하지 않으며, 원래 소유 Model이 계속 발행합니다. |

## 동작

- 선언한 Signal과 snapshot 항목은 모두 열어야 합니다. 빠뜨리면 Model을 평가할 때 오류입니다.
- 연 값은 처음 연 값으로 고정됩니다. 다시 평가할 때 다른 `existing`을 넘겨도 처음 연 id가 유지됩니다.
- `existing`으로 다시 열어도 snapshot의 발행 권한과 수명 소유권은 원래 Model에 남습니다. 바깥 구독은 중간 Model을 거치지 않고 원래 Model의 채널에 직접 연결되며, 원래 Model이 `dispose()`되면 그 id의 snapshot도 함께 해제됩니다.
- 연 값을 읽는 것은 Model을 관찰하는 것이 아닙니다. 바뀌는 값은 [`useModel`](./useModel.md)이나 `useSnapshot`으로 읽습니다.

## 예제

Signal을 여는 예제는 [`useSignal`](./useSignal.md)을 보세요. 새 snapshot id를 여는 예제는 다음과 같습니다.

```ts
import Behavon, { type Model, type SnapshotRootId, type TypedModelRef } from "behavon"

interface CounterPort {
  count: SnapshotRootId<number>
}

const counterPort = Behavon.createPort<CounterPort>({ count: Behavon.SnapshotType() })

const Counter: Model<undefined, number, CounterPort> = () => {
  const countId = Behavon.useExport(counterPort, "count")
  const [count] = Behavon.useState(0)
  const [, publish] = Behavon.useSnapshot(countId)
  Behavon.useEffect(() => publish(count), [count, publish])
  return count
}

const counter = Behavon.createModel(Counter, undefined)
const readCount = Behavon.getSnapshot(counter.count)
readCount() // 0
```

다른 Model의 `SnapshotRootId`를 `existing`으로 다시 공개할 때는 `useSnapshot`을 부르지 않고 id만 넘깁니다.

```ts
const Panel: Model<TypedModelRef<CounterPort>, undefined, CounterPort> = (source) => {
  const target = Behavon.usePort(source)
  Behavon.useExport(counterPort, "count", target.count)
  return undefined
}

const panel = Behavon.createModel(Panel, counter)
panel.count === counter.count // true
```
