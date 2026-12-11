# Grand-strategy-scale ECS verification workload

A verification workload shaped like the model computation of a grand-strategy game. What it contains, how R1 is built, and how to run the correctness checks and the measurements are in the shared folder's [ECS verification workload README](../../ecs-verification/README.md). This folder holds only the demo screen that compares R0 with R1.

## Learning guide

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `ecs-verification` · **Tier**: Showcase · Domain theme · **Topic**: Architecture and performance comparison
- **When to read**: When putting a grand-strategy-style model of provinces, countries, divisions, and stock on Behavon, checking it against a baseline every Tick, and measuring it by scale
- **Keywords**: `#Games & simulations` `#Large arrays & high-perf` `#DevTools, lint & verification`
<!-- catalog-meta:end -->

1. **Purpose** — Run the baseline R0 and the Behavon implementation R1 together on a small world and compare the published state on every Tick.
2. **APIs used** — `useArrayState`, `useLabelState`, `transaction`, `useState`, `useMutable`, `useEffect`, `useSnapshot`, `createPort`, `createModel`
3. **Prerequisites** — [Basic: Array path updates & dirty tracking (useArrayState)](../basic-array-state/), [Basic: Atomic commit, rollback & Undo (transaction)](../basic-transaction/), [ECS physics & flocking simulation lab](../ecs/)
4. **Run and observe** — Pick a store layout, click 'Run comparison', and read the verdict and the number of frames published.
5. **Try changing** — Challenge: Run the same number of days under the array, label, and row store layouts and check that all three end with the same digest.
6. **Related examples** — [ECS physics & flocking simulation lab](../ecs/), [Behavon vs Zustand vs RTK boundary benchmark](../benchmark/)

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'Grand-strategy-scale ECS verification workload' in the demo app (`npm run demo:en`) and try the following.

1. Leave the store layout at array and the days at 3, then click 'Run comparison'. Ticks compared is 72, the verdict is 'Match', and frames published is 72.
2. Switch the store layout to label, then to row, and run again. The verdict is 'Match' and the digest of the last state equals the one from array.
<!-- demo-guide:end -->

## Files

| File | Contents |
| --- | --- |
| [compare.ts](./compare.ts) | Re-exports `compareR0R1` from [../../ko/ecs-verification/compare.ts](../../ko/ecs-verification/compare.ts): advances R0 and R1 by the same number of Ticks as [r1.test.ts](../../ecs-verification/r1.test.ts) does, compares digests on every Tick, and checks the correctness conditions once a day. |
| [compare-view.tsx](./compare-view.tsx) | The comparison screen. Pick a store layout and a number of days; it runs `compareR0R1` and shows what it returns. |
| `compare-view.test.tsx` | Checks the screen. The comparison itself is tested in [compare.test.ts](../../ko/ecs-verification/compare.test.ts). |

The result on the screen comes from the comparison that just ran in the browser. The time is for reference only and is not a performance measurement; measurements follow the measurement steps in the shared README.
