# `createRules(spec)` · `useRules(spec, bindings, options?)`

Declare rules at module scope with `createRules` and bind them with `useRules` in a Model. Each owner has independent memory and consumption. [`useListen`](./useListen.md) connects a private `useCallback` from the same owner.

```ts
function createRules(spec: {
  signals: { [name: string]: unknown }
  snapshots?: { [name: string]: unknown }
  params?: { [name: string]: unknown }
  rules: {
    [name: string]: {
      facts: { [name: string]: Fact }
      when?(view: View, arg: any): boolean
      verdict(view: View, arg: any): any
    }
  }
  decisions?: {
    [name: string]: {
      rules: readonly string[]
      resolve(matches: { [rule: string]: any }, arg: any): { consume: readonly string[]; result: any }
    }
  }
}): RuleSpec

function useRules(
  spec: RuleSpec,
  bindings: {
    signals: { [name: string]: Signal | null }
    snapshots?: { [name: string]: SnapshotId }
    params?: { [name: string]: any }
  },
  options?: { clock?: { now(): number } },
): {
  ask(rule: string, arg?: unknown): { matched: false } | { matched: true; value: any }
  decide(decision: string, arg?: unknown): any
}

// View: { facts, snapshots, params, now }
// Fact.take(signal, { count, within?, max? })
// Fact.window(signal, { count, within?, max? })
// Fact.fold({ initial(params), on: { [signal]: (state, ...args) => next } })
```

## Parameters

- `spec`: the definition returned by `createRules`. It cannot be swapped for another definition at the same position. Switching a position between `useRules` and `useMemo` across evaluations throws `Changed rules Hook`.
- `bindings.signals`: binds a Signal or `null` to every name in the definition's `signals`.
- `bindings.snapshots`, `bindings.params`: fill every name the definition lists.
- `options.clock`: a clock whose `now()` returns milliseconds. Defaults to `performance`. `within` and the `now` given to rule functions use this clock. With Models that take a `scheduler` from `behavon/time`, pass the same object. Passing a different `clock` object clears take and window records. Folds are kept. If the clock reads lower than before, `ask`, `decide`, and calls to the bound Signals fail with a `RangeError`.
- `ask(rule, arg)`, `decide(decision, arg)`: `arg` is passed as the second argument of `when`, `verdict`, and `resolve`.

## Return value

`createRules` returns a shareable rule definition. `useRules` returns a judgment tool using this Model's records and consumption.

- `ask(rule, arg?)`: returns `{ matched: false }` or `{ matched: true, value }` without consumption. Repeated calls do not consume records.
- `decide(decision, arg?)`: returns the `result` from the object returned by `resolve`. Only takes for rules named in `consume` are consumed before returning.

## Behavior

### Recording and consumption

After Signal bodies finish, all affected Facts across owners update before Slots and Listeners run in registration order. Connections committed in a body receive this emission. Those added during delivery start with the next emission. A transition failure cancels this entire load and delivery. Completed bodies and external mutations remain. Use pure synchronous transitions and decisions. While a transition or a judgment (`when`, `verdict`) runs, `ask` and `decide` cannot be called again. For example, asking another rule inside `when` throws `Commands and reentry are forbidden during rule evaluation`.

In a callback, `rules.ask("blocked")` returns `matched` and, on a match, `value` without consuming anything. `decide` consumes only selected takes before returning. Later exceptions do not restore them. The limit `max` defaults to count (minimum 1). Overflow drops the oldest item. An event expires at exactly within milliseconds. A judgment is computed again from the current records, Snapshots and params at every `ask` and `decide`, and it is not stored. So when a premise becomes false, the judgment is gone at the next question, with no rule that turns it off.

`Fact.window` never consumes and count 0 tests absence. `Fact.fold({ initial: () => false, on: { lock: () => true } })` retains a lock. This latch is turned on by the `lock` event, not by a premise, so write the input that turns it off in `on` as well. When one Signal is bound to two inputs of the same fold, both transitions are applied in the order the inputs appear in `signals`. Disconnecting a Signal with null and reconnecting resets dependent Facts. Changing params alone preserves memory. Bind Snapshot ids in snapshots to read published values in when and verdict.

The [Inspector](./inspector.md) shows the bound Signals, the number of records in each Fact, and a record of each `ask` and `decide`. Mask sensitive values as described in [Hiding values](./inspector.md#hiding-values).

[Heartbeat · Deadline](./time.md)

## Example

```ts
import Behavon, { type Signal } from "behavon"

const policy = Behavon.createRules({
  signals: { failure: true },
  rules: {
    blocked: {
      facts: { recent: Behavon.Fact.take("failure", { count: 3, within: 10000 }) },
      verdict: () => true,
    },
  },
  decisions: {
    checkout: {
      rules: ["blocked"],
      resolve: matches => matches.blocked
        ? { consume: ["blocked"], result: "deny" }
        : { consume: [], result: "allow" },
    },
  },
})

function Guard(input: { failure: Signal<readonly []>; request: Signal<readonly []> }) {
  const rules = Behavon.useRules(policy, { signals: { failure: input.failure } })
  const check = Behavon.useCallback(() => {
    console.log(rules.decide("checkout"))
  }, [rules])
  Behavon.useListen(input.request, check)
  return undefined
}
```
