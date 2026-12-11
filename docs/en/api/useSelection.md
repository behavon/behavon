# `useSelection<T, C = T, N extends object = object>()`

Bind data to persistent targets inside a Model. The view handles rendering.

## Example

Match rows by ID and cells by position within each row. The first published row contains 10 and 20.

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

## Porting D3 examples

[Five originals and React comparisons](../../../examples/en/selection-lab/README.md) cover keyed reuse, population rankings, Flare expansion, a character network and realtime series. Choose ABC then BCD in the [letter example](../../../examples/selection-letters.tsx) to see B and C persist. All five examples run without installing D3.

In the table, `row` is the input datum and `append` returns the application object `{ id: row.id }`. Binding a new row with the same key keeps that object and its custom properties. Its `__data__` now points to the new row. React reads the object to render it.

- `enter.filter(test).append(create)` creates only matching targets. `enter.append(create).filter(test)` creates every target and filters the result. Starting with an empty parent and inputs A and B, both expressions can return A alone. Only the first makes B enter again on the next identical join.
- `selection.property("selected", d => d.score >= 80)` writes a computed value to each target. `property("selected")` reads the first target. Values such as `false`, `0` and the empty string are stored. Writing null or undefined deletes the property.
- Set multiple properties from one input with `each(function (d) { this.x = d.score * 2; this.label = String(d.score) })`. Getters and setters on the target work normally. `datum()` reads the first target’s bound value and `datum(value)` sets it on each target.
- On an empty selection, `node()` returns `null` and both `property(name)` and `datum()` throw a `TypeError`. A missing property on an existing first target returns `undefined`.

## From rankings to a network

In the [running example](../../../examples/en/selection-lab/README.md), advance one reading. C exits and D enters. B retains its target, rises from second to first and reaches two consecutive readings. The [Model](../../../examples/selection-lab.ts) ranks scores of at least 40 and consumes `exit()` to reset streaks before default removal. The enter callback initializes position and velocity. Update increments the streak.

`each` assigns ranks and supplies the next joins for regional children and edges. The highest score leads the network. Regional totals determine an attractor used only for computation. One frame publishes the site and edge root lists together with the region document so the [React view](../../../examples/selection-lab-screen.tsx) reads ranks, tree and coordinates from the same observation. Frames share live data and do not preserve history.

## Check D3 joins in React

This uses the 4×4 table input from [D3’s data joins](https://d3js.org/d3-selection/joining) and adapts the circle example with keys and position changes. The Model joins the data and React renders it through `useSyncExternalStore`.

In the [live example](../../../examples/en/basic-selection/README.md), click A, B → Publish → B, C → Publish → C, B → Publish. B keeps its circle as its value changes from 10 to 20 to 25. **Change cells** replaces 5871 with 42 in the first row and sets row lengths to 2, 0, 4, 5. **Restore matrix** brings back all 16 values.

## Selection and lifetime

`T` is the root datum type, `C` the child datum type and `N` the root target type. In the [circle example](../../../examples/en/basic-selection/demo.tsx), `useSelection<Row, Row, Circle>()` binds Row data to Circle instances.

Call the hook at Model top level. The tool and default `document` survive reevaluation. Each `createDocument()` creates an independent document. Keep it in [useMutable](./useMutable.md) for reuse. `select(values)` creates a separate working set. Edit outside evaluation. Editing ends when the owning Model is disposed.

- `document.selectAll()` selects the current roots. `rows.selectAll()` selects each parent’s current children in a separate group. The function in `selectAll(fn)` returns a collection of targets. Use `filter(test)` for a predicate.
- Callbacks for `each`, `filter` and `property` receive `(datum, index, group)`. In an ordinary function, `this` is `group[index]`. Indexing starts over for each group. Filtering compacts indices within each group.
- `node()` returns the first target or null. `nodes()` and `data()` return arrays of targets and inputs respectively. `size()` counts all targets and `empty()` checks for zero. `call(fn, ...args)` passes the selection first and returns that selection.
- Selections retain their original membership. `sort(compare)` returns a new selection and reorders the parent. `order()` applies selection order to the parent. Partial joins and `remove()` preserve unselected siblings.

- `select(fn)` and `selectChild(test)` pick at most one target per position and pass the original target’s datum to the selected object. `selectChildren(test)` picks matching children with their own data. Both child predicates receive the child object, index and sibling list.
- `append(create)` adds a child. On enter it inserts before the next matched target. `insert(create, before)` places the new target before the one returned by before, defaulting to the end. `raise()` moves targets to the end and `lower()` to the front. To use `clone(deep)`, implement `cloneNode(deep)` on the target.
- `selection()` returns the same selection. `merge(other)` fills gaps in each left group from matching positions on the right. Filtering can change the positions and therefore the merge result.

## Data and joins

- `data(rows, key?)` accepts array-like objects, typed arrays, iterables or a function returning inputs per parent. The function receives the parent datum, group index and parent list with the parent as `this`. Create a fresh generator for each parent when using single-use iterators.
- Matching defaults to position. Keys are computed for existing targets first, then new inputs. For existing targets, `this` is the target and the third argument is its group. For inputs these are the parent and input list. Only the first pair per stringified key matches.
- In `const update = rows.data(input, key)`, the result selects matched targets. `update.enter()` selects candidates for creation and `update.exit()` selects unmatched old targets. Binding replaces the datum on matched targets.
- `join(enter, update, exit)` calls each supplied function once in that order, including for empty selections. The returned enter and update selections merge by position within each group, with enter taking precedence. The parent follows the merged order. Omitting update keeps the matched selection unchanged.
- Omitting exit removes all unmatched targets. A callback can choose what to remove with `exit => exit.filter(test).remove()`. Retained exits stay outside the join result and can be selected again from the parent. A saved selection still refers to the same objects, so check for reuse before delayed removal.
- If the creator throws on its second call, the first target remains attached. Reselect from the parent before retrying.

## Publication and rendering

Each direct call to `publish(document)` by the owner delivers a fresh document reference through [useSnapshot](./useSnapshot.md). The stable `document.selection` iterable exposes the current roots. Read each target’s `__data__` and `document.children(node)`. Use `parent(node)` to find a parent, `values()` to iterate all depths and `size` to count all targets. Wrapping a document inside a plain object bypasses this publication behavior.

Edits alone send no notification. Previously published documents share the same targets, so another render can expose changes before publication. Store historical values separately if needed. Pass changed primitives or a fresh outer reference to memoized children.
