# ECS verification workload

[한국어](./README.ko.md)

A workload that has the shape of the model calculation of a grand-strategy game: provinces, states, countries, divisions and equipment stock, Systems that run every Tick or every 24 Ticks, divisions and countries that are created and destroyed all the time, and a full save. It exists to measure how far Behavon carries such a model. It is not one of the eight ECS scenes in [examples/ecs](../ecs/) and shares no code with them.

## What is here

| File | What it holds |
| --- | --- |
| [world.ts](./world.ts) | Data layout, map generation and the seven Systems. No Behavon import. |
| [r0.ts](./r0.ts) | R0, the baseline: the Systems on plain typed columns. |
| [r1.ts](./r1.ts) | R1: the same Systems behind the public Behavon API, in three ways to hold the stores (`array`, `label`, `row`). |
| [checks.ts](./checks.ts) | The correctness conditions (conservation, relations, sets, pool) and a state digest. |
| [save.ts](./save.ts) | Full save, restore, and deltas of changed indices. |
| `*.test.ts` | Correctness: R0, R1 against R0 on every Tick, atomicity across stores, scheduling and saves, dirty-record semantics. |
| [measure.test.ts](./measure.test.ts), [components.test.ts](./components.test.ts) | Measurements. They run only when `ECS_VERIFY` is set. |
| [run.mjs](./run.mjs), [rounds.mjs](./rounds.mjs) | Start one measurement per process and keep the logs. |
| [build-candidates.mjs](./build-candidates.mjs), [candidate.vitest.config.mjs](./candidate.vitest.config.mjs) | Experimental builds with another dirty-record representation, and the config that loads one. |

## How R1 is built

A value passed to `setAt` cannot be read until the next evaluation, and later Systems of a Tick depend on earlier ones. So the Tick handler runs every System on a working copy, and writes the changed indices into the stores only after all of them succeeded. A consumer reads what the Model publishes: one frame per confirmed evaluation.

## Run the correctness tests

```sh
cd examples
node ../scripts/run-vitest.mjs run ecs-verification
```

## Run a measurement

Measurements use the production build of the package and one process per configuration. Run them on an otherwise idle machine. Logs go to `test-results/ecs/<round>/`.

```sh
cd examples
node ecs-verification/run.mjs point  --round try --impl r0 --divisions 10000 --active 20
node ecs-verification/run.mjs point  --round try --impl r1 --held boxes --divisions 10000 --active 20
node ecs-verification/run.mjs search --round try --impl r1 --strategy label --active 20
node ecs-verification/run.mjs long   --round try --impl r1 --divisions 10000 --ticks 113965
```

`--active` is the share of divisions that move and fight, in twentieths (1, 10 or 20). To measure an experimental build, run `node examples/ecs-verification/build-candidates.mjs` from the repository root once, then add `--variant bitset` (or `lazy`, `range`, `double`). The runner accepts `--round`, `--variant`, `--impl`, `--divisions`, `--active`, `--provinceDivisor`, `--countries`, `--equipment`, `--battalions`, `--support`, `--seed`, `--warmup`, `--ticks`, `--window`, `--strategy`, `--flush`, `--autoDivisor`, `--journal`, `--held`, `--save` and `--repeats` (query repetitions for `queries`), written as `--name value` or `--name=value`. An unknown option, a key without `--` or in other letter case, an option without a value, or the same option given twice ends with exit code 1 before anything is measured. Options with fixed values take only these: `--impl` `r0`, `r1`; `--strategy` `array`, `label`, `row`; `--flush` `index`, `root`, `auto`; `--held` `flat`, `rows`, `boxes`; `--journal` and `--save` `1`, `0`. Any other value ends the same way.

`search` starts its search at 10,000 divisions and does not take `--divisions`.
