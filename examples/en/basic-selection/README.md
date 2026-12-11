# Basic: D3 matrix & SVG circle joins (useSelection)

This uses the 4×4 table input from [D3’s data joins](https://d3js.org/d3-selection/joining) and adapts the circle example with keys and position changes. The Model joins the data and React renders it through `useSyncExternalStore`.

## Learning guide

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `basic-selection` · **Tier**: Basic · Single feature · **Topic**: State and derivation
- **When to read**: When learning D3-style keyed and nested Enter/Update/Exit data joins on visual targets
- **Keywords**: `#Data viz & D3 selection` `#React & UI binding`
<!-- catalog-meta:end -->

1. **Purpose** Update B and remove A.
2. **APIs used** [useSelection](../../../docs/en/api/useSelection.md), `useSnapshot`, and `useSignal`
3. **Prerequisites** [Basic: Imperative mutable buffer (useMutable)](../basic-mutable/)
4. **Run and observe** Click A, B → Publish → B, C → Publish. B moves from 10 to 20.
5. **Try changing** Skip the first publication. An unrelated render can observe shared nodes before the next publication.
6. **Related examples** [Basic: Ports & selective Snapshots (createPort · useSnapshot)](../basic-port-snapshot/)

Run `npm run demo:en` in `examples` and append `#basic-selection` to the demo URL. [Model and React view](./demo.tsx) · [DOM checks](./demo.test.tsx)

With `useSelection<Row, Row, Circle>()`, the input is a Row and the target is an instance created by `enter.append(() => new Circle())`. The `property` call flags B as selected and `each` updates `this.x`. React reads the new coordinate from the same object's `cx` getter. The table uses `table.children(row)` to find the cells and renders `cell.__data__`.

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'Basic: D3 matrix & SVG circle joins (useSelection)' in the demo app (`npm run demo:en`) and try the following.

1. Click A, B → Publish → B, C → Publish. A disappears and B moves.
2. Click C, B and publish. B moves to second place with value 25.
3. Change cells empties row two and appends 7 to the last row. Restore matrix returns to the 4×4 table.
<!-- demo-guide:end -->
