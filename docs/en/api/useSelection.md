# `useSelection<T, C = T, N extends object = object>()`

Bind data to persistent targets inside a Model. The view handles rendering.

```ts
function useSelection<T, C = T, N extends object = object>(): SelectionTool<T, C, N>
```

## Parameters

No arguments. `T` is the root datum type, `C` the child datum type, and `N` the root target object type. Call at the top level of a Model.

## Return value

Returns a `SelectionTool<T, C, N>` retained across evaluations.

| Member | Return value and purpose |
| --- | --- |
| `document`, `createDocument<U, V = U, O extends object = object>()` | Default Tree and a new independent Tree on every call, respectively. |
| `select(values)` | Creates a detached Selection from iterable or array-like input. |
| `dimension(read)`, `measure(read)` | Create group-key and finite numeric computation references. |
| `index(key, group, value)` | Incremental index with `upsert`, `get`, `delete`, and `sum`. |
| `derive(dependencies, compute)` | Creates a derived Measure from references belonging to this tool. |
| `aggregate(rows, group, value, options?)` | Promise of grouped totals, actual backend, and optional reason. |
| `window(rows, group, value, options?)` | Readonly rows with running totals, previous values, ranks, and time-range totals. |
| `latestAggregate(publish)` | Provides `run(compute)` and `dispose()` for latest-only publication. |

## Behavior

| Call | Arguments and result |
| --- | --- |
| `document.selectAll(test?)` | Applies a `(datum, index, group) => boolean` predicate to roots. Omit it to select all roots. Example: `document.selectAll(row => row.id === "B")`. |
| `rows.selectAll()` | Selects each parent's current children in a separate group. |
| `rows.selectAll(select)` | Returns a target list (iterable or array-like) from `(datum, index, group)`. `null` or `undefined` produces an empty group. Example: `rows.selectAll(function () { return document.children(this) })`. |
| `select(fn)`, `selectChild(test?)`, `selectChildren(test?)`, `filter(test)` | Select one target, the first child, children, or matching targets. |
| `data(rows, key?)`, `enter()`, `exit()`, `join(enter, update?, exit?)` | Bind input and handle entering, retained, and exiting targets. |
| `append(create)`, `insert(create, before?)`, `remove()`, `clone(deep?)` | Create, insert, remove, or clone targets. |
| `sort(compare?)`, `order()`, `raise()`, `lower()` | Adjust selection or parent order. |
| `datum(value?)`, `property(name, value?)`, `each(visit)` | Read or write data and properties, or visit targets. Argument count distinguishes reads from writes. |
| `node()`, `nodes()`, `size()`, `empty()` | Return the first target or null, target array, count, and emptiness. |
| `merge(other)`, `selection()`, `call(fn, ...args)` | Merge empty positions or return the same selection. `call` passes the selection first. |

### Selection and lifetime

`property(name, value)` stores `false`, `0` and the empty string, and deletes the property for `null` or `undefined`. `property(name)` reads the first target's property, returning `undefined` for a missing property. On an empty Selection, `node()` returns `null` and reads through `property(name)` or `datum()` throw `TypeError`. `each(function (datum) { ... })` can use target properties, getters and setters.

`enter.filter(test).append(create)` creates only matching targets. `enter.append(create).filter(test)` creates all targets before narrowing the returned selection, so a later join can have a different enter set.

`T` is the root datum type, `C` the child datum type and `N` the root target type. In the [circle example](../../../examples/en/basic-selection/demo.tsx), `useSelection<Row, Row, Circle>()` binds Row data to Circle instances.

Call the hook at Model top level. The tool and default `document` survive reevaluation. Each `createDocument()` creates an independent document. Keep it in [useMutable](./useMutable.md) for reuse. `select(values)` creates a separate working set. Edit outside evaluation. Editing ends when the owning Model is disposed.

- `document.selectAll()` selects the current roots. `rows.selectAll()` selects each parent’s current children in a separate group. `document.selectAll(test)` accepts a boolean predicate; `rows.selectAll(select)` accepts a function returning a target list or null/undefined. Use `filter(test)` to narrow an existing Selection.
- Callbacks for `each`, `filter` and `property` receive `(datum, index, group)`. In an ordinary function, `this` is `group[index]`. Indexing starts over for each group. Filtering compacts indices within each group.
- `node()` returns the first target or null. `nodes()` and `data()` return arrays of targets and inputs respectively. `size()` counts all targets and `empty()` checks for zero. `call(fn, ...args)` passes the selection first and returns that selection.
- Selections retain their original membership. `sort(compare)` returns a new selection and reorders the parent. `order()` applies selection order to the parent. Partial joins and `remove()` preserve unselected siblings.

- `select(fn)` and `selectChild(test)` pick at most one target per position and pass the original target’s datum to the selected object. `selectChildren(test)` picks matching children with their own data. Both child predicates receive the child object, index and sibling list.
- `append(create)` adds a child. On enter it inserts before the next matched target. `insert(create, before)` places the new target before the one returned by before, defaulting to the end. `raise()` moves targets to the end and `lower()` to the front. To use `clone(deep)`, implement `cloneNode(deep)` on the target.
- `selection()` returns the same selection. `merge(other)` fills gaps in each left group from matching positions on the right. Filtering can change the positions and therefore the merge result.

### Data and joins

- `data(rows, key?)` accepts array-like objects, typed arrays, iterables or a function returning inputs per parent. The function receives the parent datum, group index and parent list with the parent as `this`. Create a fresh generator for each parent when using single-use iterators.
- Matching defaults to position. Keys are computed for existing targets first, then new inputs. For existing targets, `this` is the target and the third argument is its group. For inputs these are the parent and input list. Only the first pair per stringified key matches.
- In `const update = rows.data(input, key)`, the result selects matched targets. `update.enter()` selects candidates for creation and `update.exit()` selects unmatched old targets. Binding replaces the datum on matched targets.
- `join(enter, update, exit)` calls each supplied function once in that order, including for empty selections. The returned enter and update selections merge by position within each group, with enter taking precedence. The parent follows the merged order. Omitting update keeps the matched selection unchanged.
- Omitting exit removes all unmatched targets. A callback can choose what to remove with `exit => exit.filter(test).remove()`. Retained exits stay outside the join result and can be selected again from the parent. A saved selection still refers to the same objects, so check for reuse before delayed removal.
- If the creator throws on its second call, the first target remains attached. Reselect from the parent before retrying.

### Publication and rendering

Each direct call to `publish(document)` by the owner delivers a fresh document reference through [useSnapshot](./useSnapshot.md). The stable `document.selection` iterable exposes the current roots. Read each target’s `__data__` and `document.children(node)`. Use `parent(node)` to find a parent, `values()` to iterate all depths and `size` to count all targets. Wrapping a document inside a plain object bypasses this publication behavior.

Edits alone send no notification. Previously published documents share the same targets, so another render can expose changes before publication. Store historical values separately if needed. Pass changed primitives or a fresh outer reference to memoized children.

## Example

Rows join by id; cells join by position within each row. After publication the first row contains 10 and 20.

```ts
import type { SelectionTool } from "behavon"

type Row = { id: string, cells: readonly number[] }
const table = Behavon.createId(Behavon.SnapshotType<SelectionTool<Row, number>["document"]>())

function Table(rows: readonly Row[]): undefined {
  const tool = Behavon.useSelection<Row, number>()
  const [, publish] = Behavon.useSnapshot(table)
  Behavon.useEffect(() => {
    const doc = tool.document
    const joined = doc.selectAll().data(rows, row => row.id)
      .join(enter => enter.append(row => ({ id: row.id })))
    joined.selectAll().data(row => row.cells)
      .join(enter => enter.append(() => ({})))
    publish(doc)
  }, [tool, rows, publish])
  return undefined
}

const model = Behavon.createModel(Table, [{ id: "B", cells: [10, 20] }])
```

[Selection demos](../../../examples/en/selection-lab/README.md) · [React join](../../../examples/en/basic-selection/README.md)

## Dimensions, totals and execution backends

The same tool provides `dimension(read)`, `measure(read)`, `index(key, dimension, measure)` and `aggregate(selection, dimension, measure, options?)`. Dimension and Measure are distinct opaque references owned by that tool; references from another tool are rejected. For derived measures, ranks and explicit time ranges beyond basic grouped sums, use `derive` and `window` below.

```ts
type Reading = { id: number; group: string; value: number }
function Totals() {
  const tool = Behavon.useSelection<Reading>()
  const totals = Behavon.useMemo(() => {
    const group = tool.dimension(row => row.group)
    const amount = tool.measure(row => row.value)
    return { group, amount, index: tool.index(row => row.id, group, amount) }
  }, [tool])
  Behavon.useEffect(() => {
    totals.index.upsert({ id: 1, group: "A", value: 10 })
    totals.index.upsert({ id: 2, group: "A", value: 20 })
    totals.index.upsert({ id: 3, group: "B", value: 30 })
    totals.index.upsert({ id: 2, group: "B", value: 20 })
    console.log(totals.index.sum("A"), totals.index.sum("B")) // 10, 50
  }, [totals])
  return undefined
}
```

`index.upsert(datum)` returns a target with `__data__`. Reusing a global key updates that same target, including across groups, and keeps custom properties. `get(key)` returns it or undefined; `delete(key)` returns whether it existed. Reentry after deletion creates a new target. Keys and groups use Map equality (1 and "1" differ, NaN keys match, signed zeros match, objects match by identity), unlike ordinary stringified join keys. `sum(group)` returns undefined for an absent/emptied group and 0 for a nonempty zero sum. Mutation is explicit: changing a datum directly does not update the index until upsert. The index is independent of document joins and sends no snapshot notification.

Index sums accumulate finite binary64 inputs exactly as BigInt multiples of 2^-1074, decoded with DataView. `sum` rounds the exact total once to binary64 using round-to-nearest, ties-to-even. Removing 1e40 and 1e20 from entries [1e40, 1e20, 1] leaves 1; negative values and subnormals are preserved in the accumulator. Each changed group uses bounded auxiliary storage (at most 2098 magnitude bits for an accepted total), independent of row count, without rescanning stored rows. Nonfinite inputs and any intermediate index total that rounds to infinity are rejected before committing the update; failed insertions, replacements, moves and deletions leave entries, targets and group totals unchanged. Replacement also validates the total after removing the old value. Exact zero returns +0; signed-zero preservation is not guaranteed.

`await tool.aggregate(tool.select(data), group, amount, { backend: "js", precision: "f64" })` returns `{ groups: ReadonlyMap, backend, reason? }`. Groups follow first encounter order; empty input returns an empty map. Call outside Model evaluation. Group/value callbacks finish synchronously before the first suspension, capturing numeric input; later datum changes do not alter that call. `aggregate` alone has no automatic publication, cancellation handle or latest-request arbitration; use the managed `latestAggregate` goal below for latest-only publication. Publish with useSnapshot after awaiting, and use a revision token plus disposal guard to discard obsolete completions, as in the [selection-totals Model](../../../examples/selection-totals.ts). Pending aggregation rejects after owner disposal; index and tool operations also reject after disposal. Already returned maps remain readable. ReadonlyMap is a type contract, not a runtime immutable Map.

| Option | Actual behavior |
| --- | --- |
| `backend: "js"` | Sequential grouped sum; default precision is `"f64"`. |
| `backend: "wasm"` | Forced embedded WebAssembly SIMD kernel; requires explicit `precision: "f32"` and SIMD support. |
| `backend: "webgpu"` | Forced WebGPU compute; requires explicit `precision: "f32"` and an available adapter in a supported secure browser context. |
| `backend: "auto"` (default) | JS single pass by default, including f32. With caller calibration, eligible f32 groups try WebGPU, then Wasm SIMD, then JS. |
| `minRowsForWebGPU`, `minRowsForWasm` | Optional positive safe integers calibrated separately by the caller, measured per group. With auto/f32, each supplied threshold enables that route at or above the threshold. Omitted thresholds disable that automatic accelerator. Forced modes ignore thresholds. No universal speed threshold is supplied. |

Forced accelerator failures reject instead of falling back. Empty forced input reports JS with a reason because no accelerator ran. `backend` reports the actual execution path and returns `"mixed"` when groups complete on different routes. `reason` describes selected routes and accelerator failures. Auto retries a failed group from its captured f32 chunks on the next eligible route, without rereading group/value callbacks. A failed accelerator is disabled for the rest of that call. Input, arithmetic overflow and owner-liveness errors reject without fallback. Forced WASM and f32 auto with only a WASM threshold allocate fixed blocks of 1, 2, 4, …, 256 values per group, repeat the 256 block once, then double up to 16,384. Only the used prefix of the tail is reduced. Excluding metadata, singleton groups use 4 bytes and N > 0 inputs use at least 4N and less than 8N bytes. Forced WebGPU and f32 auto with a GPU threshold require resizable ArrayBuffers, using 4 bytes per item in chunks of up to 256. JS/default auto do not make typed input copies. Wasm reuses a module-level fixed one-page kernel; GPU execution lazily acquires one private device and pipeline per aggregate call, and batches up to 256 chunks (65,536 values) per submission. A fixed staging array and GPU buffers are reused across batches. Buffers and the device are released at the end of the call. Device loss races pipeline compilation, validation and mapping/readback so a pending operation can reject and clean up. Ownership is checked at asynchronous boundaries; aggregate has no externally interruptible cancellation signal for an unresolved adapter request. Late mapping completion is unmapped after failure.

Set `timing: true` on aggregate to collect host GPU write, encoding, submission, mapping and CPU merge times (ms), operation counts and transferred bytes in `result.timing`. With `timing: "timestamp"`, a supporting adapter also reports `gpuMs`. Missing timestamps mean unmeasured. Timestamp readback adds a mapping. These intervals can overlap. Consecutive eligible small groups can share a submission without changing group order or f32 accumulation within each group.

Calibrate end-to-end costs (initialization, upload, reduction and readback) for your workload and device before setting either threshold. In the supplied Edge measurements JS remained faster than both GPU and Wasm through 32768 rows; those observations do not establish a universal crossover.

Aggregate inputs and results must be finite. f32 rounds inputs and arithmetic and has about seven significant decimal digits; conversion overflow rejects. JS reduces in selection order, SIMD uses four lanes, and GPU uses a 64-lane tree per chunk. Different reduction orders and chunk boundaries can produce different totals under cancellation; no cross-backend exact equality or general error tolerance is promised. Aggregation is separate from the exact index accumulator and does not share its rounding contract. Do not use f32 totals near sensitive decision boundaries without an application-specific error analysis.

The [bilingual selection-totals example](../../../examples/en/selection-totals/README.md) reuses A/B totals for display and ratios: moving 20 changes 30/30 to 10/50 with total 60; showing B gives 50/60 or 50/50 depending on the chosen denominator. It shows requested and actual backends, errors and reasons; the three-row input is a behavior demonstration, not a speed benchmark.

### Derived measures, grouped windows and latest goals

`tool.derive([measureA, measureB], (a, b) => a + b)` declares numeric dependencies from the same tool. Each reachable measure runs once per row per operation, even when referenced twice. Dependency lists are captured at declaration; only already registered references are accepted, so forward references and cycles cannot be constructed. Nonfinite inputs, computed values and totals are rejected.

`tool.window(rows, group, value, { time, from, to })` returns readonly row outputs in selection order: `node`, `group`, `value`, `order`, `running`, `previous`, `rank`, and `timeTotal`. Running totals and previous values follow selection order within each group; the first previous value is `null`. Rank is descending competition rank (9, 9, 3 gives 1, 1, 3), independent of selection order. The optional time range is inclusive; `timeTotal` is the group's total within that explicit range, or `null` without a range. No prior invocation history is inferred. Empty groups have no rows or aggregate entry; use `groups.get(key) ?? 0` when an explicit zero is required. Filter missing values explicitly before evaluation. Group keys use Map identity, including distinct numeric and string keys.

Windows traverse input once and retain direct output fields plus group state. Ranking sorts that output in place and restores selection order; it does not copy or cache input rows. Output node references still point to application targets.

Create a persistent `tool.latestAggregate(publish)` goal in a managed callback. Its `run(() => tool.aggregate(rows, group, value))` returns `true` only when that request is still latest and its publish callback ran. A newer run or `goal.dispose()` suppresses earlier completions (returning `false`); current errors reject. Model disposal prevents publication. The publish callback can call an existing managed setter or Signal to publish through the Model. Reuse one goal for the same destination, and dispose it when that destination is replaced. `aggregate` alone still captures values before suspension and does not publish or detect subsequent direct input mutation; submit a new request after an edit.
