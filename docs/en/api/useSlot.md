# `useSlot(port, name, callback)`

[useListen](./useListen.md) — Receive a Signal in a private callback owned by this Model.

Creates a Slot that receives another Model's Signal.

```ts
function useSlot<Port>(port: PortDescriptor<Port>, name: keyof Port, callback: (...args: Args) => unknown): Slot<Args>
```

## Parameters

- `port`, `name`: a member declared with `SlotType()` in [`createPort`](./createPort.md).
- `callback`: a function made with [`useCallback`](./useCallback.md) in the same Model. It receives the arguments the Signal sent.

## Returns

A Slot, for another Model to connect with [`useConnect`](./useConnect.md) and call. Calling a Slot directly is a misuse; development builds warn the first time. To do that work inside the same Model, call `callback` itself.

## Behavior

- When another Model takes this Slot out with [`usePort`](./usePort.md) and connects it with [`useConnect`](./useConnect.md), `callback` runs every time the connected Signal is called.
- A Slot cannot be called on an instance.
- When called through a connection, `callback` receives the connection information as one more, last argument. Its value for a direct call of a Slot is not defined, so do not rely on it.
- If `callback` throws synchronously, delivery to the remaining connections stops and the error is thrown to the caller of the Signal.
- Calling a Slot does not return what `callback` returns. When the caller needs a result, it passes a function as an argument and `callback` hands the result to that function. If `callback` is `async`, the result or the failure after `await` is handed back the same way. If a Promise that was not handed back rejects, nothing receives it, so it becomes an `unhandledRejection` and the Model is not terminated.

```ts
interface ConnectionMeta {
  source: TypedModelRef<object>      // the sending instance
  signal: string                     // the name of the sending Signal
  destination: TypedModelRef<object> // the receiving instance
  slot: string                       // the name of the receiving Slot
  connection: Connection
}
```

## Example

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

const logger = Behavon.createModel(Logger, undefined) // logs 1
```

For connecting to another Model's Signal, see the [`useConnect`](./useConnect.md) example.
