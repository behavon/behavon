# behavon

[![npm version](https://img.shields.io/npm/v/behavon)](https://www.npmjs.com/package/behavon)
[![CI](https://github.com/behavon/behavon/actions/workflows/ci.yml/badge.svg)](https://github.com/behavon/behavon/actions/workflows/ci.yml)
[![Node >= 24](https://img.shields.io/badge/node-%3E%3D24-339933)](https://nodejs.org/)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](https://github.com/behavon/behavon/blob/main/LICENSE)

English | [한국어](https://github.com/behavon/behavon/blob/main/README.ko.md)

Behavon lets you **write state and behavior outside React using React Hook syntax**, expressing Model composition and external subscriptions through `Signal`, `Slot`, and typed `Snapshot` identities.

- **Runs without React**: Does not depend on the React runtime, so the exact same Model runs in browser UIs, Node.js servers, CLIs, and unit tests.
- **View-independent Model architecture**: Assemble Models around domain concerns rather than coupling state lifetimes to the component hierarchy or Context tree.
- **Fine-grained subscription notifications**: Notifies only the subscribers of the `Snapshot` identity whose value actually changed, leaving unrelated components untouched.
- **Zero runtime dependencies**: Ships with zero runtime `dependencies` (`eslint` is an optional peer dependency), built-in TypeScript declarations, and an ESLint Hook rule suite.

> **Requirements & Status**: Node.js `>= 24` · ESM-only (`"type": "module"`) · Built-in TypeScript types · Currently `0.x` (public APIs may be refined across minor releases).

## Installation

```sh
npm install behavon
```

## Quick start and core examples

### 1. First Model and connecting to React

A Model is a function that calls Hooks and returns a value. Commands and snapshots exposed to the outside are declared with `createPort` and opened with `useExport`; React components subscribe only to the snapshots they render via `useSyncExternalStore`.

```ts
import Behavon, { type Model, type Signal, type SnapshotRootId } from "behavon"

interface CounterPort {
  count: SnapshotRootId<number>
  increment: Signal
}

const counterPort = Behavon.createPort<CounterPort>({
  count: Behavon.SnapshotType(),
  increment: Behavon.SignalType(),
})

const Counter: Model<undefined, number, CounterPort> = () => {
  const countId = Behavon.useExport(counterPort, "count")
  const [count, setCount] = Behavon.useState(0)
  const [, publish] = Behavon.useSnapshot(countId)
  Behavon.useEffect(() => publish(count), [count, publish])

  const increment = Behavon.useCallback(() => setCount(n => n + 1), [setCount])
  Behavon.useSignal(counterPort, "increment", increment)
  Behavon.useExport(counterPort, "increment")
  return count
}
```

```tsx
import { useSyncExternalStore } from "react"

const counter = Behavon.createModel(Counter, undefined)

function CounterButton() {
  const count = useSyncExternalStore(
    Behavon.subscribe(counter.count),
    Behavon.getSnapshot(counter.count),
  )
  return <button onClick={() => counter.increment()}>{count}</button>
}
```

### 2. Eliminating async race conditions (`useFuture` with `latest`)

Starting a new run automatically aborts the previous in-flight `AbortSignal` and ignores stale responses that arrive late.

```ts
import Behavon from "behavon"

function Search(query: string): string {
  const search = Behavon.useFuture(async (text: string, { signal }) => {
    const response = await fetch(`/search?q=${encodeURIComponent(text)}`, { signal })
    return (await response.json()) as readonly string[]
  }, { concurrency: "latest" })
  const result = search.snapshot()

  Behavon.useEffect(() => {
    void search.start(query).catch(() => undefined)
  }, [query, search])

  return result.status === "fulfilled" ? result.value.join(", ") : result.status
}

const search = Behavon.createModel(Search, "behavon")
```

### 3. Atomic multi-state updates and rollback (`transaction`)

Lock multiple states and commit them together—or roll them back immediately when an invariant fails or an exception is thrown. Nested transactions across multiple Models join into one atomic outer commit.

```ts
import Behavon, { type Model, type Signal } from "behavon"

const states = Behavon.createId({
  from: Behavon.StateType<number>(),
  to: Behavon.StateType<number>(),
})

interface AccountsPort {
  transfer: Signal<[amount: number]>
}

const accountsPort = Behavon.createPort<AccountsPort>({ transfer: Behavon.SignalType() })

const Accounts: Model<undefined, string, AccountsPort> = () => {
  const [from] = Behavon.useLabelState(states.from, 100)
  const [to] = Behavon.useLabelState(states.to, 0)

  const transfer = Behavon.useCallback((amount: number) => {
    const id = Behavon.createId()
    Behavon.transaction.start(id, [states.from, states.to])
    const enough = Behavon.transaction.run(id, ({ get, set }) => {
      set(states.from, n => n - amount)
      set(states.to, n => n + amount)
      return get(states.from) >= 0
    })
    if (enough) Behavon.transaction.commit(id)
    else Behavon.transaction.rollback(id)
  }, [])
  Behavon.useSignal(accountsPort, "transfer", transfer)
  Behavon.useExport(accountsPort, "transfer")

  return `${from} / ${to}`
}

const accounts = Behavon.createModel(Accounts, undefined)
accounts.transfer(30)  // result: "70 / 30"
accounts.transfer(100) // insufficient balance -> rolled back, stays "70 / 30"
```

### 4. Wiring two decoupled Models (`useConnect`)

Connect a sender's `Signal` to a receiver's `Slot` from an outer assembly Model with full type safety. Disposing either side or the wiring Model cleans up the connection automatically.

```ts
import Behavon, { type Model, type Signal, type Slot } from "behavon"

interface SourcePort { tick: Signal; pulse: Signal<[step: number]> }
interface SinkPort { onPulse: Slot<[step: number]> }

const sourcePort = Behavon.createPort<SourcePort>({ tick: Behavon.SignalType(), pulse: Behavon.SignalType() })
const sinkPort = Behavon.createPort<SinkPort>({ onPulse: Behavon.SlotType() })

const Source: Model<undefined, number, SourcePort> = () => {
  const [step, setStep] = Behavon.useState(0)
  const pulseBody = Behavon.useCallback((_n: number) => undefined, [])
  const pulse = Behavon.useSignal(sourcePort, "pulse", pulseBody)
  Behavon.useExport(sourcePort, "pulse")
  const tick = Behavon.useCallback(() => setStep(n => n + 1), [setStep])
  Behavon.useSignal(sourcePort, "tick", tick)
  Behavon.useExport(sourcePort, "tick")
  Behavon.useEffect(() => { if (step > 0) pulse(step) }, [pulse, step])
  return step
}

const Sink: Model<undefined, number, SinkPort> = () => {
  const [last, setLast] = Behavon.useState(0)
  const onPulse = Behavon.useCallback((step: number) => setLast(step), [setLast])
  Behavon.useSlot(sinkPort, "onPulse", onPulse)
  return last
}

const source = Behavon.createModel(Source, undefined)
const sink = Behavon.createModel(Sink, undefined)

function Wiring(): undefined {
  const src = Behavon.usePort(source)
  const dst = Behavon.usePort(sink)
  Behavon.useConnect(src.pulse, dst.onPulse)
  return undefined
}

const wiring = Behavon.createModel(Wiring, undefined)
source.tick() // after source reevaluates, pulse(1) updates sink's last to 1
```

## Feature map

| Area | Key APIs | Summary |
| --- | --- | --- |
| State & derivation | [`useState`](https://github.com/behavon/behavon/blob/main/docs/en/api/useState.md), [`useReducer`](https://github.com/behavon/behavon/blob/main/docs/en/api/useReducer.md), [`useMemo`](https://github.com/behavon/behavon/blob/main/docs/en/api/useMemo.md), [`useCallback`](https://github.com/behavon/behavon/blob/main/docs/en/api/useCallback.md), [`useEffect`](https://github.com/behavon/behavon/blob/main/docs/en/api/useEffect.md), [`useMutable`](https://github.com/behavon/behavon/blob/main/docs/en/api/useMutable.md), [`useSelection`](https://github.com/behavon/behavon/blob/main/docs/en/api/useSelection.md) | React Hook state, memoization, and effect semantics inside standalone Models |
| Large arrays & dirty tracking | [`useArrayState`](https://github.com/behavon/behavon/blob/main/docs/en/api/useArrayState.md) | Path-targeted updates on nested arrays and TypedArrays with `dirty` path tracking (plus `setAt.unsafe` in-place mutation) |
| Model composition & wiring | [`createModel`](https://github.com/behavon/behavon/blob/main/docs/en/api/createModel.md), [`createPort`](https://github.com/behavon/behavon/blob/main/docs/en/api/createPort.md), [`useModel`](https://github.com/behavon/behavon/blob/main/docs/en/api/useModel.md), [`usePort`](https://github.com/behavon/behavon/blob/main/docs/en/api/usePort.md), [`useSignal`](https://github.com/behavon/behavon/blob/main/docs/en/api/useSignal.md), [`useSlot`](https://github.com/behavon/behavon/blob/main/docs/en/api/useSlot.md), [`useConnect`](https://github.com/behavon/behavon/blob/main/docs/en/api/useConnect.md), [`useListen`](https://github.com/behavon/behavon/blob/main/docs/en/api/useListen.md), [`useExport`](https://github.com/behavon/behavon/blob/main/docs/en/api/useExport.md) | Explicit public interfaces (Ports) and `Signal → Slot` event wiring across decoupled Models |
| External subscriptions & UI | [`useSnapshot`](https://github.com/behavon/behavon/blob/main/docs/en/api/useSnapshot.md), [`subscribe` / `getSnapshot`](https://github.com/behavon/behavon/blob/main/docs/en/api/subscribe.md), [`useSyncExternalStore`](https://github.com/behavon/behavon/blob/main/docs/en/api/useSyncExternalStore.md) | Selective notifications per `Snapshot` identity and external store consumption inside Models |
| Async & resource lifecycles | [`useFuture`](https://github.com/behavon/behavon/blob/main/docs/en/api/useFuture.md), [`createResource` / `useResource`](https://github.com/behavon/behavon/blob/main/docs/en/api/useResource.md) | `latest`/`serial` concurrency with automatic cancellation, plus open/close lifecycle management for sockets and sessions |
| Rules | [`createRules` · `Fact` · `useRules`](https://github.com/behavon/behavon/blob/main/docs/en/api/useRules.md) | Record events and evaluate rules |
| Time Models | [Heartbeat · Deadline](https://github.com/behavon/behavon/blob/main/docs/en/api/time.md) | `behavon/time` |
| Consistency & rollback | [`useLabelState` / `transaction`](https://github.com/behavon/behavon/blob/main/docs/en/api/transaction.md) | Synchronous state locking, atomic `commit`, and `rollback` across one or more Models |
| Term-rewriting machines | [`createMachine` / `useMachine`](https://github.com/behavon/behavon/blob/main/docs/en/api/useMachine.md) | Pattern-matching and rewrite rules (`rl`/`crl`) for finite state machines, constraint propagation, and reflective rule updates ([guide](https://github.com/behavon/behavon/blob/main/docs/en/machines.md)) |
| Static Hook verification | [`behavon/eslint`](https://github.com/behavon/behavon/blob/main/docs/en/lint.md) | Compile-time lint checks for Hook call rules, exhaustive dependencies, evaluation purity, and static Model definitions |

## When it fits — and when it doesn't

Comparison against typical usage models of Zustand 5.x, Redux Toolkit 2.x, and XState 5.x (as of 2026):

| Scenario | Recommended fit |
| --- | --- |
| Composing decoupled domain Models, explicit `Signal → Slot` wiring, cross-Model atomic `transaction` rollback, async cancellation and resource lifecycles (`useFuture` / `useResource`), large grid/array `dirty` tracking, rule-based machines (`useMachine`), or running identical Models across React and Node.js | **Behavon fits well.** One React Hook mental model covers state, async lifecycles, transactions, and machines uniformly. |
| Sharing a handful of client UI fields with minimal boilerplate and direct synchronous reads/writes | A lightweight single store such as **Zustand** is simpler. |
| Centering the app on one global state tree, serialized action logs, and Redux reducer/middleware tooling | **Redux Toolkit** provides the standard ecosystem path. |
| Focusing exclusively on SCXML Statecharts and visual chart-editor actor workflows | **XState** offers dedicated statechart tooling (choose Behavon `useMachine` when you want term rewriting and dynamic rule composition inside Hook Models). |
| Tight synchronous micro-loops mutating a single primitive hundreds of thousands of times per second without React | Plain variables, `useMutable`, or raw primitive cells avoid Model reevaluation and batching overhead. |

## Example showcase

[`examples/`](https://github.com/behavon/behavon/blob/main/examples/en/README.md) contains 62 bilingual examples (22 single-feature `Basic` · 19 `Integrated` flows · 21 domain `Showcase` cases) built solely on the public API and verified by typechecks, lint, and tests (run `cd examples && npm run demo:en` to filter by tier and search by API in the browser):

- **[api-server](https://github.com/behavon/behavon/tree/main/examples/en/api-server)**: Handles Node.js HTTP requests as `Signal`s across service and repository Models without React, including ordered graceful shutdown.
- **[bank-transfer](https://github.com/behavon/behavon/tree/main/examples/en/bank-transfer) & [library-circulation](https://github.com/behavon/behavon/tree/main/examples/en/library-circulation)**: Cascading multi-Model `transaction` rollbacks and per-operation Undo/Redo history.
- **[market-simulation](https://github.com/behavon/behavon/tree/main/examples/en/market-simulation) & [ecs](https://github.com/behavon/behavon/tree/main/examples/en/ecs)**: Deterministic large Model-graph simulations and Entity–Component–System strategies powered by `useArrayState`.
- **[grid-rollup](https://github.com/behavon/behavon/tree/main/examples/en/grid-rollup) & [grid-events](https://github.com/behavon/behavon/tree/main/examples/en/grid-events)**: Recomputing only changed rows in a 2D grid and wiring two independent grid Models externally via `useConnect`.
- **[mv-patterns](https://github.com/behavon/behavon/tree/main/examples/en/mv-patterns)**: Attaching MVP, MVVM, and MVA views simultaneously to one untouched domain Model (`Thermostat`).
- **[lolli-interpreter](https://github.com/behavon/behavon/tree/main/examples/en/lolli-interpreter) & [reflective-workflow](https://github.com/behavon/behavon/tree/main/examples/en/reflective-workflow)**: Goal-directed linear logic proof search and live runtime workflow rule compilation using `useMachine` rewrite rules.

## DevTools

Behavon ships a live Web Inspector ([`behavon-devtools-ui`](https://github.com/behavon/behavon/blob/main/packages/devtools-ui/README.md)), an MCP server ([`behavon-devtools-mcp`](https://github.com/behavon/behavon/blob/main/packages/devtools-mcp/README.md)), and a standalone Tauri v2 desktop app ([`behavon-devtools-app`](https://github.com/behavon/behavon/blob/main/packages/devtools-app/README.md)) for inspecting Model relationship graphs, backward/forward causality, before/after state diffs, runtime anomalies (`evaluation-storm`, `stalled-future`, etc.), and phase performance profiles.

```ts
// Dynamic import in development keeps inspector code completely out of production bundles (dist/prod/).
async function setupDevTools() {
  const { connectInspectionBridge } = await import("behavon/inspector")
  connectInspectionBridge({
    uiHostUrl: "ws://127.0.0.1:9229/?token=my-dev-token",
    mcpHostUrl: "ws://127.0.0.1:9228/?token=my-dev-token",
    sessionLabel: "my-app",
  })
}
void setupDevTools
```

Production auto-stripping conditions, redacting sensitive values (`captureValues`), ports, tokens, post-quantum encrypted remote peering (PQC v2), version matching, and the Node.js 24 host requirement are documented in [`behavon/inspector`](https://github.com/behavon/behavon/blob/main/docs/en/api/inspector.md).

## AI coding agents (`MCP` · `llms.txt` · `SKILL.md`)

Behavon is built so AI coding agents can author Models accurately and diagnose live apps without guessing:

- **Live runtime debugging via MCP**: With [`behavon-devtools-mcp`](https://github.com/behavon/behavon/blob/main/packages/devtools-mcp/README.md), agents query live Model states, trace causality (`trace_causality`), detect anomalies (`get_anomalies`), inspect stalled async work (`get_pending_operations`), generate failure briefs (`get_failure_context`), and profile performance (`get_performance_profile`).
- **Bundled agent docs and skills**: Both the repository and the published npm package (`node_modules/behavon/`) include [`llms.txt`](https://github.com/behavon/behavon/blob/main/llms.txt), [`llms-full.txt`](https://github.com/behavon/behavon/blob/main/llms-full.txt) (the entire English manual in one file), and two agent skills ([`skills/behavon-authoring/SKILL.md`](https://github.com/behavon/behavon/blob/main/skills/behavon-authoring/SKILL.md) and [`skills/behavon-debugging/SKILL.md`](https://github.com/behavon/behavon/blob/main/skills/behavon-debugging/SKILL.md)), automatically checked against the docs on every `npm test`.

## Documentation

- [Getting started](https://github.com/behavon/behavon/blob/main/docs/en/getting-started.md) · [Core concepts](https://github.com/behavon/behavon/blob/main/docs/en/core-concepts.md) · [Scheduling](https://github.com/behavon/behavon/blob/main/docs/en/scheduling.md) · [Lifecycle](https://github.com/behavon/behavon/blob/main/docs/en/lifecycle.md) · [Machines guide](https://github.com/behavon/behavon/blob/main/docs/en/machines.md) · [Lint setup](https://github.com/behavon/behavon/blob/main/docs/en/lint.md)
- [Table of contents and API reference](https://github.com/behavon/behavon/blob/main/docs/en/README.md)
- [Use-case examples](https://github.com/behavon/behavon/blob/main/examples/en/README.md)
- Essays:
  - [What I Found in React Hooks — and Why I Built Behavon](https://github.com/behavon/behavon/blob/main/docs/essays/why-i-built-behavon.md)
  - [Why useModel Is Not an Ownership Relation](https://github.com/behavon/behavon/blob/main/docs/essays/why-usemodel-is-not-ownership.md)
  - [Why the Model Architecture Should Be Independent of the View Hierarchy](https://github.com/behavon/behavon/blob/main/docs/essays/why-model-architecture-should-be-independent-of-view-hierarchy.md)

## Development commands

```sh
npm install
npm run typecheck
npm test
npm run test:all
npm run build
npm run pack:check
npm run verify:pack
```

- `npm run docs:agents` regenerates `llms.txt`, `llms-full.txt`, and the examples in `skills/*/SKILL.md` from `docs/en/`; `npm test` first checks that they are up to date.
- `npm run docs:repomix` regenerates `repomix-output.xml` from this README, `docs/en/`, the skills, and the public entry points. Run it after `npm run docs:agents`; `npm test` checks that it is up to date.
- `npm test` extracts the documentation and root README examples, then runs the typecheck, the hook lint, the lint rule contract, the runtime tests (including the documentation/README example tests and Korean/English structure checks), and the package type tests.
- `npm run test:all` checks version alignment and Git tracking of the files that tracked code depends on, then runs core tests, script tests, QA, examples, all three DevTools packages (including Rust), and `verify:pack` in order.
- `npm run check:tracked` checks relative string literals in static imports, re-exports, dynamic imports and type imports in all tracked TS and JS files, the files that `package.json` scripts run, and the `src/` entries of the root `exports`. It skips variables and computed paths.
- `npm run test:scripts` builds the library and then runs `npm run verify:scripts` to test the tracking guard, Vitest runner, build mode error handling and performance runner. `npm run test:qa` runs selected core tests with development mode off and the Inspector enabled. Run `npm run build:lib` first when running QA separately.
- `npm run test:docs` extracts the examples in `docs/ko/` and `README.ko.md`, typechecks, lints, and runs them, and checks that the English editions (`docs/en/`, `README.md`) have the same structure and the same example code.
- For API pages, put runnable examples in the Korean API page’s Examples section and add a matching case in [the documentation tests](./tests/docs/examples.test.ts). After editing English pages, run `npm run docs:agents` to regenerate agent documents or `npm run docs:agents:check` to check them without writing files.
- For focused checks, use `npm run check:hooks` for Hook rules and `npm run test:types:package` for a fresh build and consumer type checks. `npm run test:watch` starts Vitest without regenerating examples or rebuilding `dist/`.
- `npm run build` generates `dist/` (`default`, `prod`, `dev`, and `qa` export-condition builds) and the TypeScript declarations.
- JS source maps ship with default, dev and qa builds. The prod build and DevTools UI and Desktop frontends omit them.
- `npm run pack:check` checks the list of files to be published, and `npm run verify:pack` verifies all three tarballs, built exports, and the UI/MCP CLI binaries end-to-end.

## License

[MIT](https://github.com/behavon/behavon/blob/main/LICENSE)

## Maintenance policy

This project is maintained in my personal spare time.
Issues and PRs are welcome, but there is no guaranteed response time or fix schedule.
Not every feature request will be accepted; decisions are based on the project's direction and maintainability.
