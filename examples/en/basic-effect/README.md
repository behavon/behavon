# Basic: Effect setup & cleanup order (useEffect)

Runs external side effects after commit inside `useEffect(setup, deps)` instead of the Model body, showing the exact order of `setup` and `cleanup` across dependency changes, unrelated state commits, and `dispose()`.

## Learning guide

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `basic-effect` · **Tier**: Basic · Single feature · **Topic**: Lifecycle and resources
- **When to read**: When running side-effect setup after state commit and cleaning up on dependency change or disposal
- **Keywords**: `#Async, network & resources` `#State & derivation`
<!-- catalog-meta:end -->

1. **Purpose**: Learn the full [`useEffect`](../../../docs/en/api/useEffect.md) lifecycle — running `setup` after the initial commit, running the previous `cleanup` before the next `setup` when a dependency (`channelName`) changes, skipping re-execution when unrelated state (`localCount`) updates, and running the final `cleanup` on `dispose()`.
2. **APIs used**: [`useEffect`](../../../docs/en/api/useEffect.md), [`useState`](../../../docs/en/api/useState.md), [`useSnapshot`](../../../docs/en/api/useSnapshot.md), [`createPort`](../../../docs/en/api/createPort.md).
3. **Prerequisites**: Review [Counter](../counter/) for `useState` and `useSnapshot`.
4. **Run and observe**: On startup, the log shows `["connect:general"]`. Clicking 'Local count +1' updates `localCount` without touching `channelName`, so the channel Effect does not re-run. Clicking 'Channel: alerts' runs the previous cleanup (`disconnect:general`) right before the new setup (`connect:alerts`).
5. **Try changing**: Move `log.push(...)` out of `useEffect` into the top-level Model body to see `behavon-hooks/evaluation-purity` immediately flag the impure evaluation-time mutation.
6. **Related examples**: [`basic-resource`](../basic-resource/) for dedicated asynchronous `open`/`close`/`abort` lifecycle management and managed resource actions.

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'Basic: Effect setup & cleanup order (useEffect)' in the demo app (`npm run demo:en`) and try the following.

1. On load, the lifecycle log starts with 'connect:general'.
2. Click 'Channel: alerts' to see 'disconnect:general' followed immediately by 'connect:alerts'.
3. Click 'Local count +1' to verify changing state outside the Effect's dependencies does not re-run the Effect.
<!-- demo-guide:end -->

## Files

| File | Role |
| --- | --- |
| [basic-effect.ts](./basic-effect.ts) | `ChannelEffect` Model and `ChannelEffectPort` pairing a channel lifecycle Effect with a view snapshot Effect. |
| [basic-effect-view.tsx](./basic-effect-view.tsx) | `BasicEffectView` React component rendering channel buttons, local counter, and the live lifecycle log. |
| [basic-effect.test.ts](./basic-effect.test.ts) | Verifies initial `setup`, skipped run on unrelated commit, `cleanup → setup` on dependency change, and final `cleanup` on `dispose()`. |
| [basic-effect-view.test.tsx](./basic-effect-view.test.tsx) | Verifies channel switching and unrelated local count updates in the rendered view. |

## Usage

```tsx
const log: string[] = []
const channel = Behavon.createModel(ChannelEffect, { initialChannel: "general", log })
root.render(<BasicEffectView channel={channel} />)
// after unmounting the screen (runs final disconnect cleanup)
channel.dispose()
```
