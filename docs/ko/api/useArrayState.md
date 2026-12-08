# `useArrayState(initial)`

1차원이나 다차원 배열을 state로 두고, 인덱스 경로로 원하는 자리만 바꾸며 이번 평가에서 어느 경로가 바뀌었는지(`dirty`) 함께 받습니다. 행렬·격자·계층 배열에서 바뀐 부분만 골라 계산하거나 바깥에 반영할 때 씁니다.

```ts
function useArrayState<State extends readonly unknown[]>(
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
```

## 인자

- `initial`: 처음 배열. 생략할 수 없습니다. 함수를 넘기면 처음 한 번만 불러 그 결과를 쓰고, 결과가 배열이 아니면 오류입니다. 하위 배열들의 길이는 서로 달라도 됩니다.

## 반환값

- `state`: 현재 배열 상태. 타입에서 배열 계층은 모두 `readonly`입니다. 직접 고치지 않고 `setAt`으로만 바꿉니다. 바뀌지 않은 하위 배열과 원소는 이전 평가와 같은 참조(`Object.is`)를 유지합니다.
- `setAt(path, next)` / `setAt(path, previous => next)`: 지정한 인덱스 경로의 값을 바꿉니다. 항상 같은 함수입니다.
  - `setAt([1], 10)`: `state[1]`을 바꿉니다.
  - `setAt([0, 2, 1], n => n + 1)`: `state[0][2][1]`을 이전 값 기준으로 바꿉니다.
  - `setAt([], nextArray)`: 배열 전체를 바꿉니다.
  - 배열의 길이를 늘이거나 줄일 때는 그 배열의 경로에서 새 배열을 돌려줍니다(예: `setAt([0], row => [...row, newItem])`, `setAt([0], row => row.slice(0, -1))`).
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
- 배열 경로를 새 배열로 바꿨을 때(`setAt([0], row => [...row, item])` 등)는 그 깊이 1단계의 원소들을 직전 확정 배열과 `Object.is`로 견주어, 그대로인 형제 원소는 건너뛰고 새로 붙거나 바뀐 인덱스만 `dirty`에 넣습니다. 줄어든 배열(`row.slice(0, -1)`)에서 사라진 인덱스는 `dirty.indices`에 나오지 않고 `dirty.has(0)`과 `dirty.lengthChanged(0)`이 `true`가 됩니다. 교체한 배열 안에서 참조가 달라진 하위 배열은 그 안을 더 견주지 않고 전체가 바뀐 것으로 봅니다. 그래서 그 하위 경로의 `dirty.indices`는 전체 인덱스를 돌려주고 `dirty.lengthChanged`는 길이가 같아도 `true`입니다.
- 처음 평가(`isInitial === true`)에서는 모든 유효 경로에 대해 `dirty.has(...)`가 `true`이고 `dirty.indices(...prefix)`가 그 배열의 전체 인덱스(`0 .. length - 1`)를 돌려줍니다. 그래서 처음 전체 계산과 그 뒤의 부분 계산을 같은 반복문으로 적을 수 있습니다.
- 이번 평가가 확정되면 `dirty`는 비워집니다. 다른 state나 input 때문에 다시 평가됐고 배열 변경이 없었다면 `dirty.isEmpty`는 `true`입니다. 배열이 바뀐 직후 다른 state 때문에 다시 평가되면 `dirty`가 비어 있는 상수 객체로 바뀌므로 `[dirty, state]`에 의존하는 Effect가 `dirty.isEmpty === true` 상태로 한 번 더 실행될 수 있습니다(그 뒤부터는 다시 실행되지 않습니다). `dirty.indices()`만 도는 코드는 빈 배열이라 아무 일도 하지 않으며, 배열 값 자체의 수명만 따르는 정리(cleanup) 작업은 `[state]`에만 의존하도록 나누어 적습니다.
- 경로의 각 인덱스는 `0` 이상의 안전 정수여야 하며, 아닌 값을 `setAt`에 넘기면 부른 자리에서 바로 오류입니다. 평가 중에 변경을 순서대로 적용할 때 경로 중간이 배열이 아니거나 `index >= length`이면 그 평가는 확정되지 않고 오류로 Model이 종료됩니다. 같은 묶음 안에서 앞선 `setAt`으로 배열을 늘린 뒤 이어진 `setAt`으로 그 새 인덱스를 바꾸는 것은 됩니다.
- Model 본문에서 자기 `setAt`을 부르면 그 자리에서 다시 평가하며(25번을 넘기면 오류), 이때 `dirty`는 직전 시도가 아니라 **직전 확정 상태로부터 누적된 차이**를 유지합니다.
- [`transaction.run`](./transaction.md) 안에서 부른 `setAt`은 transaction에 담기지 않고 끝난 뒤 따로 적용됩니다. 개발 모드에서는 경고를 출력합니다.
- 종료된 Model의 `setAt`을 부르면 인자 개수와 경로 형식은 그대로 검사하고(틀리면 오류), 통과하면 아무 일도 일어나지 않습니다. 다른 Model이 평가되는 도중에 부르는 것은 종료 여부와 관계없이 오류입니다.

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
