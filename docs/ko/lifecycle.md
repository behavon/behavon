# 수명주기

[useSelection](./api/useSelection.md)의 편집 권한은 Model과 함께 종료됩니다. 이미 발행된 읽기값의 수명은 Snapshot 채널을 따릅니다.

소유자가 종료되면 [useRules](./api/useRules.md) 기록과 [useListen](./api/useListen.md) 연결이 정리됩니다. 공유 [Heartbeat와 Deadline](./api/time.md)은 생성한 쪽에서 종료하세요.

instance는 언제 만들어지고 언제 종료되나요? 종료될 때 타이머나 구독은 누가 정리하나요? 종료된 instance의 함수를 부르면 어떻게 되나요? 이 문서는 이런 질문에 답합니다.

Model과 instance가 무엇인지는 [주요 개념](./core-concepts.md)에 있습니다.

## 먼저 알아 둘 말

- **Model과 instance**: Model은 함수이고, instance는 [`createModel`](./api/createModel.md)로 그 함수를 실행해 만든 것입니다. state와 결과값은 instance마다 따로 있습니다. 이 문서에서 "Model이 종료된다"는 그 Model의 instance 하나가 종료된다는 뜻입니다.
- **종료**: instance가 더 평가되지 않고, 가지고 있던 것을 정리한 상태가 되는 것입니다. 종료된 instance는 다시 살릴 수 없습니다.
- **Effect 정리 함수**: `useEffect`에 넘긴 함수가 반환한 함수입니다. Effect가 만든 타이머나 구독을 없애는 데 씁니다.
- **관찰**: 한 Model이 [`useModel`](./api/useModel.md)로 다른 instance의 결과값을 읽는 것입니다. 읽히는 instance를 "관찰 대상"이라고 부릅니다.
- **런타임**: Model을 평가하고 정리하는 Behavon 라이브러리 자신을 가리킵니다.
- **오류가 보고된다**: 받아 줄 호출자가 없는 오류를 런타임이 프로그램 전체에 알리는 것입니다. 알리는 방식은 [오류와 종료](./core-concepts.md#오류와-종료)에 있습니다.

## 한눈에 보기

**instance는 만든 코드가 `dispose()`를 불러야 종료됩니다. 스스로 종료되는 것은 오류가 났을 때뿐입니다.**

instance는 화면에 속해 있지 않습니다. 그래서 값을 보여 주던 화면이 사라져도, instance를 담은 변수를 버려도 instance는 살아 있고 타이머와 구독도 그대로 남습니다.

이 문서는 아래 여섯 가지 질문을 차례로 다룹니다. 순서대로 읽어도 되고, 궁금한 절만 읽어도 됩니다.

| 영역 | 질문 | 읽을 절 |
| --- | --- | --- |
| 시작 | instance는 언제부터 쓸 수 있나요? | [시작](#시작) |
| 종료 | 무엇이 instance를 종료시키나요? | [종료](#종료) |
| 정리 | 종료될 때 무엇이 정리되나요? | [종료될 때 정리되는 것](#종료될-때-정리되는-것) |
| 소유 | 무엇이 함께 종료되고 무엇이 남나요? | [소유하는 것과 소유하지 않는 것](#소유하는-것과-소유하지-않는-것) |
| 종료된 뒤 | 종료된 instance에서 받아 둔 함수를 쓰면 어떻게 되나요? | [종료된 뒤에 남은 함수](#종료된-뒤에-남은-함수) |
| 책임 | 런타임이 하지 않아서 코드가 해야 하는 것은 무엇인가요? | [런타임이 해 주지 않는 것](#런타임이-해-주지-않는-것) |

React를 써 본 분은 맨 끝의 [React를 아는 독자에게](#react를-아는-독자에게)를 먼저 읽어도 좋습니다.

## 시작

[`createModel`](./api/createModel.md)은 Model을 처음 평가해서 확정하고, 첫 Effect까지 실행한 뒤에 instance를 반환합니다. 반환된 instance는 바로 쓸 수 있습니다.

- 첫 Effect가 state를 바꿨다면, 그 변경은 `createModel`이 반환한 뒤 다음 microtask에 반영됩니다([스케줄링](./scheduling.md)).
- Model 본문에서는 `createModel`을 부를 수 없습니다. Effect나 Signal 안에서는 부를 수 있고, 그렇게 만든 instance는 만든 Model이 종료되어도 살아 있습니다.

반환하기 전에 오류가 나면 `createModel`이 오류를 throw하고 instance는 남지 않습니다.

- 본문이 throw하면 그 오류가 그대로 throw됩니다.
- Effect 하나가 throw해도 나머지 Effect는 실행됩니다. 그런 다음, 이미 실행된 Effect들의 정리 함수가 실행되고 `createModel`이 그 오류를 throw합니다.
- 그 정리 함수도 throw하면, `createModel`은 오류들을 묶은 `AggregateError`를 throw합니다.

## 종료

instance는 `dispose()`를 부르면 종료됩니다. 부르지 않으면 종료되지 않습니다.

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
// dispose()를 부르기 전에는 타이머가 계속 돕니다
ticker.dispose()
// 정리 함수가 실행되어 타이머가 멈춥니다
```

`dispose()`를 부를 때 알아 둘 것이 있습니다.

- 이미 종료된 instance에 부르면 오류가 납니다. 두 번 부른 경우도, 오류로 이미 종료된 instance에 처음 부른 경우도 마찬가지입니다.
- Model이 자기 Effect나 Signal 안에서 자기 instance의 `dispose()`를 부를 수 있습니다.
- Model 본문 안에서 자기 instance의 `dispose()`를 부르면 instance는 종료되지만, 진행 중이던 평가는 확정되지 못하고 오류가 보고됩니다.

`dispose()`를 부르지 않았는데 instance가 종료되는 것은 오류가 났을 때뿐입니다.

- 다시 평가되다가 Model 본문이 throw했을 때.
- 평가가 확정된 뒤 Effect나 Effect 정리 함수가 throw했을 때.
- [`transaction.commit` 또는 `transaction.atomic`](./api/transaction.md)의 평가나 그 뒤의 Effect가 throw했을 때. 이때는 오류가 보고되지 않고 호출한 함수가 throw합니다.
- Model이 이미 종료된 instance를 `useModel`, `usePort`, `useConnect`에 넘겼을 때. 넘긴 쪽 Model이 종료됩니다([소유하는 것과 소유하지 않는 것](#소유하는-것과-소유하지-않는-것)).

## 종료될 때 정리되는 것

Model이 Hook으로 만든 것은 그 Model이 종료될 때 함께 정리됩니다. `dispose()`로 종료되든 오류로 종료되든 정리되는 것은 같습니다.

- Effect 정리 함수가 실행됩니다.
- 외부 store 구독이 해제되고, 다른 Model과 맺은 연결([`useConnect`](./api/useConnect.md))과 관찰이 끊깁니다.
- 진행 중이거나 기다리던 Future는 취소되고, 열려 있거나 여는 중인 Resource는 `abort`됩니다.
- state는 사라지고, 쌓여 있던 변경은 적용되지 않습니다. 평가를 기다리고 있었다면 그 평가는 일어나지 않습니다.

Hook마다 정확히 어떻게 되는지는 [찾아보기](#hook마다-종료될-때-일어나는-일)에 있습니다.

### 정리하다가 오류가 나면

정리 함수 하나가 throw해도 나머지 정리는 끝까지 실행됩니다. 그 오류가 어디로 가는지는 instance가 어떻게 종료됐느냐에 따라 다릅니다.

| 어떻게 종료됐는가 | 정리 함수의 오류 |
| --- | --- |
| `dispose()` | 정리를 모두 마친 뒤 오류가 하나면 그 오류를 그대로 throw하고, 둘 이상이면 모두 `AggregateError`로 묶어 throw합니다. |
| 본문이 throw | 버려집니다. 보고되는 것은 본문의 오류입니다. |
| Effect나 정리 함수가 throw | 원래 오류와 묶여 `AggregateError`로 보고됩니다. |

Resource의 `abort`가 낸 오류는 위와 관계없이 그 Resource의 `onCleanupError`([`useResource`](./api/useResource.md))로 갑니다. `dispose()`는 그 오류를 throw하지 않습니다.

## 소유하는 것과 소유하지 않는 것

Model은 자기 Hook으로 만든 것만 소유합니다. 다른 instance는 소유하지 않습니다. input으로 받았든 바깥 변수로 가져다 썼든 마찬가지입니다. 그래서 이 Model이 종료되어도 가져다 쓰던 instance는 살아 있습니다.

아래 예제에서 `Car`는 바깥 변수 `engine`을 `useModel`로 관찰합니다.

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
// car만 종료됩니다. engine은 살아 있습니다
engine.dispose()
```

instance를 여럿 만들었다면 각각 `dispose()`해야 합니다. 순서는 다른 instance를 쓰는 쪽이 먼저이고, 쓰이던 쪽이 나중입니다.

순서를 반대로 하면 문제가 생깁니다. 위 예제에서 `engine`을 먼저 종료하면, 다음 microtask에 `car`가 오류로 종료되고 그 오류가 보고됩니다.

오류로 알리는 이유는, `car.dispose()`를 부른 적이 없는데 `car`가 조용히 사라지면 의도한 동반 종료인지 해제 순서를 잘못 쓴 것인지 가릴 수 없기 때문입니다. `useModel`이 소유 관계가 아니면서도 대상이 끝나면 함께 끝나게 된 경위는 [useModel이 소유 관계가 아닌 이유](../essays/why-usemodel-is-not-ownership.ko.md)에 적었습니다.

### 쓰고 있던 instance가 먼저 종료되면

어떤 Hook으로 쓰고 있었느냐에 따라 다릅니다.

**[`useModel`](./api/useModel.md)로 관찰하고 있었다면**

- 관찰하는 Model이 다시 평가됩니다. 그 평가에서 종료된 instance를 다시 `useModel`에 넘기게 되므로, 관찰하는 Model도 오류로 종료됩니다.
- 그 평가에서 종료된 instance 대신 다른 instance를 `useModel`에 넘기면 종료되지 않습니다.
- 관찰 대상이 `dispose()`로 종료됐으면 관찰하는 Model은 `disposed during model observation` 오류로 종료됩니다.
- 관찰 대상이 오류로 종료됐으면 관찰하는 Model도 같은 오류로 종료됩니다. 이때 같은 오류가 관찰 대상이 종료될 때 한 번, 관찰하는 Model이 종료될 때 또 한 번 보고됩니다.

**[`usePort`](./api/usePort.md)로 쓰고 있었다면**

- 바로 일어나는 일은 없습니다.
- 종료된 instance의 Signal은 이름을 읽기만 해도 오류가 납니다.
- 이 Model이 다른 이유로 다시 평가될 때 종료된 instance를 다시 `usePort`에 넘기면, 이 Model도 종료됩니다.

**[`useConnect`](./api/useConnect.md)로 연결하고 있었다면**

- 연결이 끊깁니다. 받는 쪽이 종료된 뒤에 Signal을 불러도 부른 쪽에는 오류가 가지 않습니다.
- 이 Model이 다른 이유로 다시 평가될 때 종료된 Signal·Slot을 다시 `useConnect`에 넘기면, 이 Model도 종료됩니다. 살아 있는 것을 넘기면 새로 연결됩니다.

## 종료된 뒤에 남은 함수

instance가 종료되어도 거기서 받아 둔 함수는 변수에 남아 있습니다. 그 함수를 부르면 대개 다음 셋 중 하나가 됩니다.

- setter와 `dispatch`, 그리고 [`useSnapshot`](./api/useSnapshot.md)의 `publish`는 불러도 아무 일도 일어나지 않습니다.
- `useCallback`으로 만든 함수는 그대로 실행됩니다.
- 그 밖에 instance에서 받아 둔 것은 오류가 납니다.

바깥에서 snapshot을 읽는 `getSnapshot`과 `subscribe`는 조금 다릅니다. 이 둘은 instance가 아니라 snapshot의 id로 값을 찾습니다. 새로 부를 때는 그 id를 쓰는 살아 있는 Model이 하나도 없으면 오류가 납니다. 다만 미리 받아 둔 `getSnapshot(id)`·`subscribe(id)` 반환 함수는 당시 쓰던 마지막 Model이 종료되는 순간 닫히므로, 나중에 같은 id를 쓰는 새 Model이 생겨도 계속 오류가 납니다(`subscribe(id)(listener)`가 반환한 구독 해제 함수는 닫힌 뒤에 불러도 오류가 나지 않습니다).

함수마다 어느 쪽인지는 [찾아보기](#종료된-뒤에-쓰면-일어나는-일)에 있습니다.

`useCallback`으로 만든 함수는 조심해야 합니다. 타이머나 이벤트 리스너에 넘겨 두었다면 Model이 종료된 뒤에도 그 함수는 불립니다. 그런 등록은 Effect 정리 함수에서 해제해야 합니다.

## 런타임이 해 주지 않는 것

- **`dispose()`는 비동기 작업이 끝나기를 기다리지 않습니다.** Future의 실행에는 `AbortSignal`이 전달되고 Resource에는 `abort`가 불리지만, 바깥 작업이 실제로 멈추는지는 그 작업과 `abort`가 하는 일에 달려 있습니다.
- **Effect에서 직접 만든 것은 정리 함수로 없애야 합니다.** 타이머, 소켓, 이벤트 리스너를 Effect에서 만들었다면 그것을 없애는 정리 함수를 반환해야 합니다. 반환하지 않으면 Model이 종료되어도 남습니다.
- **React는 instance를 종료시키지 않습니다.** instance를 만든 것은 React 밖의 코드이고, 컴포넌트는 그것을 받아 읽기만 합니다. 만든 쪽이 끝냅니다. 컴포넌트가 화면에서 사라져도 instance는 그대로이므로, 만든 코드가 `dispose()`해야 합니다. 컴포넌트의 `useEffect` 정리 함수에서 바깥 instance를 `dispose()`하지 마세요. Strict Mode는 개발 모드에서 Effect를 한 번 정리하고 다시 실행하는데, 그 정리에서 종료된 instance는 되살아나지 않고 두 번째 `dispose()`는 오류입니다.
- **화면보다 instance를 먼저 종료하면 안 됩니다.** snapshot을 읽는 React 화면을 먼저 내리고 그다음에 `dispose()`합니다. 순서가 반대이면 화면이 쥐고 있던 `getSnapshot`이 오류를 냅니다. 화면을 내리는 것은 `root.unmount()`이거나 다른 화면으로의 교체이고, 그 뒤에 만든 코드가 `dispose()`합니다.
- **종료하지 않은 instance는 계속 남습니다.** 서버처럼 오래 실행되는 프로그램에서 instance를 만들고 `dispose()`하지 않으면, 그 instance의 Effect와 구독은 프로그램이 끝날 때까지 유지됩니다.

## 찾아보기

### Hook마다 종료될 때 일어나는 일

| Hook | 종료될 때 |
| --- | --- |
| [`useEffect`](./api/useEffect.md) | 정리 함수가 실행됩니다. |
| [`useSyncExternalStore`](./api/useSyncExternalStore.md) | 구독이 해제됩니다. 그 뒤에 store가 알려도 아무 일도 없습니다. |
| [`useState`](./api/useState.md), [`useArrayState`](./api/useArrayState.md), [`useReducer`](./api/useReducer.md) | state가 사라집니다. 쌓여 있던 변경은 적용되지 않습니다. |
| [`useMemo`](./api/useMemo.md), [`useCallback`](./api/useCallback.md) | 정리할 것이 없습니다. 받아 둔 함수는 종료된 뒤에도 불립니다. |
| [`useLabelState`](./api/transaction.md) | `useState`와 같습니다. |
| [`transaction`](./api/transaction.md) | 끝나지 않은 transaction이 되돌려집니다. 이 Model이 참여했거나 이 Model의 state를 잠근 transaction 전체가 되돌려지며, 다른 Model이 시작한 것도 포함됩니다. |
| [`useMutable`](./api/useMutable.md) | 값이 사라집니다. |
| [`useSignal`](./api/useSignal.md), [`useSlot`](./api/useSlot.md), [`useExport`](./api/useExport.md) | Signal·Slot과 바깥에 연 이름이 사라집니다. |
| [`useConnect`](./api/useConnect.md) | 이 Model이 만든 연결과, 이 Model이 보내거나 받던 연결이 끊깁니다. |
| [`useModel`](./api/useModel.md) | 관찰이 끝납니다. 관찰 대상은 다른 Model이 관찰할 수 있게 됩니다. Model들이 다시 평가되는 도중에 종료됐다면, 그 평가가 모두 끝난 뒤에 관찰할 수 있습니다. |
| [`usePort`](./api/usePort.md) | 정리할 것이 없습니다. |
| [`useSnapshot`](./api/useSnapshot.md) | 그 id를 쓰는 Model이 더 없으면 snapshot이 사라집니다. 구독자에게는 알리지 않습니다. |
| [`useFuture`](./api/useFuture.md) | 진행 중인 실행과 기다리던 실행이 모두 취소됩니다. 실행의 Promise는 `FutureCancellationError`(`kind`는 `"owner-dispose"`)로 reject되고, 진행 중이던 실행의 `signal`이 켜집니다. Inspector에는 취소된 실행마다 `future-transition`(`cancelled`, `cancellationKind: "owner-dispose"`) 이벤트가 `model-disposed`보다 먼저 남습니다. |
| [`useResource`](./api/useResource.md) | 열려 있거나 여는 중인 자원이 `abort`됩니다. 연 적이 없거나 이미 닫힌 자원에는 `abort`가 불리지 않습니다. Inspector에는 `abort`된 자원마다 `resource-transition`(`aborted`) 이벤트가 `model-disposed`보다 먼저 남습니다. |
| [`useMachine`](./api/useMachine.md) | 머신이 종료됩니다. |

덧붙여 알아 둘 것이 둘 있습니다.

- 여는 중인 Resource가 있는 채로 종료되면 `abort`가 `resource` 없이 한 번 불리고, 나중에 `open`이 자원을 돌려주면 그 자원으로 한 번 더 불립니다.
- 종료되는 동안 실행되는 Effect 정리 함수 안에서는 `useModel`의 `setInput`을 부를 수 있습니다. `useState`의 setter와 `useArrayState`의 `setAt`·`setAt.unsafe`는 불러도 아무 일도 일어나지 않습니다.

### 종료된 뒤에 쓰면 일어나는 일

| 남은 것 | 종료된 뒤에 쓰면 |
| --- | --- |
| `useState`·`useLabelState`의 setter, `useArrayState`의 `setAt`, `useReducer`의 `dispatch` | 아무 일도 일어나지 않습니다. `setAt`은 인자 개수와 경로 형식 검사만 그대로 합니다. `setAt.unsafe`는 검사 없이 함수를 실행하지 않습니다. |
| `useSnapshot`의 `publish` | 아무 일도 일어나지 않습니다. |
| `useCallback`으로 만든 함수 | 함수가 그대로 실행됩니다. 그 안에서 쓰는 것은 이 표의 다른 줄을 따릅니다. |
| instance의 Signal | 오류가 납니다. `instance.increment`처럼 이름을 읽기만 해도 오류가 납니다. |
| `usePort`로 꺼낸 Signal·Slot | 오류가 납니다. |
| `useModel`의 `setInput` | 오류가 납니다. |
| `useMutable`의 handle | 오류가 납니다. |
| `useFuture`의 Future, `useResource`의 controller, `useMachine`의 머신 | 오류가 납니다. |
| `useConnect`가 반환한 연결 해제 함수 | 오류가 납니다. 연결한 상대가 종료되어 이미 끊긴 연결이어도 마찬가지입니다. |
| `getSnapshot`·`subscribe`와 그 반환 함수 | 새로 부를 때는 그 id를 쓰는 Model이 더 없으면 오류가 납니다. 미리 받아 둔 반환 함수는 당시 마지막 Model이 종료되면 닫혀, 같은 id의 새 Model이 생겨도 계속 오류가 납니다(`subscribe(id)(listener)`의 구독 해제 함수는 예외 없이 동작합니다). |

종료된 instance를 `useModel`·`usePort`·[`getInterface`](./api/getInterface.md)에 넘기는 것도 오류가 납니다.

## React를 아는 독자에게

Behavon은 React와 이름이 같은 Hook에서는 React의 규칙을 따릅니다. Effect 정리 함수는 React에서처럼 다음 실행 전과 종료될 때 실행됩니다.

달라지는 것은 언제 종료되느냐입니다. React 컴포넌트는 화면에서 제거될 때 끝나지만, Model instance는 화면에 속하지 않으므로 `dispose()`를 불러야 종료됩니다.

이 문서에 나온 것 가운데 `useEffect`, `useSyncExternalStore`, `useState`, `useReducer`, `useMemo`, `useCallback`은 React에도 있는 Hook입니다. 나머지는 Behavon에만 있고, 종료될 때 어떻게 되는지는 이 문서에 적힌 규칙을 따릅니다.

아래 표는 React와 이름이 같은 Hook만 견줍니다. React 쪽 설명은 [react.dev](https://react.dev/reference/react)의 문서를 따랐습니다.

| | React 컴포넌트 | Behavon Model |
| --- | --- | --- |
| 끝나는 때 | 컴포넌트가 화면에서 제거될 때입니다. React가 정합니다. | `dispose()`를 부를 때, 또는 오류가 났을 때입니다. `dispose()`는 만든 코드가 부릅니다. |
| `useEffect` 정리 함수 | dependency가 바뀌어 다시 실행되기 전과, 컴포넌트가 제거된 뒤에 실행됩니다. | 같습니다. 다시 실행되기 전과 Model이 종료될 때 실행됩니다. |
| `useSyncExternalStore` 구독 | `subscribe`가 반환한 함수로 해제합니다. | 같습니다. Model이 종료될 때 해제합니다. |
| 개발 모드 | Strict Mode에서는 Effect를 처음에 한 번 더 실행하고 정리합니다. | 한 번만 실행합니다. |
