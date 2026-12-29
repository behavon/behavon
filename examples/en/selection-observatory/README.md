# Selected site observatory

Run `npm run demo:en` and open `#selection-observatory`. The [Five D3 data join lessons](../selection-lab/) has a separate lifetime.

A/B belong to North and C/D to South. These are synthetic unitless scores, not measurements or health advice. Only scores ≥40 participate in rankings, regional totals and the network. Missing (null) differs from zero: exclude it from ranking and totals and show a gap in history.

|Time|A|B|C|D|Rank|North·South|Active adjacency|
|---|---|---|---|---|---|---|---|
|0ms|90|70|50|10|ABC|160·50|AB·BC|
|1200ms|45|95|15|80|BDA|140·80|AB|
|2400ms|10|60|50|90|DBC|60·140|BC·CD|
|3600ms|45|Missing|50|80|DCA|45·130|CD|
|4800ms|45|70|15|80|DBA|115·80|AB|

Select B from ranking, regional tree or network. Advance through ranks 2→1→2→absent→2 and values 70→95→60→missing→70. Missing or inactive sites keep their selected ID until explicitly cleared. Fixed undirected AB·BC·CD are demonstration relationships, not evidence of causation or propagation.

Playback advances every 1200ms with 400ms display transitions. Pause stops automatic advancement; manual next and selection remain available. After five readings time resets to zero. History reads the fixed input through the current cursor without storing a separate history.

[Model](../../selection-lab.ts) · [Input](../../selection-observatory-data.ts) · [Screen](../../selection-observatory-screen.tsx) · [Tests](./lab.test.tsx)

## Learning guide

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `selection-observatory` · **Tier**: Integrated · Small flow · **Topic**: State and UI
- **When to read**: When tracking synchronized ranks, regional totals, adjacency and selected site history
- **Keywords**: `#Data viz & D3 selection` `#React & UI binding`
<!-- catalog-meta:end -->

1. **Purpose** — Verification & experiments: Synchronized ranking, regions, adjacency and selected site history · 선택 지점 관측소
2. **APIs used** — `useSelection`, `useMutable`, `useSignal`, `useSnapshot`, `useEffect`
3. **Prerequisites** — [Basic: D3 matrix & SVG circle joins (useSelection)](../basic-selection/)
4. **Run and observe** — Select B · B 선택: 70→95, rank 2→1 Next to reading 4: missing · 4번째 결측; reading 5: reentry · 재진입 Play, pause, resume and clear selection · 재생·정지·재개·선택 해제
5. **Try changing** — Select B and follow missing data, reentry, pause and resume.
6. **Related examples** — [Five D3 data join lessons](../selection-lab/), [Grid partial row rollup](../grid-rollup/)

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'Selected site observatory' in the demo app (`npm run demo:en`) and try the following.

1. Select B from ranking, tree or network, then advance: 70→95 and rank 2→1.
2. Advance to reading four (missing) and five (reentry); B stays selected.
3. Play, pause, resume, then clear selection. Manual next remains available while paused.
<!-- demo-guide:end -->
