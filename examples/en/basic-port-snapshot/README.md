# Basic: Ports & selective Snapshots (createPort · useSnapshot)

Declares a Port with Signals, a Slot, and a hierarchical snapshot (`$`, `header`, `body`) via `createPort` and `createId`, subscribes independent child readers to sub-channels, and inspects registered endpoints with `getInterface`.

## Learning guide

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `basic-port-snapshot` · **Tier**: Basic · Single feature · **Topic**: External interface
- **When to read**: When declaring a Model's public Port and re-rendering only subscribers of changed child Snapshots
- **Keywords**: `#React & UI binding`
<!-- catalog-meta:end -->

1. **Purpose** — Learn how publishing to a child `SnapshotId` (`publishView(viewId.header, header)`) notifies only subscribers of `model.view.header` without waking `model.view.body`, and how `Behavon.getInterface(model)` reports Signal and Slot registrations.
2. **APIs used** — [`createPort`](../../../docs/en/api/createPort.md) (`SignalType`, `SlotType`, `SnapshotType`), [`createId`](../../../docs/en/api/createId.md), [`useExport`](../../../docs/en/api/useExport.md), [`useSnapshot`](../../../docs/en/api/useSnapshot.md), [`subscribe` / `getSnapshot`](../../../docs/en/api/subscribe.md), and [`getInterface`](../../../docs/en/api/getInterface.md).
3. **Prerequisites** — Review [`basic-state`](../basic-state/) first for basic state updates inside a Model.
4. **Run and observe** — `HeaderReader` subscribes only to `model.view.header`, and `BodyReader` subscribes only to `model.view.body`. Clicking **Update header only** updates the header and revision without notifying `BodyReader`. The endpoints line prints the 3 Signals and 1 Slot (`applyPreset`) returned by `Behavon.getInterface(model).endpoints`.
5. **Try changing** — Add a `footer: Behavon.SnapshotType()` child to `BasicPortSnapshotPort` and publish to `viewId.footer` to confirm neither `HeaderReader` nor `BodyReader` is notified.
6. **Related examples** — Compare flat snapshot publishing in [`counter`](../counter/), and see multi-Model Port wiring in [`team-board`](../team-board/) and [`grid-events`](../grid-events/).

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'Basic: Ports & selective Snapshots (createPort · useSnapshot)' in the demo app (`npm run demo:en`) and try the following.

1. Click 'Update header only' and verify only the header subscriber updates while the body subscriber stays untouched.
2. Click 'Update body only' and verify only the body subscriber updates.
3. Check the getInterface output showing the registered Signal endpoints on the Model.
<!-- demo-guide:end -->

## Files

| File | Role |
| --- | --- |
| [basic-port-snapshot.ts](./basic-port-snapshot.ts) | `BasicPortSnapshot` Model, `BasicPortSnapshotPort`, and `sharedDocumentSnapshotId`. |
| [basic-port-snapshot-view.tsx](./basic-port-snapshot-view.tsx) | `HeaderReader`, `BodyReader`, and `BasicPortSnapshotScreen` displaying `getInterface(model)`. |
| [basic-port-snapshot.test.ts](./basic-port-snapshot.test.ts) | Verifies isolated child snapshot notifications and `getInterface(model).endpoints`. |
| [basic-port-snapshot-view.test.tsx](./basic-port-snapshot-view.test.tsx) | Verifies child reader DOM updates and endpoint summary output. |

## Usage

```tsx
const model = Behavon.createModel(BasicPortSnapshot, { header: "Initial Header", body: "Initial Body" })
root.render(<BasicPortSnapshotScreen model={model} />)
// after unmounting the screen
model.dispose()
```
