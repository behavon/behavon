# 스케줄링

Signal 본문 뒤에는 [규칙 적재](./api/useRules.md)가 먼저 끝난 다음 Slot과 [Listener](./api/useListen.md)가 등록 순서로 실행됩니다. 적재만으로 Model 평가가 예약되지는 않습니다. [시간 Model](./api/time.md)의 이벤트도 같은 순서로 전달됩니다.

state를 바꾸면 Model 함수는 언제 다시 실행되나요? 여러 번 바꾸면 여러 번 실행되나요? 다른 Model도 함께 실행되나요? 이 문서는 이런 질문에 답합니다.

Behavon에서는 Model 함수를 다시 실행하는 것을 "다시 평가한다"고 합니다. Model과 instance가 무엇인지는 [주요 개념](./core-concepts.md)에 있습니다.

## 먼저 알아 둘 말

- **Model과 instance**: Model은 함수이고, instance는 [`createModel`](./api/createModel.md)로 그 함수를 실행해 만든 것입니다. 이 문서에서 "Model이 다시 평가된다"는 그 Model의 instance 하나가 다시 평가된다는 뜻입니다.
- **state와 setter**: state는 Model이 [`useState`](./api/useState.md)로 가지고 있는 값이고, setter는 그 값을 바꾸는 함수입니다. [`useReducer`](./api/useReducer.md)를 쓰면 setter 대신 `dispatch`로 바꿉니다.
- **input**: instance를 만들 때 넘긴 값입니다. [`useModel`](./api/useModel.md)이 돌려주는 `setInput`으로 바꿉니다.
- **평가**: Model 함수를 실행해서 결과값을 계산하는 일입니다.
- **확정**: 평가한 결과가 그 Model의 현재 값이 되는 일입니다. 확정되어야 결과값이 바뀝니다.
- **Effect**: `useEffect`에 넘긴 함수입니다. 평가가 확정된 뒤에 실행됩니다.
- **Effect 정리 함수**: Effect가 반환한 함수입니다. Effect가 만든 타이머나 구독을 없애는 데 씁니다.
- **microtask**: 지금 실행 중인 코드가 끝난 바로 다음에 JavaScript가 실행하는 작업입니다. `await`나 `Promise.then` 뒤의 코드가 실행되는 때와 같고, 타이머보다 먼저입니다.
- **관찰**: 한 Model이 `useModel`로 다른 instance의 결과값을 읽는 것입니다. 읽히는 instance를 "관찰 대상"이라고 부릅니다.
- **런타임**: Model을 평가하고 확정하는 Behavon 라이브러리 자신을 가리킵니다.
- **Model들이 다시 평가되는 도중**: 런타임이 평가를 기다리던 Model들을 하나씩 꺼내 평가하고 확정하는 동안입니다. 확정 뒤에 실행되는 Effect도 이 안에서 실행됩니다. 코드가 `createModel`이나 `transaction.commit`을 불러서 일어나는 평가는 그것만으로는 여기에 들지 않습니다.

## 한눈에 보기

**instance는 하나하나가 따로 평가됩니다. 한 instance가 다시 평가되어도 다른 instance는 함께 평가되지 않습니다.** 여러 instance가 함께 평가되는 것은 [`transaction`](#transaction)의 `commit`뿐입니다.

가장 흔한 경우는 이렇습니다. state를 바꾸면 그 Model은 바로 다시 평가되지 않고 다음 microtask에 한 번 다시 평가됩니다. 그 사이에 바꾼 것은 모두 그 한 번에 반영됩니다.

이 문서는 아래 여섯 가지 질문을 차례로 다룹니다. 순서대로 읽어도 되고, 궁금한 절만 읽어도 됩니다.

| 영역 | 질문 | 읽을 절 |
| --- | --- | --- |
| 묶음 (Batching) | 무엇이 한 번의 평가로 묶이나요? | [state를 바꾸면](#state를-바꾸면) |
| 평가 (Evaluation) | 어떤 Model이 평가되나요? | [어떤 Model이 다시 평가되는가](#어떤-model이-다시-평가되는가) |
| 확정 (Commit) | 바꾼 것은 언제 확정되나요? | [평가와 확정](#평가와-확정) |
| 전파 (Propagation) | 다른 Model은 어떤 관계가 있을 때 다시 평가되나요? | [Model이 여럿일 때](#model이-여럿일-때), [Signal과 Slot](#signal과-slot) |
| 연쇄 (Cascade) | 평가가 또 다른 평가를 부르면 어떻게 이어지고 끝나나요? | [Effect가 state를 바꾸면](#effect가-state를-바꾸면), [Model 본문에서 자기 state를 바꾸면](#model-본문에서-자기-state를-바꾸면) |
| transaction | 여러 Model은 어디까지 함께 확정되나요? | [transaction](#transaction) |

React를 써 본 분은 맨 끝의 [React를 아는 독자에게](#react를-아는-독자에게)를 먼저 읽어도 좋습니다.

## state를 바꾸면

setter를 부르면 변경이 쌓이고, 그 Model은 다음 microtask에 다시 평가됩니다. `dispatch`와 `setInput`도 똑같습니다.

- 그 전에 한 Model의 state를 여러 번 바꿔도 Model은 한 번만 다시 평가됩니다.
- 쌓인 변경은 부른 순서대로 적용됩니다.
- setter를 부른 직후에 읽는 값은 아직 이전 값입니다.

아래 예제는 setter를 세 번 부릅니다. setter를 Effect 안에서 부르는 것은, Effect가 instance를 만들 때 한 번 실행되기 때문입니다.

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
// 결과값: 처음 0. 다음 microtask에 한 번 다시 평가되어 5 (0 → 1 → 2 → 5)
```

한 번에 묶이는 것은 Model이 다시 평가되기 전에 쌓인 변경까지입니다. 타이머나 네트워크 응답처럼 나중에 실행되는 코드에서 바꾼 state는 그때 따로 평가됩니다.

평가되는 때가 이와 다른 경우도 몇 가지 있습니다. [찾아보기](#평가되는-때가-다른-경우)에 모아 두었습니다.

## 어떤 Model이 다시 평가되는가

변경이 일어난 Model만 다시 평가됩니다. state를 바꿨다면 그 state를 가진 Model이고, `setInput`을 불렀다면 그 input을 받는 Model입니다.

state와 input 말고도 Model을 다시 평가하게 하는 것이 있습니다.

- [`useSyncExternalStore`](./api/useSyncExternalStore.md)로 구독한 외부 store가 바뀌었을 때
- 관찰 대상의 결과값이 바뀌었을 때
- Future([`useFuture`](./api/useFuture.md)), Resource([`useResource`](./api/useResource.md)), 머신([`useMachine`](./api/useMachine.md))의 상태가 바뀌었을 때

전체 목록은 [찾아보기](#model을-다시-평가하게-하는-것)에 있습니다.

반대로 [`useMutable`](./api/useMutable.md)의 `set`, Signal·Slot 호출, [`useSnapshot`](./api/useSnapshot.md)의 `publish`는 그것만으로는 Model을 다시 평가하게 하지 않습니다.

## 평가와 확정

Model이 다시 평가될 때는 두 단계를 거칩니다.

1. **평가**: Model 함수를 실행해 새 결과값을 계산합니다.
2. **확정**: 그 결과가 Model의 현재 값이 됩니다. Effect는 확정된 뒤에 실행됩니다.

평가했다고 해서 언제나 확정되는 것은 아닙니다. 값이 그대로이면 확정하지 않습니다. 예를 들어 state가 `0`일 때 `setCount(0)`을 부르면 이렇게 됩니다.

1. Model은 다음 microtask에 다시 평가됩니다. Model 함수가 실행됩니다.
2. 쌓인 변경을 적용한 state와 input이 모두 이전 값과 `Object.is`로 같습니다.
3. 그래서 이 평가는 확정되지 않습니다. 결과값은 그대로이고 Effect도 실행되지 않습니다.

알아 둘 것이 둘 있습니다.

- 비교하는 것은 state와 input입니다. 결과값은 비교하지 않습니다.
- 확정되지 않아도 Model 함수는 실행됩니다. 그러니 네트워크 요청이나 로그 남기기처럼 바깥에 영향을 주는 작업을 Model 본문에 두면 안 됩니다. 그런 작업은 Effect에 둡니다.

이 규칙은 setter, `dispatch`, `setInput` 때문에 다시 평가된 경우에만 해당합니다. 아래 평가는 state가 그대로여도 확정됩니다.

- 관찰 대상의 결과값이 바뀌었거나 관찰 대상이 종료되어 일어난 평가
- 외부 store, Future, Resource, 머신의 변화로 일어난 평가
- `transaction.commit`의 평가
- [`createModel`](./api/createModel.md)의 첫 평가

## Model이 여럿일 때

Model은 하나씩 따로 평가되고 따로 확정됩니다. 여러 Model이 평가를 기다리고 있어도 한꺼번에 확정되지 않습니다. 한꺼번에 확정해야 하면 [`transaction`](#transaction)을 씁니다.

런타임이 한 Model의 변화를 다른 Model에 알아서 전하는 경우는 `useModel` 관찰 하나뿐입니다. 아래 예제에서 `Car`는 `engine`을 관찰하고, `Radio`는 아무것도 관찰하지 않습니다.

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
// engine이 다시 평가되어 결과값이 3000이 되면, engine을 관찰하는 car도 다시 평가됩니다
// radio는 다시 평가되지 않습니다
```

관찰의 규칙은 셋입니다.

- 관찰 대상의 결과값이 `Object.is`로 달라져 확정되면, 관찰하는 Model이 다시 평가됩니다.
- 관찰 대상이 다시 평가됐더라도 결과값이 같으면, 관찰하는 Model은 다시 평가되지 않습니다.
- 관찰 대상이 종료되어도 관찰하는 Model이 다시 평가됩니다([수명주기](./lifecycle.md)).

그 밖에 다른 Model이 다시 평가되는 것은 코드가 직접 무언가를 바꿨을 때입니다.

- 다른 Model의 setter, `dispatch`, `setInput`을 불렀을 때. 위 예제의 `setRpm`이 그렇습니다.
- Signal이 부른 Slot이 자기 Model의 state를 바꿨을 때.
- 두 Model이 같은 외부 store를 구독하고 있고 그 store가 바뀌었을 때.
- `transaction.commit`이 여러 Model의 state를 함께 바꿨을 때.

Signal과 Slot을 연결해 두었거나 다른 instance를 가져다 쓴다는 것만으로는 다른 Model이 다시 평가되지 않습니다.

Model이 따로 확정되기 때문에 중간 상태가 생길 수 있습니다. 한 Model이 두 instance를 관찰하고 있고 둘이 함께 바뀌면, 하나만 바뀐 값으로 한 번 평가·확정된 뒤 둘 다 바뀐 값으로 다시 평가·확정될 수 있습니다. 그러니 Model들이 평가되는 순서에 기대는 코드를 쓰면 안 됩니다. 여러 state를 한 번에 확정해야 하면 [`transaction`](#transaction)을 씁니다.

## Signal과 Slot

Signal과 Slot이 무엇인지는 [주요 개념](./core-concepts.md#signal과-slot)에 있습니다.

Signal을 부르면 그 Signal에 등록한 함수가 실행되고, 그 Signal에 연결된 Slot도 실행됩니다. 모두 부른 그 자리에서 바로 실행됩니다. 그 안에서 바꾼 state는 쌓이기만 하고, Model은 가장 바깥 Signal이 반환한 뒤에 다시 평가됩니다. Signal 하나가 여러 Model의 state를 바꿔도 마찬가지입니다.

아래 세 경우는 다릅니다.

- Signal 안에서 `transaction.commit`을 부르면, 그 transaction에 든 Model은 Signal이 반환하기 전에 평가되고 확정됩니다.
- Effect가 Signal을 부른 경우입니다. 그 Effect가 Model들이 다시 평가되는 도중에 실행된 것이라면, Signal이 바꾼 state는 다음 microtask를 기다리지 않고 진행 중인 평가에 이어서 평가됩니다.
- Signal의 함수가 `async`이면, `await` 뒤의 코드는 Signal이 이미 반환한 뒤에 실행됩니다. 그때 바꾼 state는 Signal 밖에서 바꾼 것과 똑같이 처리됩니다.

## Effect가 state를 바꾸면

Effect는 평가가 확정되면 바로 실행됩니다. 이번에 다시 실행될 Effect들의 정리 함수가 먼저 모두 실행되고, 그다음 그 Effect들이 실행됩니다.

Effect 안에서 state를 바꾸면 Model은 다시 평가되고, 그 평가가 확정되면 Effect가 또 실행됩니다. 이미 Model들이 다시 평가되는 중이라면 다음 microtask를 기다리지 않고 이어서 평가됩니다. 평가할 Model이 더 남지 않으면 끝납니다.

```ts
function Steps(): number {
  const [step, setStep] = Behavon.useState(0)
  Behavon.useEffect(() => {
    if (step < 3) setStep(step + 1)
  }, [step, setStep])
  return step
}

const steps = Behavon.createModel(Steps, undefined)
// 결과값: 처음 0. 다음 microtask 안에서 1, 2, 3으로 세 번 평가·확정되고 멈춥니다
```

**이 반복에는 횟수 제한이 없습니다.** 위 예제에서 `if (step < 3)`을 빼면 평가가 끝없이 이어지고, 그동안 타이머나 I/O 같은 다른 작업은 실행되지 못합니다. Effect가 state를 바꾼다면 멈추는 조건을 그 Effect 안에 두어야 합니다.

Effect에서는 다른 Model의 setter도 부를 수 있습니다.

## Model 본문에서 자기 state를 바꾸면

Effect가 아니라 Model 본문에서 자기 setter나 `dispatch`를 부르면 규칙이 다릅니다.

- setter를 부른 자리에서 평가가 멈추지 않습니다. 본문이 끝까지 실행된 뒤, 그 결과를 버리고 바로 한 번 더 실행됩니다. 다음 microtask를 기다리지 않습니다.
- 버려진 결과는 확정되지 않고, Effect도 실행되지 않습니다.
- 본문은 처음 실행을 포함해 25번까지 실행됩니다. 25번째 실행에서도 자기 state를 바꾸면 오류가 납니다.
- 본문에서 다른 Model의 setter, `dispatch`, `setInput`을 부르면 오류가 납니다.

## transaction

아래 `commit`의 평가·알림 규칙은 가장 바깥 `transaction.atomic`의 body가 `true`를 반환할 때도 같습니다. 안쪽의 `true`는 평가를 시작하지 않습니다.

transaction은 여러 state를 한 번에 확정하는 기능입니다. `start`, `run`, `set`, `commit`, `rollback`의 쓰임은 [`useLabelState` / `transaction`](./api/transaction.md)에 있으니, 처음이라면 그 문서를 먼저 읽습니다. 여기서는 스케줄링에서 달라지는 것만 적습니다.

`commit`은 다음 microtask를 기다리지 않고 그 자리에서 평가합니다. `run`에서 `set`으로 바꾼 state를 가진 Model을 모두 평가한 뒤 함께 확정하고, Effect까지 실행한 다음 반환합니다. 이 동안 발행된 Snapshot의 구독자는 Effect가 모두 끝난 뒤에 한꺼번에 불리므로, 구독자는 함께 확정된 Model들의 Snapshot을 전부 바뀐 값으로만 봅니다.

함께 확정되는 범위는 다음과 같습니다.

- `set`으로 바꾼 state를 가진 Model만 들어갑니다. 그 가운데 한 Model이 그 가운데 다른 Model을 관찰하고 있으면 관찰 대상을 먼저 평가합니다.
- transaction에 들지 않은 Model은 함께 확정되지 않습니다. transaction에 든 Model을 관찰하는 Model도 평소처럼 나중에 따로 평가됩니다.
- `set`으로 바꾼 state가 없으면 `commit`은 아무 Model도 평가하지 않습니다.
- transaction 안에서 또 연 transaction의 `commit`은 평가하지 않습니다. 가장 바깥 `commit`에서 함께 평가됩니다.

transaction이 진행되는 동안 부른 setter는 다음과 같이 처리됩니다. "잠긴 state"는 `start`에 넘겨 그 transaction이 맡은 state입니다.

- 잠긴 state의 setter는 호출 위치(`run` 안, 일반 콜백, Model 평가 중)와 상관없이 즉시 오류를 냅니다. 잠긴 state는 `run` 안에서 `set`으로 바꿉니다.
- `run` 안에서 부른 `useState` setter, `useArrayState`의 `setAt`(`setAt.unsafe` 포함), `useReducer` `dispatch`는 transaction이 끝난 뒤에 적용됩니다. `commit`의 평가에는 들어가지 않고, 그 뒤의 평가에서 적용됩니다.
- 잠기지 않은 `useLabelState`의 setter를 `run` 안에서 불러도 오류가 납니다.

## 다시 평가하다가 오류가 나면

Model 본문이 throw하거나, 확정된 뒤에 Effect나 정리 함수가 throw하면 그 Model은 종료됩니다.

- Effect 하나가 throw해도, 그 확정 뒤에 실행될 나머지 정리 함수와 Effect는 끝까지 실행됩니다. 그 뒤에 Model이 종료됩니다.
- 평가를 기다리던 다른 Model은 그다음 microtask에 평가됩니다.

오류가 어디로 보고되는지는 [오류와 종료](./core-concepts.md#오류와-종료)에, 종료될 때 일어나는 일은 [수명주기](./lifecycle.md)에 있습니다. 테스트에서 예약된 재평가 오류를 포착해 검증하려면 [`behavon/testing`](./api/testing.md)을 사용하세요.

## 찾아보기

### Model을 다시 평가하게 하는 것

| 원인 | 다시 평가되는 Model |
| --- | --- |
| [`useState`](./api/useState.md)의 setter | 그 state를 가진 Model |
| [`useArrayState`](./api/useArrayState.md)의 `setAt`과 `setAt.unsafe` | 그 배열 state를 가진 Model |
| [`useReducer`](./api/useReducer.md)의 `dispatch` | 그 state를 가진 Model |
| [`useSyncExternalStore`](./api/useSyncExternalStore.md)의 store가 알린 변경 | 구독한 Model. `getSnapshot`의 값이 마지막으로 확정된 값과 `Object.is`로 다를 때, 또는 `getSnapshot`이 throw할 때 |
| `useSyncExternalStore`가 구독한 직후의 값 | 구독한 Model. 구독하는 사이에 값이 달라졌을 때 |
| [`useLabelState`](./api/transaction.md)의 setter | 그 state를 가진 Model |
| [`transaction.commit`](./api/transaction.md) | `run`에서 `set`으로 바꾼 state를 가진 Model 전부 |
| transaction이 끝나며 적용되는 변경 | 그 state를 가진 Model([transaction](#transaction)) |
| [`useModel`](./api/useModel.md)의 `setInput` | 관찰 대상 |
| `useModel` 관찰 대상의 결과값 변경 | 관찰하는 Model. 결과값이 `Object.is`로 달라졌을 때만 |
| `useModel` 관찰 대상의 종료 | 관찰하는 Model([수명주기](./lifecycle.md)) |
| [`useFuture`](./api/useFuture.md)의 상태 변화 | Future를 가진 Model. 실행이 시작될 때와 끝날 때(취소 포함) |
| [`useResource`](./api/useResource.md)의 상태 변화 | Resource를 가진 Model. `phase`가 바뀔 때 |
| [`useMachine`](./api/useMachine.md)의 상태 발행 | 머신을 가진 Model. 발행된 상태가 이전과 다를 때 |

종료된 Model의 setter와 `dispatch`는 아무 일도 하지 않으므로 Model을 다시 평가하게 하지 않습니다.

### Model을 다시 평가하게 하지 않는 것

| 호출 | 대신 일어나는 일 |
| --- | --- |
| [`useMutable`](./api/useMutable.md)의 `set` | 값이 바로 바뀝니다. |
| Signal·Slot 호출 | 함수가 그 자리에서 실행됩니다. 그 안에서 state를 바꿨다면 그 변경 때문에 Model이 다시 평가됩니다. |
| [`useSnapshot`](./api/useSnapshot.md)의 `publish` | 값이 이전과 `Object.is`로 다르면 바로 바뀌고 구독자가 바로 불립니다. `transaction.commit` 도중이면 구독자는 그 `commit`이 끝날 때 불립니다. 발행한 Model은 다시 평가되지 않습니다. |

### 평가되는 때가 다른 경우

위 표의 어느 원인이든 Model은 보통 다음 microtask에 다시 평가됩니다. 아래 다섯 경우만 다릅니다.

| 경우 | 다시 평가되는 때 |
| --- | --- |
| Model 본문에서 자기 state를 바꿈 | 본문이 끝나면 바로 한 번 더 실행됩니다. microtask를 기다리지 않습니다. |
| `transaction.commit` | `commit`이 반환하기 전에 평가하고 확정합니다. |
| Model들이 다시 평가되는 도중에 일어난 변경 | 진행 중인 평가에 이어서 바로 평가됩니다. Effect가 state를 바꾼 경우가 여기에 듭니다. |
| Signal·Slot이나 [`useCallback`](./api/useCallback.md)으로 만든 함수 안에서 일어난 변경 | 가장 바깥 함수가 반환한 뒤의 microtask에 평가됩니다. 그 함수를 부를 때 이미 예약된 평가가 없었다면, 그 함수 안에서 먼저 걸어 둔 microtask(`Promise.then` 등)가 Model의 평가보다 먼저 실행됩니다. 같은 동기 구간에서 어느 Model에든 변경이 먼저 있었다면 평가가 이미 예약되어 있으므로 평가가 먼저 실행됩니다. |
| 앞서 평가된 Model이 오류로 종료됨 | 기다리던 나머지 Model은 그다음 microtask에 평가됩니다. |

## React를 아는 독자에게

Behavon은 React와 이름이 같은 Hook에서는 React의 규칙을 따릅니다. 쌓인 변경이 부른 순서대로 적용되는 것, 값이 같으면 확정하지 않는 것, Effect가 확정된 뒤에 실행되는 것이 그렇습니다.

React의 렌더링 스케줄러는 가져오지 않았습니다. Model은 화면을 그리지 않으므로, 몇 가지 경우를 빼면 다음 microtask에 다시 평가됩니다.

이 문서에 나온 것 가운데 `useState`, `useReducer`, `useEffect`, `useCallback`, `useSyncExternalStore`는 React에도 있는 Hook입니다. `useModel`, `useArrayState`, `useLabelState`, `transaction`, Signal·Slot, `useMutable`, `useSnapshot`, `useFuture`, `useResource`, `useMachine`은 Behavon에만 있고, 이 문서에 적힌 규칙을 따릅니다.

아래 표는 React와 이름이 같은 Hook만 견줍니다. React 쪽 설명은 [react.dev](https://react.dev/reference/react)의 문서를 따랐습니다.

| | React | Behavon |
| --- | --- | --- |
| 여러 번 부른 setter | 쌓아 두었다가 부른 순서대로 적용하고 한 번 렌더링합니다. | 같습니다. 한 번 다시 평가합니다. |
| 함께 적용되는 범위 | 이벤트 핸들러 하나가 끝날 때까지입니다. | Model이 다시 평가되기 전까지입니다. 보통 다음 microtask입니다. |
| 이전과 같은 값 | 렌더링을 건너뜁니다. 그 전에 컴포넌트 함수를 부를 수도 있습니다. | 확정하지 않습니다. Model 함수는 실행됩니다. |
| 본문에서 자기 setter | 결과를 버리고 바로 다시 렌더링합니다. 너무 많이 반복하면 오류가 납니다. | 같습니다. 본문은 25번까지 실행됩니다. |
| 본문에서 다른 컴포넌트·Model의 setter | 오류가 납니다. | 같습니다. |
| setter의 identity | 항상 같은 함수입니다. | 같습니다. |
| `useEffect`가 실행되는 때 | 확정된 뒤입니다. 보통 브라우저가 화면을 그린 다음입니다. | 확정된 뒤 바로입니다. 화면을 그리는 단계가 없습니다. |
| `useEffect` 정리 함수 | dependency가 바뀌어 다시 실행되기 전에 실행됩니다. | 같습니다. |
| 개발 모드의 Effect | Strict Mode에서는 처음에 한 번 더 실행하고 정리합니다. | 한 번만 실행합니다. |
| `useSyncExternalStore` | store 값이 `Object.is`로 달라지면 다시 렌더링합니다. | 같습니다. 다시 평가합니다. |
