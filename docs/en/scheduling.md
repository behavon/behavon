# Scheduling

After the Signal bodies finish, [rule recording](./api/useRules.md) completes before Slots and [Listeners](./api/useListen.md) run in registration order. Recording alone does not schedule a Model evaluation. [Time Models](./api/time.md) follow the same delivery order.

When you change state, when does the Model function run again? If you change it several times, does it run several times? Do other Models run with it? This page answers those questions.

In Behavon, running a Model function again is called "evaluating it again". What a Model and an instance are is covered in [Core concepts](./core-concepts.md).

## Words to know first

- **Model and instance**: A Model is a function, and an instance is what you get by running that function with [`createModel`](./api/createModel.md). On this page, "the Model is evaluated again" means that one instance of that Model is evaluated again.
- **State and setter**: State is a value a Model holds with [`useState`](./api/useState.md), and the setter is the function that changes it. With [`useReducer`](./api/useReducer.md), you change it with `dispatch` instead of a setter.
- **Input**: The value passed when the instance was created. You change it with the `setInput` that [`useModel`](./api/useModel.md) returns.
- **Evaluation**: Running the Model function to compute its result.
- **Commit**: The evaluated result becoming the Model's current value. The result changes only when the evaluation is committed.
- **Effect**: A function passed to `useEffect`. It runs after an evaluation is committed.
- **Effect cleanup function**: The function an Effect returns. It is used to remove the timers or subscriptions the Effect created.
- **Microtask**: Work that JavaScript runs right after the code that is running now finishes. It is when the code after an `await` or in a `Promise.then` runs, and it comes before timers.
- **Observation**: One Model reading another instance's result with `useModel`. The instance being read is called the "observed instance".
- **Runtime**: The Behavon library itself, which evaluates and commits Models.
- **While Models are being evaluated again**: The time during which the runtime takes the Models that are waiting for evaluation, one by one, and evaluates and commits them. Effects that run after those commits run inside this time too. An evaluation that happens because your code called `createModel` or `transaction.commit` is not, by itself, part of it.

## At a glance

**Each instance is evaluated on its own. When one instance is evaluated again, no other instance is evaluated with it.** The only time several instances are evaluated together is the `commit` of a [`transaction`](#transaction).

The most common case goes like this. When you change state, the Model is not evaluated again right away; it is evaluated again once, in the next microtask. Every change made before then is included in that one evaluation.

This page covers the six questions below, in order. You can read it from top to bottom or jump to the section you need.

| Area | Question | Section |
| --- | --- | --- |
| Batching | What is grouped into one evaluation? | [When you change state](#when-you-change-state) |
| Evaluation | Which Model is evaluated? | [Which Model is evaluated again](#which-model-is-evaluated-again) |
| Commit | When are the changes committed? | [Evaluation and commit](#evaluation-and-commit) |
| Propagation | What relationship causes another Model to be evaluated again? | [When there are several Models](#when-there-are-several-models), [Signal and Slot](#signal-and-slot) |
| Cascade | When one evaluation causes another, how does it continue and end? | [When an Effect changes state](#when-an-effect-changes-state), [When the Model body changes its own state](#when-the-model-body-changes-its-own-state) |
| Transaction | How far are several Models committed together? | [transaction](#transaction) |

If you have used React, you may want to read [For readers who know React](#for-readers-who-know-react) at the end first.

## When you change state

Calling a setter queues the change, and the Model is evaluated again in the next microtask. `dispatch` and `setInput` work the same way.

- However many times you change one Model's state before then, the Model is evaluated again only once.
- Queued changes are applied in the order the calls were made.
- The value you read right after calling a setter is still the previous value.

The example below calls a setter three times. It calls the setter inside an Effect because the Effect runs once when the instance is created.

```ts
function Counter(): number {
  const [count, setCount] = Behavon.useState(0)
  Behavon.useEffect(() => {
    setCount(n => n + 1)
    setCount(n => n * 2)
    setCount(n => n + 3)
  }, [setCount])
  return count
}

const counter = Behavon.createModel(Counter, undefined)
// Result: 0 at first. Evaluated again once in the next microtask, giving 5 (0 → 1 → 2 → 5)
```

What gets grouped together is the changes queued before the Model is evaluated again. State changed by code that runs later, such as a timer or a network response, is evaluated separately at that time.

There are a few cases where the evaluation happens at a different time. They are collected in the [Reference](#when-the-evaluation-happens-at-a-different-time).

## Which Model is evaluated again

Only the Model where the change happened is evaluated again. If you changed state, it is the Model that holds that state; if you called `setInput`, it is the Model that receives that input.

Besides state and input, these also cause a Model to be evaluated again.

- An external store it subscribed to with [`useSyncExternalStore`](./api/useSyncExternalStore.md) changes
- The result of an observed instance changes
- The state of a Future ([`useFuture`](./api/useFuture.md)), a Resource ([`useResource`](./api/useResource.md)), or a machine ([`useMachine`](./api/useMachine.md)) changes

The full list is in the [Reference](#what-causes-a-model-to-be-evaluated-again).

On the other hand, a [`useMutable`](./api/useMutable.md) `set`, calling a Signal or Slot, and a [`useSnapshot`](./api/useSnapshot.md) `publish` do not, by themselves, cause a Model to be evaluated again.

## Evaluation and commit

When a Model is evaluated again, it goes through two steps.

1. **Evaluation**: The Model function runs and computes a new result.
2. **Commit**: That result becomes the Model's current value. Effects run after the commit.

An evaluation is not always committed. If the values are unchanged, it is not committed. For example, here is what happens when you call `setCount(0)` while the state is `0`.

1. The Model is evaluated again in the next microtask. The Model function runs.
2. The state and input, after the queued changes are applied, are all the same as the previous values by `Object.is`.
3. So this evaluation is not committed. The result stays the same and no Effect runs.

Two things to keep in mind.

- What is compared is state and input. The result is not compared.
- The Model function runs even when the evaluation is not committed. So do not put work that affects the outside, such as a network request or logging, in the Model body. Put that work in an Effect.

This rule applies only when the Model was evaluated again because of a setter, `dispatch`, or `setInput`. The evaluations below are committed even when state is unchanged.

- An evaluation caused by the result of an observed instance changing, or by an observed instance being terminated
- An evaluation caused by a change in an external store, a Future, a Resource, or a machine
- The evaluation of `transaction.commit`
- The first evaluation of [`createModel`](./api/createModel.md)

## When there are several Models

Models are evaluated one at a time and committed one at a time. Even when several Models are waiting for evaluation, they are not committed all at once. When they must be committed at once, use a [`transaction`](#transaction).

There is only one case where the runtime passes one Model's change on to another Model by itself: observation with `useModel`. In the example below, `Car` observes `engine`, and `Radio` observes nothing.

```ts
function Engine(rpm: number): number {
  return rpm
}

const engine = Behavon.createModel(Engine, 0)

function Car(): string {
  const [rpm, setRpm] = Behavon.useModel(engine)
  Behavon.useEffect(() => {
    if (rpm === 0) setRpm(3000)
  }, [rpm, setRpm])
  return `rpm ${rpm}`
}

const car = Behavon.createModel(Car, undefined)

function Radio(): string {
  return "off"
}

const radio = Behavon.createModel(Radio, undefined)
// When engine is evaluated again and its result becomes 3000, car, which observes engine, is evaluated again too
// radio is not evaluated again
```

Observation follows three rules.

- When the observed instance's result changes by `Object.is` and is committed, the observing Model is evaluated again.
- When the observed instance is evaluated again but its result is the same, the observing Model is not evaluated again.
- When the observed instance is terminated, the observing Model is also evaluated again ([Lifecycle](./lifecycle.md)).

Apart from that, another Model is evaluated again when your code changes something directly.

- You call another Model's setter, `dispatch`, or `setInput`. `setRpm` in the example above is one.
- A Slot called by a Signal changes the state of its own Model.
- Two Models subscribe to the same external store and that store changes.
- `transaction.commit` changes the state of several Models together.

Connecting a Signal to a Slot, or using another instance, does not by itself cause another Model to be evaluated again.

Because Models are committed separately, intermediate states can appear. If one Model observes two instances and both change together, it can be evaluated and committed once with only one of them changed, and then evaluated and committed again with both changed. So do not write code that depends on the order in which Models are evaluated. When several states must be committed at once, use a [`transaction`](#transaction).

## Signal and Slot

What a Signal and a Slot are is covered in [Core concepts](./core-concepts.md#signal-and-slot).

Calling a Signal runs the function registered for that Signal, and runs the Slots connected to it. All of it runs synchronously, right there. State changed inside is only queued, and the Models are evaluated again after the outermost Signal returns. The same holds when one Signal changes the state of several Models.

Three cases are different.

- If `transaction.commit` is called inside a Signal, the Models in that transaction are evaluated and committed before the Signal returns.
- An Effect calls a Signal. If that Effect ran while Models were being evaluated again, the state the Signal changed is evaluated as a continuation of the evaluations in progress, without waiting for the next microtask.
- If the Signal's function is `async`, the code after an `await` runs after the Signal has already returned. State changed there is handled the same as state changed outside a Signal.

## When an Effect changes state

Effects run as soon as the evaluation is committed. The cleanup functions of the Effects that are about to run again all run first, and then those Effects run.

When an Effect changes state, the Model is evaluated again, and when that evaluation is committed, Effects run again. If Models are already being evaluated again, the evaluation continues right away without waiting for the next microtask. It ends when no Model is left to evaluate.

```ts
function Steps(): number {
  const [step, setStep] = Behavon.useState(0)
  Behavon.useEffect(() => {
    if (step < 3) setStep(step + 1)
  }, [step, setStep])
  return step
}

const steps = Behavon.createModel(Steps, undefined)
// Result: 0 at first. Within the next microtask it is evaluated and committed three times, as 1, 2, and 3, and then stops
```

**This repetition has no limit.** If you remove `if (step < 3)` from the example above, the evaluations continue forever, and other work such as timers and I/O cannot run in the meantime. If an Effect changes state, the condition that stops it must be inside that Effect.

An Effect can also call another Model's setter.

## When the Model body changes its own state

If the Model body, not an Effect, calls its own setter or `dispatch`, the rules are different.

- The evaluation does not stop at the setter call. The body runs to the end, then that result is discarded and the body runs once more right away. It does not wait for the next microtask.
- The discarded result is not committed, and no Effect runs.
- The body runs at most 25 times, including the first run. If it still changes its own state on the 25th run, it is an error.
- Calling another Model's setter, `dispatch`, or `setInput` in the body is an error.

## transaction

The same evaluation and notification rules apply when the outermost `transaction.atomic` body returns `true`. A nested `true` defers evaluation to the outer commit.

A transaction commits several states at once. How to use `start`, `run`, `set`, `commit`, and `rollback` is in [`useLabelState` / `transaction`](./api/transaction.md); read that page first if this is new to you. This section covers only what changes for scheduling.

`commit` evaluates right there, without waiting for the next microtask. It evaluates every Model that holds a state changed with `set` in `run`, commits them together, runs their Effects, and then returns. Subscribers of the Snapshots published meanwhile are called together after all the Effects have finished, so a subscriber sees the Snapshots of the Models committed together only with all of them changed.

What is committed together is as follows.

- Only the Models that hold a state changed with `set` are included. If one of those Models observes another of those Models, the observed one is evaluated first.
- Models that are not in the transaction are not committed with it. A Model that observes a Model in the transaction is also evaluated separately later, as usual.
- If no state was changed with `set`, `commit` evaluates no Model.
- The `commit` of a transaction opened inside another transaction does not evaluate anything. Everything is evaluated together at the outermost `commit`.

Setters called while a transaction is in progress are handled as follows. A "locked state" is a state passed to `start`, which that transaction now handles.

- Calling the setter of a locked state throws an error immediately regardless of where it is called (inside `run`, in another callback, or during Model evaluation). Inside `run`, change a locked state with `set`.
- A `useState` setter, a `useArrayState` `setAt` (including `setAt.unsafe`), or a `useReducer` `dispatch` called inside `run` is applied after the transaction ends. It is not part of the evaluation of `commit`; it is applied in the evaluation after that.
- Calling an unlocked `useLabelState` setter inside `run` also throws an error.

## When an error happens during re-evaluation

If the Model body throws, or an Effect or cleanup function throws after the commit, that Model is terminated.

- Even if one Effect throws, the remaining cleanup functions and Effects that were due to run after that commit all run to the end. The Model is terminated after that.
- Other Models that were waiting for evaluation are evaluated in the microtask after that.

Where the error is reported is covered in [Errors and termination](./core-concepts.md#errors-and-termination), and what happens at termination is covered in [Lifecycle](./lifecycle.md). To capture and assert scheduled re-evaluation errors in tests, see [`behavon/testing`](./api/testing.md).

## Reference

### What causes a Model to be evaluated again

| Cause | Model that is evaluated again |
| --- | --- |
| A [`useState`](./api/useState.md) setter | The Model that holds that state |
| A [`useArrayState`](./api/useArrayState.md) `setAt` or `setAt.unsafe` | The Model that holds that array state |
| A [`useReducer`](./api/useReducer.md) `dispatch` | The Model that holds that state |
| A change notified by a [`useSyncExternalStore`](./api/useSyncExternalStore.md) store | The subscribing Model, when the value of `getSnapshot` differs by `Object.is` from the last committed value, or when `getSnapshot` throws |
| The value right after `useSyncExternalStore` subscribes | The subscribing Model, when the value changed while it was subscribing |
| A [`useLabelState`](./api/transaction.md) setter | The Model that holds that state |
| [`transaction.commit`](./api/transaction.md) | Every Model that holds a state changed with `set` in `run` |
| Changes applied when a transaction ends | The Model that holds that state ([transaction](#transaction)) |
| A [`useModel`](./api/useModel.md) `setInput` | The observed instance |
| A change in the result of an instance observed with `useModel` | The observing Model, only when the result differs by `Object.is` |
| Termination of an instance observed with `useModel` | The observing Model ([Lifecycle](./lifecycle.md)) |
| A [`useFuture`](./api/useFuture.md) state change | The Model that holds the Future, when a run starts and when it ends (including cancellation) |
| A [`useResource`](./api/useResource.md) state change | The Model that holds the Resource, when `phase` changes |
| A state published by [`useMachine`](./api/useMachine.md) | The Model that holds the machine, when the published state differs from the previous one |

The setter and `dispatch` of a terminated Model do nothing, so they do not cause a Model to be evaluated again.

### What does not cause a Model to be evaluated again

| Call | What happens instead |
| --- | --- |
| A [`useMutable`](./api/useMutable.md) `set` | The value changes right away. |
| Calling a Signal or Slot | The function runs right there. If it changes state, the Model is evaluated again because of that change. |
| A [`useSnapshot`](./api/useSnapshot.md) `publish` | If the value differs from the previous one by `Object.is`, it changes right away and subscribers are called right away. During a `transaction.commit`, subscribers are called when that `commit` finishes. The publishing Model is not evaluated again. |

### When the evaluation happens at a different time

Whatever the cause in the table above, a Model is normally evaluated again in the next microtask. Only the five cases below are different.

| Case | When it is evaluated again |
| --- | --- |
| The Model body changes its own state | The body runs once more as soon as it finishes. It does not wait for a microtask. |
| `transaction.commit` | Evaluated and committed before `commit` returns. |
| A change made while Models are being evaluated again | Evaluated right away, as a continuation of the evaluations in progress. An Effect changing state is one such case. |
| A change made inside a Signal, a Slot, or a function made with [`useCallback`](./api/useCallback.md) | Evaluated in the microtask after the outermost function returns. If no evaluation was already scheduled when that function was called, microtasks queued earlier inside it (such as `Promise.then`) run before the Model's evaluation. If any Model was changed earlier in the same synchronous run, an evaluation is already scheduled and runs first. |
| A Model evaluated earlier is terminated by an error | The remaining waiting Models are evaluated in the microtask after that. |

## For readers who know React

For Hooks that share a name with React's, Behavon follows React's rules: queued changes are applied in the order the calls were made, an evaluation with the same values is not committed, and Effects run after the commit.

Behavon did not bring over React's rendering scheduler. A Model does not render UI, so apart from a few cases it is evaluated again in the next microtask.

Of the things on this page, `useState`, `useReducer`, `useEffect`, `useCallback`, and `useSyncExternalStore` are Hooks that React has too. `useModel`, `useArrayState`, `useLabelState`, `transaction`, Signal and Slot, `useMutable`, `useSnapshot`, `useFuture`, `useResource`, and `useMachine` exist only in Behavon and follow the rules written on this page.

The table below compares only the Hooks that share a name with React's. The React side follows the documentation at [react.dev](https://react.dev/reference/react).

| | React | Behavon |
| --- | --- | --- |
| A setter called several times | Queued, applied in call order, and rendered once. | The same. Evaluated again once. |
| What is applied together | Everything until one event handler finishes. | Everything until the Model is evaluated again, normally the next microtask. |
| The same value as before | The render is skipped. React may still call the component function before that. | Not committed. The Model function runs. |
| Its own setter in the body | The result is discarded and it renders again right away. Too many repetitions is an error. | The same. The body runs at most 25 times. |
| Another component's or Model's setter in the body | An error. | The same. |
| Setter identity | Always the same function. | The same. |
| When `useEffect` runs | After the commit, normally after the browser paints. | Right after the commit. There is no paint step. |
| `useEffect` cleanup function | Runs before the Effect runs again because a dependency changed. | The same. |
| Effects in development mode | In Strict Mode, runs one extra time at first and cleans up. | Runs only once. |
| `useSyncExternalStore` | Renders again when the store value differs by `Object.is`. | The same. Evaluated again. |
