# `useArrayState(initial)`

Holds a one-dimensional or multi-dimensional array as state, updates a chosen position by index path, and returns which paths changed in this evaluation (`dirty`). Use it when a matrix, grid, or nested array needs to recalculate or synchronize only the parts that changed.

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
  // One overload per path length (0 to 6) checks update against the element type at that path.
  (path: readonly [], update: ArrayStateUpdate<State>): void
  <const I0 extends number>(path: readonly [I0], update: ArrayStateUpdate<State[I0]>): void
  // ... the same shape from [I0, I1] through [I0, ..., I5]
  // Seven or more indices: update is not checked.
  (path: readonly [number, number, number, number, number, number, number, ...number[]], update: unknown): void
  // A readonly number[] path of unknown length matches none of these overloads.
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

## Parameters

- `initial` is required. Pass an array, a supported TypedArray, or a function that returns one on first evaluation. Nested arrays can have different lengths. The signature uses `ArrayStateContainer` as shorthand for the supported containers.

## Returns

- `state`: the current array state. Every array level in its type is `readonly`. Do not mutate it directly; change it only through `setAt`. Unchanged subarrays and elements keep the same reference (`Object.is`) as in the previous evaluation. [`setAt.unsafe`](#setatunsafe-changing-the-array-in-place) is the exception: it changes the array it receives in place, so a changed array keeps its reference too, and only `dirty` tells that it changed.
- `setAt(path, next)` / `setAt(path, previous => next)`: changes the value at the given index path. It is always the same function.
  - `setAt([1], 10)`: changes `state[1]`.
  - `setAt([0, 2, 1], n => n + 1)`: changes `state[0][2][1]` from its previous value.
  - `setAt([], nextArray)`: replaces the whole array.
  - To grow or shrink an array, return a new array at that array's path (for example `setAt([0], row => [...row, newItem])` or `setAt([0], row => row.slice(0, -1))`).
- `setAt.unsafe(({ array, dirty }) => ({ array, dirty }))`: changes the array in place without copying it, and the caller records what changed. See [`setAt.unsafe`](#setatunsafe-changing-the-array-in-place) below. Because the `ArrayStateSetter` type has this member, code that typed a hand-written function as `ArrayStateSetter` (a test double, for example) becomes a type error unless it has `unsafe`.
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
- An update that returns the array it was given (`setAt([], rows => rows)`, `setAt([r], row => row)`, or `setAt([], state)` with the committed array as the value while that array is still in place) is not a replacement. It does not widen what the other changes of the same batch leave in `dirty`, and it does not stop a change that came back to its committed value from being restored.
- When an array path is replaced with a new array (such as `setAt([0], row => [...row, item])`), elements at that single depth are compared with the last committed array by `Object.is`: unchanged siblings are skipped and only newly appended or changed indices enter `dirty`. Removed indices in a shortened array (`row.slice(0, -1)`) do not appear in `dirty.indices`; instead `dirty.has(0)` and `dirty.lengthChanged(0)` become `true`. A subarray inside the replaced array whose reference changed is not compared further and is treated as changed as a whole, so `dirty.indices` for that path returns all of its indices and `dirty.lengthChanged` for it is `true` even when the length is the same.
- On the first evaluation (`isInitial === true`), `dirty.has(...)` is `true` for every valid path and `dirty.indices(...prefix)` returns all indices (`0 .. length - 1`) of that array, so the initial full pass and subsequent incremental passes can share the same loop.
- Once the evaluation is committed, `dirty` is cleared. If the Model is evaluated again because of another state or input and the array did not change, `dirty.isEmpty` is `true`. On the first evaluation for another state right after an array change, `dirty` switches to the shared empty object, so an Effect depending on `[dirty, state]` may run one more time with `dirty.isEmpty === true` (and does not run again after that). Loops over `dirty.indices()` do nothing when empty; cleanup work tied strictly to the array's lifetime should depend only on `[state]`.
- Every index in a path must be a non-negative safe integer; passing anything else to `setAt` throws right at the call site. When queued changes are applied during evaluation, traversing a non-array or `index >= length` aborts that evaluation without committing and terminates the Model with an error. Growing an array in an earlier `setAt` and updating the new index in a later `setAt` within the same batch is allowed.
- Calling its own `setAt` in the Model body evaluates again right there (more than 25 times is an error), and `dirty` keeps the **cumulative difference from the last committed state** rather than only the previous attempt.
- A `setAt` called inside [`transaction.run` or `transaction.atomic`](./transaction.md) is not part of the transaction and applies separately after it ends. A warning is printed in development mode.
- Calling `setAt` on a terminated Model still checks the argument count and path shape (and throws if they are wrong); once they pass, it does nothing. Calling it while another Model is being evaluated is an error whether or not the Model is terminated.

## Multiple updates in one batch

**Use an updater for each change that builds on earlier changes.** Calling `setAt` leaves the handler's `state` snapshot unchanged. A direct value replaces the selected path with the value calculated at call time. An updater receives the value at that path after earlier queued changes.

Each row starts independently from `state = [0, 0]` with both calls in the same handler.

| First call | Second call | Array after evaluation |
| --- | --- | --- |
| `setAt([0], n => n + 1)` | `setAt([0], state[0] + 5)` | `[5, 0]` |
| `setAt([0], state[0] + 5)` | `setAt([0], n => n + 1)` | `[6, 0]` |
| `setAt([0], n => n + 1)` | `setAt([0], n => n + 5)` | `[6, 0]` |

In the first row, the second call passes `0 + 5`, overwriting the earlier result of `1`. Use the third row to keep both increments.

The path determines what gets replaced. After `setAt([1], n => n + 1)`, calling `setAt([], [5, 0])` replaces the entire array with `[5, 0]`. To change only the first element, call `setAt([0], 5)` instead. The result is `[5, 1]`.

## TypedArray columns (experimental)

For a column of angles, call `const [angles, setAngle, dirty] = Behavon.useArrayState(() => new Float32Array(100))` in the Model. In a Signal handler, use `setAngle([3], previous => previous + 1)`. A changed value appears in `dirty.indices()`. An ordinary array can also contain typed rows. For example, `setAt([2, 3], 7)` writes the fourth element of the third row.

- Use a built-in TypedArray from the current realm over a fixed, attached ArrayBuffer. DataView, subclasses such as Node Buffer, shared storage and resizable buffers are outside the supported contract. Use a number for numeric columns and a bigint for BigInt columns.
- **Compatibility with existing nested values.** An unsupported view inside an ordinary array remains an opaque value. Replace it as a whole. A supported typed row is now a container. Replacing it directly with a view of the same type and equal contents retains the old reference. A change of typed row kind marks the whole row dirty.
- The root keeps its array kind. To resize a Float32Array, supply another Float32Array with `setAngle([], replacement)`. Indexed writes use the storage format's conversion rules. Writing 256 to a Uint8Array slot holding 0 stores 0 and leaves that slot clean. A Float32Array may round a number.
- The first write requiring a copy clones the logical view, including when the original starts at an offset. Other writes can reuse the private copy in the same evaluation. A small change in a large column can therefore copy the whole column. A copy has its own buffer and starts at offset zero.
- Treat supplied and returned views, their buffers, aliases and updater arguments as immutable. The hook does not defensively copy every input or freeze the underlying bytes. Direct mutation, transfer or detachment can invalidate earlier snapshots and bypass dirty tracking. Use `slice()` for a private copy before editing a replacement. `subarray()` shares storage.
- TypeScript restricts indexed assignment and hides in-place methods on the returned view. Native callbacks may still receive a mutable view. The same ownership rule applies there.

## `setAt.unsafe`: changing the array in place

This path is for changing many cells of a large array at once. `setAt` copies an array before writing to it and compares it with the previous value at commit to build `dirty`. `setAt.unsafe` does neither. The function you pass receives the current array and the record object by reference, writes to the array directly, records what it changed, and returns both as they are.

```ts
setAt.unsafe(({ array, dirty }) => {
  array[r][c] = value
  dirty.mark(r, c)
  return { array, dirty }
})
```

The library does no copying, comparing, or checking for this path. Whether the written values and the record agree is the caller's responsibility. Mutating the array directly is a means to speed, so use it only where the cost of copying is a real problem.

**When it runs** — the same as `setAt`. The call is queued and runs in the next evaluation, interleaved in call order with other `setAt` calls. Called in the Model body, it evaluates again right there. Called inside [`transaction.run` or `transaction.atomic`](./transaction.md), it is not part of the transaction and runs after it ends (with a development warning). On a terminated Model the function is not run, and calling it while another Model is being evaluated is an error. `setAt.unsafe` does not check its argument.

**What the function receives and returns**

- `array`: the array with everything up to that point applied. Its type has `readonly` removed. With no earlier `setAt` it is the committed array itself, and the array passed to `useArrayState` as the initial value is not copied either, so that array object changes.
- `dirty`: the record of this evaluation. It has the reading members of `ArrayStateDirty` plus `mark(...path)` and `unmark(...path)`. Read inside the function, it reports only what the caller marked. Positions changed by a `setAt` in the same batch are not in it, and `isInitial` is always `false`.
- The returned `array` becomes the state and the returned `dirty` becomes the record. They are not compared with what was passed in. Returning something that is not an array (including returning nothing or a Promise) terminates the Model with the same error as `setAt([], previous => next)`.

**`mark` and `unmark`** — a path lists indices in order, as in the existing `dirty`, and it reads the same way too. Marking a position that holds an array reads as everything under it changed.

| Written | Read as |
| --- | --- |
| `dirty.mark(r, c)` (a cell) | `has(r, c)` and `has(r)` are `true`, `indices(r)` contains `c`, `indices()` contains `r`. `lengthChanged(r)` is `false` |
| `dirty.mark(r)` (a position holding an array) | That array and everything under it changed. It reads the same as after `setAt([r], newArray)`. `has(r)` and `lengthChanged(r)` are `true` and `indices()` contains `r`. `indices(r)` is every index of that array and `has(r, c)` is `true` for every cell |
| `dirty.mark()` (the root) | The whole array changed. `lengthChanged()` and `has()` are `true`, `indices()` is every index of the root, and every position under it reads as changed |

- The length can change (`push`, `pop`, assigning `length`). Mark the path of the array whose length changed (`array[r].push(x)`, then `dirty.mark(r)`). Every cell of that array then reads as changed, the same as after `setAt` replaced it with an array of another length. A TypedArray cannot change its length in place, so keep using `setAt([], newView)`.
- `unmark` removes only a mark written with the same path. `r` and `(r, c)` are different paths. `unmark(r, c)` after `mark(r)` removes nothing, so `(r, c)` still reads as changed as a cell under `r`. `unmark(r)` after `mark(r, c)` removes nothing either. Positions changed by a `setAt` in the same batch are not removed by `unmark` either.
- A path that is marked and then unmarked has not changed. If an array path above it is marked, everything under that path is changed, so it still reads as changed. The value written to the array is not restored, so putting it back is the caller's job.
- The arguments of `mark` and `unmark` are not checked. A mark for a place the array does not have now (out of bounds, negative, non-integer, not a number, an index removed by shrinking, a path through a non-array) is not read, as in the existing `dirty`: `has` is `false` and it is absent from `indices`.
- Calling `mark` or `unmark` on that `dirty` after the function has ended is not prevented. It is written to that evaluation's record, and whoever holds that evaluation's `dirty` reads it as written. It does not cause another evaluation.

**Change is decided by `dirty` alone** — the array keeps its reference on this path, so whether it changed is decided by what was marked, not by the reference, and is known only by reading `dirty`.

- If something was marked, the evaluation is committed and the Hook's `dirty` reports the marked paths. If the same batch also had `setAt` calls, their changes are read together with the marks.
- If nothing was marked, nothing changed even if values were written. If no other state or input changed, the evaluation is not committed and no Effect runs. The function has already run and does not run again. If the evaluation is committed because of another change, its `dirty` is a new object whose `isEmpty` is `true`.
- A `useEffect`, `useMemo`, or `useCallback` that must react to the change depends on `dirty` (`[dirty, state]`). The `dirty` of an evaluation with marks is a new object, so that Hook runs.
- Whatever looks only at the array does not react, because the array keeps its reference: a `useEffect`, `useMemo`, or `useCallback` that depends only on `[state]` or `[state[r]]`, a Model that observes only the array as an output, a Model that receives only the array as its input through `setInput(state)`, and Snapshot subscribers that receive only the array through `publish(state)` together with a `useSyncExternalStore` that reads it.
- When another Model must learn of the change, hand `dirty` over with the array. For example, returning `useMemo(() => ({ rows: state, dirty }), [dirty, state])` as the output makes the output a new object whenever something was marked, so the observing Model is evaluated again and reads which cells changed from the `dirty` it received.
- When the function runs in an evaluation before the first commit, the array changes, and that evaluation's `dirty` is `isInitial` and reports everything as changed regardless of marks.

**Consequences to know** — all of them follow from not copying and not comparing, and the library does not prevent them.

- Every holder of the previous value sees the new one: Effect closures and cleanup functions (including cleanup that depends only on `[state]`), an output received by an observing Model, and an array received by a Snapshot subscriber. The Inspector's `model-committed` event records `previousOutput` and `output` with the same contents.
- The array passed as the initial value changes. If a module constant or an array shared by several Models was passed, they change each other's values.
- If the same subarray sits at two positions, a value written through one appears at the other. A mark stays only on the path it was written with.
- Writing to a frozen array (`Object.freeze`) throws a `TypeError` there and terminates the Model.
- If the function throws midway, what it wrote so far stays in the array and the Model is terminated.
- A write that is not marked is not reported, and a marked path is reported as changed even when its value did not change. Writing 256 to a `Uint8Array` slot holding 0 leaves 0, yet a marked slot counts as changed. In one case a write is reported without a mark: a value written to an array that an earlier `setAt` in the same batch had copied (the root and the arrays on its path) is found by the comparison `setAt` does. `dirty` then holds only the cells that differ from the committed values: after `setAt([0, 0], 1)`, a function that writes `array[0][2] = 5` without a mark gives `indices(0)` of `[0, 2]` and `lengthChanged(0)` of `false`. A value written to a subarray that was not copied is not found.
- When a `setAt` comes earlier in the same batch, the `state` reference of that evaluation changes because of the `setAt`.
- When an evaluation is discarded and the Model survives, the function runs again in the next evaluation. This is the same as a functional `setAt` update and happens when a joined `transaction.commit` fails because of another Model's error. A write that relies on the current value, such as `array[i] -= 1`, can be applied twice. If the function was called from the Model body, it does not run again; what it wrote stays, but it is not reported through `dirty`.
- Reading an earlier evaluation's `dirty` later uses the record from that time, while the check that a path exists in the array and the values read through `state[i]` are current.
- The lint rules do not diagnose writes inside the function.

**Measurements** — Node 24.13.0, the production build (`dist/prod/index.js`), one machine, median of 15 runs (5 for the last row). The time runs from the call through the commit to an Effect reading `dirty.indices`. It varies with the machine and the shape of the array, so read it only as a comparison of size.

| Condition | `setAt.unsafe` | Existing `setAt` |
| --- | --- | --- |
| 1-D `Float32Array`, 260,000 of 300,000 cells | `mark(k)` per cell 3.88ms | copy and `setAt([], newColumn)` 4.02ms, `setAt([k], value)` per cell 40.77ms |
| 2-D 10,000 × 30, 260,000 cells | `mark(r)` per row 2.45ms, `mark(r, c)` per cell 7.27ms | `setAt([], newGrid)` 6.40ms, `setAt([r], newRow)` per row 11.19ms, `setAt([r, c], value)` per cell 53.64ms |
| 2-D 10,000 × 30, one cell in each of 1,000 rows | `mark(r, c)` per cell 0.79ms | `setAt([], newGrid)` 0.63ms (the 30,000 cells of the replaced rows read as changed), `setAt([r, c], value)` per cell 1.16ms |
| 2-D 10,000 × 10,000, every cell | `mark(r)` per row 9.89ms, `mark()` once 11.02ms | `setAt([], newGrid)` 37.38ms |

- Four values in the existing `setAt` column (`setAt([], newColumn)`, `setAt([k], value)`, `setAt([r], newRow)`, `setAt([r, c], value)`) were measured again on the same machine after the change record became one bit per cell. Before that change they were 18.77ms, 111.21ms, 14.99ms and 108.90ms on the same day and machine.
- The difference is large where a big array used to be copied whole. In a 2-D array with short rows, marking cell by cell is slower than building a new grid and replacing it. When most of a row changed, mark the row.
- `mark(r)` and a row replaced by `setAt` both report every cell of that row as changed. To report only the changed cells, mark the cells.
- When only a few cells at index 32 or higher are updated with ordinary `setAt` in a very long single-axis array (for example length 300,000), allocating and scanning the length-sized change bitset (`Uint32Array`, ~37.5 KB at 300,000 cells) adds a small fixed cost (~0.05–0.10ms per batch). For high-frequency sparse writes on very long columns, use `setAt.unsafe` with `mark(k)` or split the data into 2-D chunks (such as `10,000 × 30`).

This section is an exception to what "Returns", "Behavior", and "TypedArray columns" say about `setAt` (do not mutate directly, unchanged references are kept and restored when values return, views and buffers are treated as immutable, the length changes by returning a new array). The behavior of `setAt` itself has not changed.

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

## Example: changing in place (`setAt.unsafe`)

Changes every cell of one row without copying and records the changed cells with `mark`.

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
// After the next microtask: publishes ["(1,0)=0.5", "(1,1)=0.5", "(1,2)=0.5"]
// rows and rows[1] keep their references; the [dirty, publish, rows] Effect runs because something was marked
```

## Example: going back to a previous value

A plain `setAt` copies the array on the path it changes and writes to the copy. So an array received in an earlier evaluation is not changed by later `setAt` calls (`setAt.unsafe` is the exception). Holding one reference to the previous array is enough to go back to it.

To restore the whole array, pass the saved root array to `setAt([], saved)`. The state goes back to that saved array itself. `dirty` then reports every cell of each row whose reference changed, not just the cells that differ.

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
// Result [[1, 9], [3]]; publishes ["0:1"]

sheet.restore()
await Promise.resolve()
// Back to the saved array itself: result [[1, 2], [3]]
// Row 0 has a new reference, so the whole row is dirty → publishes ["0:0,1"]
```

To undo cell by cell, build the new values of the changed cells (patches) and their old values (inverse patches) from `dirty` and the previous array. `collectPatches` below walks only the paths `dirty` reports and collects both. An array whose length changed becomes one patch for the whole array. To undo, apply the inverse patches in order with `setAt(path, value)`. A patch path is a `readonly number[]` of no fixed length, which does not fit the per-path types of `setAt`, so `undo` below calls `setAt` through a function type that takes such a path. A patch holds the committed result, not the order of the calls, so a batch that mixes plain values and functional updates, like `bump` below, still gives one patch.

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
// Result [6, 0]; the inverse patch [{ path: [0], value: 0 }] is pushed to history

editor.undo()
await Promise.resolve()
// Result [0, 0]
```

**With an array changed through `setAt.unsafe`, these inverse patches can be wrong.** When `setAt` follows `setAt.unsafe` in one batch, `unsafe` changes the previous array in place and `setAt` then copies it. The previous and new arrays have different references, so `collectPatches` cannot tell that the array was changed in place and builds a wrong inverse patch without an error. For example, from the committed value `[1, 0, 0]`, a batch with `setAt.unsafe` doing `array[0] += 1` and `mark(0)`, followed by `setAt([2], 7)`, gives the inverse patch `[0] = 2` (the right value is 1). A batch with only `setAt.unsafe` keeps the same reference and throws the error above. To undo an array you change with `unsafe`, record the old values yourself inside the `unsafe` function before writing.

`setAt` is not part of a transaction, so an array undo built this way is not committed together with a label state transaction.
