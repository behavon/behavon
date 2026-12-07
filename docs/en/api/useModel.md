# `useModel(instance)`

Reads another instance's result, together with a function that changes that instance's input. Only one Model at a time can observe an instance this way.

```ts
function useModel<Input, Output>(
  instance: ModelInstance<Input, Output>,
): readonly [output: Output, setInput: StateSetter<Input>]
```

## Parameters

- `instance`: an instance returned by [`createModel`](./createModel.md).

## Returns

- `output`: the target's last committed result.
- `setInput(next)` / `setInput(previous => next)`: changes the target's input. The target is evaluated again in the next microtask. It is the same function while the target stays the same, and a new function when the target changes.

## Behavior

- When the target's result changes, this Model is evaluated again too.
- Only one Model at a time can observe an instance. Passing an instance that another Model observes, or passing the same instance twice in one Model, is an error. When several Models need one instance, use [`usePort`](./usePort.md).
- When the observing Model is terminated or starts observing a different instance, another Model can observe the original instance. If that happens while Models are being evaluated again, it can be observed only after all of those evaluations have finished.
- `setInput` can be called only while this Model observes that instance. Calling it after this Model is terminated or has started observing a different instance is an error. It can still be called inside the Effect cleanup functions that run at that point.
- It does not own the target. The target stays alive after observation stops; call the target's `dispose()` to end it.
- When the target is terminated, this Model is terminated too ([errors and termination](../core-concepts.md#errors-and-termination)). It is not terminated if that evaluation passes another live instance instead. `useModel` reads the result of a live target; there is no way to keep using the last value of a terminated target or to use that target again. So when you end both, `dispose()` this Model first and the target after it. In the opposite order this Model is terminated with a `disposed during model observation` error, and that error is reported, because if it disappeared silently you could not tell an intended joint termination from a wrong disposal order.
- Observing itself, or observing each other in a cycle, is an error.

## Example

```ts
function Counter(start: number): number {
  return start
}

const counter = Behavon.createModel(Counter, 0)

function Doubled(): number {
  const [count, setCount] = Behavon.useModel(counter)
  Behavon.useEffect(() => {
    if (count === 0) setCount(previous => previous + 1)
  }, [count, setCount])
  return count * 2
}

const doubled = Behavon.createModel(Doubled, undefined)
// counter's result becomes 1, and doubled's result becomes 2
```

Why `useModel` does not own its target and yet ends with it, and how the first design changed into this one, is written up in [Why useModel Is Not an Ownership Relation](../../essays/why-usemodel-is-not-ownership.md).
