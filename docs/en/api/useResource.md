# `createResource(definition)` / `useResource(type, input)`

Lets a Model own an external resource that is opened and closed, such as a WebSocket or a stream.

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

## Parameters

Call `createResource` at module top level.

| Member | What it does |
| --- | --- |
| `open` | Opens the resource. When the resource is cut off from outside, it calls `terminated(reason)`. `signal` turns on when opening is cancelled. |
| `close` | Closes normally. |
| `abort` | Cuts off forcibly. While still opening, `resource` is `undefined`. If a resource aborted while opening arrives later, `abort` is called once more with that resource and the same `reason`. |
| `actions` | Actions on the open resource, attached to the controller under the same names. `signal` turns on when the resource becomes invalid (`abort`, termination, `terminated`). |
| `onCleanupError` | Receives the error when `abort` or cleanup fails. |

The `input` of `useResource` is the value passed to the next `open()`. Changing the input does not reopen.

## Returns

- `snapshot`: its `phase` is `"closed"`, `"opening"`, `"open"`, or `"closing"`. When `"closed"`, it also has `closedBy` (`"initial"`, `"close"`, `"openFailed"`, `"closeFailed"`, `"abort"`, `"lost"`) and `reason`.
- `controller`:

| Member | What it does |
| --- | --- |
| `open()` / `close(reason?)` / `abort(reason?)` | Returns a [request object](#request-object) immediately. Read the result with `request.getResult()`. |
| `<action>(...args)` | An action defined in `actions`. An error if the resource is not open. |
| `opened`, `closed`, `lost`, and so on | `subscribe(listener)` receives state changes: `openRequested`, `openStarted`, `opened`, `openFailed`, `closeRequested`, `closeStarted`, `closed`, `closeFailed`, `abortRequested`, `aborted`, `lost`. |

### Request object

| Field | Meaning |
| --- | --- |
| `id` | The ID of this call. Every call gets a new one. |
| `operation` | The ID of the operation that serves this request. Joined requests share it, and it is `undefined` when there was nothing to do. |
| `command` | The command called: `"open"`, `"close"`, or `"abort"`. |
| `execution` | How the request was accepted. It is set on acceptance and never changes. |
| `getResult()` | The result at the time of the call. If it was `pending`, call it again later to read the settled result. |

`execution` does not tell you whether the operation has finished. A `"started"` request may already be done, so check completion with `getResult()`.

| `execution` | Situation on acceptance | `operation` | `getResult()` right after the return |
| --- | --- | --- | --- |
| `"started"` | No earlier operation, so it started at once. `abort()` does not wait even if there is one. | A new ID | `succeeded` or `failed` if the `open` or `close` function finishes synchronously, `pending` if it returns a Promise or the close waits for actions in progress. `abort()` is `succeeded` without waiting for cleanup. |
| `"queued"` | It waits behind the opposite command, which is in flight or pending. | A new ID | `pending` |
| `"coalesced"` | It joined the same command, the last one in flight or pending. | The ID of the joined operation | `pending` |
| `"alreadySatisfied"` | The resource is already in the requested state, so there is nothing to do. | `undefined` | `succeeded` |

The `status` of `getResult()` decides which field comes with it.

| `status` | Accompanying field |
| --- | --- |
| `"pending"` | None |
| `"succeeded"` | `outcome`: `"opened"`, `"closed"`, or `"aborted"` if the operation ran; `"alreadyOpen"`, `"alreadyClosed"`, or `"alreadyAborted"` if it was not needed. A queued close request also ends with `"alreadyClosed"` when the open before it fails. |
| `"failed"` | `error`: the error that `open` or `close` threw or rejected with. Joined requests all receive the same error. If `terminated(reason)` is called while opening, it is `reason` itself when that is an `Error`, otherwise an `Error` with `reason` as its `cause`. |
| `"superseded"` | `by`: `"abort"` if `abort()` was called before it finished, `"dispose"` if the Model was terminated. If a queued command could not run because an `openStarted` or `closeStarted` listener threw as it started, it is the name of that command (`"open"`, `"close"`). |

Even if the `abort` function fails, the `abort()` request is `succeeded`, and `onCleanupError` receives the error.

`snapshot` is the value from when the Model was evaluated. Even if the resource opened synchronously and `getResult()` is already `succeeded`, the `snapshot.phase` you hold stays the same and becomes `"open"` at the next evaluation.

To learn when an operation ends, subscribe to `opened`, `openFailed`, `closed`, and `closeFailed`, and compare `operation` in the payload with the `operation` of the request. Each fires once per operation, however many requests joined it. An operation that finishes synchronously notifies before the request object is returned, so also check `getResult()` after you receive the object.

## Behavior

- A command returns a request object without waiting for the operation to finish. Failures from the `open` and `close` adapters, including synchronous failures, are reported through the state and the request result.
- Occurrence listener errors are separate from adapter failures and do not change an already finalized request result. A listener that runs synchronously throws back to the caller with its original value, including `undefined` or `null`. Listener errors when an asynchronous `open` or `close` settles are reported through the runtime's uncaught error reporting path. The `terminated` callback likewise propagates a `lost` listener error to its caller. Terminal listener errors still allow queued commands to advance and `closeFailed` cleanup to run.
- When the state changes, the Model is evaluated again.
- A normal `close()` closes after the actions in progress finish. The Promise of an action invalidated by `abort` or termination rejects with `ResourceActionSupersededError` when it ends, so an action should finish once its `signal` turns on. If the resource is lost while close waits for actions, it closes as `lost` and the waiting close request ends with `alreadyClosed`.
- A command issued while an operation is in flight runs after it, in call order. A command that repeats the last pending one joins it. `abort` ends every pending command as `superseded`.
- When the Model is terminated, the resource is `abort`ed.
- Call `open`, `close`, and `abort` inside [`useEffect`](./useEffect.md) or a callback.

## Example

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
// result: "opening" at first, "open" once connected
// once connected, send with chat.send("hello"). Calling it before that is an error
```

## Example 2. Reading request results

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
// result: pushed to log in order
// "open started pending"
// "open coalesced pending"
// "close queued pending"
// "same operation true"
// "open started opened"
// "open coalesced opened"
// "close queued closed"
// "close alreadySatisfied operation undefined"
```
