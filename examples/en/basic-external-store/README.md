# Basic: External JS store subscription (useSyncExternalStore)

Subscribes a Behavon Model to a plain JavaScript store (`{ subscribe, getSnapshot }`) outside Behavon using `Behavon.useSyncExternalStore`, re-evaluating automatically on external changes and cleaning up on `model.dispose()`.

## Learning guide

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `basic-external-store` · **Tier**: Basic · Single feature · **Topic**: External interface
- **When to read**: When bridging an existing plain-JS store or external subscription source into a Behavon Model
- **Keywords**: `#React & UI binding` `#State & derivation`
<!-- catalog-meta:end -->

1. **Purpose** — Learn how a Model reads values owned outside Behavon (browser APIs, shared preference objects, third-party stores) and automatically tears down its subscription when disposed.
2. **APIs used** — [`useSyncExternalStore`](../../../docs/en/api/useSyncExternalStore.md) subscribes to `store.subscribe` and reads `store.getSnapshot` (`"C" | "F"`). The value is published with `useSnapshot`.
3. **Prerequisites** — Review [`basic-state`](../basic-state/) and [`basic-port-snapshot`](../basic-port-snapshot/) first to contrast internal Model state with external store subscriptions.
4. **Run and observe** — The screen starts at `20°C`. Clicking **External store: Fahrenheit (F)** calls `store.setUnit("F")` directly on the external object (without invoking any Model Signal), yet the Model re-evaluates and publishes `68°F`. Clicking **+5°C** updates internal `celsius` state and combines it with the external unit to show `77°F`.
5. **Try changing** — Pass the same `store` instance to two separate `BasicExternalStore` Models, call `store.setUnit("F")` once to watch both update together, and dispose each Model to verify `store.subscriberCount()` drops back to `0`.
6. **Related examples** — Compare React reading Behavon snapshots in [`basic-port-snapshot`](../basic-port-snapshot/) and [`counter`](../counter/), and see architectural comparisons with external libraries in [`mv-patterns`](../mv-patterns/).

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'Basic: External JS store subscription (useSyncExternalStore)' in the demo app (`npm run demo:en`) and try the following.

1. Click 'External store: Fahrenheit (F)' to switch units outside the Model and watch 20°C become 68°F.
2. Click '+5°C' to combine internal Model state with the external unit for 77°F.
3. Click 'External store: Celsius (C)' and 'Reset temperature' to return to 20°C.
<!-- demo-guide:end -->

## Files

| File | Role |
| --- | --- |
| [basic-external-store.ts](./basic-external-store.ts) | Plain `createPreferenceStore` object and `BasicExternalStore` Model subscribing via `useSyncExternalStore`. |
| [basic-external-store-view.tsx](./basic-external-store-view.tsx) | `BasicExternalStoreScreen` React component exposing both external store controls and Model Signals. |
| [basic-external-store.test.ts](./basic-external-store.test.ts) | Verifies Model re-evaluation on external store updates and clean unsubscription on `dispose()`. |
| [basic-external-store-view.test.tsx](./basic-external-store-view.test.tsx) | Verifies DOM updates across external unit switches and Model Signal clicks. |

## Usage

```tsx
const store = createPreferenceStore("C")
const model = Behavon.createModel(BasicExternalStore, store)
root.render(<BasicExternalStoreScreen model={model} store={store} />)
// after unmounting the screen
model.dispose()
```
