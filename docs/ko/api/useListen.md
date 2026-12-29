# `useListen(source, listener)`

Signal을 같은 Model의 비공개 콜백으로 받습니다.

```ts
function useListen<Args extends readonly unknown[]>(source: Signal<Args>, listener: (...args: NoInfer<[...Args]>) => unknown): void
```

## 인자

[useSignal](./useSignal.md)이 반환한 Signal이나 [usePort](./usePort.md)로 읽은 Signal을 넘기세요. 수신 함수는 이 Hook을 호출하는 Model이 [useCallback](./useCallback.md)으로 만든 함수여야 합니다. 일반 함수나 다른 Model의 콜백은 등록 시 오류가 납니다. 수신용 Slot을 공개할 필요가 없습니다.

## 반환값

반환값은 `void`입니다.

## 동작

 발신자나 소유자가 종료되면 연결이 끝납니다. 다른 소스나 새 콜백은 평가가 확정된 뒤부터 적용됩니다. 같은 Hook 위치에서 useConnect와 교체하지 마세요.

Signal 본문과 [규칙 기록](./useRules.md)이 끝난 뒤 Slot과 Listener가 등록 순서로 인자를 그대로 받습니다. 전달 중 추가된 수신자는 다음 발행부터 참여합니다. 동기 예외는 호출자에게 전파되고 이번 발행의 나머지 전달을 중단합니다. Promise는 기다리지 않습니다. 거절은 처리되지 않은 오류로 이어질 수 있으므로 콜백 안에서 처리하세요. [Inspector](./inspector.md)에서는 연결이 `listener` 관계로, 전달이 콜백 이름과 함께 Signal 호출 이력에 나옵니다.

같은 `ping`을 Slot으로 전달하거나 연결을 직접 끊으려면 [useConnect](./useConnect.md)를 사용하세요. [두 수신 방식 비교](../../../examples/ko/basic-connect/)에서 Slot 연결을 끊어도 비공개 수신은 계속됩니다.

## 예제

```ts
import Behavon, { type Model, type Signal } from "behavon"

type InboxPort = { ping: Signal<readonly [number]> }
const port = Behavon.createPort<InboxPort>({
  ping: Behavon.SignalType()
})
const received: number[] = []

const Inbox: Model<undefined, undefined, InboxPort> = () => {
  const send = Behavon.useCallback(() => {}, [])
  const ping = Behavon.useSignal(port, "ping", send)
  Behavon.useExport(port, "ping")
  const record = Behavon.useCallback((value: number) => {
    received.push(value)
  }, [])
  Behavon.useListen(ping, record)
  return undefined
}

const inbox = Behavon.createModel(Inbox, undefined)
inbox.ping(0)
inbox.ping(7)
inbox.dispose()
```

`received`에는 `[0, 7]`이 남습니다.
