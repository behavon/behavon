# `useExport(port, name, existing?)`

Opens a Signal or snapshot id declared in the Port on the instance. An opened name is used as `instance.name` from outside, and through the result of [`usePort`](./usePort.md) from another Model.

```ts
function useExport<Port>(port: PortDescriptor<Port>, name: keyof Port): Port[typeof name]
function useExport<Port>(port: PortDescriptor<Port>, name: keyof Port, existing: Port[typeof name]): Port[typeof name]
```

## Parameters

- `port`, `name`: a Signal or snapshot member declared in [`createPort`](./createPort.md).
- `existing`: for snapshot members only. Re-opens an existing `SnapshotRootId` under this Model's Port name instead of creating a new one. Child `SnapshotId`s such as `view.input` are not accepted, and the value must match the `SnapshotRootId` type declared for `name` in `port`.

## Returns

| Member | Returns |
| --- | --- |
| Signal | The Signal made by [`useSignal`](./useSignal.md) under the same name. Open it after all `useSignal` calls for that name. |
| snapshot (`existing` omitted) | A new snapshot id for this instance only. Pass it to [`useSnapshot`](./useSnapshot.md) to publish. |
| snapshot (`existing` passed) | The `existing` id as-is. This Model does not publish to it with `useSnapshot`; the original owning Model keeps publishing to it. |

## Behavior

- Every declared Signal and snapshot member must be opened. Leaving one out is an error when the Model is evaluated.
- An opened value stays the one first opened. Passing a different `existing` on a later evaluation does not change it.
- Re-opening with `existing` does not transfer publishing rights or lifetime ownership. Outside subscribers connect directly to the original Model's channel without going through the re-exporting Model, and when the original Model is `dispose()`d, that snapshot id is released with it.
- Reading an opened value does not observe the Model. Read changing values with [`useModel`](./useModel.md) or `useSnapshot`.

## Example

For opening a Signal, see the [`useSignal`](./useSignal.md) example. Opening a new snapshot id looks like this:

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

To re-expose another Model's `SnapshotRootId` with `existing`, pass the id without calling `useSnapshot`:

```ts
const Panel: Model<TypedModelRef<CounterPort>, undefined, CounterPort> = (source) => {
  const target = Behavon.usePort(source)
  Behavon.useExport(counterPort, "count", target.count)
  return undefined
}

const panel = Behavon.createModel(Panel, counter)
panel.count === counter.count // true
```
