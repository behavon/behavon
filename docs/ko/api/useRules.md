# `createRules(spec)` · `useRules(spec, bindings, options?)`

모듈에서 `createRules`로 규칙을 정의하고 Model에서 `useRules`로 연결합니다. 같은 정의를 쓰는 Model도 기록과 소비는 독립적입니다. [`useListen`](./useListen.md)은 같은 Model의 `useCallback`을 비공개로 연결합니다.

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

## 인자

- `spec`: `createRules`가 돌려준 정의. 같은 자리에서 다른 정의로 바꿀 수 없습니다. 평가 사이에 같은 자리의 `useRules`와 `useMemo`를 서로 바꾸면 `Changed rules Hook` 오류가 납니다.
- `bindings.signals`: 정의의 `signals` 이름마다 Signal이나 `null`을 연결합니다.
- `bindings.snapshots`, `bindings.params`: 정의에 적은 이름을 모두 채웁니다.
- `options.clock`: `now()`가 밀리초를 돌려주는 시계. 생략하면 `performance`입니다. `within`과 판단 함수의 `now`가 이 시계를 씁니다. `behavon/time`의 `scheduler`를 쓰는 Model과 함께라면 같은 객체를 넘기세요. `clock`을 다른 객체로 바꾸면 take와 window의 기록이 비워집니다. fold는 유지됩니다. 시계가 이전에 읽은 값보다 작은 값을 주면 `ask`·`decide`와 연결된 Signal 호출이 `RangeError`로 실패합니다.
- `ask(rule, arg)`, `decide(decision, arg)`: `arg`는 `when`·`verdict`·`resolve`의 둘째 인자로 전달됩니다.

## 반환값

`createRules`는 공유할 수 있는 규칙 정의를 반환합니다. `useRules`는 해당 Model의 기록과 소비를 사용하는 판단 도구를 반환합니다.

- `ask(rule, arg?)`: 소비 없이 `{ matched: false }` 또는 `{ matched: true, value }`를 반환합니다. 반복 호출도 기록을 소비하지 않습니다.
- `decide(decision, arg?)`: `resolve`가 반환한 객체의 `result`를 반환합니다. `consume`에 지정한 규칙의 take만 반환 전에 소비합니다.

## 동작

### 기록과 소비

Signal 본문이 끝나면 모든 소유자의 해당 Fact를 먼저 갱신하고 Slot과 Listener에 등록 순서로 전달합니다. 본문에서 연결하면 이번 발행부터, 전달 중 연결하면 다음 발행부터 받습니다. 전이 실패 시 이번 적재 전체와 전달을 취소합니다. 이미 끝난 본문이나 외부 객체 변형은 복구되지 않습니다. 순수한 동기 전이와 판단을 사용하세요. 전이와 판단(`when`·`verdict`)이 실행되는 동안에는 `ask`·`decide`를 다시 부를 수 없습니다. 예를 들어 `when` 안에서 다른 규칙을 `ask`하면 `Commands and reentry are forbidden during rule evaluation` 오류가 납니다.

콜백에서 `rules.ask("blocked")`는 소비 없이 `matched`와 매칭된 경우 `value`를 반환합니다. `decide`는 선택한 규칙의 take만 결과 반환 전에 소비합니다. 이후의 예외는 소비를 되돌리지 않습니다. 상한 `max`는 기본적으로 count(최소 1)이며 넘으면 가장 오래된 항목을 버립니다. 경과 시간이 within과 같아지면 만료됩니다. 판단은 `ask`·`decide`를 부를 때마다 그때의 기록·Snapshot·params로 다시 계산되고 저장되지 않습니다. 그래서 전제가 거짓이 되면 끄는 규칙 없이도 다음 물음에서 판단이 사라집니다.

`Fact.window`는 소비하지 않으며 count가 0이면 부재를 검사합니다. `Fact.fold({ initial: () => false, on: { lock: () => true } })`는 잠금을 유지합니다. 이 걸쇠는 전제가 아니라 `lock` 사건으로 켜지므로, 끄려면 끄는 입력도 `on`에 적어야 합니다. 한 Signal을 같은 fold의 두 입력에 연결하면 `signals`에 적은 순서로 두 전이가 차례로 적용됩니다. Signal을 null로 끊고 다시 연결하면 관련 Fact가 초기화됩니다. params만 바꾸면 기록은 유지됩니다. snapshots에는 Snapshot id를 연결하고 when과 verdict에서 발행값을 읽습니다.

[Inspector](./inspector.md)는 연결된 Signal, Fact별 기록 수, `ask`와 `decide`의 판단 기록을 보여 줍니다. 민감한 값은 [값 감추기](./inspector.md#값-감추기)로 가립니다.

[Heartbeat · Deadline](./time.md)

## 예제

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
