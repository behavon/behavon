# Basic: Resource open, graceful close & abort (useResource)

Steps manually through `closed → opening → open → closing` without timers to compare graceful `close()` draining against forced `abort()` action fencing.

## Learning guide

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `basic-resource` · **Tier**: Basic · Single feature · **Topic**: Lifecycle and resources
- **When to read**: When managing open/close resources and distinguishing graceful action drain (close) from immediate abort
- **Keywords**: `#Async, network & resources` `#Server & backend`
<!-- catalog-meta:end -->

1. **Purpose**: Learn how [`createResource`](../../../docs/en/api/useResource.md) and [`useResource`](../../../docs/en/api/useResource.md) manage `open`, `close`, `abort`, and managed `actions` — specifically how `close()` waits for in-flight actions to settle before running the close driver, whereas `abort()` immediately invalidates the generation and settles active actions with `ResourceActionSupersededError`.
2. **APIs used**: [`createResource`](../../../docs/en/api/useResource.md), [`useResource`](../../../docs/en/api/useResource.md), `ResourceActionSupersededError`, [`useState`](../../../docs/en/api/useState.md), [`useEffect`](../../../docs/en/api/useEffect.md), [`useSnapshot`](../../../docs/en/api/useSnapshot.md).
3. **Prerequisites**: Complete [`basic-effect`](../basic-effect/) first to understand commit-phase setup and cleanup lifecycles.
4. **Run and observe**: Click 'Start open' then 'Finish open' to reach `phase: "open"`, and click 'Start action'. Clicking 'Graceful close' moves `phase` to `"closing"` while waiting for the action: clicking 'Finish action' resolves `done:job-1` first, and 'Finish close' completes `closedBy: "close"`. Reopen, click 'Start action', and click 'Force abort' to see `closedBy: "abort"` and `ResourceActionSupersededError` right away.
5. **Try changing**: Remove the `actionSignal` abort listener inside `createManualResourceHarness` and call `finishTask()` *after* `requestAbort()` in a test — Behavon still rejects the stale action promise with `ResourceActionSupersededError`.
6. **Related examples**: [Database session & in-flight query drain](../db-session/) for a database query workflow built on `createResource` and `useResource`.

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'Basic: Resource open, graceful close & abort (useResource)' in the demo app (`npm run demo:en`) and try the following.

1. Click 'Start open' then 'Finish open' to transition into the open phase.
2. Click 'Start action', then 'Graceful close', then 'Finish action' and 'Finish close' to watch close wait for the running action.
3. Open again, click 'Start action', then click 'Force abort' to drop immediately and reject the action with ResourceActionSupersededError.
<!-- demo-guide:end -->

## Files

| File | Role |
| --- | --- |
| [basic-resource.ts](./basic-resource.ts) | `SteppedSession` Resource, `BasicResourceDemo` Model, and deterministic `createManualResourceHarness`. |
| [basic-resource-view.tsx](./basic-resource-view.tsx) | `BasicResourceView` React component providing step-by-step open, action, close, and abort controls. |
| [basic-resource.test.ts](./basic-resource.test.ts) | Verifies action draining during `close()` and `ResourceActionSupersededError` fencing on `abort()`. |
| [basic-resource-view.test.tsx](./basic-resource-view.test.tsx) | Verifies all lifecycle transitions and action outcomes in the rendered view. |

## Usage

```tsx
const harness = createManualResourceHarness()
const resourceDemo = Behavon.createModel(BasicResourceDemo, harness)
root.render(<BasicResourceView resourceDemo={resourceDemo} />)
// after unmounting the screen
resourceDemo.dispose()
```
