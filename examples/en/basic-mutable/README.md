# Basic: Imperative mutable buffer (useMutable)

Accumulates buffered entries via `useMutable` (`get()` and `set()`) without re-evaluating the Model, then reveals them all at once when a `useState` flush triggers re-evaluation.

## Learning guide

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `basic-mutable` · **Tier**: Basic · Single feature · **Topic**: State and derivation
- **When to read**: When buffering imperative data or references without triggering Model re-evaluations
- **Keywords**: `#State & derivation`
<!-- catalog-meta:end -->

1. **Purpose** — See how `useMutable` stores imperative values (counters, draft buffers, handles) whose updates should not schedule a Model re-evaluation or publish snapshots.
2. **APIs used** — [`useMutable`](../../../docs/en/api/useMutable.md) holds `draftLog` and `nextSeq`, while [`useState`](../../../docs/en/api/useState.md) drives explicit `flush` re-evaluations. Command handlers are stabilized with `useCallback`.
3. **Prerequisites** — Compare with [`basic-state`](../basic-state/), where every `useState` change schedules a Model re-evaluation on the next microtask.
4. **Run and observe** — Click **Record to buffer (no re-eval)** twice: the flush count stays `0` and the list stays empty. Click **Flush to screen (re-eval)** once: both `#1:event` and `#2:event` appear immediately.
5. **Try changing** — Replace `Behavon.useMutable` for `draftLog` with `Behavon.useState` to observe how every record click immediately triggers a Model re-evaluation and screen update.
6. **Related examples** — Compare derived reference caching in [`basic-memo`](../basic-memo/), and see imperative tracking in [`upload-queue`](../upload-queue/) and [`chat`](../chat/).

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'Basic: Imperative mutable buffer (useMutable)' in the demo app (`npm run demo:en`) and try the following.

1. Click 'Record to buffer (no re-eval)' twice. The visible list does not re-render yet.
2. Click 'Flush to screen (re-eval)' to publish both buffered entries at once.
3. Click 'Reset' to clear both the buffer and the screen.
<!-- demo-guide:end -->

## Files

| File | Role |
| --- | --- |
| [basic-mutable.ts](./basic-mutable.ts) | `BasicMutable` Model and `BasicMutablePort` combining `useMutable` buffering with `flush`. |
| [basic-mutable-view.tsx](./basic-mutable-view.tsx) | `BasicMutableScreen` React component rendering flush count and published entries. |
| [basic-mutable.test.ts](./basic-mutable.test.ts) | Verifies zero subscriber notifications while buffering until `flush()` runs. |
| [basic-mutable-view.test.tsx](./basic-mutable-view.test.tsx) | Verifies buffered entries remain hidden in the DOM until flushed. |

## Usage

```tsx
const model = Behavon.createModel(BasicMutable, undefined)
root.render(<BasicMutableScreen model={model} />)
// after unmounting the screen
model.dispose()
```
