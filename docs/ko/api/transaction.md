# `useLabelState(id, initial)` / `transaction`

여러 state 변경을 한 번에 확정하거나 한 번에 되돌립니다.

```ts
function useLabelState<State>(id: StateId<State>, initial: State | (() => State)): readonly [State, StateSetter<State>]

const transaction: {
  atomic(states: readonly StateId<unknown>[], body: (access: { get, set }) => boolean): boolean
  start(id: TransactionId, states: readonly StateId<unknown>[]): void
  run<Result>(id: TransactionId, body: (access: { get, set }) => Result): Result
  commit(id: TransactionId): void
  rollback(id: TransactionId): void
}
```

## `useLabelState(id, initial)`

[`useState`](./useState.md)와 같지만 state에 [`createId({ name: Behavon.StateType<T>() })`](./createId.md)로 만든 `StateId`를 붙입니다. transaction은 `StateId`가 붙은 state만 다룹니다. 같은 `StateId`라도 instance마다 따로입니다.

## `transaction`

| 호출 | 하는 일 |
| --- | --- |
| `atomic(states, body)` | 상태를 잠그고 동기 body를 실행해 `true`일 때만 확정합니다. 별도 `TransactionId`가 필요 없습니다. |
| `start(id, states)` | [`createId()`](./createId.md)로 만든 `TransactionId`로 시작하고 `states`를 잠급니다. |
| `run(id, body)` | `body`를 동기로 실행하고 반환값을 돌려줍니다. `body`는 `get(stateId)`로 transaction 안의 지금 값을 읽고, `set(stateId, next)`로 바로 바꿉니다. |
| `commit(id)` | 바꾼 값을 한 번에 확정하고, 그 자리에서 Model을 다시 평가합니다. |
| `rollback(id)` | 바꾼 값을 버립니다. |

## 동작

- `atomic`·`start`·`run`·`commit`·`rollback`은 [`useCallback`](./useCallback.md)으로 만든 callback 안에서 부릅니다.
- 한 callback 안에서 끝나면 `atomic`으로 시작과 종료 사이에 잠금이 남는 실수를 피할 수 있습니다. `get`과 `set`은 `run`과 같은 규칙을 따릅니다. body가 `true`를 반환하면 `atomic`도 `true`를 반환합니다. 그 밖의 동기 반환값과 반환 누락은 변경을 버리고 `false`를 반환합니다. 다른 결과가 필요하면 바깥 변수에 담으세요.
- 다른 transaction에 합류한 경우 안쪽의 `true`는 바깥 확정에 참여한다는 뜻입니다. 안쪽의 `false`는 안쪽 변경만 버립니다. 잠글 상태가 없는 조정자는 `atomic([], body)`를 쓰고, 응답이 올 때까지 `let ok = false`로 두어 응답이 없으면 전체를 되돌릴 수 있습니다.
- body가 던지면 해당 범위를 되돌리고 같은 오류를 던집니다. Promise를 반환해도 되돌리고 동기 실행 오류를 던집니다. 확정 평가가 실패하면 아래 `commit` 규칙을 따릅니다. Effect나 Snapshot 구독자가 던진 오류도 전달되며, 이때는 상태가 이미 확정됐을 수 있습니다.
- `run`에서 오류가 나가면 transaction은 되돌려지고 끝나며, 오류는 그대로 throw됩니다.
- `start` 뒤 `run` 밖에서 오류가 나 `commit`·`rollback`에 닿지 못하면 transaction은 끝나지 않은 채 남고 `states`는 잠긴 채입니다. 그 id로 `rollback`하거나 Model이 종료되어야 풀립니다. 오류가 날 수 있는 코드는 `run` 안에 두거나, `start` 뒤를 `try`/`catch`로 감싸 `rollback`합니다.
- `commit`으로 다시 평가된 Model이 Effect에서 발행한 [Snapshot](./useSnapshot.md)의 구독자는 그 `commit`의 Effect가 모두 끝난 뒤에 불립니다. 구독자는 함께 확정된 값을 바뀌기 전이나 전부 바뀐 뒤로만 봅니다.
- `commit`의 평가가 실패하면 오류를 낸 Model이 종료되고 `commit`이 그 오류를 throw합니다. 같은 transaction에 합류한 다른 Model은 종료되지 않습니다. transaction에서 바꾼 값만 버려지고, 그 전에 setter로 쌓아 둔 변경은 다음 microtask에 적용됩니다.
- 잠긴 state는 `run` 안에서 `set`으로만 바꿉니다. 잠긴 `useLabelState`의 setter는 호출 위치(`run` 안, 일반 콜백, Model 평가 중)와 상관없이 즉시 오류를 냅니다. 잠기지 않은 `useLabelState`의 setter를 `run` 안에서 불러도 오류가 납니다.
- `run` 안에서 부른 `useState` setter, `useArrayState`의 `setAt`(`setAt.unsafe` 포함), `useReducer` dispatch는 transaction에 담기지 않고 끝난 뒤 따로 적용됩니다. 개발 모드에서는 경고를 출력합니다.
- `run` 안에서 다른 Model이 자기 transaction을 `start`하면 바깥 transaction에 합류하고, 가장 바깥 `commit`에서 함께 확정됩니다.
- transaction을 끝내지 않고 Model이 종료되면 변경은 버려집니다.
- `TransactionId` 하나는 Model instance마다 transaction 하나입니다. transaction이 끝난(`commit`·`rollback`) 뒤 같은 instance에서 같은 id로 다시 `start`하면 오류가 납니다. transaction마다 `createId()`로 새 id를 만듭니다.

## 예제

```ts
import Behavon, { type Model, type Signal } from "behavon"

const states = Behavon.createId({
  from: Behavon.StateType<number>(),
  to: Behavon.StateType<number>(),
})

interface AccountsPort {
  transfer: Signal<[amount: number]>
}

const accountsPort = Behavon.createPort<AccountsPort>({ transfer: Behavon.SignalType() })

const Accounts: Model<undefined, string, AccountsPort> = () => {
  const [from] = Behavon.useLabelState(states.from, 100)
  const [to] = Behavon.useLabelState(states.to, 0)

  const transfer = Behavon.useCallback((amount: number) => {
    const id = Behavon.createId()
    Behavon.transaction.start(id, [states.from, states.to])
    const enough = Behavon.transaction.run(id, ({ get, set }) => {
      set(states.from, n => n - amount)
      set(states.to, n => n + amount)
      return get(states.from) >= 0
    })
    if (enough) Behavon.transaction.commit(id)
    else Behavon.transaction.rollback(id)
  }, [])
  Behavon.useSignal(accountsPort, "transfer", transfer)
  Behavon.useExport(accountsPort, "transfer")

  return `${from} / ${to}`
}

const accounts = Behavon.createModel(Accounts, undefined)
accounts.transfer(30) // 결과값: "70 / 30"
accounts.transfer(100) // 잔액이 모자라 되돌림. 결과값은 그대로 "70 / 30"
```

## 예제 2. 한 호출로 이체하기

```ts
import Behavon, { type Model, type Signal } from "behavon"

const states = Behavon.createId({
  from: Behavon.StateType<number>(),
  to: Behavon.StateType<number>(),
})

interface AccountsPort {
  transfer: Signal<[amount: number]>
}

const accountsPort = Behavon.createPort<AccountsPort>({ transfer: Behavon.SignalType() })

const Accounts: Model<undefined, string, AccountsPort> = () => {
  const [from] = Behavon.useLabelState(states.from, 100)
  const [to] = Behavon.useLabelState(states.to, 0)

  const transfer = Behavon.useCallback((amount: number) => {
    Behavon.transaction.atomic([states.from, states.to], ({ get, set }) => {
      set(states.from, n => n - amount)
      set(states.to, n => n + amount)
      return get(states.from) >= 0
    })
  }, [])
  Behavon.useSignal(accountsPort, "transfer", transfer)
  Behavon.useExport(accountsPort, "transfer")

  return `${from} / ${to}`
}

const accounts = Behavon.createModel(Accounts, undefined)
accounts.transfer(30) // 결과값: "70 / 30"
accounts.transfer(100) // 잔액이 모자라 되돌림. 결과값은 그대로 "70 / 30"
```
