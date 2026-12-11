# Five D3 data joins & sensor lab

## Learning guide

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `selection-lab` · **Tier**: Integrated · Small flow · **Topic**: State and UI
- **When to read**: When implementing five classic D3 data joins (letters, constancy, tree, force, horizon) with React and useSelection
- **Keywords**: `#Data viz & D3 selection` `#React & UI binding`
<!-- catalog-meta:end -->

1. **Purpose** — Compare letter joins, age rankings, a tree, a network and streaming series with the original data.
2. **APIs used** — `useSelection`, `useMutable`, `useSignal`, `useSnapshot`, `useEffect`
3. **Prerequisites** — [Basic: D3 matrix & SVG circle joins (useSelection)](../basic-selection/)
4. **Run and observe** — Change the age bracket in Object Constancy and expand analytics in Collapsible Tree. Drag a character in Force-Directed Graph and change the band count in Realtime Horizon Chart.
5. **Try changing** — Expand North and track B's rank and streak.
6. **Related examples** — [Basic: D3 matrix & SVG circle joins (useSelection)](../basic-selection/), [Grid partial row rollup](../grid-rollup/)

## Scope of each comparison

The [model](../../d3-originals.ts) manages data and joins. [React](../../d3-originals-screen.tsx) owns screen coordinates and transitions. Switching examples cancels the previous animation and disposes its model. [Inputs](../../d3-data/) · [Tests](../../d3-originals.test.ts)

| Original | What to check and what differs |
|---|---|
| [General Update Pattern](https://observablehq.com/@d3/general-update-pattern) · [selection.join](https://observablehq.com/@d3/selection-join) | Choose ABC then BCD. B and C retain their nodes, A exits and D enters. Auto play changes letters every 2.5 seconds. Check enter, update and exit sets. Over 750 ms, React slides new letters in from above, moves retained letters horizontally and removes brown letters after they slide down. After the [model](../../selection-letters-model.ts) removes A, press BCD again. The [view](../../selection-letters.tsx) finishes the exit. |
| [Object Constancy](https://bost.ocks.org/mike/constancy/) | The model ranks 51 regions by age share. Switch from 18–24 to 14–17. The [view](../../selection-states.tsx) moves Alaska from fifth to first and adjusts bar widths and ticks over 750 ms. Hold Alt for 7.5 seconds. |
| [Collapsible Tree](https://observablehq.com/@d3/collapsible-tree) | The model tracks collapsed branches and joins visible nodes and links. Click analytics. The [view](../../selection-tree.tsx) computes the [layout](../../tree-positions.ts) and animates for 250 ms, or 2.5 seconds with Alt. |
| [Force-Directed Graph](https://observablehq.com/@d3/force-directed-graph) | All 77 characters and 254 relationships are included. The Model computes pair repulsion and spring forces. Positions differ from the original. The [view](../../selection-force.tsx) requests simulation steps per frame and converts drag coordinates. |
| [Realtime Horizon Chart](https://observablehq.com/@d3/realtime-horizon-chart) | Twenty series of 964 samples update every 250 ms. Each typed array is one row here. Passing it directly to `data()` binds each sample separately. React owns the canvases. The [view](../../selection-horizon.tsx) draws 15-second ticks and restores skipped frames from model history. |

The sensor exercise below is an independent integration example.

## Run

Run `npm run demo:en` in examples and append `#selection-lab` to the URL. Three fixed sets of readings from sites A–D repeat every 1.2 seconds without a network feed.

[Model](../../selection-lab.ts) · [React](../../selection-lab-screen.tsx) · [Test](./lab.test.tsx)

The model advances once per reading. React moves points, links and score bars together from their current positions over 400 ms.

Rank only sites scoring at least 40. On reading two, C exits and D enters. B rises from second to first with a streak of two. North totals 140 and South 80. On reading three South totals 140 and North 60, moving the invisible attractor to the right. The network advances one fixed-alpha tick per reading.

[D3 General Update Pattern](https://observablehq.com/@d3/general-update-pattern) · [Object Constancy](https://bost.ocks.org/mike/constancy/) · [Link force](https://d3js.org/d3-force/link) · [Position forces](https://d3js.org/d3-force/position)

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'Five D3 data joins & sensor lab' in the demo app (`npm run demo:en`) and try the following.

1. Change the age bracket in Object Constancy and expand analytics in Collapsible Tree.
2. Drag a character in Force-Directed Graph and change the band count in Realtime Horizon Chart.
<!-- demo-guide:end -->
