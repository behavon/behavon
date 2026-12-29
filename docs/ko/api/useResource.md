# `createResource(definition)` / `useResource(type, input)`

WebSocket이나 stream처럼 열고 닫는 외부 자원을 Model이 소유하게 합니다.

```ts
function createResource(definition: {
  open(context: { input: Input; signal: AbortSignal; terminated(reason: Reason): void }): Resource | PromiseLike<Resource>
  close(context: { resource: Resource; reason: Reason | undefined }): void | PromiseLike<void>
  abort(context: { resource: Resource | undefined; reason: Reason | undefined }): void | PromiseLike<void>
  actions?: { [name: string]: (context: { resource: Resource; signal: AbortSignal }, ...args: any[]) => unknown }
  onCleanupError?(error: unknown, context: { command: "abort" | "dispose" | "closeFailed"; reason: Reason | undefined }): void
}): ResourceType

function useResource(type: ResourceType, input: Input): readonly [snapshot: ResourceSnapshot, controller: ResourceController]
```

## 인자

`createResource`는 모듈 최상위에서 부릅니다.

| 항목 | 하는 일 |
| --- | --- |
| `open` | 자원을 엽니다. 자원이 바깥 사정으로 끊기면 `terminated(reason)`을 부릅니다. `signal`은 여는 도중 취소되면 켜집니다. |
| `close` | 정상적으로 닫습니다. |
| `abort` | 강제로 끊습니다. 아직 열리는 중이면 `resource`가 `undefined`입니다. 열리는 중에 `abort`된 자원이 나중에 도착하면 그 자원과 같은 `reason`으로 한 번 더 불립니다. |
| `actions` | 열린 자원으로 할 동작. controller에 같은 이름으로 붙습니다. `signal`은 자원이 무효가 되면(`abort`, 종료, `terminated`) 켜집니다. |
| `onCleanupError` | `abort`나 정리가 실패한 오류를 받습니다. |

`useResource`의 `input`은 다음 `open()`에 넘길 값입니다. input이 바뀌어도 다시 열지 않습니다.

## 반환값

- `snapshot`: `phase`가 `"closed"`, `"opening"`, `"open"`, `"closing"` 중 하나. `"closed"`이면 `closedBy`(`"initial"`, `"close"`, `"openFailed"`, `"closeFailed"`, `"abort"`, `"lost"`)와 `reason`이 함께 있습니다.
- `controller`:

| 멤버 | 하는 일 |
| --- | --- |
| `open()` / `close(reason?)` / `abort(reason?)` | [요청 객체](#요청-객체)를 바로 반환합니다. 결과는 `request.getResult()`로 읽습니다. |
| `<action>(...args)` | `actions`에 정의한 동작. 자원이 열려 있지 않으면 오류입니다. |
| `opened`, `closed`, `lost` 등 | 상태 변화를 `subscribe(listener)`로 받습니다: `openRequested`, `openStarted`, `opened`, `openFailed`, `closeRequested`, `closeStarted`, `closed`, `closeFailed`, `abortRequested`, `aborted`, `lost`. |

### 요청 객체

| 필드 | 뜻 |
| --- | --- |
| `id` | 이 호출의 ID. 부를 때마다 새로 만듭니다. |
| `operation` | 이 요청을 처리하는 작업의 ID. 합쳐진 요청끼리는 같고, 할 작업이 없었으면 `undefined`입니다. |
| `command` | `"open"`, `"close"`, `"abort"` 중 부른 명령. |
| `execution` | 요청을 접수한 방식. 접수할 때 정해지고 그 뒤로 바뀌지 않습니다. |
| `getResult()` | 부른 시점의 결과. `pending`이었다면 나중에 다시 불러 확정된 결과를 읽습니다. |

`execution`은 작업이 끝났는지를 알려 주지 않습니다. `"started"`인 요청도 이미 끝나 있을 수 있으니 완료 여부는 `getResult()`로 확인합니다.

| `execution` | 접수한 상황 | `operation` | 반환 직후의 `getResult()` |
| --- | --- | --- | --- |
| `"started"` | 앞선 작업이 없어 바로 시작했습니다. `abort()`는 앞선 작업이 있어도 기다리지 않습니다. | 새 ID | `open`·`close` 함수가 동기로 끝나면 `succeeded`나 `failed`, Promise를 반환하거나 닫기가 진행 중인 action을 기다리면 `pending`. `abort()`는 정리를 기다리지 않고 `succeeded`입니다. |
| `"queued"` | 진행 중이거나 대기 중인 반대 명령의 뒤에서 기다립니다. | 새 ID | `pending` |
| `"coalesced"` | 마지막으로 진행 중이거나 대기 중인 같은 명령에 합쳐졌습니다. | 합쳐진 작업의 ID | `pending` |
| `"alreadySatisfied"` | 이미 원하는 상태여서 할 작업이 없습니다. | `undefined` | `succeeded` |

`getResult()`의 `status`에 따라 함께 있는 필드가 다릅니다.

| `status` | 함께 있는 필드 |
| --- | --- |
| `"pending"` | 없음 |
| `"succeeded"` | `outcome`: 작업을 했으면 `"opened"`, `"closed"`, `"aborted"`, 할 필요가 없었으면 `"alreadyOpen"`, `"alreadyClosed"`, `"alreadyAborted"`. 대기하던 닫기 요청도 앞선 열기가 실패하면 `"alreadyClosed"`로 끝납니다. |
| `"failed"` | `error`: `open`이나 `close`가 던지거나 reject한 오류. 합쳐진 요청은 모두 같은 오류를 받습니다. 여는 중에 `terminated(reason)`이 불리면 `reason`이 `Error`일 때는 그 값이고, 아니면 `reason`을 `cause`에 담은 `Error`입니다. |
| `"superseded"` | `by`: 끝나기 전에 `abort()`가 불렸으면 `"abort"`, Model이 종료되었으면 `"dispose"`. 대기하던 명령이 시작될 때 `openStarted`나 `closeStarted` listener가 오류를 던져 실행되지 못했으면 그 명령의 이름(`"open"`, `"close"`)입니다. |

`abort` 함수가 실패해도 `abort()` 요청은 `succeeded`이고, 오류는 `onCleanupError`가 받습니다.

`snapshot`은 Model이 평가될 때의 값입니다. 동기로 열려 `getResult()`가 이미 `succeeded`여도 손에 든 `snapshot.phase`는 그대로이고, 다음 평가에서 `"open"`이 됩니다.

작업이 끝난 때를 알려면 `opened`, `openFailed`, `closed`, `closeFailed`를 구독하고 payload의 `operation`을 요청의 `operation`과 비교합니다. 합쳐진 요청이 여럿이어도 이 알림은 작업마다 한 번입니다. 동기로 끝나는 작업은 요청 객체를 반환하기 전에 알리므로, 반환받은 뒤 `getResult()`도 확인합니다.

## 동작

- 명령은 작업이 끝나기를 기다리지 않고 요청 객체를 반환합니다. `open`·`close` 어댑터의 실패는 동기 실패를 포함해 상태와 요청 결과로 알립니다.
- 이벤트 리스너의 예외는 어댑터 실패와 별개이며 이미 확정된 요청 결과를 바꾸지 않습니다. 동기로 실행된 리스너의 예외는 `undefined`·`null`을 포함한 원래 값 그대로 호출자에게 전달됩니다. 비동기 `open`·`close`가 끝날 때 발생한 리스너 예외는 런타임의 미처리 오류 보고 경로로 전달됩니다. `terminated` 콜백도 `lost` 리스너의 예외를 그 호출자에게 전달합니다. 종료 이벤트 리스너가 예외를 던져도 대기 명령의 진행과 `closeFailed` 정리를 수행합니다.
- 상태가 바뀌면 Model이 다시 평가됩니다.
- 정상 `close()`는 진행 중인 action이 끝난 뒤 닫습니다. `abort`나 종료로 무효가 된 action의 Promise는 끝날 때 `ResourceActionSupersededError`로 reject되므로, action은 `signal`이 켜지면 끝내야 합니다. action을 기다리는 동안 자원이 끊기면 `lost`로 닫히고 기다리던 닫기 요청은 `alreadyClosed`로 끝납니다.
- 진행 중인 작업이 있을 때 부른 명령은 그 뒤에 순서대로 실행됩니다. 바로 앞에 대기 중인 명령과 같은 명령은 그 명령에 합쳐집니다. `abort`는 대기 중인 명령을 모두 `superseded`로 끝냅니다.
- Model이 종료되면 자원을 `abort`합니다.
- `open`·`close`·`abort`는 [`useEffect`](./useEffect.md)나 callback 안에서 부릅니다.

## 예제

```ts
import Behavon, { type Model, type Signal } from "behavon"

const Socket = Behavon.createResource({
  open: ({ input, terminated }: { input: { readonly url: string }; terminated(reason: string): void }) =>
    new Promise<WebSocket>((resolve, reject) => {
      const socket = new WebSocket(input.url)
      socket.addEventListener("open", () => resolve(socket), { once: true })
      socket.addEventListener("error", () => reject(new Error("connection failed")), { once: true })
      socket.addEventListener("close", () => terminated("server closed"))
    }),
  close: ({ resource }) => resource.close(),
  abort: ({ resource }) => resource?.close(),
  actions: {
    send: ({ resource }: { resource: WebSocket }, message: string) => resource.send(message),
  },
})

interface ChatPort {
  send: Signal<[message: string]>
}

const chatPort = Behavon.createPort<ChatPort>({ send: Behavon.SignalType() })

const Chat: Model<{ readonly url: string }, string, ChatPort> = (input) => {
  const [snapshot, socket] = Behavon.useResource(Socket, input)
  Behavon.useEffect(() => {
    socket.open()
    return () => {
      socket.abort()
    }
  }, [socket])
  const send = Behavon.useCallback((message: string) => socket.send(message), [socket])
  Behavon.useSignal(chatPort, "send", send)
  Behavon.useExport(chatPort, "send")
  return snapshot.phase
}

const chat = Behavon.createModel(Chat, { url: "wss://example.com/chat" })
// 결과값: 처음 "opening", 연결되면 "open"
// 연결된 뒤 chat.send("hello")로 보냅니다. 연결 전에 부르면 오류입니다
```

## 예제 2. 요청 결과 읽기

```ts
import Behavon, { type Model } from "behavon"

const Connection = Behavon.createResource({
  open: () => Promise.resolve({}),
  close: () => {},
  abort: () => {},
})

const log: string[] = []

const Session: Model<undefined, string> = () => {
  const [snapshot, connection] = Behavon.useResource(Connection, undefined)
  Behavon.useEffect(() => {
    const first = connection.open()
    const second = connection.open()
    const closing = connection.close()
    for (const request of [first, second, closing]) {
      log.push(`${request.command} ${request.execution} ${request.getResult().status}`)
    }
    log.push(`same operation ${first.operation === second.operation}`)

    return connection.closed.subscribe(({ operation }) => {
      if (operation !== closing.operation) return
      for (const request of [first, second, closing]) {
        const result = request.getResult()
        if (result.status === "succeeded") log.push(`${request.command} ${request.execution} ${result.outcome}`)
      }
      const again = connection.close()
      log.push(`${again.command} ${again.execution} operation ${again.operation}`)
    })
  }, [connection])
  return snapshot.phase
}

const session = Behavon.createModel(Session, undefined)
// 결과값: log에 차례로 쌓입니다
// "open started pending"
// "open coalesced pending"
// "close queued pending"
// "same operation true"
// "open started opened"
// "open coalesced opened"
// "close queued closed"
// "close alreadySatisfied operation undefined"
```
