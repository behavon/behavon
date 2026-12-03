# Handling state with machines

A machine is a set of rules that say "if the state looks like this, change it to that". How the state may change is written as a list of rules instead of as control flow.

Use one for things like these.

- Something that moves through fixed stages, such as a traffic light, a turnstile, or an order
- Something that spends what it has and gets something new, such as buying a drink with two coins
- Something that repeats until nothing more can change, such as simplifying an expression
- Something whose rules have to be added or removed while it is running

For changing a single value, [`useState`](./api/useState.md) or [`useReducer`](./api/useReducer.md) is enough.

This page builds small machines one at a time. The tables to look things up in are in [`createMachine()` / `useMachine()`](./api/useMachine.md).

## A first machine: a traffic light

A traffic light goes through red, green, and yellow in turn. Three rules are enough.

`rl(name, current shape, new shape)` is one rule. `rl("go", "red", "green")` means "if the state is `"red"`, change it to `"green"`", and its name is `"go"`.

```ts
import Behavon, { rl, type Model, type Signal, type Term } from "behavon"

const Light = Behavon.createMachine({
  initial: "red",
  rules: [
    rl("go", "red", "green"),
    rl("slow", "green", "yellow"),
    rl("stop", "yellow", "red"),
  ],
})

interface LightPort {
  next: Signal
}

const lightPort = Behavon.createPort<LightPort>({ next: Behavon.SignalType() })

const TrafficLight: Model<undefined, Term, LightPort> = () => {
  const [state, machine] = Behavon.useMachine(Light, undefined)

  const next = Behavon.useCallback(() => {
    machine.step()
  }, [machine])
  Behavon.useSignal(lightPort, "next", next)
  Behavon.useExport(lightPort, "next")

  return state.term
}

const light = Behavon.createModel(TrafficLight, undefined)
// result: "red"
light.next()
// result: "green"
light.next()
// result: "yellow"
```

- `createMachine` sets the starting state (`initial`) and the rules (`rules`) of a machine. Call it once at module top level.
- `useMachine` puts one such machine inside a Model. It returns two things. `state.term` is the current state, and `machine` is what you move the machine with.
- `machine.step()` finds one rule that matches the current state and applies it. At `"red"` the only rule that matches is `go`, so the state becomes `"green"`.
- When the state changes, the Model runs again and reads the new `state.term`.

## Applying a rule you choose: a turnstile

A turnstile unlocks when a coin goes in and locks again when someone pushes through. Unlike the traffic light, which rule to apply depends on what happened. `machine.apply(name)` applies only the rule with that name.

```ts
import Behavon, { rl, type Model, type Signal, type Term } from "behavon"

const Gate = Behavon.createMachine({
  initial: "locked",
  rules: [
    rl("coin", "locked", "unlocked"),
    rl("push", "unlocked", "locked"),
  ],
})

interface GatePort {
  coin: Signal
  push: Signal
}

const gatePort = Behavon.createPort<GatePort>({
  coin: Behavon.SignalType(),
  push: Behavon.SignalType(),
})

const Turnstile: Model<undefined, { state: Term; last: string }, GatePort> = () => {
  const [state, machine] = Behavon.useMachine(Gate, undefined)
  const [last, setLast] = Behavon.useState("none")

  const coin = Behavon.useCallback(() => {
    setLast(machine.apply("coin").status)
  }, [machine])
  Behavon.useSignal(gatePort, "coin", coin)
  Behavon.useExport(gatePort, "coin")

  const push = Behavon.useCallback(() => {
    setLast(machine.apply("push").status)
  }, [machine])
  Behavon.useSignal(gatePort, "push", push)
  Behavon.useExport(gatePort, "push")

  return { state: state.term, last }
}

const gate = Behavon.createModel(Turnstile, undefined)
// result: { state: "locked", last: "none" }
gate.push()
// result: { state: "locked", last: "stuck" }
gate.coin()
// result: { state: "unlocked", last: "applied" }
gate.push()
// result: { state: "locked", last: "applied" }
```

Pushing a locked turnstile does nothing, because the `push` rule matches only at `"unlocked"`. In that case `apply` does not throw. It returns `{ status: "stuck" }` and the state stays as it is. When a rule is applied it returns `{ status: "applied" }`. `step()` returns the same values.

## State that holds values: an order

A state is often more than one name. An order has a stage and also what was ordered.

- `term(name, values...)` is a state that groups a name and values. `term("order", "pending", "book")` is "a pending order for book".
- `v(name)` is a place in a rule where "anything may be here". The value found there is carried to wherever a `v` with the same name is written.

```ts
import Behavon, { rl, term, v, type Model, type Signal, type Term } from "behavon"

const OrderFlow = Behavon.createMachine<string>({
  initial: (item) => term("order", "pending", item),
  rules: [
    rl("pay", term("order", "pending", v("Item")), term("order", "paid", v("Item"))),
    rl("ship", term("order", "paid", v("Item")), term("shipped", v("Item"))),
  ],
})

interface OrderPort {
  next: Signal
}

const orderPort = Behavon.createPort<OrderPort>({ next: Behavon.SignalType() })

const Order: Model<string, Term, OrderPort> = (item) => {
  const [state, machine] = Behavon.useMachine(OrderFlow, item)

  const next = Behavon.useCallback(() => {
    machine.step()
  }, [machine])
  Behavon.useSignal(orderPort, "next", next)
  Behavon.useExport(orderPort, "next")

  return state.term
}

const order = Behavon.createModel(Order, "book")
// result: term("order", "pending", "book")
order.next()
// result: term("order", "paid", "book")
order.next()
// result: term("shipped", "book")
```

- The `pay` rule matches an order for any item. The `"book"` found at `v("Item")` is carried into the new state as it is.
- When `initial` is a function, it receives the second argument of `useMachine` and builds the starting state. It is called once, when the machine is created.
- If a `v` with the same name is written twice in the current shape of a rule, the rule matches only when both places hold the same value.

## State that holds several things: a vending machine

A state with three coins is a collection without order. `bag(values...)` is that collection. When the same value appears several times, the count matters.

A `bag` written in a rule takes out only what it names and leaves the rest as it is.

```ts
import Behavon, { bag, rl, type Model, type Signal, type Term } from "behavon"

const Vending = Behavon.createMachine({
  initial: bag("coin", "coin", "coin"),
  rules: [rl("buy", bag("coin", "coin"), "drink")],
})

interface VendingPort {
  buy: Signal
}

const vendingPort = Behavon.createPort<VendingPort>({ buy: Behavon.SignalType() })

const VendingMachine: Model<undefined, Term, VendingPort> = () => {
  const [state, machine] = Behavon.useMachine(Vending, undefined)

  const buy = Behavon.useCallback(() => {
    machine.apply("buy")
  }, [machine])
  Behavon.useSignal(vendingPort, "buy", buy)
  Behavon.useExport(vendingPort, "buy")

  return state.term
}

const vending = Behavon.createModel(VendingMachine, undefined)
// result: bag("coin", "coin", "coin")
vending.buy()
// result: bag("drink", "coin")
vending.buy()
// result: bag("drink", "coin")
```

- The first `buy` takes out two coins and puts in `"drink"`. The remaining coin stays.
- The second `buy` does not match because only one coin is left. The state does not change.
- A bag has no order. `bag("drink", "coin")` and `bag("coin", "drink")` are the same state.

## Rules with a condition: admission

What a shape alone cannot decide is written as a condition. `crl(name, current shape, new shape, condition)` is applied only when the shape matches and the condition returns `true`. The condition reads the values found at each `v` with `bindings.get(name)`.

```ts
import Behavon, { crl, rl, term, v, type Model, type Signal, type Term } from "behavon"

const Entrance = Behavon.createMachine<number>({
  initial: (age) => term("visitor", age),
  rules: [
    crl("admit", term("visitor", v("Age")), "admitted", (bindings) => {
      const age = bindings.get("Age")
      return typeof age === "number" && age >= 19
    }),
    rl("reject", term("visitor", v("Age")), "rejected"),
  ],
})

interface EntrancePort {
  check: Signal
}

const entrancePort = Behavon.createPort<EntrancePort>({ check: Behavon.SignalType() })

const Visitor: Model<number, Term, EntrancePort> = (age) => {
  const [state, machine] = Behavon.useMachine(Entrance, age)

  const check = Behavon.useCallback(() => {
    machine.step()
  }, [machine])
  Behavon.useSignal(entrancePort, "check", check)
  Behavon.useExport(entrancePort, "check")

  return state.term
}

const adult = Behavon.createModel(Visitor, 20)
adult.check()
// result: "admitted"

const child = Behavon.createModel(Visitor, 15)
child.check()
// result: "rejected"
```

Both rules match `term("visitor", ...)`. When several rules match, `step()` applies the one written first in `rules`. For age 20 the condition of `admit` is `true`, so `admit` is applied. For age 15 the condition of `admit` is `false`, so the next rule, `reject`, is applied.

To choose something other than the first, pass a choosing function to `step`. It receives the list of candidates that match and returns the index of the one to apply. For example, `machine.step((candidates) => candidates.length - 1)` applies the last candidate.

## Until nothing more changes: simplifying an expression

`machine.rewrite(maximum count)` repeats `step()` until no rule matches. Rules are applied to the whole state and also to the parts inside it.

The machine below simplifies true/false expressions. "Not not P" is the same as P, and "true and P" is the same as P.

```ts
import Behavon, { rl, term, v, type Model, type RewriteResult, type Signal } from "behavon"

const Simplifier = Behavon.createMachine({
  initial: term("and", true, term("not", term("not", "raining"))),
  rules: [
    rl("not-not", term("not", term("not", v("P"))), v("P")),
    rl("and-true", term("and", true, v("P")), v("P")),
  ],
})

interface SimplifierPort {
  simplify: Signal<[maxSteps: number]>
}

const simplifierPort = Behavon.createPort<SimplifierPort>({ simplify: Behavon.SignalType() })

const Expression: Model<undefined, RewriteResult | undefined, SimplifierPort> = () => {
  const [, machine] = Behavon.useMachine(Simplifier, undefined)
  const [result, setResult] = Behavon.useState<RewriteResult | undefined>(undefined)

  const simplify = Behavon.useCallback((maxSteps: number) => {
    setResult(machine.rewrite(maxSteps))
  }, [machine])
  Behavon.useSignal(simplifierPort, "simplify", simplify)
  Behavon.useExport(simplifierPort, "simplify")

  return result
}

const expression = Behavon.createModel(Expression, undefined)
expression.simplify(1)
// result: { status: "limit", term: term("not", term("not", "raining")), steps: 1 }
expression.simplify(100)
// result: { status: "stuck", term: "raining", steps: 1 }
```

- `rewrite(1)` applies once and stops. `status` is `"limit"`, meaning the given count was used up. There may be more to change.
- `rewrite(100)` stops because no rule matches any more. A `status` of `"stuck"` means there is nothing left to simplify. `steps` is how many times a rule was applied in this call.
- The maximum count is required, because some rules can keep changing the state forever.

## Changing rules while running: allowing refunds

Rules can be added and removed after the machine is created.

- `machine.addRule(rule)`: adds a rule.
- `machine.delRule(name)`: removes the rule with that name.
- `machine.replaceRule(name, rule)`: replaces the rule with that name by a new rule with the same name.

The order below has no refund rule at first. It can be refunded only after refunds are allowed.

```ts
import Behavon, { rl, type Model, type Signal, type Term } from "behavon"

const refundRule = rl("refund", "paid", "refunded")

const PaidOrder = Behavon.createMachine({
  initial: "paid",
  rules: [rl("ship", "paid", "shipped")],
})

interface PaidOrderPort {
  refund: Signal
  allowRefund: Signal
}

const paidOrderPort = Behavon.createPort<PaidOrderPort>({
  refund: Behavon.SignalType(),
  allowRefund: Behavon.SignalType(),
})

const Order: Model<undefined, { state: Term; rules: Term[] }, PaidOrderPort> = () => {
  const [state, machine] = Behavon.useMachine(PaidOrder, undefined)

  const refund = Behavon.useCallback(() => {
    machine.apply("refund")
  }, [machine])
  Behavon.useSignal(paidOrderPort, "refund", refund)
  Behavon.useExport(paidOrderPort, "refund")

  const allowRefund = Behavon.useCallback(() => {
    machine.addRule(refundRule)
  }, [machine])
  Behavon.useSignal(paidOrderPort, "allowRefund", allowRefund)
  Behavon.useExport(paidOrderPort, "allowRefund")

  return { state: state.term, rules: state.rules.map((rule) => rule.args[0]) }
}

const order = Behavon.createModel(Order, undefined)
// result: { state: "paid", rules: ["ship"] }
order.refund()
// result: { state: "paid", rules: ["ship"] }
order.allowRefund()
// result: { state: "paid", rules: ["ship", "refund"] }
order.refund()
// result: { state: "refunded", rules: ["ship", "refund"] }
```

- The rules a machine has now are read from `state.rules`. The name of a rule is `rule.args[0]`.
- Adding a rule does not make the machine move by itself. It is applied when `step`, `apply`, or `rewrite` is called.
- Calling `addRule` with a name that already exists is an error. `delRule` and `replaceRule` return `false` when there is no rule with that name.
- Each machine has its own rules. The rules of another machine created from the same `createMachine` definition do not change.

## Moving another machine: a policy

A rule can change another machine when it is applied. This is the case where a policy that decides the rules of an order is kept separately.

1. The order Model returns a value that refers to its machine, `[machine.get, machine]`, as its result.
2. The policy Model passes that value to `modules` of `useMachine` under a name.
3. The policy's rule writes `metaAddRule("order", q(rule))` as its new shape. When this rule is applied, the rule is added to the machine named `order`.

```ts
import Behavon, {
  type MachineRef,
  type Model,
  type ModelInstance,
  type Signal,
  type Term,
  metaAddRule,
  q,
  rl,
} from "behavon"

const refundRule = rl("refund", "paid", "refunded")

const PaidOrder = Behavon.createMachine({
  initial: "paid",
  rules: [rl("ship", "paid", "shipped")],
})

interface OrderOutput {
  readonly state: Term
  readonly ref: MachineRef
}

interface OrderPort {
  refund: Signal
}

const orderPort = Behavon.createPort<OrderPort>({ refund: Behavon.SignalType() })

const Order: Model<undefined, OrderOutput, OrderPort> = () => {
  const [state, machine] = Behavon.useMachine(PaidOrder, undefined)
  const ref = Behavon.useMemo(() => [machine.get, machine] as const, [machine])

  const refund = Behavon.useCallback(() => {
    machine.apply("refund")
  }, [machine])
  Behavon.useSignal(orderPort, "refund", refund)
  Behavon.useExport(orderPort, "refund")

  return { state: state.term, ref }
}

const RefundPolicy = Behavon.createMachine({
  initial: "closed",
  rules: [rl("allow-refund", "closed", metaAddRule("order", q(refundRule)))],
})

interface PolicyPort {
  allowRefund: Signal
}

const policyPort = Behavon.createPort<PolicyPort>({ allowRefund: Behavon.SignalType() })

const Policy: Model<ModelInstance<undefined, OrderOutput, OrderPort>, Term, PolicyPort> = (target) => {
  const [order] = Behavon.useModel(target)
  const [state, machine] = Behavon.useMachine(RefundPolicy, undefined, {
    modules: { order: order.ref },
  })

  const allowRefund = Behavon.useCallback(() => {
    machine.step()
  }, [machine])
  Behavon.useSignal(policyPort, "allowRefund", allowRefund)
  Behavon.useExport(policyPort, "allowRefund")

  return state.term
}

const order = Behavon.createModel(Order, undefined)
const policy = Behavon.createModel(Policy, order)

order.refund()
// state of order: "paid". There is no refund rule yet
policy.allowRefund()
// result of policy: term("ok"). The refund rule was added to the order machine
order.refund()
// state of order: "refunded"
```

- `q(rule)` marks "pass this rule as a value, as it is". Wrap a rule you pass in `q`.
- The policy's state changes from `"closed"` to `term("ok")`, because the place where `metaAddRule` was written is replaced by the result of running it. That is why the `allow-refund` rule is applied only once.
- Besides adding a rule, a rule can move another machine once (`metaStep`, `metaApply`), remove or replace its rules (`metaDelRule`, `metaReplaceRule`), or replace its state (`metaReplaceTerm`). The table is in the [API page](./api/useMachine.md#operations-that-change-another-machine).
- The order machine keeps working after the policy Model is disposed.

## Seeing what happened: the trace

With `trace: true` in the third argument of `useMachine`, the machine records what it does. Read the records with `machine.trace.read()`.

```ts
import Behavon, { rl, type Model, type Signal } from "behavon"

const Light = Behavon.createMachine({
  initial: "red",
  rules: [
    rl("go", "red", "green"),
    rl("slow", "green", "yellow"),
    rl("stop", "yellow", "red"),
  ],
})

interface LightPort {
  next: Signal
}

const lightPort = Behavon.createPort<LightPort>({ next: Behavon.SignalType() })

const TracedLight: Model<undefined, readonly string[], LightPort> = () => {
  const [state, machine] = Behavon.useMachine(Light, undefined, { trace: true })
  const [history, setHistory] = Behavon.useState<readonly string[]>([])

  Behavon.useEffect(() => {
    const lines: string[] = []
    for (const entry of machine.trace.read()) {
      if (entry.kind === "transition") {
        lines.push(`${entry.ruleLabel}: ${String(entry.before)} -> ${String(entry.after)}`)
      }
    }
    setHistory(lines)
  }, [state, machine])

  const next = Behavon.useCallback(() => {
    machine.step()
  }, [machine])
  Behavon.useSignal(lightPort, "next", next)
  Behavon.useExport(lightPort, "next")

  return history
}

const light = Behavon.createModel(TracedLight, undefined)
light.next()
light.next()
// result: ["go: red -> green", "slow: green -> yellow"]
```

- A record whose `kind` is `"transition"` is one application of a rule. It holds which rule (`ruleLabel`) changed what (`before`) into what (`after`).
- Adding or removing a rule and changing another machine are recorded too. The kinds of records are in the [API page](./api/useMachine.md#trace).
- `trace: true` keeps every record. `trace: { limit: 500 }` keeps only the latest 500.

## When the state reaches the Model

The `state` returned by `useMachine` is the last state the machine told the Model about. When the machine tells it, the Model runs again. When that happens is set with `notify` in the third argument.

| `notify` | When the Model is told |
| --- | --- |
| `"on-commit"` (default) | Once when a command such as `step`, `apply`, `rewrite`, or `addRule` ends. Once even when `rewrite` applies rules many times. |
| `"every-step"` | Each time a rule is applied, and each time a rule or the state is changed |
| `"manual"` | Only when `machine.publish()` is called |

The latest state, before the Model is told, is read with `machine.get()`. Use it when a callback needs the result right after it calls a command.

## Things to keep

- Call `createMachine` at module top level.
- Call the commands of `machine` (`step`, `apply`, `rewrite`, `addRule`, and so on) and `machine.get()` inside a callback or [`useEffect`](./api/useEffect.md). In the Model body, read only `state`.
- `machine` is the same object every time the Model runs again. Listing it in the dependencies of `useCallback` and `useEffect` does not recreate them.
- When a command throws partway, what it changed before that stays. A machine cannot be rolled back with a [`transaction`](./api/transaction.md).
- When the Model is disposed, the machine is disposed too. Using `machine` after that is an error.
