# `useArrayState(initial)`

Holds a one-dimensional or multi-dimensional array as state, updates a chosen position by index path, and returns which paths changed in this evaluation (`dirty`). Use it when a matrix, grid, or nested array needs to recalculate or synchronize only the parts that changed.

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

## Parameters

- `initial`: the first array. It cannot be omitted. If a function is passed, it is called once at first and its result is used; if the result is not an array, it is an error. Nested subarrays may have different lengths.

## Returns

- `state`: the current array state. Every array level in its type is `readonly`. Do not mutate it directly; change it only through `setAt`. Unchanged subarrays and elements keep the same reference (`Object.is`) as in the previous evaluation.
- `setAt(path, next)` / `setAt(path, previous => next)`: changes the value at the given index path. It is always the same function.
  - `setAt([1], 10)`: changes `state[1]`.
  - `setAt([0, 2, 1], n => n + 1)`: changes `state[0][2][1]` from its previous value.
  - `setAt([], nextArray)`: replaces the whole array.
  - To grow or shrink an array, return a new array at that array's path (for example `setAt([0], row => [...row, newItem])` or `setAt([0], row => row.slice(0, -1))`).
- `dirty`: a read-only object that reports which paths changed since the last commit up to this evaluation. Reading it does not clear it.

| Member | What it does |
| --- | --- |
| `isInitial` | `true` only during the initial evaluation before the Model's first commit, and `false` after that. |
| `isEmpty` | `true` when no path or length changed (`!dirty.has()`). |
| `has(...path)` | `true` if that path itself or anything under it changed. Calling `dirty.has()` with no arguments checks whether anything in the whole array changed. Passing an index outside the current `state`, a negative number, or a non-integer returns `false` without throwing. |
| `indices(...prefix)` | Returns the changed direct child indices under that path without duplicates in ascending order (`0, 1, 2, ...`). Returns `[]` for a leaf element or an out-of-bounds path. |
| `lengthChanged(...prefix)` | When only the array at that path was changed directly through `setAt`, `true` only if its length differs from the last commit. The arrays of the first evaluation, and a subarray whose reference became new because a parent array was replaced (`rows[0]` in `setAt([], rows => [[9, 9], rows[1]])`), are `true` even when the length is the same. |

## Behavior

- Calling `setAt` queues the change and evaluates the Model again in the next microtask. Several calls apply in call order. To store a function as an array element value, wrap it as `setAt([i], () => fn)` just like `useState`.
- If a path is changed several times and ends up equal to its last committed value by `Object.is`, that path is excluded from `dirty` and the previous array reference is restored. If this array is the only thing that changed in that evaluation and all changes return to their committed values, that evaluation is not committed and no Effect runs. If another state or input also changed in the same evaluation, it is committed and this array's `dirty` is empty.
- When an array path is replaced with a new array (such as `setAt([0], row => [...row, item])`), elements at that single depth are compared with the last committed array by `Object.is`: unchanged siblings are skipped and only newly appended or changed indices enter `dirty`. Removed indices in a shortened array (`row.slice(0, -1)`) do not appear in `dirty.indices`; instead `dirty.has(0)` and `dirty.lengthChanged(0)` become `true`. A subarray inside the replaced array whose reference changed is not compared further and is treated as changed as a whole, so `dirty.indices` for that path returns all of its indices and `dirty.lengthChanged` for it is `true` even when the length is the same.
- On the first evaluation (`isInitial === true`), `dirty.has(...)` is `true` for every valid path and `dirty.indices(...prefix)` returns all indices (`0 .. length - 1`) of that array, so the initial full pass and subsequent incremental passes can share the same loop.
- Once the evaluation is committed, `dirty` is cleared. If the Model is evaluated again because of another state or input and the array did not change, `dirty.isEmpty` is `true`. On the first evaluation for another state right after an array change, `dirty` switches to the shared empty object, so an Effect depending on `[dirty, state]` may run one more time with `dirty.isEmpty === true` (and does not run again after that). Loops over `dirty.indices()` do nothing when empty; cleanup work tied strictly to the array's lifetime should depend only on `[state]`.
- Every index in a path must be a non-negative safe integer; passing anything else to `setAt` throws right at the call site. When queued changes are applied during evaluation, traversing a non-array or `index >= length` aborts that evaluation without committing and terminates the Model with an error. Growing an array in an earlier `setAt` and updating the new index in a later `setAt` within the same batch is allowed.
- Calling its own `setAt` in the Model body evaluates again right there (more than 25 times is an error), and `dirty` keeps the **cumulative difference from the last committed state** rather than only the previous attempt.
- A `setAt` called inside [`transaction.run`](./transaction.md) is not part of the transaction and applies separately after it ends. A warning is printed in development mode.
- Calling `setAt` on a terminated Model still checks the argument count and path shape (and throws if they are wrong); once they pass, it does nothing. Calling it while another Model is being evaluated is an error whether or not the Model is terminated.

## Connecting with another Model

When splitting a parent array Model `N` (length `n`) and a child 2D array Model `M` (`n x m`) so each view sees only its own Model, pick one of two shapes depending on the relationship.

- **Hierarchical projection and control ([`useModel`](./useModel.md))**: `N` observes `M` with `useModel`. `N` controls downward propagation by calling `setInput` only when a change affects `M`'s calculation, and `M` returns its aggregated result. When the aggregated result is equal to the previous one by `Object.is`, `N` is not evaluated again. This fits clear top-down hierarchies that need strict control over recalculation scope.
- **Event reaction wiring ([`useConnect`](./useConnect.md))**: An outer wiring Model connects Signals and Slots of the two Models with `useConnect`. After commit, [`useEffect`](./useEffect.md) collects only `dirty` paths, emits a batched Signal, and the receiving Slot calls `setAt`. This fits peer-to-peer many-to-many graphs or externally attached reaction rules, at the cost of managing cascading evaluations and stopping conditions yourself.

| Criterion | `useModel` (hierarchical projection) | `useConnect` (event wiring) |
| --- | --- | --- |
| Recalculation cutoff | Controlled `setInput` calls and automatic cutoff when the result is unchanged | A fired Signal runs its Slot right away, so guards must be written explicitly |
| Evaluation cost and cascades | Upward reads require no duplicate state storage or ping-pong in `N` | Receiving Slots call `setAt` to update separate state |
| Topology | One parent Model observes one target (acyclic tree) | Many-to-many connections across Models |
| `dispose` order | Observer (`N`) first, target (`M`) second | Any order |

## Example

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
// after the next microtask: only (0,1) is dirty -> publishes ["(0,1)=12"], grid[1] keeps its reference

matrix.appendRow([5, 6])
// after the next microtask: only new row 2 is dirty -> publishes ["(2,0)=5", "(2,1)=6"]
```

## Example: hierarchical aggregation across two Models (`useModel`)

`Cells` recalculates row sums only for `dirty.indices()` in an `n x m` 2D array, while `Groups` manages `n` group titles and resizes `Cells` only when the group count changes.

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

  // Renaming does not affect Cells, so setCellsInput is not called (Cells re-evaluates 0 times)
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
// groups result: ["A:0", "B:0"]

cells.editCell(1, 0, 5)
// after the next microtask: only row 1 is summed again, groups result becomes ["A:0", "B:5"]

groups.renameGroup(0, "Alpha")
// after the next microtask: Cells is not evaluated again, groups result becomes ["Alpha:0", "B:5"]

groups.addGroup("C")
// after the next microtask: row 2 grows together, groups result becomes ["Alpha:0", "B:5", "C:0"]
```
