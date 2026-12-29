# Selection group totals and ratios

## Learning guide

1. **Purpose** — Reuse group totals for display and ratios.
2. **APIs used** — `useSelection`, `useMemo`, `useCallback`, `useSignal`, `useExport`, `useSnapshot`, `useEffect`
3. **Prerequisites** — [Basic: D3 matrix & SVG circle joins (useSelection)](../basic-selection/)
4. **Run and observe** — Move 20 to B and check 10/50 with total 60.
5. **Try changing** — Show B only, switch denominators, then restore the move.
6. **Related examples** — [Five D3 data join lessons](../selection-lab/), [Grid partial row rollup](../grid-rollup/)

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `selection-totals` · **Tier**: Integrated · Small flow · **Topic**: State and UI
- **When to read**: When checking group moves, filtered denominators and aggregation backends
- **Keywords**: `#Data viz & D3 selection` `#React & UI binding` `#State & derivation`
<!-- catalog-meta:end -->

## Run

Run npm run demo:en in examples and open #selection-totals.

Move 20 from A (10 + 20) to B (30): 30/30 becomes 10/50 and the total stays 60. Show B only: the full denominator gives 50/60; the visible denominator gives 50/50. Move back to restore and toggle continuously to observe the latest result. Leaving the screen prevents pending results from publishing.

Requested and actual backends and fallback reasons are shown separately. Unsupported forced wasm/webgpu paths display errors. Aggregation uses f32; these three rows are not a performance comparison.

[Model](../../selection-totals.ts) · [Screen](../../selection-totals-screen.tsx) · [Tests](../../selection-totals.test.ts)

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'Selection group totals and ratios' in the demo app (`npm run demo:en`) and try the following.

1. Click 'Move 20 → B': A=10, B=50, total 60. A is 10/60 (16.7%) and B is 50/60 (83.3%).
2. Check 'Show B only': B stays 50/60 (83.3%). Check 'Use visible total as denominator': B becomes 50/50 (100.0%) while total stays 60. Uncheck both boxes and click 'Move 20 → A': A and B each return to 30/60 (50.0%).
<!-- demo-guide:end -->
