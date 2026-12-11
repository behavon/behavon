# `createMachine(definition)` / `useMachine(type, input, options?)`

Keeps a state and a list of rules that change it inside a Model. Use it for something that moves through stages, such as a traffic light or an order, something that spends what it has and gets something new, and something whose rules change while it is running.

If this is new to you, read [Handling state with machines](../machines.md) first. This page is the tables to look things up in.

```ts
function createMachine<Input>(definition: {
  name?: string
  initial: Term | ((input: Input) => Term)
  rules: readonly RuleTerm[]
  strategy?: MachineStrategy
}): MachineType<Input>

function useMachine<Input>(
  type: MachineType<Input>,
  input: Input,
  options?: {
    modules?: Record<string, MachineRef>
    notify?: "every-step" | "on-commit" | "manual"
    trace?: boolean | { limit: number }
  },
): readonly [state: MachineMeta, machine: MachineController]

type MachineMeta = { term: Term; rules: readonly RuleTerm[]; modules: Record<string, MachineRef> }
type MachineRef = readonly [get: () => MachineMeta, machine: MachineController]
type MachineStrategy = (candidates: readonly MatchCandidate[]) => number
```

## Arguments

Call `createMachine` at module top level.

| Item | Meaning |
| --- | --- |
| `initial` | The starting state. As a function, it receives the `input` of `useMachine` and builds the starting state. |
| `rules` | The starting rules, made with `rl` or `crl`. Two rules with the same name are an error. |
| `strategy` | A function that chooses when several rules match. Without it, the first is chosen. |
| `name` | The name of the machine. It does not affect behavior. |
| `options.modules` | Other machines that this machine's rules may change. Pass `[machine.get, machine]` under each name. |
| `options.notify` | When the changed state is told to the Model. The default is `"on-commit"`. |
| `options.trace` | Whether to record what the machine does. `true` keeps everything, and `{ limit }` keeps only that many of the latest records. |

`input` and `options` are read once, when the machine is first created. The machine is not recreated when they change later.

## Return value

- `state`: the last state the machine told the Model about. `state.term` is the state and `state.rules` is the rules it has now. When the machine tells the Model, the Model runs again.
- `machine`: the object that moves the machine. It is the same object every time the Model runs again.

| Member | What it does | What it returns |
| --- | --- | --- |
| `step(strategy?)` | Applies one rule that matches. | `{ status: "applied", term, ruleLabel }` if one was applied, `{ status: "stuck", term }` if no rule matches |
| `apply(label, strategy?)` | Applies only the rule with that name, once. | The same as `step`. It is also `"stuck"` when there is no rule with that name. |
| `rewrite(maxSteps, strategy?)` | Applies rules until none matches, at most `maxSteps` times. | `{ status, term, steps }`. `"stuck"` if it stopped because no rule matches, `"limit"` if the count was used up |
| `addRule(rule)` | Adds a rule. A name that already exists is an error. | Nothing |
| `delRule(label)` | Removes the rule with that name. | `true` if removed, `false` if there was none |
| `replaceRule(label, rule)` | Replaces the rule with that name by a new rule with the same name. Its position is kept. | `true` if replaced, `false` if there was none |
| `replaceTerm(term)` | Replaces the whole state. | Nothing |
| `get()` | Reads the latest state, including what the Model has not been told yet. | `MachineMeta` |
| `publish()` | Tells the Model the latest state. Use it with `notify: "manual"`. | Nothing |
| `trace` | Reads the records. It needs `options.trace`. | See [Trace](#trace) |

## Functions that make states and rules

Import all of them by name, as in `import { rl, term } from "behavon"`.

| Function | Meaning |
| --- | --- |
| A string, number, boolean, symbol, bigint, `null`, `undefined` | The value itself is a state. |
| `term(name, ...values)` | A state that groups a name and ordered values. |
| `bag(...values)` | A collection without order. When the same value appears several times, the count matters. |
| `v(name)` | A place in a rule where "anything may be here". The value found there is carried to wherever a `v` with the same name is written. |
| `rl(label, from, to)` | A rule that changes the state to `to` when it has the shape `from`. |
| `crl(label, from, to, condition)` | A rule applied only when `condition(bindings, modules)` returns `true`. Read the value at a `v` with `bindings.get(name)`. |
| `q(value)` | Marks a value to be left as it is. Rules are not applied inside it and each `v` inside it is not filled in. `unquote(q(x))` is `x`. |

Only the values in this table can be used as a state. Any other object or a function is an error.

## How a rule matches

- A rule is looked for in the whole state and in every part inside it. The inside of `q(...)` is not searched.
- If a `v` with the same name is written twice in `from`, both places must hold the same value.
- When `from` is a `bag`, it takes out only what it names and leaves the rest. `rl("buy", bag("coin", "coin"), "drink")` matches even with three coins, and one is left.
- A `bag` inside a `term` must match the whole collection. `term("cart", bag("apple"))` matches only a cart that holds one apple and nothing else. To match a cart that holds more, write a `v` as in `bag("apple", v("Rest"))`.
- A `v` written in a `bag` receives one or more values. When it receives several, they are carried as a bag.
- When several things match, position comes first (root first, preorder depth-first), and at the same position the rule written first in `rules` comes first. `strategy` receives the list in this order and returns the index of the one to apply.

## Operations that change another machine

When one of the operations below is written in the `to` of a rule, applying that rule changes a machine passed in `modules`. `module` is the name given in `modules`. The place where the operation was written is replaced by the result of running it.

| Operation | What it does | The result left in its place |
| --- | --- | --- |
| `metaStep(module)` | `step()` of that machine | `term("applied", label)` or `term("stuck")` |
| `metaApply(module, label)` | `apply(label)` of that machine | Same as above |
| `metaAddRule(module, q(rule))` | Adds a rule to that machine | `term("ok")` |
| `metaDelRule(module, label)` | Removes a rule of that machine | `true` or `false` |
| `metaReplaceRule(module, label, q(rule))` | Replaces a rule of that machine | `true` or `false` |
| `metaReplaceTerm(module, term)` | Replaces the state of that machine | `term("ok")` |
| `metaSeq(...operations)` | Runs them in the order written | The result of the last operation |

- Pass a rule wrapped in `q(rule)` (or a `v(...)` bound to a `q(rule)` value at runtime). Passing an argument that is neither `q(...)` nor `v(...)` throws a runtime error (`Behavon meta operation requires its rule argument as q(rule)`).
- An operation written inside `q(...)` is not run.
- To read the latest state of another machine in a condition function, call `modules.name[0]()`.
- While a rule of a machine is being applied, calling `step`, `apply`, `rewrite`, or `replaceTerm` on that same machine is an error. Adding and removing rules is allowed, and they are used from the next application.
- `up(term)` lays a state out in a shape that rules can inspect and change, and `down(value)` turns it back. `down(up(x))` equals `x`.

## Trace

With `options.trace`, `machine.trace.read()` returns an array of records. `machine.trace.subscribe(listener)` delivers new records one at a time. A listener that throws does not affect the machine, the notification to the Model, or other listeners. No caller receives that error, so it is reported as an uncaught error.

| `kind` | When it is recorded | What it holds |
| --- | --- | --- |
| `"transition"` | A rule was applied once | `ruleLabel`, `before`, `after`, `bindings`, `path`. If it took values out of a `bag`, `consumed` and `rest` |
| `"rule-added"`, `"rule-removed"`, `"rule-replaced"` | A rule was added, removed, or replaced | `label` |
| `"term-replaced"` | The state was replaced with `replaceTerm` | `before`, `after` |
| `"meta"` | An operation that changes another machine was run | `operation`, `module`, `result` |
| `"command-end"` | `step`, `apply`, or `rewrite` ended | `command`, `reason`, `steps`. If it ended with an error, `error` |
| `"publish"` | The Model was told the state | Nothing |

## Behavior

- Call the commands of `machine` and `get()` inside a callback or [`useEffect`](./useEffect.md). In the Model body, read only `state`.
- `notify` sets when the Model is told. `"on-commit"` tells it once when a command ends, `"every-step"` each time something changes, and `"manual"` only when `publish()` is called.
- Adding a rule or replacing the state does not make the machine move by itself.
- When a command throws partway, what it changed before that stays, and the error is passed to the caller.
- A machine cannot be rolled back with a [`transaction`](./transaction.md).
- When the Model is disposed, the machine is disposed too. Using `machine` after that is an error. Other machines received through `modules` are not disposed.

## Example

```ts
import Behavon, { rl, type Model, type Signal, type Term } from "behavon"

const DoorMachine = Behavon.createMachine({
  initial: "closed",
  rules: [
    rl("open", "closed", "opened"),
    rl("close", "opened", "closed"),
  ],
})

interface DoorPort {
  open: Signal
  close: Signal
}

const doorPort = Behavon.createPort<DoorPort>({
  open: Behavon.SignalType(),
  close: Behavon.SignalType(),
})

const Door: Model<undefined, Term, DoorPort> = () => {
  const [state, machine] = Behavon.useMachine(DoorMachine, undefined)

  const open = Behavon.useCallback(() => {
    machine.apply("open")
  }, [machine])
  Behavon.useSignal(doorPort, "open", open)
  Behavon.useExport(doorPort, "open")

  const close = Behavon.useCallback(() => {
    machine.apply("close")
  }, [machine])
  Behavon.useSignal(doorPort, "close", close)
  Behavon.useExport(doorPort, "close")

  return state.term
}

const door = Behavon.createModel(Door, undefined)
// result: "closed"
door.open()
// result: "opened"
door.open()
// result: "opened". It is already open, so the open rule does not match
```

More examples are in [Handling state with machines](../machines.md).
