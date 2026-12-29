# Behavon examples

62 bilingual examples (22 Basic · 19 Integrated · 21 Showcase). This directory is a separate package from `behavon` and uses only the public API of the published `behavon` package. ([Root overview](../README.md) · [한국어](../ko/README.md))

## Running

```sh
# build behavon first, from the repository root
npm run build

cd examples
npm install
npm run demo:en   # interactive browser overview map + 14 theme keyword filters
npm test          # typecheck, README snippet check, lint, catalog & all tests
```

`npm test` runs the typecheck, the extracted README snippet typecheck, the [lint](../../docs/en/lint.md), the exhaustive public API and tag taxonomy check ([feature-catalog.test.ts](../feature-catalog.test.ts)), the Korean/English parity and demo bundle check ([parity.test.ts](../parity.test.ts)), and every example test. `npm run demo:en` opens the [demo app](./demo/) with a self-guided overview home, a 6-step starter path, and multi-tag keyword chips across all 62 cases.

## Three tiers by depth

| Tier | User question | Scope |
| --- | --- | --- |
| **Basic · Single feature** | What changes when I use this one public feature? | One public API with minimal setup; change one input and explain the resulting difference |
| **Integrated · Small flow** | How do I connect these features together? | A compact end-to-end flow from input through state, async work, transactions, and UI output |
| **Showcase · Domain theme** | How do I apply this to my own project? | Domain problems across servers, simulations, editors, architecture benchmarks, and rule/language engines with modification challenges |

Every example's canonical title, stable folder ID, entry reason (**When to read**), 14 theme/domain keywords, and the exhaustive public API correspondence table (`behavon`, `behavon/inspector`, `behavon/eslint`, `behavon/time`, `behavon/testing`) live in [catalog.ts](../catalog.ts) as a single source of truth shared by the index below and the demo app.

<!-- catalog-index:start (generated from catalog.ts; npm run docs:examples-index) -->

## Recommended 6-step starter path

If you are new to Behavon, open these 6 examples in order to cover state updates, React binding, multi-Model wiring, async cancellation, and atomic transaction rollback.

| Step | Example (`id` · Title) | When to read |
| --- | --- | --- |
| 1 | [`basic-state`](./basic-state/) · Basic: State updates (useState) | When learning how to declare Model state outside React and compare direct replacement vs functional batching |
| 2 | [`counter`](./counter/) · Counter | When wiring your first standalone Model to a React screen through a public Port and Snapshot |
| 3 | [`todo-list`](./todo-list/) · Todo list | When separating domain reducer logic from a Presenter Model with fine-grained per-area Snapshots |
| 4 | [`team-board`](./team-board/) · Team board | When assembling Member, Task, and Summary Models with Signal/Slot wiring and background persistence |
| 5 | [`search`](./search/) · Live search with stale-query cancellation | When cancelling in-flight search API requests automatically as the user types to eliminate race conditions |
| 6 | [`bank-transfer`](./bank-transfer/) · Atomic multi-account bank transfer | When updating balances across multiple independent Account Models in one atomic transaction with full rollback |

## Browse by theme & domain keywords

Many examples span multiple concerns (e.g. `ecs` covers simulations, high-perf arrays, and architecture). Expand any keyword below to jump right in, or run `npm run demo:en` to filter interactively by combining multiple keyword chips.

### Core mechanisms

<details>
<summary><strong>#State & derivation</strong> (10) — Declaring Model state, reducer transitions, memoized derivations, and mutable buffers</summary>

- [`basic-state`](./basic-state/) **Basic: State updates (useState)** — When learning how to declare Model state outside React and compare direct replacement vs functional batching
- [`basic-reducer`](./basic-reducer/) **Basic: Reducer transitions (useReducer)** — When centralizing multiple action transitions and invariants inside a single pure reducer
- [`basic-memo`](./basic-memo/) **Basic: Derived memoization (useMemo · useCallback)** — When recomputing derived data only on declared dependency changes while preserving reference identity
- [`basic-mutable`](./basic-mutable/) **Basic: Imperative mutable buffer (useMutable)** — When buffering imperative data or references without triggering Model re-evaluations
- [`basic-external-store`](./basic-external-store/) **Basic: External JS store subscription (useSyncExternalStore)** — When bridging an existing plain-JS store or external subscription source into a Behavon Model
- [`basic-array-state`](./basic-array-state/) **Basic: Array path updates & dirty tracking (useArrayState)** — When updating nested array elements by path and inspecting only the changed dirty indices
- [`basic-effect`](./basic-effect/) **Basic: Effect setup & cleanup order (useEffect)** — When running side-effect setup after state commit and cleaning up on dependency change or disposal
- [`counter`](./counter/) **Counter** — When wiring your first standalone Model to a React screen through a public Port and Snapshot
- [`selection-totals`](./selection-totals/) **Selection group totals and ratios** — When checking group moves, filtered denominators and aggregation backends
- [`todo-list`](./todo-list/) **Todo list** — When separating domain reducer logic from a Presenter Model with fine-grained per-area Snapshots

</details>

<details>
<summary><strong>#React & UI binding</strong> (15) — Exposing Ports and Snapshots to update only subscribed React components</summary>

- [`mobility-analytics`](./mobility-analytics/) **Urban mobility analytics** — When exploring synthetic trip filters, aggregates and actual execution paths
- [`analytics-benchmark`](./analytics-benchmark/) **Mobility analytics engine comparison** — When exploring synthetic trip filters, aggregates and actual execution paths
- [`basic-selection`](./basic-selection/) **Basic: D3 matrix & SVG circle joins (useSelection)** — When learning D3-style keyed and nested Enter/Update/Exit data joins on visual targets
- [`basic-port-snapshot`](./basic-port-snapshot/) **Basic: Ports & selective Snapshots (createPort · useSnapshot)** — When declaring a Model's public Port and re-rendering only subscribers of changed child Snapshots
- [`basic-external-store`](./basic-external-store/) **Basic: External JS store subscription (useSyncExternalStore)** — When bridging an existing plain-JS store or external subscription source into a Behavon Model
- [`counter`](./counter/) **Counter** — When wiring your first standalone Model to a React screen through a public Port and Snapshot
- [`selection-totals`](./selection-totals/) **Selection group totals and ratios** — When checking group moves, filtered denominators and aggregation backends
- [`selection-lab`](./selection-lab/) **Five D3 data join lessons** — When implementing five classic D3 data joins (letters, constancy, tree, force, horizon) with React and useSelection
- [`selection-observatory`](./selection-observatory/) **Selected site observatory** — When tracking synchronized ranks, regional totals, adjacency and selected site history
- [`todo-list`](./todo-list/) **Todo list** — When separating domain reducer logic from a Presenter Model with fine-grained per-area Snapshots
- [`team-board`](./team-board/) **Team board** — When assembling Member, Task, and Summary Models with Signal/Slot wiring and background persistence
- [`search`](./search/) **Live search with stale-query cancellation** — When cancelling in-flight search API requests automatically as the user types to eliminate race conditions
- [`upload-queue`](./upload-queue/) **Sequential upload queue** — When processing file uploads strictly one by one in a queue while allowing active-item cancellation
- [`chat`](./chat/) **Live chat & WebSocket lifecycle** — When managing WebSocket connect/disconnect lifecycles, server drop detection ('lost'), and reconnection
- [`mv-patterns`](./mv-patterns/) **MVP vs MVVM vs MVA architecture comparison** — When holding temperature and mode behavior fixed on one Thermostat to compare MVP, MVVM, and MVA UI wiring

</details>

<details>
<summary><strong>#Model assembly & wiring</strong> (15) — Parent-child Model observation (useModel), Signal/Slot wiring (useConnect), and event rules (useRules)</summary>

- [`basic-model-hierarchy`](./basic-model-hierarchy/) **Basic: Child Model observation (useModel)** — When a parent Model needs to read child Model outputs reactively and update child inputs
- [`basic-connect`](./basic-connect/) **Basic: Signal/Slot wiring & event rules (useConnect · useListen · useRules)** — When wiring decoupled Models via Signal/Slot connections or evaluating rules over listened Signals
- [`basic-heartbeat`](./basic-heartbeat/) **Basic: Shared periodic ticks (Heartbeat)** — When sharing a single start/stop periodic tick source across Models via behavon/time
- [`basic-deadline`](./basic-deadline/) **Basic: Replaceable timeout deadlines (Deadline)** — When scheduling an absolute timeout deadline and cleanly replacing or cancelling it on retry
- [`todo-list`](./todo-list/) **Todo list** — When separating domain reducer logic from a Presenter Model with fine-grained per-area Snapshots
- [`team-board`](./team-board/) **Team board** — When assembling Member, Task, and Summary Models with Signal/Slot wiring and background persistence
- [`grid-rollup`](./grid-rollup/) **Grid partial row rollup** — When recomputing only edited rows in a 2D grid and rolling sums up to a parent Model via useModel
- [`grid-events`](./grid-events/) **Grid row-delta event wiring** — When wiring two decoupled grid Models externally via useConnect to push only changed row deltas
- [`quote-request`](./quote-request/) **Concurrent multi-supplier quote aggregation** — When fanning out requests to multiple supplier Models concurrently and updating the best quote as replies arrive
- [`bank-transfer`](./bank-transfer/) **Atomic multi-account bank transfer** — When updating balances across multiple independent Account Models in one atomic transaction with full rollback
- [`library-circulation`](./library-circulation/) **Library circulation & Undo/Redo history** — When coordinating cascading book/member/reservation transactions with operation-level Undo/Redo history
- [`api-server`](./api-server/) **Headless HTTP member API server** — When building a headless Node.js HTTP gateway, auth service, and user store as Models with ordered shutdown
- [`market-simulation`](./market-simulation/) **Multi-trader market exchange simulation** — When running a deterministic seeded exchange simulation across Clock, Trader, and atomic settlement Models
- [`subject-oriented-editor`](./subject-oriented-editor/) **Subject-Oriented (SOP) document editor** — When composing independent editing, versioning, and locking Subjects through a DocumentPort that defines version-on-save and lock blocking
- [`mv-patterns`](./mv-patterns/) **MVP vs MVVM vs MVA architecture comparison** — When holding temperature and mode behavior fixed on one Thermostat to compare MVP, MVVM, and MVA UI wiring

</details>

<details>
<summary><strong>#Async, network & resources</strong> (10) — Auto-cancelling stale requests (latest), serial queues, and socket/session open-close lifecycles</summary>

- [`basic-effect`](./basic-effect/) **Basic: Effect setup & cleanup order (useEffect)** — When running side-effect setup after state commit and cleaning up on dependency change or disposal
- [`basic-resource`](./basic-resource/) **Basic: Resource open, graceful close & abort (useResource)** — When managing open/close resources and distinguishing graceful action drain (close) from immediate abort
- [`basic-future-latest`](./basic-future-latest/) **Basic: Keep latest async request (useFuture · latest)** — When automatically aborting superseded async runs so late stale responses never overwrite newer ones
- [`basic-future-serial`](./basic-future-serial/) **Basic: Sequential async queue (useFuture · serial)** — When queuing async tasks so each starts strictly after the previous one finishes or is cancelled
- [`team-board`](./team-board/) **Team board** — When assembling Member, Task, and Summary Models with Signal/Slot wiring and background persistence
- [`search`](./search/) **Live search with stale-query cancellation** — When cancelling in-flight search API requests automatically as the user types to eliminate race conditions
- [`upload-queue`](./upload-queue/) **Sequential upload queue** — When processing file uploads strictly one by one in a queue while allowing active-item cancellation
- [`chat`](./chat/) **Live chat & WebSocket lifecycle** — When managing WebSocket connect/disconnect lifecycles, server drop detection ('lost'), and reconnection
- [`db-session`](./db-session/) **Database session & in-flight query drain** — When running queries on a DB session resource and handling graceful drain (close) vs immediate abort
- [`quote-request`](./quote-request/) **Concurrent multi-supplier quote aggregation** — When fanning out requests to multiple supplier Models concurrently and updating the best quote as replies arrive

</details>

<details>
<summary><strong>#Time, ticks & deadlines</strong> (3) — Shared periodic ticks (Heartbeat), replaceable deadlines (Deadline), and stepped clocks</summary>

- [`basic-heartbeat`](./basic-heartbeat/) **Basic: Shared periodic ticks (Heartbeat)** — When sharing a single start/stop periodic tick source across Models via behavon/time
- [`basic-deadline`](./basic-deadline/) **Basic: Replaceable timeout deadlines (Deadline)** — When scheduling an absolute timeout deadline and cleanly replacing or cancelling it on retry
- [`market-simulation`](./market-simulation/) **Multi-trader market exchange simulation** — When running a deterministic seeded exchange simulation across Clock, Trader, and atomic settlement Models

</details>

### Application & system domains

<details>
<summary><strong>#Large arrays & high-perf</strong> (9) — Nested array and TypedArray path updates, dirty-index tracking, and execution-boundary benchmarks</summary>

- [`mobility-analytics`](./mobility-analytics/) **Urban mobility analytics** — When exploring synthetic trip filters, aggregates and actual execution paths
- [`analytics-benchmark`](./analytics-benchmark/) **Mobility analytics engine comparison** — When exploring synthetic trip filters, aggregates and actual execution paths
- [`basic-array-state`](./basic-array-state/) **Basic: Array path updates & dirty tracking (useArrayState)** — When updating nested array elements by path and inspecting only the changed dirty indices
- [`basic-array-unsafe`](./basic-array-unsafe/) **Basic: In-place TypedArray mutation (setAt.unsafe)** — When mutating a Float32Array in place without allocation overhead while manually marking dirty slots
- [`grid-rollup`](./grid-rollup/) **Grid partial row rollup** — When recomputing only edited rows in a 2D grid and rolling sums up to a parent Model via useModel
- [`grid-events`](./grid-events/) **Grid row-delta event wiring** — When wiring two decoupled grid Models externally via useConnect to push only changed row deltas
- [`ecs`](./ecs/) **ECS physics & flocking simulation lab** — When updating large Entity-Component-System column arrays per tick across update strategies with checkpoints
- [`ecs-verification`](./ecs-verification/) **Grand-strategy-scale ECS verification workload** — When putting a grand-strategy-style model of provinces, countries, divisions, and stock on Behavon, checking it against a baseline every Tick, and measuring it by scale
- [`benchmark`](./benchmark/) **Behavon vs Zustand vs RTK boundary benchmark** — When benchmarking Behavon against Zustand and Redux Toolkit across state, partial-array, and React workloads

</details>

<details>
<summary><strong>#Transactions & Undo/Redo</strong> (6) — Atomic multi-state/multi-Model commit, failure rollback, and operation-level Undo/Redo history</summary>

- [`basic-transaction`](./basic-transaction/) **Basic: Atomic commit, rollback & Undo (transaction)** — When locking multiple states to commit atomically, roll back on invariant failure, and track Undo/Redo
- [`basic-transaction-atomic`](./basic-transaction-atomic/) **Basic: Commit or roll back a transfer with transaction.atomic** — When coordinating a transfer across Models using synchronous replies
- [`bank-transfer`](./bank-transfer/) **Atomic multi-account bank transfer** — When updating balances across multiple independent Account Models in one atomic transaction with full rollback
- [`library-circulation`](./library-circulation/) **Library circulation & Undo/Redo history** — When coordinating cascading book/member/reservation transactions with operation-level Undo/Redo history
- [`market-simulation`](./market-simulation/) **Multi-trader market exchange simulation** — When running a deterministic seeded exchange simulation across Clock, Trader, and atomic settlement Models
- [`role-oriented-bank`](./role-oriented-bank/) **Role-Oriented (ROP) dynamic bank context** — When Accounts and balances must survive savings-role unbinding while transfer roles live only for one operation

</details>

<details>
<summary><strong>#Data viz & D3 selection</strong> (6) — Binding data to visual targets via D3-style Enter/Update/Exit keyed and nested selections</summary>

- [`mobility-analytics`](./mobility-analytics/) **Urban mobility analytics** — When exploring synthetic trip filters, aggregates and actual execution paths
- [`analytics-benchmark`](./analytics-benchmark/) **Mobility analytics engine comparison** — When exploring synthetic trip filters, aggregates and actual execution paths
- [`basic-selection`](./basic-selection/) **Basic: D3 matrix & SVG circle joins (useSelection)** — When learning D3-style keyed and nested Enter/Update/Exit data joins on visual targets
- [`selection-totals`](./selection-totals/) **Selection group totals and ratios** — When checking group moves, filtered denominators and aggregation backends
- [`selection-lab`](./selection-lab/) **Five D3 data join lessons** — When implementing five classic D3 data joins (letters, constancy, tree, force, horizon) with React and useSelection
- [`selection-observatory`](./selection-observatory/) **Selected site observatory** — When tracking synchronized ranks, regional totals, adjacency and selected site history

</details>

<details>
<summary><strong>#Games & simulations</strong> (3) — Entity-Component-System (ECS) worlds and deterministic multi-agent market simulations</summary>

- [`market-simulation`](./market-simulation/) **Multi-trader market exchange simulation** — When running a deterministic seeded exchange simulation across Clock, Trader, and atomic settlement Models
- [`ecs`](./ecs/) **ECS physics & flocking simulation lab** — When updating large Entity-Component-System column arrays per tick across update strategies with checkpoints
- [`ecs-verification`](./ecs-verification/) **Grand-strategy-scale ECS verification workload** — When putting a grand-strategy-style model of provinces, countries, divisions, and stock on Behavon, checking it against a baseline every Tick, and measuring it by scale

</details>

<details>
<summary><strong>#Server & backend</strong> (5) — Headless Node HTTP gateway/service/store assembly plus DB and WebSocket session lifecycles</summary>

- [`basic-resource`](./basic-resource/) **Basic: Resource open, graceful close & abort (useResource)** — When managing open/close resources and distinguishing graceful action drain (close) from immediate abort
- [`chat`](./chat/) **Live chat & WebSocket lifecycle** — When managing WebSocket connect/disconnect lifecycles, server drop detection ('lost'), and reconnection
- [`db-session`](./db-session/) **Database session & in-flight query drain** — When running queries on a DB session resource and handling graceful drain (close) vs immediate abort
- [`api-server`](./api-server/) **Headless HTTP member API server** — When building a headless Node.js HTTP gateway, auth service, and user store as Models with ordered shutdown
- [`reflective-workflow`](./reflective-workflow/) **Live-compiled order approval workflow** — When compiling and hot-installing new approval or audit stages into a live order workflow at runtime

</details>

<details>
<summary><strong>#Architecture & benchmarks</strong> (6) — MVP/MVVM/MVA views, Subject- and Role-Oriented composition, and Zustand/RTK comparisons</summary>

- [`api-server`](./api-server/) **Headless HTTP member API server** — When building a headless Node.js HTTP gateway, auth service, and user store as Models with ordered shutdown
- [`ecs`](./ecs/) **ECS physics & flocking simulation lab** — When updating large Entity-Component-System column arrays per tick across update strategies with checkpoints
- [`subject-oriented-editor`](./subject-oriented-editor/) **Subject-Oriented (SOP) document editor** — When composing independent editing, versioning, and locking Subjects through a DocumentPort that defines version-on-save and lock blocking
- [`role-oriented-bank`](./role-oriented-bank/) **Role-Oriented (ROP) dynamic bank context** — When Accounts and balances must survive savings-role unbinding while transfer roles live only for one operation
- [`mv-patterns`](./mv-patterns/) **MVP vs MVVM vs MVA architecture comparison** — When holding temperature and mode behavior fixed on one Thermostat to compare MVP, MVVM, and MVA UI wiring
- [`benchmark`](./benchmark/) **Behavon vs Zustand vs RTK boundary benchmark** — When benchmarking Behavon against Zustand and Redux Toolkit across state, partial-array, and React workloads

</details>

<details>
<summary><strong>#DevTools, lint & verification</strong> (4) — Causality inspection, state diffs, offline replay, Hook ESLint rules, and oracle verification</summary>

- [`basic-inspector`](./basic-inspector/) **Basic: Causality inspection & Hook lint (inspector · eslint)** — When tracing state-change causality, diffs, and offline replays or configuring Behavon's ESLint rules
- [`ecs-verification`](./ecs-verification/) **Grand-strategy-scale ECS verification workload** — When putting a grand-strategy-style model of provinces, countries, divisions, and stock on Behavon, checking it against a baseline every Tick, and measuring it by scale
- [`benchmark`](./benchmark/) **Behavon vs Zustand vs RTK boundary benchmark** — When benchmarking Behavon against Zustand and Redux Toolkit across state, partial-array, and React workloads
- [`lolli-verification`](./lolli-verification/) **Differential verification of Lolli interpreter** — When cross-checking a rule-based language interpreter against an independent oracle via seeded property testing

</details>

### Rule machines & PL specialty (optional deep dives)

<details>
<summary><strong>#State machines & workflows</strong> (10) — Finite state machines (traffic light, vending, elevator) and dynamic order/approval workflows</summary>

- [`basic-machine`](./basic-machine/) **Basic: Rule-based state machine (useMachine)** — When replacing nested branches with declarative pattern-matching rewrite rules (rl/crl) and traces
- [`basic-machine-meta`](./basic-machine-meta/) **Basic: Runtime rule reflection & hot-swapping (meta*)** — When inspecting and hot-swapping a running machine's rules from a supervisor machine at runtime
- [`traffic-light`](./traffic-light/) **Traffic light state machine** — When modeling cyclic FSM transitions plus a single wildcard fault rule matching every active state
- [`turnstile`](./turnstile/) **Turnstile token machine** — When feeding external inputs as bag tokens consumed by state-transition rules
- [`vending-machine`](./vending-machine/) **Vending machine coin & stock rules** — When modeling coins and inventory as multiset tokens for declarative purchase, depletion, and refund rules
- [`elevator`](./elevator/) **Elevator floor-selection strategy** — When combining conditional rules (crl) with a custom selection strategy to pick the nearest called floor
- [`media-player`](./media-player/) **Media player nested states** — When nesting sub-modes inside an outer power state so powering off resets inner state in one rule
- [`reflective-workflow`](./reflective-workflow/) **Live-compiled order approval workflow** — When compiling and hot-installing new approval or audit stages into a live order workflow at runtime
- [`linear-logic-kitchen`](./linear-logic-kitchen/) **Linear-logic resource consumption kitchen** — When modeling consumable resources vs persistent tools as linear multiset rewrite rules
- [`reflective-order`](./reflective-order/) **Policy-driven live order rule hot-swapping** — When a policy machine dynamically adds and removes refund or shipping rules on a live order machine

</details>

<details>
<summary><strong>#Logic, constraints & PL</strong> (14) — Term rewriting, lambda calculus, constraint solving, meta-interpreters, and Lolli linear logic</summary>

- [`basic-machine-meta`](./basic-machine-meta/) **Basic: Runtime rule reflection & hot-swapping (meta*)** — When inspecting and hot-swapping a running machine's rules from a supervisor machine at runtime
- [`reflective-workflow`](./reflective-workflow/) **Live-compiled order approval workflow** — When compiling and hot-installing new approval or audit stages into a live order workflow at runtime
- [`boolean-simplifier`](./boolean-simplifier/) **Boolean expression simplifier** — When simplifying symbolic Boolean ASTs step by step using declarative algebraic rewrite rules
- [`peano-arithmetic`](./peano-arithmetic/) **Peano structural arithmetic** — When computing addition and multiplication purely by structural term rewriting over zero and s(N)
- [`lambda-calculus`](./lambda-calculus/) **Untyped lambda calculus & step budgets** — When reducing untyped lambda calculus terms with capture-avoiding substitution and step-budget limits
- [`forward-chaining`](./forward-chaining/) **Forward-chaining Datalog-style inference** — When deriving transitive facts to a fixed point without duplicates using guarded multiset rules
- [`linear-logic-kitchen`](./linear-logic-kitchen/) **Linear-logic resource consumption kitchen** — When modeling consumable resources vs persistent tools as linear multiset rewrite rules
- [`reflective-order`](./reflective-order/) **Policy-driven live order rule hot-swapping** — When a policy machine dynamically adds and removes refund or shipping rules on a live order machine
- [`constraint-story-designer`](./constraint-story-designer/) **Arc-consistency constraint story designer** — When pruning finite-domain choices via arc-consistency constraint propagation with hot-swappable genre packs
- [`rule-compiler`](./rule-compiler/) **Meta-rule safety checker & inverse compiler** — When checking whether inversion can recover lost input and installing only inverse rules without undetermined variables
- [`reflective-interpreter`](./reflective-interpreter/) **Meta-circular interpreter & Reflective Tower** — When interpreting rules and terms as data to observe repeated-variable checks, subterm application paths, and fuel limits
- [`strategy-language`](./strategy-language/) **Rewrite strategy DSL & optimizer** — When separating domain rules from execution policy and comparing whether strategy optimization preserves order, results, and budget exhaustion
- [`lolli-interpreter`](./lolli-interpreter/) **Lolli linear-logic proof search interpreter** — When implementing goal-directed intuitionistic linear logic (Lolli) proof search purely as rewrite rules
- [`lolli-verification`](./lolli-verification/) **Differential verification of Lolli interpreter** — When cross-checking a rule-based language interpreter against an independent oracle via seeded property testing

</details>

## 1. Basic · Single-feature exercises (22)

| Example (`id` · Title) | When to read | Keywords |
| --- | --- | --- |
| [`basic-state`](./basic-state/) · Basic: State updates (useState) | When learning how to declare Model state outside React and compare direct replacement vs functional batching | `#State & derivation` |
| [`basic-reducer`](./basic-reducer/) · Basic: Reducer transitions (useReducer) | When centralizing multiple action transitions and invariants inside a single pure reducer | `#State & derivation` |
| [`basic-memo`](./basic-memo/) · Basic: Derived memoization (useMemo · useCallback) | When recomputing derived data only on declared dependency changes while preserving reference identity | `#State & derivation` |
| [`basic-selection`](./basic-selection/) · Basic: D3 matrix & SVG circle joins (useSelection) | When learning D3-style keyed and nested Enter/Update/Exit data joins on visual targets | `#Data viz & D3 selection` `#React & UI binding` |
| [`basic-mutable`](./basic-mutable/) · Basic: Imperative mutable buffer (useMutable) | When buffering imperative data or references without triggering Model re-evaluations | `#State & derivation` |
| [`basic-port-snapshot`](./basic-port-snapshot/) · Basic: Ports & selective Snapshots (createPort · useSnapshot) | When declaring a Model's public Port and re-rendering only subscribers of changed child Snapshots | `#React & UI binding` |
| [`basic-external-store`](./basic-external-store/) · Basic: External JS store subscription (useSyncExternalStore) | When bridging an existing plain-JS store or external subscription source into a Behavon Model | `#React & UI binding` `#State & derivation` |
| [`basic-model-hierarchy`](./basic-model-hierarchy/) · Basic: Child Model observation (useModel) | When a parent Model needs to read child Model outputs reactively and update child inputs | `#Model assembly & wiring` |
| [`basic-array-state`](./basic-array-state/) · Basic: Array path updates & dirty tracking (useArrayState) | When updating nested array elements by path and inspecting only the changed dirty indices | `#Large arrays & high-perf` `#State & derivation` |
| [`basic-array-unsafe`](./basic-array-unsafe/) · Basic: In-place TypedArray mutation (setAt.unsafe) | When mutating a Float32Array in place without allocation overhead while manually marking dirty slots | `#Large arrays & high-perf` |
| [`basic-connect`](./basic-connect/) · Basic: Signal/Slot wiring & event rules (useConnect · useListen · useRules) | When wiring decoupled Models via Signal/Slot connections or evaluating rules over listened Signals | `#Model assembly & wiring` |
| [`basic-heartbeat`](./basic-heartbeat/) · Basic: Shared periodic ticks (Heartbeat) | When sharing a single start/stop periodic tick source across Models via behavon/time | `#Time, ticks & deadlines` `#Model assembly & wiring` |
| [`basic-deadline`](./basic-deadline/) · Basic: Replaceable timeout deadlines (Deadline) | When scheduling an absolute timeout deadline and cleanly replacing or cancelling it on retry | `#Time, ticks & deadlines` `#Model assembly & wiring` |
| [`basic-effect`](./basic-effect/) · Basic: Effect setup & cleanup order (useEffect) | When running side-effect setup after state commit and cleaning up on dependency change or disposal | `#Async, network & resources` `#State & derivation` |
| [`basic-resource`](./basic-resource/) · Basic: Resource open, graceful close & abort (useResource) | When managing open/close resources and distinguishing graceful action drain (close) from immediate abort | `#Async, network & resources` `#Server & backend` |
| [`basic-future-latest`](./basic-future-latest/) · Basic: Keep latest async request (useFuture · latest) | When automatically aborting superseded async runs so late stale responses never overwrite newer ones | `#Async, network & resources` |
| [`basic-future-serial`](./basic-future-serial/) · Basic: Sequential async queue (useFuture · serial) | When queuing async tasks so each starts strictly after the previous one finishes or is cancelled | `#Async, network & resources` |
| [`basic-transaction`](./basic-transaction/) · Basic: Atomic commit, rollback & Undo (transaction) | When locking multiple states to commit atomically, roll back on invariant failure, and track Undo/Redo | `#Transactions & Undo/Redo` |
| [`basic-transaction-atomic`](./basic-transaction-atomic/) · Basic: Commit or roll back a transfer with transaction.atomic | When coordinating a transfer across Models using synchronous replies | `#Transactions & Undo/Redo` |
| [`basic-machine`](./basic-machine/) · Basic: Rule-based state machine (useMachine) | When replacing nested branches with declarative pattern-matching rewrite rules (rl/crl) and traces | `#State machines & workflows` |
| [`basic-machine-meta`](./basic-machine-meta/) · Basic: Runtime rule reflection & hot-swapping (meta*) | When inspecting and hot-swapping a running machine's rules from a supervisor machine at runtime | `#Logic, constraints & PL` `#State machines & workflows` |
| [`basic-inspector`](./basic-inspector/) · Basic: Causality inspection & Hook lint (inspector · eslint) | When tracing state-change causality, diffs, and offline replays or configuring Behavon's ESLint rules | `#DevTools, lint & verification` |

## 2. Integrated · Small flows (20)

| Example (`id` · Title) | When to read | Keywords |
| --- | --- | --- |
| [`counter`](./counter/) · Counter | When wiring your first standalone Model to a React screen through a public Port and Snapshot | `#State & derivation` `#React & UI binding` |
| [`selection-totals`](./selection-totals/) · Selection group totals and ratios | When checking group moves, filtered denominators and aggregation backends | `#Data viz & D3 selection` `#React & UI binding` `#State & derivation` |
| [`selection-lab`](./selection-lab/) · Five D3 data join lessons | When implementing five classic D3 data joins (letters, constancy, tree, force, horizon) with React and useSelection | `#Data viz & D3 selection` `#React & UI binding` |
| [`selection-observatory`](./selection-observatory/) · Selected site observatory | When tracking synchronized ranks, regional totals, adjacency and selected site history | `#Data viz & D3 selection` `#React & UI binding` |
| [`todo-list`](./todo-list/) · Todo list | When separating domain reducer logic from a Presenter Model with fine-grained per-area Snapshots | `#State & derivation` `#React & UI binding` `#Model assembly & wiring` |
| [`team-board`](./team-board/) · Team board | When assembling Member, Task, and Summary Models with Signal/Slot wiring and background persistence | `#Model assembly & wiring` `#React & UI binding` `#Async, network & resources` |
| [`grid-rollup`](./grid-rollup/) · Grid partial row rollup | When recomputing only edited rows in a 2D grid and rolling sums up to a parent Model via useModel | `#Large arrays & high-perf` `#Model assembly & wiring` |
| [`grid-events`](./grid-events/) · Grid row-delta event wiring | When wiring two decoupled grid Models externally via useConnect to push only changed row deltas | `#Large arrays & high-perf` `#Model assembly & wiring` |
| [`search`](./search/) · Live search with stale-query cancellation | When cancelling in-flight search API requests automatically as the user types to eliminate race conditions | `#Async, network & resources` `#React & UI binding` |
| [`upload-queue`](./upload-queue/) · Sequential upload queue | When processing file uploads strictly one by one in a queue while allowing active-item cancellation | `#Async, network & resources` `#React & UI binding` |
| [`chat`](./chat/) · Live chat & WebSocket lifecycle | When managing WebSocket connect/disconnect lifecycles, server drop detection ('lost'), and reconnection | `#Async, network & resources` `#Server & backend` `#React & UI binding` |
| [`db-session`](./db-session/) · Database session & in-flight query drain | When running queries on a DB session resource and handling graceful drain (close) vs immediate abort | `#Async, network & resources` `#Server & backend` |
| [`quote-request`](./quote-request/) · Concurrent multi-supplier quote aggregation | When fanning out requests to multiple supplier Models concurrently and updating the best quote as replies arrive | `#Async, network & resources` `#Model assembly & wiring` |
| [`bank-transfer`](./bank-transfer/) · Atomic multi-account bank transfer | When updating balances across multiple independent Account Models in one atomic transaction with full rollback | `#Transactions & Undo/Redo` `#Model assembly & wiring` |
| [`library-circulation`](./library-circulation/) · Library circulation & Undo/Redo history | When coordinating cascading book/member/reservation transactions with operation-level Undo/Redo history | `#Transactions & Undo/Redo` `#Model assembly & wiring` |
| [`traffic-light`](./traffic-light/) · Traffic light state machine | When modeling cyclic FSM transitions plus a single wildcard fault rule matching every active state | `#State machines & workflows` |
| [`turnstile`](./turnstile/) · Turnstile token machine | When feeding external inputs as bag tokens consumed by state-transition rules | `#State machines & workflows` |
| [`vending-machine`](./vending-machine/) · Vending machine coin & stock rules | When modeling coins and inventory as multiset tokens for declarative purchase, depletion, and refund rules | `#State machines & workflows` |
| [`elevator`](./elevator/) · Elevator floor-selection strategy | When combining conditional rules (crl) with a custom selection strategy to pick the nearest called floor | `#State machines & workflows` |
| [`media-player`](./media-player/) · Media player nested states | When nesting sub-modes inside an outer power state so powering off resets inner state in one rule | `#State machines & workflows` |

## 3. Showcase · Domain themes (23)

| Example (`id` · Title) | When to read | Keywords |
| --- | --- | --- |
| [`mobility-analytics`](./mobility-analytics/) · Urban mobility analytics | When exploring synthetic trip filters, aggregates and actual execution paths | `#Large arrays & high-perf` `#Data viz & D3 selection` `#React & UI binding` |
| [`analytics-benchmark`](./analytics-benchmark/) · Mobility analytics engine comparison | When exploring synthetic trip filters, aggregates and actual execution paths | `#Large arrays & high-perf` `#Data viz & D3 selection` `#React & UI binding` |
| [`api-server`](./api-server/) · Headless HTTP member API server | When building a headless Node.js HTTP gateway, auth service, and user store as Models with ordered shutdown | `#Server & backend` `#Model assembly & wiring` `#Architecture & benchmarks` |
| [`reflective-workflow`](./reflective-workflow/) · Live-compiled order approval workflow | When compiling and hot-installing new approval or audit stages into a live order workflow at runtime | `#State machines & workflows` `#Server & backend` `#Logic, constraints & PL` |
| [`market-simulation`](./market-simulation/) · Multi-trader market exchange simulation | When running a deterministic seeded exchange simulation across Clock, Trader, and atomic settlement Models | `#Games & simulations` `#Transactions & Undo/Redo` `#Model assembly & wiring` `#Time, ticks & deadlines` |
| [`ecs`](./ecs/) · ECS physics & flocking simulation lab | When updating large Entity-Component-System column arrays per tick across update strategies with checkpoints | `#Games & simulations` `#Large arrays & high-perf` `#Architecture & benchmarks` |
| [`ecs-verification`](./ecs-verification/) · Grand-strategy-scale ECS verification workload | When putting a grand-strategy-style model of provinces, countries, divisions, and stock on Behavon, checking it against a baseline every Tick, and measuring it by scale | `#Games & simulations` `#Large arrays & high-perf` `#DevTools, lint & verification` |
| [`subject-oriented-editor`](./subject-oriented-editor/) · Subject-Oriented (SOP) document editor | When composing independent editing, versioning, and locking Subjects through a DocumentPort that defines version-on-save and lock blocking | `#Architecture & benchmarks` `#Model assembly & wiring` |
| [`role-oriented-bank`](./role-oriented-bank/) · Role-Oriented (ROP) dynamic bank context | When Accounts and balances must survive savings-role unbinding while transfer roles live only for one operation | `#Architecture & benchmarks` `#Transactions & Undo/Redo` |
| [`mv-patterns`](./mv-patterns/) · MVP vs MVVM vs MVA architecture comparison | When holding temperature and mode behavior fixed on one Thermostat to compare MVP, MVVM, and MVA UI wiring | `#Architecture & benchmarks` `#React & UI binding` `#Model assembly & wiring` |
| [`benchmark`](./benchmark/) · Behavon vs Zustand vs RTK boundary benchmark | When benchmarking Behavon against Zustand and Redux Toolkit across state, partial-array, and React workloads | `#Large arrays & high-perf` `#Architecture & benchmarks` `#DevTools, lint & verification` |
| [`boolean-simplifier`](./boolean-simplifier/) · Boolean expression simplifier | When simplifying symbolic Boolean ASTs step by step using declarative algebraic rewrite rules | `#Logic, constraints & PL` |
| [`peano-arithmetic`](./peano-arithmetic/) · Peano structural arithmetic | When computing addition and multiplication purely by structural term rewriting over zero and s(N) | `#Logic, constraints & PL` |
| [`lambda-calculus`](./lambda-calculus/) · Untyped lambda calculus & step budgets | When reducing untyped lambda calculus terms with capture-avoiding substitution and step-budget limits | `#Logic, constraints & PL` |
| [`forward-chaining`](./forward-chaining/) · Forward-chaining Datalog-style inference | When deriving transitive facts to a fixed point without duplicates using guarded multiset rules | `#Logic, constraints & PL` |
| [`linear-logic-kitchen`](./linear-logic-kitchen/) · Linear-logic resource consumption kitchen | When modeling consumable resources vs persistent tools as linear multiset rewrite rules | `#Logic, constraints & PL` `#State machines & workflows` |
| [`reflective-order`](./reflective-order/) · Policy-driven live order rule hot-swapping | When a policy machine dynamically adds and removes refund or shipping rules on a live order machine | `#State machines & workflows` `#Logic, constraints & PL` |
| [`constraint-story-designer`](./constraint-story-designer/) · Arc-consistency constraint story designer | When pruning finite-domain choices via arc-consistency constraint propagation with hot-swappable genre packs | `#Logic, constraints & PL` |
| [`rule-compiler`](./rule-compiler/) · Meta-rule safety checker & inverse compiler | When checking whether inversion can recover lost input and installing only inverse rules without undetermined variables | `#Logic, constraints & PL` |
| [`reflective-interpreter`](./reflective-interpreter/) · Meta-circular interpreter & Reflective Tower | When interpreting rules and terms as data to observe repeated-variable checks, subterm application paths, and fuel limits | `#Logic, constraints & PL` |
| [`strategy-language`](./strategy-language/) · Rewrite strategy DSL & optimizer | When separating domain rules from execution policy and comparing whether strategy optimization preserves order, results, and budget exhaustion | `#Logic, constraints & PL` |
| [`lolli-interpreter`](./lolli-interpreter/) · Lolli linear-logic proof search interpreter | When implementing goal-directed intuitionistic linear logic (Lolli) proof search purely as rewrite rules | `#Logic, constraints & PL` |
| [`lolli-verification`](./lolli-verification/) · Differential verification of Lolli interpreter | When cross-checking a rule-based language interpreter against an independent oracle via seeded property testing | `#Logic, constraints & PL` `#DevTools, lint & verification` |

<!-- catalog-index:end -->

- Explorer app: [demo](./demo/) — browse the starter path, combine keyword filters, search APIs, and run all 62 cases in one React app.

## Common rules

- Models and Ports are defined at module top level.
- Signals and snapshots exposed to the outside are declared with `createPort` and opened with `useExport`.
- React components hold only screen logic. State computation lives in Models.
- Unmount the React screen first, then `dispose()` the Model.
- Each example checks its behavior with unit tests and view tests.
