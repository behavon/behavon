# 머신으로 상태 다루기

머신은 "지금 상태가 이 모양이면 저 모양으로 바꾼다"는 규칙을 모아 둔 것입니다. 상태가 어떻게 바뀔 수 있는지를 코드 흐름이 아니라 규칙 목록으로 적습니다.

이런 때 씁니다.

- 신호등, 개찰구, 주문처럼 정해진 단계를 따라 움직이는 것
- 동전 두 개로 음료 하나를 사는 것처럼, 가진 것을 쓰고 새것을 얻는 것
- 식을 줄이는 것처럼, 더 바꿀 것이 없을 때까지 같은 일을 되풀이하는 것
- 실행 중에 규칙을 더하거나 빼야 하는 것

값 하나를 바꾸는 정도라면 [`useState`](./api/useState.md)나 [`useReducer`](./api/useReducer.md)로 충분합니다.

이 문서는 작은 머신부터 하나씩 만들어 봅니다. 찾아볼 표는 [`createMachine()` / `useMachine()`](./api/useMachine.md)에 있습니다.

## 첫 머신: 신호등

신호등은 빨강, 초록, 노랑을 차례로 돕니다. 규칙 세 개면 됩니다.

`rl(이름, 지금 모양, 바꿀 모양)`이 규칙 하나입니다. `rl("go", "red", "green")`은 "상태가 `"red"`이면 `"green"`으로 바꾼다"는 뜻이고, 이름은 `"go"`입니다.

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
// 결과값: "red"
light.next()
// 결과값: "green"
light.next()
// 결과값: "yellow"
```

- `createMachine`은 머신의 처음 상태(`initial`)와 규칙(`rules`)을 정합니다. 모듈 최상위에서 한 번 부릅니다.
- `useMachine`은 Model 안에 그 머신을 하나 둡니다. 돌려주는 것은 두 가지입니다. `state.term`이 지금 상태이고, `machine`으로 머신을 움직입니다.
- `machine.step()`은 지금 상태에 맞는 규칙 하나를 찾아 적용합니다. `"red"`일 때 맞는 규칙은 `go`뿐이므로 `"green"`이 됩니다.
- 상태가 바뀌면 Model이 다시 실행되어 새 `state.term`을 읽습니다.

## 규칙을 골라서 적용하기: 개찰구

개찰구는 동전을 넣으면 열리고, 밀고 지나가면 다시 잠깁니다. 신호등과 달리 무슨 일이 일어났는지에 따라 적용할 규칙이 다릅니다. `machine.apply(이름)`은 그 이름의 규칙만 적용합니다.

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
// 결과값: { state: "locked", last: "none" }
gate.push()
// 결과값: { state: "locked", last: "stuck" }
gate.coin()
// 결과값: { state: "unlocked", last: "applied" }
gate.push()
// 결과값: { state: "locked", last: "applied" }
```

잠긴 개찰구를 밀면 아무 일도 일어나지 않습니다. `push` 규칙은 `"unlocked"`일 때만 맞기 때문입니다. 이때 `apply`는 오류를 내지 않고 `{ status: "stuck" }`을 돌려주며, 상태는 그대로입니다. 규칙이 적용되면 `{ status: "applied" }`를 돌려줍니다. `step()`도 같은 값을 돌려줍니다.

## 값을 담은 상태: 주문

상태가 이름 하나로 끝나지 않을 때가 많습니다. 주문은 단계뿐 아니라 무엇을 주문했는지도 갖고 있습니다.

- `term(이름, 값...)`은 이름과 값을 묶은 상태입니다. `term("order", "pending", "book")`은 "대기 중인 book 주문"입니다.
- `v(이름)`은 규칙에서 "여기에는 무엇이 와도 된다"는 자리입니다. 그 자리에 있던 값은 같은 이름의 `v`를 적은 곳으로 옮겨집니다.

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
// 결과값: term("order", "pending", "book")
order.next()
// 결과값: term("order", "paid", "book")
order.next()
// 결과값: term("shipped", "book")
```

- `pay` 규칙은 어떤 상품의 주문에도 맞습니다. `v("Item")` 자리에 있던 `"book"`이 바뀐 상태로 그대로 옮겨집니다.
- `initial`을 함수로 적으면 `useMachine`의 두 번째 인자를 받아 처음 상태를 만듭니다. 머신을 만들 때 한 번만 부릅니다.
- 같은 이름의 `v`를 규칙의 "지금 모양"에 두 번 적으면, 두 자리의 값이 같을 때만 맞습니다.

## 여러 개를 가진 상태: 자판기

동전 세 개를 가진 상태는 순서가 없는 묶음입니다. `bag(값...)`이 그 묶음입니다. 같은 값이 여러 개 있으면 개수를 셉니다.

규칙에 `bag`을 적으면, 적은 것만 꺼내 쓰고 나머지는 그대로 둡니다.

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
// 결과값: bag("coin", "coin", "coin")
vending.buy()
// 결과값: bag("drink", "coin")
vending.buy()
// 결과값: bag("drink", "coin")
```

- 첫 `buy`는 동전 두 개를 꺼내 쓰고 `"drink"`를 넣습니다. 남은 동전 하나는 그대로 있습니다.
- 두 번째 `buy`는 동전이 하나뿐이라 맞지 않습니다. 상태는 바뀌지 않습니다.
- 묶음에는 순서가 없습니다. `bag("drink", "coin")`과 `bag("coin", "drink")`는 같은 상태입니다.

## 조건이 있는 규칙: 입장

모양만으로 정할 수 없는 것은 조건으로 적습니다. `crl(이름, 지금 모양, 바꿀 모양, 조건)`은 모양이 맞고 조건이 `true`일 때만 적용됩니다. 조건은 `v`로 받은 값을 `bindings.get(이름)`으로 읽습니다.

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
// 결과값: "admitted"

const child = Behavon.createModel(Visitor, 15)
child.check()
// 결과값: "rejected"
```

두 규칙 모두 `term("visitor", ...)`에 맞습니다. 맞는 후보가 여럿이면 `step()`은 위치 우선(루트 먼저, 전위 깊이 우선)으로 고르고, 같은 위치에서는 `rules`에 먼저 적은 것을 적용합니다. 20살은 `admit`의 조건이 `true`라서 `admit`이 적용되고, 15살은 `admit`의 조건이 `false`라서 다음 규칙인 `reject`가 적용됩니다.

먼저 적은 것 말고 다른 것을 고르고 싶으면 `step`에 고르는 함수를 넘깁니다. 맞는 후보의 목록을 받아 몇 번째를 적용할지 돌려주는 함수입니다. 예를 들어 `machine.step((candidates) => candidates.length - 1)`은 마지막 후보를 적용합니다.

## 더 바꿀 것이 없을 때까지: 식 줄이기

`machine.rewrite(최대 횟수)`는 맞는 규칙이 없어질 때까지 `step()`을 되풀이합니다. 규칙은 상태 전체뿐 아니라 그 안에 들어 있는 부분에도 적용됩니다.

아래 머신은 참·거짓 식을 줄입니다. "아닌 것이 아니다"는 원래 것과 같고, "참 그리고 P"는 P와 같습니다.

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
// 결과값: { status: "limit", term: term("not", term("not", "raining")), steps: 1 }
expression.simplify(100)
// 결과값: { status: "stuck", term: "raining", steps: 1 }
```

- `rewrite(1)`은 한 번만 적용하고 멈춥니다. 정한 횟수를 다 썼다는 뜻으로 `status`가 `"limit"`입니다. 바꿀 것이 더 남았을 수 있습니다.
- `rewrite(100)`은 맞는 규칙이 없어져서 멈춥니다. `status`가 `"stuck"`이면 더 줄일 것이 없다는 뜻입니다. `steps`는 이번에 적용한 횟수입니다.
- 최대 횟수는 꼭 적어야 합니다. 규칙에 따라서는 끝없이 바뀔 수 있기 때문입니다.

## 실행 중에 규칙 바꾸기: 환불 허용

규칙은 머신을 만든 뒤에도 더하고 뺄 수 있습니다.

- `machine.addRule(규칙)`: 규칙을 더합니다.
- `machine.delRule(이름)`: 그 이름의 규칙을 뺍니다.
- `machine.replaceRule(이름, 규칙)`: 그 이름의 규칙을 같은 이름의 새 규칙으로 바꿉니다.

아래 주문에는 처음에 환불 규칙이 없습니다. 환불을 허용한 뒤에야 환불할 수 있습니다.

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
// 결과값: { state: "paid", rules: ["ship"] }
order.refund()
// 결과값: { state: "paid", rules: ["ship"] }
order.allowRefund()
// 결과값: { state: "paid", rules: ["ship", "refund"] }
order.refund()
// 결과값: { state: "refunded", rules: ["ship", "refund"] }
```

- 지금 있는 규칙은 `state.rules`로 읽습니다. 규칙의 이름은 `rule.args[0]`입니다.
- 규칙을 더해도 머신이 스스로 움직이지는 않습니다. `step`·`apply`·`rewrite`를 불러야 적용됩니다.
- 이미 있는 이름으로 `addRule`을 부르면 오류입니다. `delRule`과 `replaceRule`은 그 이름의 규칙이 없으면 `false`를 돌려줍니다.
- 규칙은 머신마다 따로 갖습니다. 같은 `createMachine` 정의로 만든 다른 머신의 규칙은 바뀌지 않습니다.

## 다른 머신 움직이기: 정책

머신의 규칙이, 적용될 때 다른 머신을 바꾸게 할 수 있습니다. 주문의 규칙을 정하는 정책을 따로 두는 경우입니다.

1. 주문 Model이 자기 머신을 가리키는 값 `[machine.get, machine]`을 결과값으로 내놓습니다.
2. 정책 Model이 그 값을 `useMachine`의 `modules`에 이름을 붙여 넘깁니다.
3. 정책의 규칙은 "바꿀 모양" 자리에 `metaAddRule("order", q(규칙))`을 적습니다. 이 규칙이 적용될 때 `order`라는 이름의 머신에 규칙이 더해집니다.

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
// order의 state: "paid". 환불 규칙이 아직 없습니다
policy.allowRefund()
// policy의 결과값: term("ok"). order 머신에 refund 규칙이 더해졌습니다
order.refund()
// order의 state: "refunded"
```

- `q(규칙)`은 "이 규칙을 값 그대로 넘긴다"는 표시입니다. 넘기는 규칙은 `q`로 감쌉니다.
- 정책의 상태는 `"closed"`에서 `term("ok")`로 바뀝니다. `metaAddRule`을 적은 자리가, 실행한 결과로 바뀌기 때문입니다. 그래서 `allow-refund` 규칙은 한 번만 적용됩니다.
- 규칙을 더하는 것 말고도 다른 머신을 한 번 움직이거나(`metaStep`, `metaApply`), 규칙을 빼거나 바꾸거나(`metaDelRule`, `metaReplaceRule`), 상태를 바꿀 수 있습니다(`metaReplaceTerm`). 표는 [API 문서](./api/useMachine.md#다른-머신을-바꾸는-연산)에 있습니다.
- 정책 Model이 종료되어도 주문 머신은 그대로 동작합니다.

## 무슨 일이 있었는지 보기: 이력

`useMachine`의 세 번째 인자에 `trace: true`를 주면 머신이 한 일을 기록합니다. `machine.trace.read()`로 기록을 읽습니다.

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
// 결과값: ["go: red -> green", "slow: green -> yellow"]
```

- `kind`가 `"transition"`인 기록이 규칙 적용 한 번입니다. 어떤 규칙이(`ruleLabel`) 무엇을(`before`) 무엇으로(`after`) 바꿨는지 들어 있습니다.
- 규칙을 더하거나 뺀 것, 다른 머신을 바꾼 것도 기록됩니다. 기록의 종류는 [API 문서](./api/useMachine.md#이력)에 있습니다.
- `trace: true`는 기록을 모두 보관합니다. `trace: { limit: 500 }`처럼 적으면 최근 500개만 보관합니다.

## 상태가 Model에 전해지는 때

`useMachine`이 돌려주는 `state`는 머신이 Model에 알린 마지막 상태입니다. 머신이 알리면 Model이 다시 실행됩니다. 언제 알릴지는 세 번째 인자의 `notify`로 정합니다.

| `notify` | 알리는 때 |
| --- | --- |
| `"on-commit"` (기본값) | `step`·`apply`·`rewrite`·`addRule` 같은 명령 하나가 끝날 때 한 번. `rewrite`가 규칙을 여러 번 적용해도 한 번입니다. |
| `"every-step"` | 규칙을 한 번 적용할 때마다, 규칙이나 상태를 한 번 바꿀 때마다 |
| `"manual"` | `machine.publish()`를 부를 때만 |

알리기 전의 최신 상태는 `machine.get()`으로 읽습니다. 명령을 부른 callback 안에서 바로 결과를 봐야 할 때 씁니다.

## 상태에 있는 동안만 타이머·비동기 작업 켜 두기

"불러오는 중이면 3초 뒤 실패로 바꾼다"처럼 어떤 상태에 있는 동안만 타이머나 요청을 켜 두려면 [`useEffect`](./api/useEffect.md)에서 켜고 정리 함수에서 끕니다. 이때 Effect의 의존 값을 "지금 그 상태인가"(`state.term === "loading"` 같은 불리언)로만 두면 안 됩니다. 한 동기 구간에서 상태를 나갔다가 다시 들어오면 Model이 다시 실행될 때 의존 값이 그대로여서 Effect가 다시 실행되지 않습니다. 그러면 앞선 체류의 타이머나 응답이 새 체류에 적용됩니다.

체류마다 다른 값(체류 번호)을 상태 항에 넣고, 그 값을 의존 값으로 씁니다. 기한 시각도 쓸 수 있지만, `Date.now()`는 한 동기 구간에서 같은 값을 돌려줄 수 있어 두 체류가 같은 기한을 가질 수 있습니다. 타이머가 끝나거나 응답이 오면 지금 항의 값과 비교해 자기 체류의 것일 때만 규칙을 적용합니다. 규칙의 `to`는 값을 계산하지 못하므로 값은 callback에서 `replaceTerm`으로 적습니다.

### 타이머: 3초 뒤 실패

```ts
import Behavon, { rl, term, v, type Model, type Signal, type Term } from "behavon"

const Loading = Behavon.createMachine({
  initial: "idle",
  rules: [
    rl("cancel", term("loading", v("Stay")), "idle"),
    rl("timeout", term("loading", v("Stay")), "failed"),
  ],
})

// term("loading", 번호)이면 번호를, 아니면 undefined를 돌려줍니다.
const stayOf = (state: Term) =>
  typeof state === "object" && state !== null && "args" in state && state.op === "loading" ? (state.args[0] as number) : undefined

interface LoaderPort {
  start: Signal
  cancel: Signal
}

const loaderPort = Behavon.createPort<LoaderPort>({ start: Behavon.SignalType(), cancel: Behavon.SignalType() })

const Loader: Model<undefined, Term, LoaderPort> = () => {
  const [state, machine] = Behavon.useMachine(Loading, undefined)
  const counter = Behavon.useMutable(0)
  const stay = stayOf(state.term)

  const start = Behavon.useCallback(() => {
    if (machine.get().term !== "idle") return
    counter.set(counter.get() + 1)
    machine.replaceTerm(term("loading", counter.get()))
  }, [machine, counter])
  const cancel = Behavon.useCallback(() => {
    machine.apply("cancel")
  }, [machine])
  Behavon.useSignal(loaderPort, "start", start)
  Behavon.useSignal(loaderPort, "cancel", cancel)
  Behavon.useExport(loaderPort, "start")
  Behavon.useExport(loaderPort, "cancel")

  Behavon.useEffect(() => {
    if (stay === undefined) return
    const timer = setTimeout(() => {
      if (stayOf(machine.get().term) === stay) machine.apply("timeout")
    }, 3000)
    return () => clearTimeout(timer)
  }, [stay, machine])

  return state.term
}

const loader = Behavon.createModel(Loader, undefined)
loader.start()
// 결과값: term("loading", 1). 3초 뒤 "failed"
```

- 다시 들어오면 번호가 바뀌므로 Effect가 다시 실행됩니다. 정리 함수가 첫 타이머를 지웁니다.
- 타이머 함수의 비교는 상태를 나간 뒤, Model이 다시 실행되기 전에 타이머가 끝나는 경우를 막습니다.

### 요청: `useFuture`

[`useFuture`](./api/useFuture.md)로 요청할 때도 같은 방법으로 요청 번호를 항에 넣습니다.

```ts
import Behavon, { FutureCancellationError, rl, term, v, type Model, type Signal, type Term } from "behavon"

const Fetching = Behavon.createMachine({
  initial: "idle",
  rules: [
    rl("cancel", term("loading", v("Run")), "idle"),
    rl("done", term("loading", v("Run")), "ready"),
    rl("fail", term("loading", v("Run")), "failed"),
  ],
})

const runOf = (state: Term) =>
  typeof state === "object" && state !== null && "args" in state && state.op === "loading" ? (state.args[0] as number) : undefined

interface FetcherPort {
  start: Signal
  cancel: Signal
}

const fetcherPort = Behavon.createPort<FetcherPort>({ start: Behavon.SignalType(), cancel: Behavon.SignalType() })

const Fetcher: Model<undefined, Term, FetcherPort> = () => {
  const [state, machine] = Behavon.useMachine(Fetching, undefined)
  const counter = Behavon.useMutable(0)
  const load = Behavon.useFuture(async (run: number, { signal }) => {
    const response = await fetch(`/data?run=${run}`, { signal })
    return (await response.json()) as unknown
  }, { concurrency: "latest" })
  const run = runOf(state.term)

  const start = Behavon.useCallback(() => {
    if (machine.get().term !== "idle") return
    counter.set(counter.get() + 1)
    machine.replaceTerm(term("loading", counter.get()))
  }, [machine, counter])
  const cancel = Behavon.useCallback(() => {
    machine.apply("cancel")
  }, [machine])
  Behavon.useSignal(fetcherPort, "start", start)
  Behavon.useSignal(fetcherPort, "cancel", cancel)
  Behavon.useExport(fetcherPort, "start")
  Behavon.useExport(fetcherPort, "cancel")

  Behavon.useEffect(() => {
    if (run === undefined) return
    let active = true
    load.start(run).then(
      () => {
        if (active && runOf(machine.get().term) === run) machine.apply("done")
      },
      (error: unknown) => {
        if (!active || error instanceof FutureCancellationError) return
        if (runOf(machine.get().term) === run) machine.apply("fail")
      },
    )
    return () => {
      active = false
      load.abort()
    }
  }, [run, load, machine])

  return state.term
}

const fetcher = Behavon.createModel(Fetcher, undefined)
fetcher.start()
// 결과값: term("loading", 1). 응답이 오면 "ready", 요청이 실패하면 "failed"
```

- 번호를 세는 값은 [`useMutable`](./api/useMutable.md)에 둡니다. [`useMemo`](./api/useMemo.md)로 만든 객체의 필드를 callback에서 바꾸면 [lint](./lint.md) 오류입니다.
- 상태를 나가면 정리 함수가 `abort()`를 부르고, `start`가 반환한 Promise는 `FutureCancellationError`로 reject됩니다. 이 reject를 받아야 처리되지 않은 reject가 생기지 않습니다.
- Promise 처리 함수는 Model이 종료된 뒤에도 불릴 수 있습니다. 예를 들어 `fulfilled` 구독자 안에서 Model이 종료되면, 그 뒤에 불리는 처리 함수에서 `machine.get()`이 오류를 냅니다. 정리 함수에서 `active`를 끄고 처리 함수에서 먼저 확인합니다.

## 지켜야 할 것

- `createMachine`은 모듈 최상위에서 부릅니다.
- `machine`의 명령(`step`, `apply`, `rewrite`, `addRule` 등)과 `machine.get()`은 callback이나 [`useEffect`](./api/useEffect.md) 안에서 부릅니다. Model 본문에서는 `state`만 읽습니다.
- `machine`은 Model이 다시 실행되어도 같은 객체입니다. `useCallback`과 `useEffect`의 의존 목록에 넣어도 다시 만들어지지 않습니다.
- 명령이 도중에 오류를 내면, 그 전까지 바뀐 것은 그대로 남습니다. 머신은 [`transaction`](./api/transaction.md)으로 되돌릴 수 없습니다.
- Model이 종료되면 머신도 종료됩니다. 그 뒤에 `machine`을 쓰면 오류입니다.

## DevTools 및 MCP로 머신 검사하기

개발 빌드에서 `MachineHookInspection`은 등록된 `rules`(`label`, `lhs`, `rhs`, `conditional`)와 `crl` 조건 함수를 실행하지 않는 순수 `candidates`(최대 50개, 초과 시 `candidatesTruncated: true`)를 제공합니다. `behavon-devtools-ui`의 `useMachine` 훅 카드에서 **Rules & Diagram**을 펼치거나(`trace: true` 설정 시 전이 다이어그램 표시), `behavon-devtools-mcp`의 `inspect_machine` 도구를 사용할 수 있습니다.
