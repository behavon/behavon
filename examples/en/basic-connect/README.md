# Basic: Signal/Slot wiring & event rules (useConnect · useListen · useRules)

A wiring Model (`PingWiring`) links `PingSender`'s `ping` Signal to `PingReceiver`'s `onPing` Slot via `usePort` and `useConnect`, and severs the link on demand with the returned `disconnect()` function.

## Learning guide

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `basic-connect` · **Tier**: Basic · Single feature · **Topic**: Model composition and arrays
- **When to read**: When wiring decoupled Models via Signal/Slot connections or evaluating rules over listened Signals
- **Keywords**: `#Model assembly & wiring`
<!-- catalog-meta:end -->

1. **Purpose**: Learn how to declare [`useSignal`](../../../docs/en/api/useSignal.md) and [`useSlot`](../../../docs/en/api/useSlot.md), extract peer endpoints with [`usePort`](../../../docs/en/api/usePort.md), wire them together with [`useConnect`](../../../docs/en/api/useConnect.md), manually sever the link via `const disconnect = Behavon.useConnect(...)`, and inspect registered endpoints with [`getInterface`](../../../docs/en/api/getInterface.md).
2. **APIs used**: [`useSignal`](../../../docs/en/api/useSignal.md), [`useSlot`](../../../docs/en/api/useSlot.md), [`usePort`](../../../docs/en/api/usePort.md), [`useConnect`](../../../docs/en/api/useConnect.md), [`getInterface`](../../../docs/en/api/getInterface.md), [`createPort`](../../../docs/en/api/createPort.md), [useListen](../../../docs/en/api/useListen.md), `createRules`, `Fact`, `useRules`.
3. **Prerequisites**: Review [Counter](../counter/) for `createPort` and `useSignal`, and [`basic-model-hierarchy`](../basic-model-hierarchy/) for coordinating multiple Model instances.
4. **Run and observe** Send a ping to see `ping-1` in the Slot list and 1 private receipt. Disconnect and send another ping. The list stays the same and the private count rises to 2.
5. **Try changing**: Register `Behavon.useConnect(src.ping, dst.onPing)` twice in `PingWiring` (in a temporary test) to see how multiple connections between the same pair deliver once per active connection.
6. **Related examples**: [`basic-model-hierarchy`](../basic-model-hierarchy/) for parent-child output observation via `useModel`, and [Grid row-delta event wiring](../grid-events/) for peer event wiring across grid Models.

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'Basic: Signal/Slot wiring & event rules (useConnect · useListen · useRules)' in the demo app (`npm run demo:en`) and try the following.

1. Click 'Send ping' to deliver a Signal from the sender into the receiver's Slot list.
2. Sever the connection and send another ping. The Slot list stays at ping-1 while the useListen count rises from 1 to 2.
3. Click 'Start over' to re-create a fresh connected pair.
<!-- demo-guide:end -->

## Files

| File | Role |
| --- | --- |
| [basic-connect.ts](./basic-connect.ts) | `PingSender`, `PingReceiver`, `PingWiring` Models and `createConnectedPair` lifecycle helper. |
| [basic-connect-view.tsx](./basic-connect-view.tsx) | `BasicConnectView` React component showing connection status, sent/received counts, and `getInterface` output. |
| [basic-connect.test.ts](./basic-connect.test.ts) | Verifies `getInterface` endpoint metadata, connected delivery, and continued private receipt after `sever`. |
| [rules.ts](./rules.ts) · [rules.test.ts](./rules.test.ts) | A separate payment example combines [rules](../../../docs/en/api/useRules.md) with a listener. The ping demo needs no rules. |
| [basic-connect-view.test.tsx](./basic-connect-view.test.tsx) | Verifies sending pings before and after severing in the rendered view. |

## Usage

```tsx
const pair = createConnectedPair()
root.render(
  <BasicConnectView sender={pair.sender} receiver={pair.receiver} wiring={pair.wiring} />,
)
// after unmounting the screen
pair.dispose()
```

## Private listeners and rules

[Order and editor](rules.ts) · [tests](rules.test.ts). Three failures block checkout. A 5,000 coupon then reduces 50,000 to 45,000, and reentry charges 50,000. The editor ignores b while locked and saves a and c. Starting locked prevents all saves.
