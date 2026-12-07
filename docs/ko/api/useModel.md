# `useModel(instance)`

다른 instance의 결과값을 읽고, 그 instance의 input을 바꾸는 함수를 함께 받습니다. 한 instance를 이렇게 관찰할 수 있는 Model은 한 번에 하나입니다.

```ts
function useModel<Input, Output>(
  instance: ModelInstance<Input, Output>,
): readonly [output: Output, setInput: StateSetter<Input>]
```

## 인자

- `instance`: [`createModel`](./createModel.md)이 반환한 instance.

## 반환값

- `output`: 대상이 마지막으로 확정한 결과값.
- `setInput(next)` / `setInput(previous => next)`: 대상의 input을 바꿉니다. 대상은 다음 microtask에 다시 평가됩니다. 대상이 같은 동안에는 같은 함수이고, 대상이 바뀌면 새 함수입니다.

## 동작

- 대상의 결과값이 바뀌면 이 Model도 다시 평가됩니다.
- 한 instance를 관찰할 수 있는 Model은 한 번에 하나입니다. 다른 Model이 관찰하고 있는 instance를 넘기거나, 한 Model에서 같은 instance를 두 번 넘기면 오류입니다. 여러 Model이 한 instance를 써야 하면 [`usePort`](./usePort.md)를 씁니다.
- 관찰하던 Model이 종료되거나 다른 instance를 관찰하게 되면, 원래의 instance는 다른 Model이 관찰할 수 있습니다. 다만 Model들이 다시 평가되는 동안에 그렇게 된 instance는, 그 평가가 모두 끝난 뒤에 관찰할 수 있습니다.
- `setInput`은 이 Model이 그 instance를 관찰하는 동안에만 부를 수 있습니다. 이 Model이 종료되거나 다른 instance를 관찰하게 된 뒤에 부르면 오류입니다. 그때 실행되는 Effect 정리 함수 안에서는 부를 수 있습니다.
- 대상을 소유하지 않습니다. 관찰을 그만둬도 대상은 살아 있고, 끝내려면 대상의 `dispose()`를 부릅니다.
- 대상이 종료되면 이 Model도 종료됩니다([오류와 종료](../core-concepts.md#오류와-종료)). 그 평가에서 다른 살아 있는 instance를 넘기면 종료되지 않습니다. `useModel`은 살아 있는 대상의 결과값을 읽는 것이고, 끝난 대상의 마지막 값을 계속 쓰거나 끝난 대상을 다시 쓰는 길은 두지 않았습니다. 그래서 둘을 함께 끝낼 때는 이 Model을 먼저 `dispose()`하고 대상을 나중에 `dispose()`합니다. 순서를 뒤집으면 이 Model은 `disposed during model observation` 오류로 종료되고, 그 오류가 보고됩니다. 조용히 사라지면 의도한 동반 종료인지 해제 순서를 잘못 쓴 것인지 가릴 수 없기 때문입니다.
- 자기 자신이나 서로를 관찰하는 순환은 오류입니다.

## 예제

```ts
function Counter(start: number): number {
  return start
}

const counter = Behavon.createModel(Counter, 0)

function Doubled(): number {
  const [count, setCount] = Behavon.useModel(counter)
  Behavon.useEffect(() => {
    if (count === 0) setCount(previous => previous + 1)
  }, [count, setCount])
  return count * 2
}

const doubled = Behavon.createModel(Doubled, undefined)
// counter의 결과값은 1, doubled의 결과값은 2가 됩니다
```

소유하지 않는데 왜 함께 끝나는지, 처음 구상이 왜 지금 형태로 바뀌었는지는 [useModel이 소유 관계가 아닌 이유](../../essays/why-usemodel-is-not-ownership.ko.md)에 적었습니다.
