# Behavon examples

Examples by use case. This directory is a package separate from behavon and uses only the public API of the published `behavon` package.

## Running

```sh
# build behavon first, from the repository root
npm run build

cd examples
npm install
npm test
```

`npm test` runs the typecheck, the [lint](../../docs/en/lint.md), and the example tests. `npm run demo:en` opens a [demo app](./demo/) where you pick a case in the browser.

## List

| Example | What it shows |
| --- | --- |
| [counter](./counter/) | State, Port declarations and `useExport`, connecting to React |
| [todo-list](./todo-list/) | State transitions with a reducer, derived values, per-area snapshots, a separate Presenter |
| [team-board](./team-board/) | Assembling several Models, Signal→Slot connections, a derived Model, Effect cleanup, async saving |
| [search](./search/) | `latest` of `useFuture`, cancellation, showing progress |
| [upload-queue](./upload-queue/) | `serial` of `useFuture`, processing in order |
| [chat](./chat/) | Opening and closing a WebSocket with `useResource`, handling drops |
| [db-session](./db-session/) | `useResource` actions, cancelling a query in progress |
| [quote-request](./quote-request/) | Asking several suppliers and collecting their answers |
| [bank-transfer](./bank-transfer/) | A transaction across several Models, rolling back on failure |
| [library-circulation](./library-circulation/) | Cascading transactions across multiple Models with per-operation History (Undo/Redo) |
| [api-server](./api-server/) | Receiving HTTP requests as Signals and handling them with services and stores, shutdown order |
| [market-simulation](./market-simulation/) | A large Model graph, deterministic reproduction, transactions |
| [traffic-light](./traffic-light/) | A finite state machine with `useMachine`, one rule for several states |
| [turnstile](./turnstile/) | Putting inputs into the state for rules to consume |
| [vending-machine](./vending-machine/) | Coins and stock as tokens that are spent and produced |
| [elevator](./elevator/) | Rules with conditions, choosing when several rules match |
| [media-player](./media-player/) | A state inside a state, rules applied inside |
| [boolean-simplifier](./boolean-simplifier/) | Simplifying expressions with logic laws, seeing the applied rules |
| [peano-arithmetic](./peano-arithmetic/) | Numbers as structure, addition and multiplication by rules |
| [lambda-calculus](./lambda-calculus/) | Reducing untyped lambda terms, a step limit for calculations that never finish |
| [forward-chaining](./forward-chaining/) | Deriving new facts from facts, without making a fact that is already there |
| [linear-logic-kitchen](./linear-logic-kitchen/) | Reasoning with ingredients that are gone once used |
| [reflective-order](./reflective-order/) | Running rewrite rules with `useMachine`, changing the rules of another running machine |
| [grid-rollup](./grid-rollup/) | Adding only the changed rows again with `useArrayState`; a parent Model reading the sums with `useModel` and deciding the row count |
| [grid-events](./grid-events/) | The same grid connected with `useConnect`: telling only the rows whose sum changed with a Signal and receiving in a Slot; two Models that do not know each other, connected by an outside Model |
| [demo](./demo/) | Picking the cases above in one React app |

## Common rules

- Models and Ports are defined at module top level.
- Signals and snapshots exposed to the outside are declared with `createPort` and opened with `useExport`.
- React components hold only screen logic. State computation lives in Models.
- Unmount the React screen first, then `dispose()` the Model.
- Each example checks its behavior with the tests in the same directory.
