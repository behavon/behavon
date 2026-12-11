# Grid row-delta event wiring

The number grid `Cells` and the group table `Groups` do not know each other. An outside `Wiring` connects the Signal of each to the Slot of the other with [`useConnect`](../../../docs/en/api/useConnect.md). After the commit, `Cells` tells only the rows whose sum changed, in one batch, and `Groups` changes only the sums of the rows it received. One more group in `Groups` means one more row in `Cells`.

## Learning guide

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `grid-events` · **Tier**: Integrated · Small flow · **Topic**: Model assembly and data flow
- **When to read**: When wiring two decoupled grid Models externally via useConnect to push only changed row deltas
- **Keywords**: `#Large arrays & high-perf` `#Model assembly & wiring`
<!-- catalog-meta:end -->

1. **Purpose** — The number grid (Cells) and the group table (Groups) do not know each other. An outside wiring Model connects Signals to Slots: only the rows whose sum changed are told in one batch, and the receiver fixes its own array.
2. **APIs used** — `useArrayState`, `usePort`, `useSignal`, `useSlot`, `useConnect`
3. **Prerequisites** — [Basic: Array path updates & dirty tracking (useArrayState)](../basic-array-state/), [Basic: Signal/Slot wiring & event rules (useConnect · useListen · useRules)](../basic-connect/)
4. **Run and observe** — Type C as the name and click Add group. C appears in the group table, and the cell table gets a third row too. In the cell table, click row 3 column 2 twice. 'Row 3 sum 1' and 'Row 3 sum 2' stack up under Notices received, and the sum of C becomes 2. Type D as the name and click Add group. A fourth row appears, but its sum is still 0, so no notice is added.
5. **Try changing** — Emit rowsChanged only when a row sum crosses a threshold (such as 5), and compare the notice log against grid-rollup's pull hierarchy.
6. **Related examples** — [Grid partial row rollup](../grid-rollup/), [Team board](../team-board/), [Subject-Oriented (SOP) document editor](../subject-oriented-editor/)

## What it shows

- Reading `dirty` of [`useArrayState`](../../../docs/en/api/useArrayState.md) in a [`useEffect`](../../../docs/en/api/useEffect.md) after the commit, adding again only the changed rows, and telling only the rows whose sum differs in one batched Signal
- The receiving Slot changing only that place of its own array with `setAt([row], ...)`
- The Model that sends the Signal and the Model that has the Slot not knowing each other's name; an outside Model does only the connecting
- Keeping the sums told last in [`useMutable`](../../../docs/en/api/useMutable.md), so they cause no evaluation
- A screen where the group table reads only the snapshot of `Groups` and the cell table only the snapshot of `Cells`
- Connections without hierarchy, so `dispose()` can go in any order

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'Grid row-delta event wiring' in the demo app (`npm run demo:en`) and try the following.

1. Type C as the name and click Add group. C appears in the group table, and the cell table gets a third row too.
2. In the cell table, click row 3 column 2 twice. 'Row 3 sum 1' and 'Row 3 sum 2' stack up under Notices received, and the sum of C becomes 2.
3. Type D as the name and click Add group. A fourth row appears, but its sum is still 0, so no notice is added.
<!-- demo-guide:end -->

## Files

| File | Role |
| --- | --- |
| [row-delta.ts](./row-delta.ts) | `RowDelta`: one row whose sum changed. The unit of a notice. |
| [cells.ts](./cells.ts) | `Cells`. An `n × 3` grid of numbers. Tells with the `rowsChanged` Signal and grows with the `allocateRow` Slot. |
| [groups.ts](./groups.ts) | `Groups`. Group names and sums. Tells with the `groupAdded` Signal and receives sums with the `applyRowDeltas` Slot. Shows every notice received. |
| [wiring.ts](./wiring.ts) | `Wiring` and the assembly function `createGrid`. Connects `groupAdded → allocateRow` and `rowsChanged → applyRowDeltas`. |
| [grid-view.tsx](./grid-view.tsx) | `GridView`: the group table, the notices received, and the cell table. Clicking a cell adds 1. |
| [grid-events.test.ts](./grid-events.test.ts) | Checks that adding a group adds a row, that only changed rows are told, that no notice goes out when a sum stays, and that two rows go out in one notice. |
| [grid-view.test.tsx](./grid-view.test.tsx) | Follows the same flow on the screen. |

```text
Groups ──groupAdded (Signal)────▶ Cells.allocateRow (Slot)
Cells ──rowsChanged (Signal)────▶ Groups.applyRowDeltas (Slot)
                 ▲ both connections are useConnect in Wiring
```

## Usage

```tsx
const grid = createGrid(["A", "B"])
root.render(<GridView cells={grid.cells} groups={grid.groups} />)
// after the screen is gone
grid.dispose()
```
