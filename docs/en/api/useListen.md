# `useListen(source, listener)`

Receive a Signal in a private callback owned by this Model.

```ts
function useListen<Args extends readonly unknown[]>(source: Signal<Args>, listener: (...args: NoInfer<[...Args]>) => unknown): void
```

## Parameters

Pass the Signal returned by [useSignal](./useSignal.md) or read through [usePort](./usePort.md). Create the listener with [useCallback](./useCallback.md) in the Model calling this Hook. Registration rejects plain functions and callbacks owned by another Model. No receiving Slot is exposed.

## Return value

The return type is `void`.

## Behavior

 The connection ends when the sender or owner terminates. A replacement source or callback takes effect on commit. Keep useConnect and useListen at distinct Hook positions.

After Signal bodies and [rule recording](./useRules.md), Slots and Listeners receive the original arguments in registration order. Listeners added during delivery join the next emission. A synchronous throw reaches the caller and stops remaining deliveries for this emission. Delivery does not await promises. Handle rejections inside the callback to avoid an unhandled rejection. In the [Inspector](./inspector.md), the connection appears as a `listener` relation and each delivery appears in the Signal history with the callback name.

Use [useConnect](./useConnect.md) to route the same `ping` to a Slot or disconnect manually. In the [comparison demo](../../../examples/en/basic-connect/), the private listener keeps receiving pings after the Slot disconnects.

## Example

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

`received` holds `[0, 7]`.
