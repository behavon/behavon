# Basic: In-place TypedArray mutation (setAt.unsafe)

Mutates a `Float32Array` buffer in place without copying and controls change notifications explicitly with `dirty.mark` and `dirty.unmark`.

## Learning guide

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `basic-array-unsafe` · **Tier**: Basic · Single feature · **Topic**: Model composition and arrays
- **When to read**: When mutating a Float32Array in place without allocation overhead while manually marking dirty slots
- **Keywords**: `#Large arrays & high-perf`
<!-- catalog-meta:end -->

1. **Purpose**: Learn the zero-copy contract of [`setAt.unsafe`](../../../docs/en/api/useArrayState.md), how `dirty.mark` and `dirty.unmark` determine whether an evaluation commits, and why effects reacting to in-place mutations must include `dirty` alongside `values` in `[dirty, values]`.
2. **APIs used**: [`useArrayState`](../../../docs/en/api/useArrayState.md) (`setAt.unsafe`, `dirty.mark`, `dirty.unmark`), [`useMutable`](../../../docs/en/api/useMutable.md), [`useEffect`](../../../docs/en/api/useEffect.md), [`useSnapshot`](../../../docs/en/api/useSnapshot.md).
3. **Prerequisites**: Complete [`basic-array-state`](../basic-array-state/) first to understand safe copy-on-write path updates and `dirty.indices()`.
4. **Run and observe**: Click 'Slot 1 +5 (mark)' to mutate index 1 of the `Float32Array` in place and mark it dirty — the `[dirty, ...]` Effect runs and increments the publish count to 2. Then click 'Restore slot 1 & unmark' to write, mark, restore the original value, and `unmark(1)`: because no path remains marked, the evaluation does not commit and the publish count stays at 2.
5. **Try changing**: Remove `dirty.mark(index)` inside `addInPlace` (in a temporary test) to confirm that writing to `array[index]` without marking leaves `dirty` empty so downstream effects do not fire.
6. **Related examples**: [`basic-array-state`](../basic-array-state/) for safe immutable path updates, and [ECS physics & flocking simulation lab](../ecs/) for high-throughput TypedArray simulation columns.

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'Basic: In-place TypedArray mutation (setAt.unsafe)' in the demo app (`npm run demo:en`) and try the following.

1. Click 'Slot 1 +5 (mark)' to mutate index 1 in place and publish index 1 via dirty.
2. Click 'Slot 3 +10 (mark)' to mutate and publish index 3.
3. Click 'Restore slot 1 & unmark' to see unmark cancel a marked path in the same batch.
<!-- demo-guide:end -->

## Files

| File | Role |
| --- | --- |
| [basic-array-unsafe.ts](./basic-array-unsafe.ts) | `UnsafeFloatBuffer` Model and `UnsafeBufferPort` mutating a `Float32Array` via `setAt.unsafe`. |
| [basic-array-unsafe-view.tsx](./basic-array-unsafe-view.tsx) | `BasicArrayUnsafeView` React component displaying buffer values, `dirty.indices()`, and publish count. |
| [basic-array-unsafe.test.ts](./basic-array-unsafe.test.ts) | Verifies in-place reference preservation, `mark` publication, and skipped commit on `unmark`. |
| [basic-array-unsafe-view.test.tsx](./basic-array-unsafe-view.test.tsx) | Verifies `mark` versus `unmark` buttons in the rendered view. |

## Usage

```tsx
const buffer = Behavon.createModel(UnsafeFloatBuffer, undefined)
root.render(<BasicArrayUnsafeView buffer={buffer} />)
// after unmounting the screen
buffer.dispose()
```
