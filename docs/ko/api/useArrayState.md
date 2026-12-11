# `useArrayState(initial)`

1차원이나 다차원 배열을 state로 두고, 인덱스 경로로 원하는 자리만 바꾸며 이번 평가에서 어느 경로가 바뀌었는지(`dirty`) 함께 받습니다. 행렬·격자·계층 배열에서 바뀐 부분만 골라 계산하거나 바깥에 반영할 때 씁니다.

```ts
function useArrayState<State extends ArrayStateContainer>(
  initial: State | (() => State),
): readonly [
  state: ReadonlyArrays<State>,
  setAt: ArrayStateSetter<State>,
  dirty: ArrayStateDirty,
]

interface ArrayStateDirty {
  readonly isInitial: boolean
  readonly isEmpty: boolean
  has(...path: readonly number[]): boolean
  indices(...prefix: readonly number[]): readonly number[]
  lengthChanged(...prefix: readonly number[]): boolean
}

type ArrayStateUpdate<Value> = ReadonlyArrays<Value> | ((previous: ReadonlyArrays<Value>) => ReadonlyArrays<Value>)

interface ArrayStateSetter<State> {
  // 경로 길이(0~6)마다 오버로드가 있어, 그 자리의 원소 타입으로 update를 검사합니다.
  (path: readonly [], update: ArrayStateUpdate<State>): void
  <const I0 extends number>(path: readonly [I0], update: ArrayStateUpdate<State[I0]>): void
  // ... [I0, I1]부터 [I0, ..., I5]까지 같은 꼴
  // 7단계 이상은 update를 검사하지 않습니다.
  (path: readonly [number, number, number, number, number, number, number, ...number[]], update: unknown): void
  // 길이가 정해지지 않은 readonly number[] 경로는 어느 오버로드에도 맞지 않습니다.
  unsafe(update: (refs: ArrayStateUnsafeRefs<State>) => ArrayStateUnsafeRefs<State>): void
}

interface ArrayStateUnsafeRefs<State> {
  array: WritableArrays<State>
  dirty: ArrayStateUnsafeDirty
}

interface ArrayStateUnsafeDirty extends ArrayStateDirty {
  mark(...path: readonly number[]): void
  unmark(...path: readonly number[]): void
}
```

## 인자

- `initial`은 필수입니다. 일반 배열, 지원하는 TypedArray 또는 첫 평가에서 이를 반환하는 함수를 넘깁니다. 하위 배열은 길이가 서로 달라도 됩니다. 위 시그니처에서 `ArrayStateContainer`는 지원하는 컨테이너를 묶어 표시한 타입입니다.

## 반환값

- `state`: 현재 배열 상태. 타입에서 배열 계층은 모두 `readonly`입니다. 직접 고치지 않고 `setAt`으로만 바꿉니다. 바뀌지 않은 하위 배열과 원소는 이전 평가와 같은 참조(`Object.is`)를 유지합니다. [`setAt.unsafe`](#setatunsafe-배열을-제자리에서-고치기)는 예외입니다. 받은 배열을 그 자리에서 고치므로 바뀐 배열도 참조가 그대로이고, 바뀌었는지는 `dirty`로만 알 수 있습니다.
- `setAt(path, next)` / `setAt(path, previous => next)`: 지정한 인덱스 경로의 값을 바꿉니다. 항상 같은 함수입니다.
  - `setAt([1], 10)`: `state[1]`을 바꿉니다.
  - `setAt([0, 2, 1], n => n + 1)`: `state[0][2][1]`을 이전 값 기준으로 바꿉니다.
  - `setAt([], nextArray)`: 배열 전체를 바꿉니다.
  - 배열의 길이를 늘이거나 줄일 때는 그 배열의 경로에서 새 배열을 돌려줍니다(예: `setAt([0], row => [...row, newItem])`, `setAt([0], row => row.slice(0, -1))`).
- `setAt.unsafe(({ array, dirty }) => ({ array, dirty }))`: 배열을 복사 없이 그 자리에서 고치고, 바꾼 자리를 직접 적습니다. 아래 [`setAt.unsafe`](#setatunsafe-배열을-제자리에서-고치기) 절에 적었습니다. `ArrayStateSetter` 타입에 이 멤버가 있으므로, 직접 만든 함수를 `ArrayStateSetter` 타입으로 쓰던 코드(테스트 대역 등)는 `unsafe`가 없으면 타입 오류가 됩니다.
- `dirty`: 직전 확정 이후 이번 평가까지 바뀐 경로를 알려 주는 읽기 전용 객체입니다. 여러 번 읽어도 비워지지 않습니다.

| 멤버 | 하는 일 |
| --- | --- |
| `isInitial` | Model이 처음 만들어지는 첫 확정 전 평가에서만 `true`이고, 그 뒤에는 `false`입니다. |
| `isEmpty` | 바뀐 경로와 길이 변화가 하나도 없으면 `true`입니다(`!dirty.has()`와 같습니다). |
| `has(...path)` | 그 경로 자체나 그 아래에 바뀐 것이 있으면 `true`입니다. 인자 없이 `dirty.has()`로 부르면 배열 전체에 변경이 있는지 알려 줍니다. 지금 `state`에 없는 인덱스나 음수·소수를 넘기면 오류 없이 `false`입니다. |
| `indices(...prefix)` | 그 경로 바로 아래에서 바뀐 자식 인덱스들을 중복 없이 오름차순(`0, 1, 2, ...`)으로 돌려줍니다. 단말 원소이거나 범위 밖 경로면 빈 배열 `[]`입니다. |
| `lengthChanged(...prefix)` | 그 경로의 배열만 `setAt`으로 직접 바꿨으면 길이가 직전 확정 때와 달라졌을 때만 `true`입니다. 처음 평가의 배열과, 상위 배열이 교체되면서 참조가 새로워진 하위 배열(`setAt([], rows => [[9, 9], rows[1]])`의 `rows[0]`)은 길이가 같아도 `true`입니다. |

## 동작

- `setAt`을 부르면 변경이 쌓이고, Model은 다음 microtask에 한 번 다시 평가됩니다. 여러 번 부르면 부른 순서대로 적용됩니다. 함수를 배열 원소 값으로 넣으려면 `useState`처럼 `setAt([i], () => fn)`으로 감쌉니다.
- 같은 경로를 여러 번 바꿔 결국 직전 확정값과 `Object.is`로 같아지면 그 경로는 `dirty`에 들지 않고 이전 배열 참조도 그대로 복원됩니다. 그 평가에서 바뀐 것이 이 배열뿐이고 모든 변경이 제자리로 돌아왔으면 그 평가는 확정되지 않고 Effect도 실행되지 않습니다. 같은 평가에서 다른 state나 input도 바뀌었으면 확정되고, 이 배열의 `dirty`는 비어 있습니다.
- 받은 배열을 그대로 돌려준 갱신(`setAt([], rows => rows)`, `setAt([r], row => row)`, 그 자리에 아직 확정된 배열이 있을 때 그 배열을 값으로 넘긴 `setAt([], state)`)은 교체가 아닙니다. 같은 묶음의 다른 변경이 `dirty`에 남기는 범위를 넓히지 않고, 제자리로 돌아온 변경의 복원을 막지 않습니다.
- 배열 경로를 새 배열로 바꿨을 때(`setAt([0], row => [...row, item])` 등)는 그 깊이 1단계의 원소들을 직전 확정 배열과 `Object.is`로 견주어, 그대로인 형제 원소는 건너뛰고 새로 붙거나 바뀐 인덱스만 `dirty`에 넣습니다. 줄어든 배열(`row.slice(0, -1)`)에서 사라진 인덱스는 `dirty.indices`에 나오지 않고 `dirty.has(0)`과 `dirty.lengthChanged(0)`이 `true`가 됩니다. 교체한 배열 안에서 참조가 달라진 하위 배열은 그 안을 더 견주지 않고 전체가 바뀐 것으로 봅니다. 그래서 그 하위 경로의 `dirty.indices`는 전체 인덱스를 돌려주고 `dirty.lengthChanged`는 길이가 같아도 `true`입니다.
- 처음 평가(`isInitial === true`)에서는 모든 유효 경로에 대해 `dirty.has(...)`가 `true`이고 `dirty.indices(...prefix)`가 그 배열의 전체 인덱스(`0 .. length - 1`)를 돌려줍니다. 그래서 처음 전체 계산과 그 뒤의 부분 계산을 같은 반복문으로 적을 수 있습니다.
- 이번 평가가 확정되면 `dirty`는 비워집니다. 다른 state나 input 때문에 다시 평가됐고 배열 변경이 없었다면 `dirty.isEmpty`는 `true`입니다. 배열이 바뀐 직후 다른 state 때문에 다시 평가되면 `dirty`가 비어 있는 상수 객체로 바뀌므로 `[dirty, state]`에 의존하는 Effect가 `dirty.isEmpty === true` 상태로 한 번 더 실행될 수 있습니다(그 뒤부터는 다시 실행되지 않습니다). `dirty.indices()`만 도는 코드는 빈 배열이라 아무 일도 하지 않으며, 배열 값 자체의 수명만 따르는 정리(cleanup) 작업은 `[state]`에만 의존하도록 나누어 적습니다.
- 경로의 각 인덱스는 `0` 이상의 안전 정수여야 하며, 아닌 값을 `setAt`에 넘기면 부른 자리에서 바로 오류입니다. 평가 중에 변경을 순서대로 적용할 때 경로 중간이 배열이 아니거나 `index >= length`이면 그 평가는 확정되지 않고 오류로 Model이 종료됩니다. 같은 묶음 안에서 앞선 `setAt`으로 배열을 늘린 뒤 이어진 `setAt`으로 그 새 인덱스를 바꾸는 것은 됩니다.
- Model 본문에서 자기 `setAt`을 부르면 그 자리에서 다시 평가하며(25번을 넘기면 오류), 이때 `dirty`는 직전 시도가 아니라 **직전 확정 상태로부터 누적된 차이**를 유지합니다.
- [`transaction.run` 또는 `transaction.atomic`](./transaction.md) 안에서 부른 `setAt`은 transaction에 담기지 않고 끝난 뒤 따로 적용됩니다. 개발 모드에서는 경고를 출력합니다.
- 종료된 Model의 `setAt`을 부르면 인자 개수와 경로 형식은 그대로 검사하고(틀리면 오류), 통과하면 아무 일도 일어나지 않습니다. 다른 Model이 평가되는 도중에 부르는 것은 종료 여부와 관계없이 오류입니다.

## 한 번에 여러 번 바꿀 때

**앞선 변경에 이어서 계산하려면 매번 함수형 갱신을 사용하세요.** 같은 핸들러에서 `setAt`을 호출해도 이미 읽은 `state`는 그대로입니다. 일반 값은 호출할 때 계산한 값으로 해당 경로를 교체합니다. 함수의 `prev`는 앞선 변경을 반영한 그 경로의 값입니다.

각 행은 `state = [0, 0]`에서 따로 시작하며 두 호출은 같은 핸들러에서 실행합니다.

| 첫 호출 | 다음 호출 | 평가 후 배열 |
| --- | --- | --- |
| `setAt([0], n => n + 1)` | `setAt([0], state[0] + 5)` | `[5, 0]` |
| `setAt([0], state[0] + 5)` | `setAt([0], n => n + 1)` | `[6, 0]` |
| `setAt([0], n => n + 1)` | `setAt([0], n => n + 5)` | `[6, 0]` |

첫 행에서 두 번째 호출이 넘기는 값은 이미 `0 + 5`로 정해져 앞서 계산한 `1`을 덮어씁니다. 두 증가분을 모두 반영하려면 세 번째 행처럼 작성하세요.

교체 범위도 확인하세요. `setAt([1], n => n + 1)` 뒤에 `setAt([], [5, 0])`을 호출하면 배열 전체가 `[5, 0]`으로 교체됩니다. 첫 원소만 바꾸려면 `setAt([0], 5)`를 호출하세요. 그러면 `[5, 1]`이 됩니다.

## TypedArray 열 사용하기 (실험 기능)

각도를 저장하려면 Model에서 `const [angles, setAngle, dirty] = Behavon.useArrayState(() => new Float32Array(100))`을 호출합니다. Signal 처리기에서 `setAngle([3], previous => previous + 1)`을 실행하면 값이 바뀐 위치가 `dirty.indices()`에 나타납니다. 일반 배열 안에 TypedArray 행을 넣을 수도 있습니다. 이때 `setAt([2, 3], 7)`은 세 번째 행의 네 번째 원소를 갱신합니다.

- 현재 실행 영역에서 만든 표준 TypedArray와 분리되지 않은 고정 길이 ArrayBuffer를 사용합니다. DataView, Node Buffer 같은 하위 클래스, 공유 버퍼 및 크기 조절이 가능한 버퍼는 지원 범위 밖입니다. 일반 숫자 열에는 number를, BigInt 열에는 bigint를 씁니다.
- **기존 중첩 값과의 호환성** — 일반 배열 안의 미지원 뷰는 기존처럼 하나의 값으로 교체할 수 있습니다. 지원하는 TypedArray 행은 이제 하위 배열로 취급합니다. 행을 종류와 내용이 같은 새 뷰로 직접 교체하면 이전 참조가 유지됩니다. 행의 배열 종류가 바뀌면 해당 행 전체가 변경으로 표시됩니다.
- 루트 배열 종류는 유지해야 합니다. Float32Array의 길이를 바꾸려면 다른 Float32Array를 `setAngle([], replacement)`로 넘깁니다. 인덱스에 쓰면 저장 형식에 맞게 변환한 값을 비교합니다. Uint8Array에서 0인 위치에 256을 쓰면 0이 저장되어 그 위치는 변경으로 기록되지 않습니다. Float32Array에서는 반올림이 일어날 수 있습니다.
- 복사가 필요한 첫 쓰기에서 해당 뷰 전체를 복제합니다. 원본의 시작 오프셋이 있더라도 뷰 범위만 복사하며, 새 버퍼의 시작 오프셋은 0입니다. 같은 평가의 후속 쓰기는 내부 복사본을 재사용할 수 있습니다. 열이 크면 한 원소만 바뀌어도 열 전체의 복사 비용이 들 수 있습니다.
- 전달하거나 반환받은 뷰와 버퍼, 같은 메모리를 가리키는 다른 뷰, 갱신 함수 인자는 읽기 전용으로 취급합니다. Hook은 모든 입력을 방어적으로 복사하거나 버퍼를 동결하지 않습니다. 직접 수정하거나 버퍼를 이전·분리하면 과거 스냅샷이 손상되고 변경 추적을 우회할 수 있습니다. 교체할 값을 직접 편집하려면 `slice()`로 독립된 복사본을 만듭니다. `subarray()`는 메모리를 공유합니다.
- TypeScript는 반환된 뷰의 인덱스 대입과 직접 수정 메서드를 제한합니다. 내장 메서드가 콜백에 전달하는 뷰는 수정 가능할 수 있으므로 이 경우에도 읽기 전용으로 취급합니다.

## `setAt.unsafe`: 배열을 제자리에서 고치기

큰 배열의 많은 칸을 한 번에 바꿀 때 쓰는 경로입니다. `setAt`은 쓰기 전에 배열을 복사하고 확정 때 이전 값과 견줘 `dirty`를 만듭니다. `setAt.unsafe`는 둘 다 하지 않습니다. 넘긴 함수가 지금의 배열과 기록 객체를 레퍼런스로 받아, 배열에 직접 쓰고 바꾼 자리를 직접 적은 뒤 둘을 그대로 돌려줍니다.

```ts
setAt.unsafe(({ array, dirty }) => {
  array[r][c] = value
  dirty.mark(r, c)
  return { array, dirty }
})
```

라이브러리는 이 경로를 위해 복사·비교·검사를 하지 않습니다. 쓴 값과 적은 기록이 맞는지는 부르는 쪽의 책임입니다. 배열을 직접 고치는 것은 속도를 위한 방편이므로, 복사 비용이 실제로 문제가 되는 곳에서만 씁니다.

**실행 시점** — `setAt`과 같습니다. 부르면 쌓였다가 다음 평가에서 다른 `setAt` 호출들과 섞여 부른 순서대로 실행됩니다. Model 본문에서 부르면 그 자리에서 다시 평가하고, [`transaction.run` 또는 `transaction.atomic`](./transaction.md) 안에서 부르면 transaction에 담기지 않고 끝난 뒤 실행되며(개발 모드 경고), 종료된 Model에서는 함수를 실행하지 않고, 다른 Model이 평가되는 도중에 부르면 오류입니다. `setAt.unsafe`는 인자를 검사하지 않습니다.

**함수가 받는 것과 돌려주는 것**

- `array`: 그 순서까지 반영된 배열입니다. 타입에서 `readonly`가 벗겨져 있습니다. 앞선 `setAt`이 없으면 확정된 배열 그 자체이고, `useArrayState`에 초기값으로 넘긴 배열도 복사되지 않으므로 그 배열 객체가 바뀝니다.
- `dirty`: 이 평가의 기록입니다. `ArrayStateDirty`의 읽는 멤버에 `mark(...path)`와 `unmark(...path)`가 더해져 있습니다. 함수 안에서 읽으면 부르는 쪽이 `mark`한 것만 나옵니다. 같은 묶음의 `setAt`이 바꾼 자리는 들어 있지 않고, `isInitial`은 항상 `false`입니다.
- 돌려준 `array`가 state가 되고 돌려준 `dirty`가 기록이 됩니다. 받은 것과 같은지는 확인하지 않습니다. 배열이 아닌 것을 돌려주면(아무것도 돌려주지 않거나 Promise를 돌려준 경우 포함) `setAt([], previous => next)`와 같은 오류로 Model이 종료됩니다.

**`mark`와 `unmark`** — 경로는 기존 `dirty`와 같이 인덱스를 차례로 나열하고, 읽히는 것도 기존 `dirty`와 같습니다. 배열인 자리를 적으면 그 아래 전부가 바뀐 것으로 읽힙니다.

| 적은 것 | 읽히는 것 |
| --- | --- |
| `dirty.mark(r, c)` (칸) | `has(r, c)`와 `has(r)`이 `true`, `indices(r)`에 `c`, `indices()`에 `r`. `lengthChanged(r)`은 `false` |
| `dirty.mark(r)` (배열인 자리) | 그 배열과 그 아래 전부가 바뀌었다는 뜻입니다. `setAt([r], 새_배열)`로 교체했을 때와 같게 읽힙니다. `has(r)`과 `lengthChanged(r)`이 `true`, `indices()`에 `r`. `indices(r)`은 그 배열의 모든 인덱스이고 `has(r, c)`는 모든 칸에서 `true` |
| `dirty.mark()` (루트) | 배열 전체가 바뀌었다는 뜻입니다. `lengthChanged()`와 `has()`가 `true`, `indices()`는 루트의 모든 인덱스이고 그 아래 모든 자리가 바뀐 것으로 읽힘 |

- 길이를 바꿀 수 있습니다(`push`, `pop`, `length` 대입). 길이를 바꾼 배열의 경로를 `mark`합니다(`array[r].push(x)` 뒤 `dirty.mark(r)`). 그 배열의 모든 칸이 바뀐 것으로 읽히며, `setAt`으로 길이가 다른 배열로 교체했을 때와 같습니다. TypedArray는 길이를 제자리에서 바꿀 수 없으므로 지금처럼 `setAt([], 새_뷰)`를 씁니다.
- `unmark`는 같은 경로로 `mark`한 것만 지웁니다. `r`과 `(r, c)`는 다른 경로입니다. `mark(r)` 뒤 `unmark(r, c)`는 아무것도 지우지 않으므로 `(r, c)`는 `r` 아래의 칸으로서 계속 바뀐 것으로 읽힙니다. `mark(r, c)` 뒤 `unmark(r)`도 아무것도 지우지 않습니다. 같은 묶음의 `setAt`이 바꾼 자리도 `unmark`로 지워지지 않습니다.
- `mark`한 경로를 `unmark`하면 그 경로는 바뀌지 않은 것입니다. 그 위의 배열 경로가 `mark`되어 있으면 그 아래 전부가 바뀐 것이므로 계속 바뀐 것으로 읽힙니다. 배열에 쓴 값은 되돌려지지 않으므로, 값을 원래대로 돌려놓는 것은 부르는 쪽의 일입니다.
- `mark`와 `unmark`의 인자는 검사하지 않습니다. 지금 배열에 없는 자리(범위 밖, 음수, 소수, 숫자가 아닌 것, 길이를 줄여 사라진 인덱스, 중간이 배열이 아닌 경로)로 적은 것은 기존 `dirty`와 같이 읽히지 않습니다. `has`는 `false`이고 `indices`에 나오지 않습니다.
- 함수가 끝난 뒤 그 `dirty`로 `mark`·`unmark`를 부르는 것을 막지 않습니다. 그 평가의 기록에 그대로 적히고, 그 평가의 `dirty`를 들고 있는 쪽이 나중에 읽으면 적힌 대로 읽힙니다. 다시 평가를 일으키지는 않습니다.

**바뀌었는지는 `dirty`로만 판단합니다** — 이 경로에서는 배열의 참조가 그대로이므로, 바뀌었는지는 참조가 아니라 `mark`한 것으로 정해지고 `dirty`를 읽어야 알 수 있습니다.

- `mark`한 것이 있으면 그 평가는 확정되고, Hook이 돌려주는 `dirty`에서 `mark`한 경로가 읽힙니다. 같은 묶음에 `setAt`도 있었으면 `setAt`의 변경과 함께 읽힙니다.
- `mark`한 것이 없으면 값을 썼더라도 바뀌지 않은 것입니다. 다른 state나 input이 바뀌지 않았으면 그 평가는 확정되지 않고 Effect도 실행되지 않습니다. 함수는 이미 실행된 것이므로 다시 실행되지 않습니다. 다른 변경 때문에 확정됐으면 그 평가의 `dirty`는 새 객체이고 `isEmpty`가 `true`입니다.
- 변경에 반응해야 하는 `useEffect`·`useMemo`·`useCallback`은 `dirty`를 의존성에 둡니다(`[dirty, state]`). `mark`한 것이 있는 평가의 `dirty`는 새 객체이므로 그 Hook이 실행됩니다.
- 배열만 보는 곳은 반응하지 않습니다. 배열의 참조가 같기 때문입니다. `[state]`나 `[state[r]]`만 의존성에 둔 `useEffect`·`useMemo`·`useCallback`, 그 배열만 결과값으로 받는 관찰 Model, `setInput(state)`으로 그 배열만 입력값으로 받는 Model, `publish(state)`로 그 배열만 받는 Snapshot 구독자와 그것을 읽는 `useSyncExternalStore`가 해당합니다.
- 다른 Model이 변경을 알아야 하면 `dirty`를 배열과 함께 넘깁니다. 예를 들어 `useMemo(() => ({ rows: state, dirty }), [dirty, state])`를 결과값으로 돌려주면 `mark`가 있을 때 결과값이 새 객체가 되어 관찰하는 Model이 다시 평가되고, 그 Model은 받은 `dirty`로 어느 칸이 바뀌었는지 읽습니다.
- 첫 확정 전의 평가에서 실행되면 배열은 바뀌고, 그 평가의 `dirty`는 `mark`와 관계없이 `isInitial`이며 전부 바뀐 것으로 읽힙니다.

**알아 둘 결과** — 모두 복사와 비교를 하지 않는 데서 나오며 라이브러리가 막지 않습니다.

- 이전 값을 들고 있는 모든 곳이 새 값을 봅니다. Effect의 클로저와 정리 함수(`[state]`에만 의존하는 정리 작업 포함), 관찰 Model이 받은 결과값, Snapshot 구독자가 받은 배열이 해당합니다. Inspector의 `model-committed` 이벤트는 `previousOutput`과 `output`이 같은 내용으로 기록됩니다.
- 초기값으로 넘긴 배열이 바뀝니다. 모듈 상수나 여러 Model이 함께 쓰는 배열을 초기값으로 넘겼으면 서로의 값이 바뀝니다.
- 같은 하위 배열이 두 자리에 들어 있으면 한 자리에 쓴 값이 다른 자리에도 나타납니다. `mark`는 적은 경로에만 남습니다.
- 동결한 배열(`Object.freeze`)에 쓰면 그 자리에서 `TypeError`가 나고 Model이 종료됩니다.
- 함수가 도중에 던지면 그때까지 쓴 값은 배열에 남고 Model은 종료됩니다.
- `mark`하지 않은 쓰기는 전달되지 않고, 값을 바꾸지 않고 `mark`한 경로는 바뀐 것으로 전달됩니다. `Uint8Array`의 0인 칸에 256을 쓰면 값은 0 그대로지만 `mark`했으면 바뀐 것입니다. 한 가지 경우에는 `mark` 없이도 전달됩니다. 같은 묶음에서 앞선 `setAt`이 복사해 둔 배열(루트와 그 경로 위의 배열)에 쓴 값은 `setAt`의 비교가 찾아냅니다. 이때 `dirty`에는 확정값과 실제로 달라진 칸만 나옵니다. `setAt([0, 0], 1)` 뒤에 함수가 `array[0][2] = 5`를 표시 없이 쓰면 `indices(0)`은 `[0, 2]`이고 `lengthChanged(0)`은 `false`입니다. 복사되지 않은 하위 배열에 쓴 값은 찾지 못합니다.
- 같은 묶음에서 `setAt`이 앞서 있으면 그 평가의 `state` 참조는 `setAt` 때문에 바뀝니다.
- 평가가 버려진 뒤 Model이 살아남으면 함수가 다음 평가에서 다시 실행됩니다. `setAt`의 함수형 갱신과 같은 동작이고, 합류한 `transaction.commit`이 다른 Model의 오류로 실패했을 때 일어납니다. `array[i] -= 1`처럼 지금 값에 기대는 쓰기는 두 번 반영될 수 있습니다. 그 함수를 Model 본문에서 부른 것이었으면 다시 실행되지 않고, 쓴 값은 남지만 `dirty`로는 전달되지 않습니다.
- 이전 평가의 `dirty`를 나중에 읽으면 기록은 그때 것이고, 경로가 배열에 있는지 보는 검사와 `state[i]`로 읽는 값은 지금 것입니다.
- 린트는 함수 안의 쓰기를 진단하지 않습니다.

**측정값** — Node 24.13.0, 운영 빌드(`dist/prod/index.js`), 한 기기에서 15회 중앙값입니다(마지막 줄은 5회). 호출부터 확정을 거쳐 Effect가 `dirty.indices`를 읽을 때까지의 시간입니다. 기기와 배열 모양에 따라 달라지므로 크기 비교의 참고로만 읽습니다.

| 조건 | `setAt.unsafe` | 기존 `setAt` |
| --- | --- | --- |
| 1차원 `Float32Array` 300,000칸 중 260,000칸 | 칸마다 `mark(k)` 3.88ms | 복사해서 `setAt([], 새_열)` 4.02ms, 칸마다 `setAt([k], 값)` 40.77ms |
| 2차원 10,000 × 30 중 260,000칸 | 행마다 `mark(r)` 2.45ms, 칸마다 `mark(r, c)` 7.27ms | `setAt([], 새_격자)` 6.40ms, 행마다 `setAt([r], 새_행)` 11.19ms, 칸마다 `setAt([r, c], 값)` 53.64ms |
| 2차원 10,000 × 30 중 1,000개 행의 한 칸씩 | 칸마다 `mark(r, c)` 0.79ms | `setAt([], 새_격자)` 0.63ms(바꾼 행의 30,000칸이 바뀐 것으로 읽힘), 칸마다 `setAt([r, c], 값)` 1.16ms |
| 2차원 10,000 × 10,000 모든 칸 | 행마다 `mark(r)` 9.89ms, `mark()` 한 번 11.02ms | `setAt([], 새_격자)` 37.38ms |

- 기존 `setAt` 열의 값 가운데 `setAt([], 새_열)`, `setAt([k], 값)`, `setAt([r], 새_행)`, `setAt([r, c], 값)` 넷은 변경 기록을 비트로 바꾼 뒤 같은 기기에서 다시 잰 값입니다. 바꾸기 전에는 같은 날 같은 기기에서 18.77ms, 111.21ms, 14.99ms, 108.90ms였습니다.
- 큰 배열을 통째로 복사하던 자리에서 차이가 큽니다. 행이 짧은 2차원에서 칸마다 `mark`하면 격자를 새로 만들어 교체하는 것보다 느립니다. 행의 대부분을 바꿨으면 행을 `mark`합니다.
- `mark(r)`과 `setAt`의 행 교체는 그 행의 모든 칸을 바뀐 것으로 알립니다. 바뀐 칸만 알려야 하면 칸을 `mark`합니다.
- 아주 긴 단일 축 배열(예: 길이 300,000)에서 인덱스 32 이상의 칸을 일반 `setAt`으로 몇 칸만 바꿀 때는 배열 길이에 맞춘 변경 비트셋(`Uint32Array`, 300,000칸 기준 약 37.5KB)을 할당·순회하는 작은 고정 비용(묶음당 약 0.05~0.10ms)이 있습니다. 긴 열에서 소수 칸만 고빈도로 갱신한다면 `setAt.unsafe`의 `mark(k)`를 쓰거나 2차원 청크(예: `10,000 × 30`)로 나눕니다.

이 절의 내용은 위 "반환값"과 "동작", "TypedArray 열 사용하기"에 적은 `setAt`의 설명(직접 고치지 않는다, 바뀌지 않은 참조는 유지되고 제자리로 돌아오면 복원된다, 뷰와 버퍼는 읽기 전용으로 취급한다, 길이는 새 배열을 돌려줘서 바꾼다)에 대한 예외입니다. `setAt`의 동작은 바뀌지 않았습니다.

## 다른 Model과 연결할 때

상위 배열을 가진 Model `N`(길이 `n`)과 하위 2차원 배열을 가진 Model `M`(`n × m`)을 나누고 각각의 뷰는 자기 Model만 보게 할 때는, 관계의 성격에 따라 두 가지 모양 중 하나를 고릅니다.

- **계층 투영·제어 구조 ([`useModel`](./useModel.md))**: `N`이 `M`을 `useModel`로 관찰합니다. `N`은 `M`의 계산과 관계있는 변경일 때만 `setInput`을 불러 하향 전달을 제어하고, `M`은 집계 결과를 반환값으로 내놓습니다. 집계값이 이전과 `Object.is`로 같으면 `N`은 다시 평가되지 않습니다. 상하 차원 계층이 뚜렷하고 재계산 범위를 엄격히 통제해야 할 때 알맞습니다.
- **이벤트 반응 배선 구조 ([`useConnect`](./useConnect.md))**: 바깥 배선 Model이 두 Model의 Signal과 Slot을 `useConnect`로 잇습니다. 확정 뒤 [`useEffect`](./useEffect.md)에서 `dirty` 경로만 추려 묶음 Signal로 알리고, 받는 쪽 Slot이 `setAt`을 부릅니다. 상하 위계가 없는 다대다 연결이나 바깥에서 반응 규칙을 덧붙여야 할 때 알맞지만, 연쇄 평가와 멈추는 조건을 직접 챙겨야 합니다.

| 기준 | `useModel` (계층 투영) | `useConnect` (이벤트 배선) |
| --- | --- | --- |
| 재계산 차단 | `setInput` 호출 제어 및 결과값이 같을 때 자동 차단 | Signal이 불리면 Slot이 바로 실행되므로 직접 조건을 둠 |
| 평가 비용과 연쇄 | 상향 읽기에 `N` 쪽 상태 중복 저장이나 핑퐁 없음 | 받는 쪽 Slot이 `setAt`을 불러 상태를 따로 갱신함 |
| 연결 모양 | 한 대상을 하나의 상위 Model만 관찰(비순환 트리) | 여러 Model을 다대다로 연결 가능 |
| 해제(`dispose`) 순서 | 관찰하는 쪽(`N`) 먼저, 대상(`M`) 나중 | 순서 제약 없음 |

## 예제

```ts
import Behavon, { type Model, type Signal } from "behavon"

const dirtyLog = Behavon.createId(Behavon.SnapshotType<readonly string[]>())

interface MatrixPort {
  add: Signal<[row: number, col: number, delta: number]>
  appendRow: Signal<[row: readonly number[]]>
}

const matrixPort = Behavon.createPort<MatrixPort>({
  add: Behavon.SignalType(),
  appendRow: Behavon.SignalType(),
})

const Matrix: Model<undefined, readonly (readonly number[])[], MatrixPort> = () => {
  const [grid, setAt, dirty] = Behavon.useArrayState<readonly (readonly number[])[]>([
    [1, 2],
    [3, 4],
  ])
  const [, publish] = Behavon.useSnapshot(dirtyLog)

  Behavon.useEffect(() => {
    const entries: string[] = []
    for (const r of dirty.indices()) {
      for (const c of dirty.indices(r)) {
        entries.push(`(${r},${c})=${grid[r][c]}`)
      }
    }
    publish(entries)
  }, [dirty, grid, publish])

  const add = Behavon.useCallback((row: number, col: number, delta: number) => {
    setAt([row, col], n => n + delta)
  }, [setAt])
  Behavon.useSignal(matrixPort, "add", add)
  Behavon.useExport(matrixPort, "add")

  const appendRow = Behavon.useCallback((row: readonly number[]) => {
    setAt([], current => [...current, row])
  }, [setAt])
  Behavon.useSignal(matrixPort, "appendRow", appendRow)
  Behavon.useExport(matrixPort, "appendRow")

  return grid
}

const matrix = Behavon.createModel(Matrix, undefined)
// Behavon.getSnapshot(dirtyLog)(): ["(0,0)=1", "(0,1)=2", "(1,0)=3", "(1,1)=4"]

matrix.add(0, 1, 10)
// 다음 microtask 뒤: (0,1)만 dirty → ["(0,1)=12"] 발행, grid[1] 참조는 그대로 유지

matrix.appendRow([5, 6])
// 다음 microtask 뒤: 새로 붙은 2번 행만 dirty → ["(2,0)=5", "(2,1)=6"] 발행
```

## 예제: 두 Model의 계층 집계 (`useModel`)

`Cells`는 `n × m` 2차원 배열에서 `dirty.indices()`로 바뀐 행의 합계만 다시 구해 반환하고, `Groups`는 `n`개 그룹 이름을 관리하면서 그룹 개수가 바뀔 때만 `Cells`의 행 개수를 함께 조정합니다.

```ts
import Behavon, { type Model, type ModelInstance, type Signal } from "behavon"

interface CellsInput {
  readonly seq: number
  readonly rowCount: number
}

interface CellsPort {
  editCell: Signal<[row: number, col: number, value: number]>
}

const cellsPort = Behavon.createPort<CellsPort>({
  editCell: Behavon.SignalType(),
})

function sumRow(row: readonly number[]): number {
  let sum = 0
  for (const value of row) sum += value
  return sum
}

const Cells: Model<CellsInput, readonly number[], CellsPort> = (input) => {
  const [appliedSeq, setAppliedSeq] = Behavon.useState(input.seq)
  const [rows, setAt, dirty] = Behavon.useArrayState<readonly (readonly number[])[]>(() =>
    Array.from({ length: input.rowCount }, () => [0, 0]),
  )
  const [rowSums, setRowSums] = Behavon.useState<readonly number[]>(() => rows.map(sumRow))

  if (appliedSeq !== input.seq) {
    setAppliedSeq(input.seq)
    if (rows.length < input.rowCount) {
      const added = Array.from({ length: input.rowCount - rows.length }, () => [0, 0])
      setAt([], current => [...current, ...added])
    } else if (rows.length > input.rowCount) {
      setAt([], current => current.slice(0, input.rowCount))
    }
  }

  Behavon.useEffect(() => {
    if (dirty.isInitial || !dirty.has()) return
    setRowSums(previous => {
      const next = previous.slice(0, rows.length)
      for (const r of dirty.indices()) {
        next[r] = sumRow(rows[r])
      }
      return next.length === previous.length && next.every((v, i) => Object.is(v, previous[i]))
        ? previous
        : next
    })
  }, [dirty, rows, setRowSums])

  const editCell = Behavon.useCallback((row: number, col: number, value: number) => {
    setAt([row, col], value)
  }, [setAt])
  Behavon.useSignal(cellsPort, "editCell", editCell)
  Behavon.useExport(cellsPort, "editCell")

  return rowSums
}

interface GroupsPort {
  renameGroup: Signal<[row: number, title: string]>
  addGroup: Signal<[title: string]>
}

const groupsPort = Behavon.createPort<GroupsPort>({
  renameGroup: Behavon.SignalType(),
  addGroup: Behavon.SignalType(),
})

const Groups: Model<
  ModelInstance<CellsInput, readonly number[], CellsPort>,
  readonly string[],
  GroupsPort
> = (cellsModel) => {
  const [titles, setTitleAt] = Behavon.useArrayState(["A", "B"])
  const [rowSums, setCellsInput] = Behavon.useModel(cellsModel)

  // 이름 변경은 Cells와 무관하므로 setCellsInput을 부르지 않습니다(Cells 재평가 0회)
  const renameGroup = Behavon.useCallback((row: number, title: string) => {
    setTitleAt([row], title)
  }, [setTitleAt])
  Behavon.useSignal(groupsPort, "renameGroup", renameGroup)
  Behavon.useExport(groupsPort, "renameGroup")

  const addGroup = Behavon.useCallback((title: string) => {
    setCellsInput(prev => ({ seq: prev.seq + 1, rowCount: prev.rowCount + 1 }))
    setTitleAt([], current => [...current, title])
  }, [setCellsInput, setTitleAt])
  Behavon.useSignal(groupsPort, "addGroup", addGroup)
  Behavon.useExport(groupsPort, "addGroup")

  const summary = Behavon.useMemo(
    () => titles.map((title, i) => `${title}:${rowSums[i] ?? 0}`),
    [rowSums, titles],
  )

  return summary
}

const cells = Behavon.createModel(Cells, { seq: 0, rowCount: 2 })
const groups = Behavon.createModel(Groups, cells)
// groups 결과값: ["A:0", "B:0"]

cells.editCell(1, 0, 5)
// 다음 microtask 뒤: 1번 행만 다시 더해져 groups 결과값은 ["A:0", "B:5"]

groups.renameGroup(0, "Alpha")
// 다음 microtask 뒤: Cells는 다시 평가되지 않고 groups 결과값만 ["Alpha:0", "B:5"]

groups.addGroup("C")
// 다음 microtask 뒤: 2번 행이 함께 늘어나고 groups 결과값은 ["Alpha:0", "B:5", "C:0"]
```

## 예제: 제자리에서 고치기 (`setAt.unsafe`)

행 하나의 모든 칸을 복사 없이 바꾸고, 바꾼 칸을 `mark`로 적습니다.

```ts
import Behavon, { type Model, type ReadonlyArrays, type Signal } from "behavon"

const warmedCells = Behavon.createId(Behavon.SnapshotType<readonly string[]>())

interface HeatPort {
  warm: Signal<[row: number, amount: number]>
}

const heatPort = Behavon.createPort<HeatPort>({ warm: Behavon.SignalType() })

const Heat: Model<undefined, ReadonlyArrays<readonly Float32Array[]>, HeatPort> = () => {
  const [rows, setAt, dirty] = Behavon.useArrayState<readonly Float32Array[]>(() => [
    new Float32Array(3),
    new Float32Array(3),
  ])
  const [, publish] = Behavon.useSnapshot(warmedCells)

  Behavon.useEffect(() => {
    const entries: string[] = []
    for (const r of dirty.indices()) {
      for (const c of dirty.indices(r)) {
        entries.push(`(${r},${c})=${rows[r][c]}`)
      }
    }
    publish(entries)
  }, [dirty, publish, rows])

  const warm = Behavon.useCallback((row: number, amount: number) => {
    setAt.unsafe(({ array, dirty }) => {
      const cells = array[row]
      for (let c = 0; c < cells.length; c += 1) {
        cells[c] += amount
        dirty.mark(row, c)
      }
      return { array, dirty }
    })
  }, [setAt])
  Behavon.useSignal(heatPort, "warm", warm)
  Behavon.useExport(heatPort, "warm")

  return rows
}

const heat = Behavon.createModel(Heat, undefined)

heat.warm(1, 0.5)
// 다음 microtask 뒤: ["(1,0)=0.5", "(1,1)=0.5", "(1,2)=0.5"] 발행
// rows와 rows[1]의 참조는 그대로이고, [dirty, publish, rows] Effect는 mark한 것이 있어서 실행됨
```

## 예제: 이전 값으로 되돌리기

일반 `setAt`은 바꿀 경로의 배열을 복사한 뒤 복사본에 씁니다. 그래서 이전 평가에서 받은 배열은 그 뒤의 `setAt`으로 바뀌지 않습니다(`setAt.unsafe`는 예외입니다). 이전 배열의 참조를 하나 들고 있으면 그 배열로 되돌릴 수 있습니다.

배열 전체를 되돌릴 때는 보관해 둔 루트 배열을 `setAt([], saved)`로 넘깁니다. 상태는 보관한 배열 그 자체로 돌아갑니다. 이때 `dirty`는 칸 단위가 아니라 참조가 달라진 행 전체를 바뀐 것으로 알립니다.

```ts
import Behavon, { type ArrayStateDirty, type Model, type Signal } from "behavon"

type Grid = readonly (readonly number[])[]

const sheetChanges = Behavon.createId(Behavon.SnapshotType<readonly string[]>())

interface SheetPort {
  edit: Signal<[row: number, col: number, value: number]>
  save: Signal
  restore: Signal
}

const sheetPort = Behavon.createPort<SheetPort>({
  edit: Behavon.SignalType(),
  save: Behavon.SignalType(),
  restore: Behavon.SignalType(),
})

const Sheet: Model<undefined, Grid, SheetPort> = () => {
  const [grid, setAt, dirty] = Behavon.useArrayState<Grid>(() => [[1, 2], [3]])
  const saved = Behavon.useMutable<Grid>(grid)
  const [, publish] = Behavon.useSnapshot(sheetChanges)

  Behavon.useEffect(() => {
    publish(dirty.indices().map(r => `${r}:${dirty.indices(r).join(",")}`))
  }, [dirty, publish])

  const edit = Behavon.useCallback((row: number, col: number, value: number) => {
    setAt([row, col], value)
  }, [setAt])
  const save = Behavon.useCallback(() => saved.set(grid), [grid, saved])
  const restore = Behavon.useCallback(() => setAt([], saved.get()), [saved, setAt])
  Behavon.useSignal(sheetPort, "edit", edit)
  Behavon.useExport(sheetPort, "edit")
  Behavon.useSignal(sheetPort, "save", save)
  Behavon.useExport(sheetPort, "save")
  Behavon.useSignal(sheetPort, "restore", restore)
  Behavon.useExport(sheetPort, "restore")

  return grid
}

const sheet = Behavon.createModel(Sheet, undefined)
sheet.save()

sheet.edit(0, 1, 9)
await Promise.resolve()
// 결과값 [[1, 9], [3]], ["0:1"] 발행

sheet.restore()
await Promise.resolve()
// 보관한 배열 그 자체로 돌아와 결과값 [[1, 2], [3]]
// 0번 행은 참조가 바뀌었으므로 행 전체가 dirty → ["0:0,1"] 발행
```

칸 단위로 되돌리려면 `dirty`와 이전 배열로 바뀐 칸의 새 값(패치)과 옛 값(역패치)을 만들어 둡니다. 아래 `collectPatches`는 `dirty`가 알리는 경로만 따라 내려가며 둘을 모읍니다. 길이가 바뀐 배열은 배열째 하나의 패치가 됩니다. 되돌릴 때는 역패치를 `setAt(path, value)`로 차례로 적용합니다. 패치의 경로는 길이가 정해지지 않은 `readonly number[]`라서 `setAt`의 경로별 타입에 맞지 않으므로, 아래 `undo`는 `setAt`을 그 경로를 받는 함수 타입으로 바꿔 부릅니다. 패치는 호출 순서가 아니라 확정된 결과를 담으므로, 아래 `bump`처럼 일반 값과 함수형 갱신을 섞은 배치도 패치 하나가 됩니다.

```ts
interface ArrayPatch { readonly path: readonly number[]; readonly value: unknown }
const isContainer = (value: unknown): value is ArrayLike<unknown> =>
  Array.isArray(value) || (ArrayBuffer.isView(value) && !(value instanceof DataView))

function collectPatches(dirty: ArrayStateDirty, previous: unknown, next: unknown) {
  const patches: ArrayPatch[] = []
  const inverse: ArrayPatch[] = []
  const walk = (path: readonly number[], before: unknown, after: ArrayLike<unknown>): void => {
    if (before === after) throw new Error(`path [${path.join(",")}] was changed in place: no previous value`)
    if (!isContainer(before) || dirty.lengthChanged(...path)) {
      patches.push({ path, value: after })
      inverse.push({ path, value: before })
      return
    }
    for (const index of dirty.indices(...path)) {
      const child = after[index]
      if (isContainer(child)) walk([...path, index], before[index], child)
      else {
        patches.push({ path: [...path, index], value: child })
        inverse.push({ path: [...path, index], value: before[index] })
      }
    }
  }
  if (!dirty.isEmpty) walk([], previous, next as ArrayLike<unknown>)
  return { patches, inverse }
}

interface EditorPort {
  bump: Signal
  undo: Signal
}

const editorPort = Behavon.createPort<EditorPort>({
  bump: Behavon.SignalType(),
  undo: Behavon.SignalType(),
})

const Editor: Model<undefined, readonly number[], EditorPort> = () => {
  const [cells, setAt, dirty] = Behavon.useArrayState<readonly number[]>(() => [0, 0])
  const last = Behavon.useMutable<readonly number[]>(cells)
  const history = Behavon.useMutable<readonly (readonly ArrayPatch[])[]>([])
  const undoing = Behavon.useMutable(false)

  Behavon.useEffect(() => {
    if (!dirty.isInitial && !dirty.isEmpty && !undoing.get()) {
      history.set([...history.get(), collectPatches(dirty, last.get(), cells).inverse])
    }
    undoing.set(false)
    last.set(cells)
  }, [cells, dirty, history, last, undoing])

  const bump = Behavon.useCallback(() => {
    setAt([0], cells[0] + 5)
    setAt([0], n => n + 1)
  }, [cells, setAt])
  const undo = Behavon.useCallback(() => {
    const entries = history.get()
    if (entries.length === 0) return
    history.set(entries.slice(0, -1))
    undoing.set(true)
    const apply = setAt as unknown as (path: readonly number[], value: unknown) => void
    for (const patch of entries[entries.length - 1]) apply(patch.path, patch.value)
  }, [history, setAt, undoing])
  Behavon.useSignal(editorPort, "bump", bump)
  Behavon.useExport(editorPort, "bump")
  Behavon.useSignal(editorPort, "undo", undo)
  Behavon.useExport(editorPort, "undo")

  return cells
}

const editor = Behavon.createModel(Editor, undefined)

editor.bump()
await Promise.resolve()
// 결과값 [6, 0], 역패치 [{ path: [0], value: 0 }]가 history에 쌓임

editor.undo()
await Promise.resolve()
// 결과값 [0, 0]
```

**`setAt.unsafe`를 쓰는 배열에서는 이 역패치가 틀릴 수 있습니다.** 같은 배치에서 `setAt.unsafe` 뒤에 `setAt`이 오면, `unsafe`가 이전 배열을 제자리에서 고친 뒤 `setAt`이 그 배열을 복사합니다. 이전 배열과 새 배열의 참조가 달라 `collectPatches`는 제자리에서 바뀐 것을 알아채지 못하고, 오류 없이 틀린 역패치를 만듭니다. 예를 들어 확정값 `[1, 0, 0]`에서 한 배치에 `setAt.unsafe`로 `array[0] += 1`·`mark(0)`을 하고 이어서 `setAt([2], 7)`을 부르면, 역패치는 `[0] = 2`가 됩니다(맞는 값은 1). `setAt.unsafe`만 있는 배치는 참조가 같아 위의 오류가 납니다. `unsafe`로 고치는 배열을 되돌리려면 `unsafe` 함수 안에서 쓰기 전에 옛 값을 직접 적어 둡니다.

`setAt`은 transaction에 담기지 않으므로, 이렇게 만든 배열 되돌리기는 label state의 transaction과 한 번에 확정되지 않습니다.
