# Five D3 data join lessons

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

## Learning questions and run

Run `npm run demo:en` and open `#selection-lab`. Compare the questions and expected changes in five tabs.

- Letters: ABC→BCD keeps B/C, removes A and adds D.
- Ranking: changing 18–24→14–17 moves Alaska from rank 5 to 1.
- Tree: toggle analytics for 35→42→35 nodes while keeping the parent.
- Network: drag and release among 77 characters and 254 relationships.
- Series: change bands and observe 20 rows updating every 250ms.

The [Selected site observatory](../selection-observatory/) is a separate case. [Gallery](../../selection-lab-screen.tsx) · [Screen tests](../../d3-originals-screen.test.tsx)

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'Five D3 data join lessons' in the demo app (`npm run demo:en`) and try the following.

1. In General Update Pattern choose ABC then BCD: B/C keep their nodes, D enters, A leaves after 750 ms.
2. In Object Constancy change 18–24 to 14–17: Alaska moves from rank 5 to 1. In Collapsible Tree click analytics twice: 35→42→35 nodes while the parent remains.
3. In Force-Directed Graph drag and release a character: motion resumes among 77 characters and 254 links. In Realtime Horizon Chart set Bands to 3: Bands 3 is displayed, with 20 rows updating every 250 ms.
<!-- demo-guide:end -->
