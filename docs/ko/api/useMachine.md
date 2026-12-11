# `createMachine(definition)` / `useMachine(type, input, options?)`

상태와, 그 상태를 바꾸는 규칙의 목록을 Model 안에 둡니다. 신호등이나 주문처럼 단계를 따라 움직이는 것, 가진 것을 쓰고 새것을 얻는 것, 실행 중에 규칙이 바뀌는 것에 씁니다.

처음이라면 [머신으로 상태 다루기](../machines.md)를 먼저 읽으세요. 이 페이지는 찾아보는 표입니다.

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

## 인자

`createMachine`은 모듈 최상위에서 부릅니다.

| 항목 | 뜻 |
| --- | --- |
| `initial` | 처음 상태. 함수로 적으면 `useMachine`의 `input`을 받아 처음 상태를 만듭니다. |
| `rules` | 처음 규칙들. `rl`이나 `crl`로 만듭니다. 이름이 겹치면 오류입니다. |
| `strategy` | 맞는 규칙이 여럿일 때 고르는 함수. 적지 않으면 첫 번째를 고릅니다. |
| `name` | 머신의 이름. 동작에는 쓰이지 않습니다. |
| `options.modules` | 이 머신의 규칙이 바꿀 수 있는 다른 머신. 이름마다 `[machine.get, machine]`을 넘깁니다. |
| `options.notify` | 바뀐 상태를 Model에 언제 알릴지. 기본값은 `"on-commit"`입니다. |
| `options.trace` | 머신이 한 일을 기록할지. `true`는 모두 보관하고, `{ limit }`는 최근 것만 그 개수만큼 보관합니다. |

`input`과 `options`는 머신을 처음 만들 때 한 번만 읽습니다. 나중에 값이 바뀌어도 머신을 다시 만들지 않습니다.

## 반환값

- `state`: 머신이 Model에 알린 마지막 상태. `state.term`이 상태이고 `state.rules`가 지금 있는 규칙입니다. 머신이 알리면 Model이 다시 실행됩니다.
- `machine`: 머신을 움직이는 객체. Model이 다시 실행되어도 같은 객체입니다.

| 멤버 | 하는 일 | 돌려주는 값 |
| --- | --- | --- |
| `step(strategy?)` | 맞는 규칙 하나를 적용합니다. | 적용했으면 `{ status: "applied", term, ruleLabel }`, 맞는 규칙이 없으면 `{ status: "stuck", term }` |
| `apply(label, strategy?)` | 그 이름의 규칙만 한 번 적용합니다. | `step`과 같습니다. 그 이름의 규칙이 없어도 `"stuck"`입니다. |
| `rewrite(maxSteps, strategy?)` | 맞는 규칙이 없어질 때까지, 많아도 `maxSteps`번 적용합니다. | `{ status, term, steps }`. 맞는 규칙이 없어져 멈췄으면 `"stuck"`, 횟수를 다 썼으면 `"limit"` |
| `addRule(rule)` | 규칙을 더합니다. 같은 이름이 있으면 오류입니다. | 없음 |
| `delRule(label)` | 그 이름의 규칙을 뺍니다. | 뺐으면 `true`, 없었으면 `false` |
| `replaceRule(label, rule)` | 그 이름의 규칙을 같은 이름의 새 규칙으로 바꿉니다. 순서는 그대로입니다. | 바꿨으면 `true`, 없었으면 `false` |
| `replaceTerm(term)` | 상태를 통째로 바꿉니다. | 없음 |
| `get()` | 알리기 전의 것까지 포함한 최신 상태를 읽습니다. | `MachineMeta` |
| `publish()` | 최신 상태를 Model에 알립니다. `notify: "manual"`일 때 씁니다. | 없음 |
| `trace` | 기록을 읽습니다. `options.trace`를 줘야 쓸 수 있습니다. | [이력](#이력) 참고 |

## 상태와 규칙을 만드는 함수

모두 `import { rl, term } from "behavon"`처럼 이름으로 가져옵니다.

| 함수 | 뜻 |
| --- | --- |
| 문자열, 숫자, 불리언, 심볼, bigint, `null`, `undefined` | 그 값이 그대로 상태입니다. |
| `term(name, ...values)` | 이름과 순서 있는 값을 묶은 상태. |
| `bag(...values)` | 순서 없는 묶음. 같은 값이 여러 개면 개수를 셉니다. |
| `v(name)` | 규칙에서 "무엇이 와도 되는 자리". 그 자리의 값은 같은 이름의 `v`를 적은 곳으로 옮겨집니다. |
| `rl(label, from, to)` | 상태가 `from` 모양이면 `to`로 바꾸는 규칙. |
| `crl(label, from, to, condition)` | `condition(bindings, modules)`가 `true`일 때만 적용되는 규칙. `bindings.get(name)`으로 `v` 자리의 값을 읽습니다. |
| `q(value)` | 값을 있는 그대로 둔다는 표시. 안쪽에는 규칙이 적용되지 않고 `v`도 채워지지 않습니다. `unquote(q(x))`는 `x`입니다. |

상태로 쓸 수 있는 것은 이 표의 값뿐입니다. 그 밖의 객체나 함수를 넣으면 오류입니다.

## 규칙이 맞는 방식

- 규칙은 상태 전체와, 그 안에 들어 있는 모든 부분에서 찾습니다. `q(...)` 안쪽은 찾지 않습니다.
- 같은 이름의 `v`를 `from`에 두 번 적으면 두 자리의 값이 같아야 맞습니다.
- `from`이 `bag`이면 적은 것만 꺼내 쓰고 나머지는 그대로 둡니다. `rl("buy", bag("coin", "coin"), "drink")`는 동전이 세 개여도 맞고, 한 개가 남습니다.
- `term` 안에 들어 있는 `bag`은 묶음 전체와 맞아야 합니다. `term("cart", bag("apple"))`은 사과 하나만 든 장바구니에만 맞습니다. 다른 것이 더 들어 있는 장바구니에 맞게 하려면 `bag("apple", v("Rest"))`처럼 `v`를 적습니다.
- `bag` 안에 적은 `v`는 값 하나 이상을 받습니다. 여러 개를 받으면 묶음으로 옮겨집니다.
- 맞는 것이 여럿이면 위치 우선(루트 먼저, 전위 깊이 우선)으로 고르고, 같은 자리에서는 `rules`에 먼저 적은 규칙이 먼저입니다. `strategy`는 이 순서의 목록을 받아 몇 번째를 적용할지 돌려줍니다.

## 다른 머신을 바꾸는 연산

규칙의 `to`에 아래 연산을 적으면, 그 규칙이 적용될 때 `modules`에 넘긴 머신을 바꿉니다. `module`은 `modules`에 붙인 이름입니다. 연산을 적은 자리는 실행한 결과로 바뀝니다.

| 연산 | 하는 일 | 그 자리에 남는 결과 |
| --- | --- | --- |
| `metaStep(module)` | 그 머신의 `step()` | `term("applied", label)` 또는 `term("stuck")` |
| `metaApply(module, label)` | 그 머신의 `apply(label)` | 위와 같음 |
| `metaAddRule(module, q(rule))` | 그 머신에 규칙 더하기 | `term("ok")` |
| `metaDelRule(module, label)` | 그 머신의 규칙 빼기 | `true` 또는 `false` |
| `metaReplaceRule(module, label, q(rule))` | 그 머신의 규칙 바꾸기 | `true` 또는 `false` |
| `metaReplaceTerm(module, term)` | 그 머신의 상태 바꾸기 | `term("ok")` |
| `metaSeq(...operations)` | 적은 순서대로 실행 | 마지막 연산의 결과 |

- 넘기는 규칙은 `q(rule)`(또는 실행 시점에 `q(rule)` 값이 바인딩되는 `v(...)`)로 넘깁니다. `q(...)`도 `v(...)`도 아닌 인자를 넘기면 런타임 오류(`Behavon meta operation requires its rule argument as q(rule)`)를 던집니다.
- `q(...)` 안에 적은 연산은 실행되지 않습니다.
- 조건 함수에서 다른 머신의 최신 상태를 읽으려면 `modules.name[0]()`을 부릅니다.
- 한 머신의 규칙이 적용되는 도중에 그 머신 자신을 다시 `step`·`apply`·`rewrite`·`replaceTerm`하면 오류입니다. 규칙을 더하고 빼는 것은 되고, 다음 적용부터 쓰입니다.
- `up(term)`은 상태를 규칙으로 살펴보고 바꿀 수 있는 모양으로 풀어 놓고, `down(value)`는 되돌립니다. `down(up(x))`는 `x`와 같습니다.

## 이력

`options.trace`를 주면 `machine.trace.read()`가 기록의 배열을 돌려줍니다. `machine.trace.subscribe(listener)`로 새 기록을 하나씩 받을 수도 있습니다. listener가 오류를 내도 머신의 동작, Model에 알리는 일, 다른 listener는 영향을 받지 않습니다. 그 오류는 받을 쪽이 없으므로 처리되지 않은 오류로 보고됩니다.

| `kind` | 기록되는 때 | 들어 있는 것 |
| --- | --- | --- |
| `"transition"` | 규칙을 한 번 적용했을 때 | `ruleLabel`, `before`, `after`, `bindings`, `path`. `bag`에서 꺼내 썼으면 `consumed`, `rest` |
| `"rule-added"`, `"rule-removed"`, `"rule-replaced"` | 규칙을 더하고, 빼고, 바꿨을 때 | `label` |
| `"term-replaced"` | `replaceTerm`으로 상태를 바꿨을 때 | `before`, `after` |
| `"meta"` | 다른 머신을 바꾸는 연산을 실행했을 때 | `operation`, `module`, `result` |
| `"command-end"` | `step`·`apply`·`rewrite`가 끝났을 때 | `command`, `reason`, `steps`. 오류로 끝났으면 `error` |
| `"publish"` | 상태를 Model에 알렸을 때 | 없음 |

## 동작

- `machine`의 명령과 `get()`은 callback이나 [`useEffect`](./useEffect.md) 안에서 부릅니다. Model 본문에서는 `state`만 읽습니다.
- `notify`는 Model에 알리는 때를 정합니다. `"on-commit"`은 명령 하나가 끝날 때 한 번, `"every-step"`은 바뀔 때마다, `"manual"`은 `publish()`를 부를 때만 알립니다.
- 규칙을 더하거나 상태를 바꿔도 머신이 스스로 움직이지는 않습니다.
- 명령이 도중에 오류를 내면 그 전까지 바뀐 것은 그대로 남고, 오류는 부른 쪽으로 전해집니다.
- 머신은 [`transaction`](./transaction.md)으로 되돌릴 수 없습니다.
- Model이 종료되면 머신도 종료됩니다. 그 뒤에 `machine`을 쓰면 오류입니다. `modules`로 넘겨받은 다른 머신은 종료되지 않습니다.

## 예제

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
// 결과값: "closed"
door.open()
// 결과값: "opened"
door.open()
// 결과값: "opened". 이미 열려 있어서 open 규칙이 맞지 않습니다
```

더 많은 예제는 [머신으로 상태 다루기](../machines.md)에 있습니다.
