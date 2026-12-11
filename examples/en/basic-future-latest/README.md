# Basic: Keep latest async request (useFuture · latest)

Cancels the in-flight run whenever a new request starts and keeps only the latest request's result.

## Learning guide

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `basic-future-latest` · **Tier**: Basic · Single feature · **Topic**: Async concurrency
- **When to read**: When automatically aborting superseded async runs so late stale responses never overwrite newer ones
- **Keywords**: `#Async, network & resources`
<!-- catalog-meta:end -->

1. **Purpose** — See how `concurrency: "latest"` separates the displayed `FutureSnapshot`, each run's `signal.aborted` cancellation state, and late rejections from cancelled runs when completion order reverses.
2. **APIs used** — [`useFuture`](../../../docs/en/api/useFuture.md) (`concurrency: "latest"`, `snapshot()`, `start()`, `abort()`, `pending`/`fulfilled`/`rejected`), `FutureCancellationError` (`"superseded"` / `"explicit"`), and `Behavon.futureDiagnostics.subscribe`.
3. **Prerequisites** — Familiarity with [`useState`](../../../docs/en/api/useState.md) and [`createPort`](../../../docs/en/api/createPort.md) helps, though you can run this exercise standalone without prior examples.
4. **Run and observe** — Click `Request A` → `Request B` → `Resolve B` → `Resolve A`: run A flips to `signal.aborted=true (superseded)`, and resolving A later leaves the snapshot at `fulfilled (B#2)`. Then click `Reject cancelled run late` to see `futureDiagnostics` capture the late error without changing the snapshot.
5. **Try changing** — Change `{ concurrency: "latest" }` in [basic-future-latest.ts](./basic-future-latest.ts) to `{ concurrency: "serial" }`: requesting B after A will no longer abort A, and B will wait until A finishes.
6. **Related examples** — Compare sequential queuing in [`basic-future-serial`](../basic-future-serial/README.md), then see [`search`](../search/README.md) for an integrated search box flow.

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'Basic: Keep latest async request (useFuture · latest)' in the demo app (`npm run demo:en`) and try the following.

1. Click 'Request A' then 'Request B' to supersede and abort A.
2. Click 'Resolve B' followed by 'Resolve A' and verify the final result remains B#2.
3. Click 'Reject cancelled run late' to confirm late errors from cancelled runs are routed to futureDiagnostics without altering state.
<!-- demo-guide:end -->

## Files

| File | Role |
| --- | --- |
| [basic-future-latest.ts](./basic-future-latest.ts) | Manual completion driver `createManualFutureDriver` and the `BasicFutureLatest` Model. |
| [basic-future-latest-view.tsx](./basic-future-latest-view.tsx) | React view showing snapshot, per-run `signal.aborted`, lifecycle events, and `futureDiagnostics`. |
| [basic-future-latest.test.ts](./basic-future-latest.test.ts) | Verifies out-of-order completion (`B` then `A`), explicit `abort`, and `late-rejection` diagnostics. |
| [basic-future-latest-view.test.tsx](./basic-future-latest-view.test.tsx) | Verifies button interactions and rendered cancellation state. |

## Usage

```tsx
const driver = createManualFutureDriver()
const model = Behavon.createModel(BasicFutureLatest, driver)
root.render(<BasicFutureLatestView model={model} />)
// after unmounting the screen
model.dispose()
```
