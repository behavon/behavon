# Behavon vs Zustand vs RTK boundary benchmark

Compare Behavon, Zustand and Redux Toolkit across 21 core and 39 extended production workloads.

## Learning guide

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `benchmark` · **Tier**: Showcase · Domain theme · **Topic**: Architecture and performance comparison
- **When to read**: When benchmarking Behavon against Zustand and Redux Toolkit across state, partial-array, and React workloads
- **Keywords**: `#Large arrays & high-perf` `#Architecture & benchmarks` `#DevTools, lint & verification`
<!-- catalog-meta:end -->

1. **Purpose** — Compare Behavon, Zustand and Redux Toolkit across 21 core and 39 extended production workloads.
2. **APIs used** — `useState`, `useArrayState`, `useMemo`, `useLabelState`, `transaction`, `useSnapshot`
3. **Prerequisites** — [Basic: State updates (useState)](../basic-state/), [Basic: Array path updates & dirty tracking (useArrayState)](../basic-array-state/), [Basic: Atomic commit, rollback & Undo (transaction)](../basic-transaction/)
4. **Run and observe** — Pick a load and repetition count, then choose Run all 21. Compare final publication in scenario 1 and the one, zero and two observers in scenario 2. Inspect setup and listener checks in 3 and 4. Compare implementations within each aggregate in 5. Check raw exposure separately from settlement in 6A, then inspect unrelated renders in 7. Choose Extended 8–20 and run the 39 cases. Scenario 15 defaults to one second. Keep the tab visible for 20.
5. **Try changing** — Challenge: Compare Light vs Standard load across scenarios 1A/1B (compute vs publish), 5 (partial row rollup), 6A (atomic transfer), and 7 (isolated renders).
6. **Related examples** — [ECS physics & flocking simulation lab](../ecs/), [Grid partial row rollup](../grid-rollup/), [Multi-trader market exchange simulation](../market-simulation/)

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'Behavon vs Zustand vs RTK boundary benchmark' in the demo app (`npm run demo:en`) and try the following.

1. Pick a load and repetition count, then choose Run all 21. Each measurement shows its checksum and PASS or FAIL: PASS requires the expected checksum and zero errors. A fast FAIL is not a successful result.
2. Compare final publication in scenario 1 and the one, zero and two observers in scenario 2.
3. Inspect setup and listener checks in 3 and 4. Compare implementations within each aggregate in 5.
4. Check raw exposure separately from settlement in 6A, then inspect unrelated renders in 7.
5. Choose Extended 8–20 and run the 39 cases. Scenario 15 defaults to one second. Keep the tab visible for 20.
<!-- demo-guide:end -->

## Extended cases 8–20

[Extended workloads](../../benchmark/measure.tsx) apply identical input, output and observation contracts while exercising each library's own patterns (domain module lifecycles, `useMemo`/selector derivations, `useState` batching, `useArrayState`/Immer path updates and `useConnect` module wiring) through settled completion. Three variants each cover 8 lifecycle, 9 subscription churn, 10 derivations, 11 identical input, 12 batches, 13 large state, 14 cancellation, 15 sustained load, 16 changing dependencies, 17 messaging, 18 React lifecycle, 19 event bursts and 20 frame intervals.

The Behavon implementations of 8B and 15B (create, use and release one Model over and over) and of 3A, 3B and 4B (one Model per item) are comparison setups that give all three implementations the same work. They run, but they are not the recommended design: at that scale one Model holds many items as state (4C).

Minute-scale runs of 15 execute once per implementation. At 30 minutes, 15A–C takes at least 270 minutes. Optional heap figures include page-wide activity. Scenario 20 records requestAnimationFrame intervals at the display rate and requires a visible tab. Export extended JSON separately.

## Comparison design

A explores isolated state and publication in Behavon, B direct updates in Zustand, and C centralized commands in Redux Toolkit. All three implementations receive the same inputs and observation requirements within each cell. Compare times within a cell because different columns can require different work.

| Task | A · Isolation and publication | B · Direct updates | C · Central state and commands |
| --- | --- | --- | --- |
| 1. State and derived values | Reactive derivation | Direct accumulation | Statistics command |
| 2. Sensor and display | Selective updates | No subscribers | Two selectors |
| 3. Panel updates | Isolated panels | Direct readback | Central selection |
| 4. Large subscriber set | Channel fan-out | One to one | Central selection |
| 5. Grid · ten columns | Per-row maxima | Direct delta | Live aggregate |
| 6. Atomic transfers | Independent accounts | Single state | Transfer and audit |
| 7. React commits | Isolated cards | Batched writes | Central selection |

## Reading the results

- Scenario 1 uses the same stream. A and B compute sum and mean. C also tracks the maximum. Behavon publishes once at the end. Scenario 2 keeps precision fixed and adds a threshold alarm at 23 in C.
- Scenarios 3 and 4 rotate through eight keys. Multiple readers share each channel in 4A, so more notices are expected. Setup time is separate.
- 5A recomputes row maxima. All three use cell deltas in 5B and 5C, with live total subscriptions in C.
- Every fifth transfer requests 99,999 and is refused. In 6A independent accounts credit first. Behavon rolls back a failed transfer and the others compensate. B uses one state and C updates the accepted count in the same command.
- Settlement checks include balances and notices after each transfer. Direct observers count intermediate totals different from 20,000 during accepted and refused transfers separately. A settlement PASS can coexist with such exposure.
- Scenario 7 checks unrelated renders and all final cards. B groups up to four updates. Timing excludes mount and paint.

The [runner](./runner.ts) rotates the order on each repeat. Failures take precedence over medians. JSON samples contain individual runs. See [shared checks](./contracts.ts), [Behavon](./behavon-impl.ts), [Zustand](./zustand-impl.ts), [Redux Toolkit](./rtk-impl.ts) and [React](./react-e2e.tsx).

Up to 101 runs. Each sample's chunkMs stores equal-work durations in ms. distributions pools chunk averages (µs/op) across repeats. p50 uses the median, p95 and p99 use nearest rank with at least 20 and 100 chunks respectively. CV is population standard deviation divided by mean as a percentage. Relative spikes exceed 5× p50 and absolute spikes exceed 1000/60 ms per chunk. Short tails count toward total time only.

## State transition measurements on 2026-12-22

We ran the English production runner on headless Edge 159.0.4402.72, Windows 10.0.26300, i7-12700H at heavy load. Each build ran nine times in each direction with rotating library order. All validation checks passed. Cells show Behavon time in µs per input as median ± median absolute deviation / p95 of 250-input chunk averages. The 1B control ran 40,000 inputs without yielding to limit timer quantization.

| Case | Before | 231be41 | 140bda2 | Working tree with S4 and S1 |
|---|---:|---:|---:|---:|
| pure-updates/A | 0.785 ± 0.095 / 1.6 | 0.670 ± 0.065 / 1.2 | 0.600 ± 0.070 / 1.2 | 0.605 ± 0.025 / 1.2 |
| pure-updates/B | 0.415 ± 0.060 / 0.8 | 0.305 ± 0.075 / 0.8 | 0.305 ± 0.050 / 0.8 | 0.265 ± 0.040 / 0.8 |
| pure-updates/C | 0.765 ± 0.085 / 1.6 | 0.660 ± 0.065 / 1.2 | 0.610 ± 0.055 / 1.2 | 0.600 ± 0.055 / 1.2 |
| high-freq-boundary/A | 4.665 ± 0.275 / 9.2 | 3.305 ± 0.280 / 6.0 | 2.365 ± 0.130 / 4.4 | 2.390 ± 0.165 / 4.0 |
| incremental-array/A | 1.200 ± 0.200 / 4.0 | 1.200 ± 0.200 / 2.8 | 1.200 ± 0.200 / 2.8 | 1.100 ± 0.100 / 2.8 |
| atomic-transaction/A | 16.850 ± 0.950 / 32.0 | 15.400 ± 1.500 / 30.4 | 13.350 ± 1.250 / 32.4 | 12.550 ± 1.200 / 30.8 |
| 1B · 40k | 0.142 ± 0.010 / – | 0.113 ± 0.003 / – | 0.117 ± 0.005 / – | 0.113 ± 0.004 / – |
| SHA-256 | a302025cd45e | d25731232632 | 071ced3bcea2 | 2838a12672cf |

1A flushes pending updates every 250 inputs. The 1A median change from 231be41 to 140bda2 was within measurement variability. Flushing after every input without yielding in the Korean driver gave 5.310 → 3.940 → 2.910 → 2.760 µs in column order. The 6A chunk p95 rose between the two commits.

The last row gives the first 12 digits of each runner bundle hash. Local samples and build metadata are in the Git-ignored directory `plan/archive/2026-12-22/state-transition-bench/review-075-076-2026-12-22/` in `results.json` and `manifest.json`.
