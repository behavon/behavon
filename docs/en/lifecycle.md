# Lifecycle

[useSelection](./api/useSelection.md) editing ends with its Model. Published views follow the lifetime of their snapshot channel.

Owner disposal clears [useRules](./api/useRules.md) memory and [useListen](./api/useListen.md) connections. Dispose shared [Heartbeat and Deadline](./api/time.md) in their creator.

When is an instance created, and when is it terminated? Who cleans up timers and subscriptions at termination? What happens if you call a function of a terminated instance? This page answers those questions.

What a Model and an instance are is covered in [Core concepts](./core-concepts.md).

## Words to know first

- **Model and instance**: A Model is a function, and an instance is what you get by running that function with [`createModel`](./api/createModel.md). Each instance has its own state and result. On this page, "the Model is terminated" means that one instance of that Model is terminated.
- **Termination**: The instance is no longer evaluated and has cleaned up what it held. A terminated instance cannot be brought back.
- **Effect cleanup function**: The function returned by the function passed to `useEffect`. It is used to remove the timers or subscriptions the Effect created.
- **Observation**: One Model reading another instance's result with [`useModel`](./api/useModel.md). The instance being read is called the "observed instance".
- **Runtime**: The Behavon library itself, which evaluates Models and cleans them up.
- **An error is reported**: The runtime reports an error that has no caller to receive it to the program as a whole. How it is reported is covered in [Errors and termination](./core-concepts.md#errors-and-termination).

## At a glance

**An instance is terminated only when the code that created it calls `dispose()`. It is terminated on its own only when an error happens.**

An instance does not belong to a screen. So when the screen that showed its value goes away, or when you drop the variable that holds the instance, the instance stays alive and its timers and subscriptions remain.

This page covers the six questions below, in order. You can read it from top to bottom or jump to the section you need.

| Area | Question | Section |
| --- | --- | --- |
| Start | When can an instance first be used? | [Start](#start) |
| Termination | What terminates an instance? | [Termination](#termination) |
| Cleanup | What is cleaned up at termination? | [What is cleaned up at termination](#what-is-cleaned-up-at-termination) |
| Ownership | What is terminated together, and what remains? | [What a Model owns and does not own](#what-a-model-owns-and-does-not-own) |
| After termination | What happens if you use a function you kept from a terminated instance? | [Functions left after termination](#functions-left-after-termination) |
| Responsibility | What must your code do because the runtime does not? | [What the runtime does not do for you](#what-the-runtime-does-not-do-for-you) |

If you have used React, you may want to read [For readers who know React](#for-readers-who-know-react) at the end first.

## Start

[`createModel`](./api/createModel.md) evaluates the Model for the first time, commits it, runs the first Effects, and then returns the instance. The returned instance can be used right away.

- If a first Effect changed state, that change takes effect in the next microtask after `createModel` returns ([Scheduling](./scheduling.md)).
- `createModel` cannot be called in the Model body. It can be called inside an Effect or a Signal, and an instance created that way stays alive even when the Model that created it is terminated.

If an error happens before it returns, `createModel` throws the error and no instance remains.

- If the body throws, that error is thrown as is.
- Even if one Effect throws, the remaining Effects run. After that, the cleanup functions of the Effects that already ran are run, and `createModel` throws that error.
- If those cleanup functions throw too, `createModel` throws an `AggregateError` that groups the errors.

## Termination

An instance is terminated when you call `dispose()`. If you do not call it, the instance is not terminated.

```ts
function Ticker(): number {
  const [ticks, setTicks] = Behavon.useState(0)
  Behavon.useEffect(() => {
    const timer = setInterval(() => setTicks(n => n + 1), 1000)
    return () => clearInterval(timer)
  }, [setTicks])
  return ticks
}

const ticker = Behavon.createModel(Ticker, undefined)
// The timer keeps running until dispose() is called
ticker.dispose()
// The cleanup function runs and the timer stops
```

A few things to know about calling `dispose()`.

- Calling it on an instance that is already terminated is an error. That holds both when it is called twice and when it is called for the first time on an instance already terminated by an error.
- A Model can call `dispose()` on its own instance inside its own Effect or Signal.
- If the Model body calls `dispose()` on its own instance, the instance is terminated, but the evaluation in progress cannot be committed and an error is reported.

An instance is terminated without a `dispose()` call only when an error happens.

- The Model body throws while it is being evaluated again.
- An Effect or an Effect cleanup function throws after the evaluation is committed.
- The evaluation of [`transaction.commit` or `transaction.atomic`](./api/transaction.md), or an Effect after it, throws. In this case the error is not reported; the call throws it.
- A Model passes an already terminated instance to `useModel`, `usePort`, or `useConnect`. The Model that passed it is terminated ([What a Model owns and does not own](#what-a-model-owns-and-does-not-own)).

## What is cleaned up at termination

What a Model created with Hooks is cleaned up when that Model is terminated. The same things are cleaned up whether it is terminated by `dispose()` or by an error.

- Effect cleanup functions run.
- External store subscriptions are released, connections ([`useConnect`](./api/useConnect.md)) with other Models are cut, and observations end.
- Futures that are running or waiting are cancelled, and Resources that are open or opening are `abort`ed.
- State is gone, and queued changes are not applied. If the Model was waiting for evaluation, that evaluation does not happen.

Exactly what happens for each Hook is in the [Reference](#what-happens-to-each-hook-at-termination).

### When an error happens during cleanup

Even if one cleanup function throws, the rest of the cleanup runs to the end. Where that error goes depends on how the instance was terminated.

| How it was terminated | The cleanup function's error |
| --- | --- |
| `dispose()` | After all cleanup is done, `dispose()` throws the error if one occurred, or an `AggregateError` containing all of them if two or more occurred. |
| The body threw | Discarded. What is reported is the body's error. |
| An Effect or cleanup function threw | Grouped with the original error and reported as an `AggregateError`. |

An error thrown by a Resource's `abort` goes to that Resource's `onCleanupError` ([`useResource`](./api/useResource.md)), regardless of the above. `dispose()` does not throw that error.

## What a Model owns and does not own

A Model owns only what it created with its own Hooks. It does not own other instances, whether it received them as input or used them from an outside variable. So when this Model is terminated, the instances it was using stay alive.

In the example below, `Car` observes the outside variable `engine` with `useModel`.

```ts
function Engine(rpm: number): number {
  return rpm
}

const engine = Behavon.createModel(Engine, 0)

function Car(): string {
  const [rpm] = Behavon.useModel(engine)
  return `rpm ${rpm}`
}

const car = Behavon.createModel(Car, undefined)

car.dispose()
// Only car is terminated. engine stays alive
engine.dispose()
```

If you created several instances, you must `dispose()` each of them. Dispose the one that uses another instance first, and the one being used last.

Doing it in the opposite order causes a problem. In the example above, if `engine` is terminated first, `car` is terminated by an error in the next microtask, and that error is reported.

It is reported as an error because, if `car` silently disappeared without anyone calling `car.dispose()`, you could not tell an intended joint termination from a wrong disposal order. How `useModel` came to end together with its target while not owning it is written up in [Why useModel Is Not an Ownership Relation](../essays/why-usemodel-is-not-ownership.md).

### When an instance in use is terminated first

It depends on which Hook was using it.

**If it was observed with [`useModel`](./api/useModel.md)**

- The observing Model is evaluated again. In that evaluation it passes the terminated instance to `useModel` again, so the observing Model is also terminated by an error.
- If, in that evaluation, it passes a different instance to `useModel` instead of the terminated one, it is not terminated.
- If the observed instance was terminated by `dispose()`, the observing Model is terminated with a `disposed during model observation` error.
- If the observed instance was terminated by an error, the observing Model is terminated with the same error. In this case the same error is reported once when the observed instance is terminated and once more when the observing Model is terminated.

**If it was used with [`usePort`](./api/usePort.md)**

- Nothing happens right away.
- A Signal of a terminated instance throws an error even when you only access the property.
- If this Model is evaluated again for another reason and passes the terminated instance to `usePort` again, this Model is terminated too.

**If it was connected with [`useConnect`](./api/useConnect.md)**

- The connection is cut. Calling the Signal after the receiving side was terminated does not throw an error to the caller.
- If this Model is evaluated again for another reason and passes the terminated Signal or Slot to `useConnect` again, this Model is terminated too. If it passes a live one, a new connection is made.

## Functions left after termination

When an instance is terminated, the functions you kept from it remain in your variables. Calling one of them usually leads to one of three outcomes.

- A setter, `dispatch`, or a [`useSnapshot`](./api/useSnapshot.md) `publish` does nothing when called.
- A function made with `useCallback` runs as is.
- Anything else you kept from the instance throws an error.

`getSnapshot` and `subscribe`, which read a snapshot from outside, are a little different. They look up the value by the snapshot's id, not by the instance. Calling them fresh throws an error when no live Model uses that id. However, a function already returned by `getSnapshot(id)` or `subscribe(id)` closes once the last Model using that id terminates, so it keeps throwing even if a new Model later uses the same id (the unsubscribe callback returned by `subscribe(id)(listener)` does not throw after closing).

Which outcome applies to each function is in the [Reference](#what-happens-if-you-use-it-after-termination).

Be careful with functions made with `useCallback`. If you passed one to a timer or an event listener, it is still called after the Model is terminated. Remove such registrations in an Effect cleanup function.

## What the runtime does not do for you

- **`dispose()` does not wait for asynchronous work to finish.** A Future's run receives an `AbortSignal` and a Resource has its `abort` called, but whether the outside work actually stops depends on that work and on what `abort` does.
- **What you create yourself in an Effect must be removed by a cleanup function.** If you create a timer, a socket, or an event listener in an Effect, return a cleanup function that removes it. If you do not, it remains even after the Model is terminated.
- **React does not terminate instances.** The instance was created by code outside React, and the component only receives it and reads it. The one that created it ends it. When a component leaves the screen the instance stays as it is, so the code that created it must call `dispose()`. Do not `dispose()` an outside instance in a component's `useEffect` cleanup. In development mode, Strict Mode runs the cleanup once and then runs the Effect again; an instance terminated in that cleanup does not come back, and a second `dispose()` is an error.
- **Do not terminate an instance before the screen.** Take down the React screen that reads the snapshot first, and call `dispose()` after that. In the opposite order, the `getSnapshot` the screen was holding throws an error. Taking down the screen means `root.unmount()` or switching to another screen; after that, the code that created the instance calls `dispose()`.
- **An instance that is not terminated stays alive.** If a long-running program such as a server creates instances and does not `dispose()` them, their Effects and subscriptions stay until the program ends.

## Reference

### What happens to each Hook at termination

| Hook | At termination |
| --- | --- |
| [`useEffect`](./api/useEffect.md) | The cleanup function runs. |
| [`useSyncExternalStore`](./api/useSyncExternalStore.md) | The subscription is released. Nothing happens if the store notifies after that. |
| [`useState`](./api/useState.md), [`useArrayState`](./api/useArrayState.md), [`useReducer`](./api/useReducer.md) | The state is gone. Queued changes are not applied. |
| [`useMemo`](./api/useMemo.md), [`useCallback`](./api/useCallback.md) | Nothing to clean up. A function you kept is still called after termination. |
| [`useLabelState`](./api/transaction.md) | The same as `useState`. |
| [`transaction`](./api/transaction.md) | A transaction that has not ended is rolled back. The whole transaction that this Model took part in, or that locked this Model's state, is rolled back, including one started by another Model. |
| [`useMutable`](./api/useMutable.md) | The value is gone. |
| [`useSignal`](./api/useSignal.md), [`useSlot`](./api/useSlot.md), [`useExport`](./api/useExport.md) | The Signals, Slots, and the names opened to the outside are gone. |
| [`useConnect`](./api/useConnect.md) | The connections this Model made, and the connections this Model sent or received, are cut. |
| [`useModel`](./api/useModel.md) | The observation ends. Another Model can now observe the observed instance. If the termination happened while Models were being evaluated again, it can be observed only after all of those evaluations have finished. |
| [`usePort`](./api/usePort.md) | Nothing to clean up. |
| [`useSnapshot`](./api/useSnapshot.md) | If no other Model uses that id, the snapshot is gone. Subscribers are not notified. |
| [`useFuture`](./api/useFuture.md) | Runs in progress and pending runs are all cancelled. The run's Promise rejects with a `FutureCancellationError` (`kind` is `"owner-dispose"`), and the `signal` of a run in progress is aborted. The Inspector records a `future-transition` event (`cancelled`, `cancellationKind: "owner-dispose"`) for each cancelled run, before `model-disposed`. |
| [`useResource`](./api/useResource.md) | A resource that is open or opening is `abort`ed. `abort` is not called for a resource that was never opened or is already closed. The Inspector records a `resource-transition` event (`aborted`) for each aborted resource, before `model-disposed`. |
| [`useMachine`](./api/useMachine.md) | The machine is terminated. |

Two more things to know.

- If the Model is terminated while a Resource is opening, `abort` is called once without `resource`, and once more with the resource when `open` later returns it.
- Inside an Effect cleanup function that runs during termination, a `useModel` `setInput` can be called. A `useState` setter or a `useArrayState` `setAt` or `setAt.unsafe` does nothing when called.

### What happens if you use it after termination

| What is left | If used after termination |
| --- | --- |
| A `useState` or `useLabelState` setter, a `useArrayState` `setAt`, a `useReducer` `dispatch` | Nothing happens. `setAt` still checks only its argument count and path shape. `setAt.unsafe` checks nothing and does not run its function. |
| A `useSnapshot` `publish` | Nothing happens. |
| A function made with `useCallback` | The function runs as is. What it uses inside follows the other rows of this table. |
| A Signal of the instance | An error. Even only accessing the property, as in `instance.increment`, is an error. |
| A Signal or Slot taken out with `usePort` | An error. |
| A `useModel` `setInput` | An error. |
| A `useMutable` handle | An error. |
| A `useFuture` Future, a `useResource` controller, a `useMachine` machine | An error. |
| The disconnect function returned by `useConnect` | An error. That holds even for a connection already cut because the other side was terminated. |
| `getSnapshot`, `subscribe`, and the functions they return | Fresh calls throw if no Model uses that id. A previously returned channel function closes when the last Model terminates and keeps throwing even if a new Model later uses the same id (the unsubscribe callback returned by `subscribe(id)(listener)` does not throw). |

Passing a terminated instance to `useModel`, `usePort`, or [`getInterface`](./api/getInterface.md) is also an error.

## For readers who know React

For Hooks that share a name with React's, Behavon follows React's rules. Effect cleanup functions run before the next run and at termination, as in React.

What differs is when termination happens. A React component unmounts when it is removed from the screen, but a Model instance does not belong to a screen, so it is terminated only when `dispose()` is called.

Of the things on this page, `useEffect`, `useSyncExternalStore`, `useState`, `useReducer`, `useMemo`, and `useCallback` are Hooks that React has too. The rest exist only in Behavon, and what happens to them at termination follows the rules written on this page.

The table below compares only the Hooks that share a name with React's. The React side follows the documentation at [react.dev](https://react.dev/reference/react).

| | React component | Behavon Model |
| --- | --- | --- |
| End of life | When the component is removed from the screen. React decides. | When `dispose()` is called, or when an error happens. The code that created it calls `dispose()`. |
| `useEffect` cleanup function | Runs before the Effect runs again because a dependency changed, and after the component is removed. | The same. Runs before the Effect runs again and when the Model is terminated. |
| `useSyncExternalStore` subscription | Released with the function `subscribe` returned. | The same. Released when the Model is terminated. |
| Development mode | In Strict Mode, runs Effects one extra time at first and cleans up. | Runs only once. |
