# ECS physics & flocking simulation lab

The shared examples implement StateChange, Kickball, Boids ecosystem, traffic, factory logistics, particles, Conway's Game of Life, and a crowd simulation. Open `#ecs` in the English demo after running `npm run demo:en` from the examples directory.

The playground exposes `plain` as a TypeScript reference, `array` for per-row Behavon path updates, `batch` for replacing the changed row array once per tick, and `ecs` for composing Entities (slot and generation tracking), Components (independent TypedArray column `useArrayState` stores), and Systems (ordered system ID `useArrayState` and per-tick staged buffers) without reconstructing row objects every tick. A checkpoint retains the current frame and scene controls in memory until the playground closes. Restore uses the checkpoint's scene and load with the currently selected strategy. The last-tick timer measures the interval from requesting a tick to receiving its completed frame.

- [Shared scenes](../../ecs/scenes.ts)
- [World strategies](../../ecs/world.ts)
- [E/C/S columnar model](../../ecs/ecs-world.ts)
- [Playground](../../ecs/playground.tsx)
- [Eight scene goals, supported factory controls and strategy comparison](../../ecs/TASKS.md)

## Learning guide

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `ecs` · **Tier**: Showcase · Domain theme · **Topic**: Simulations
- **When to read**: When updating large Entity-Component-System column arrays per tick across update strategies with checkpoints
- **Keywords**: `#Games & simulations` `#Large arrays & high-perf` `#Architecture & benchmarks`
<!-- catalog-meta:end -->

1. **Purpose** — Explore eight simulations using the same world interface and four update strategies (plain, array, batch, ecs).
2. **APIs used** — `useArrayState`, `useState`, `useMemo`, `useEffect`, `createModel`, `useMutable`
3. **Prerequisites** — [Basic: Array path updates & dirty tracking (useArrayState)](../basic-array-state/), [Basic: In-place TypedArray mutation (setAt.unsafe)](../basic-array-unsafe/), [Grid partial row rollup](../grid-rollup/)
4. **Run and observe** — In StateChange, set the center and radius, then click Toggle region. Click it again to restore the previous activity. Use Step to advance once, or Play and Pause to advance automatically. Save a checkpoint, change the update strategy, and restore the checkpoint. Step to continue from the saved tick. Try another scene, such as Kickball or Boids ecosystem, and use its scene controls.
5. **Try changing** — Challenge: Save a checkpoint and advance the same scene 5 ticks under plain, array, batch and ecs strategies to verify identical frame convergence.
6. **Related examples** — [Grid partial row rollup](../grid-rollup/), [Multi-trader market exchange simulation](../market-simulation/), [Behavon vs Zustand vs RTK boundary benchmark](../benchmark/), [Grand-strategy-scale ECS verification workload](../ecs-verification/)

## Usage

```tsx
root.render(<EcsExample />)
// Release the playground and its world.
root.unmount()
```

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'ECS physics & flocking simulation lab' in the demo app (`npm run demo:en`) and try the following.

1. In StateChange, set the center and radius, then click Toggle region. Click it again to restore the previous activity.
2. Use Step to advance once, or Play and Pause to advance automatically.
3. Save a checkpoint, change the update strategy, and restore the checkpoint. Step to continue from the saved tick.
4. Follow each scene task and result. In Factory, block six ticks and release two to conserve output and resume consumption. Compare four strategies for 5 ticks from a checkpoint to inspect state, first differences, row/column records and mean completion time. ECS verification is a separate 72-tick comparison.
<!-- demo-guide:end -->
