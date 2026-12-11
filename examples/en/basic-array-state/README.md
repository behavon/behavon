# Basic: Array path updates & dirty tracking (useArrayState)

Manages a 2×3 number grid with `useArrayState`, updating paths safely with `setAt` and inspecting `dirty` metadata after each commit.

## Learning guide

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `basic-array-state` · **Tier**: Basic · Single feature · **Topic**: Model composition and arrays
- **When to read**: When updating nested array elements by path and inspecting only the changed dirty indices
- **Keywords**: `#Large arrays & high-perf` `#State & derivation`
<!-- catalog-meta:end -->

1. **Purpose**: Learn path-targeted immutable updates (`setAt([row, col], fn)`, `setAt([], fn)`), structural sharing of untouched subarrays (`Object.is`), and `dirty` inspection (`isInitial`, `isEmpty`, `has`, `indices`, `lengthChanged`) in [`useArrayState`](../../../docs/en/api/useArrayState.md).
2. **APIs used**: [`useArrayState`](../../../docs/en/api/useArrayState.md), [`useState`](../../../docs/en/api/useState.md), [`useEffect`](../../../docs/en/api/useEffect.md), [`useSnapshot`](../../../docs/en/api/useSnapshot.md), [`createPort`](../../../docs/en/api/createPort.md).
3. **Prerequisites**: Review [Counter](../counter/) for functional state updates and publishing a view snapshot.
4. **Run and observe**: Click '(0, 1) +1' to see `dirty.indices()` report `[0]` and only `(0,1)` marked dirty while row 1 keeps its previous reference. Click 'Append row' to see only the newly added row index in `dirty.indices()` with `dirty.lengthChanged()` equal to `true`, then click 'Touch note' to trigger an unrelated state update where `dirty.isEmpty` becomes `true`.
5. **Try changing**: Call `setAt([0, 1], (n) => n + 1)` twice in one Signal handler versus mixing a direct value `setAt([0, 1], grid[0][1] + 1)` to observe how functional updates accumulate on the pending value while direct values replace the path.
6. **Related examples**: [`basic-array-unsafe`](../basic-array-unsafe/) for zero-copy in-placeTypedArray mutation with `setAt.unsafe`, and [Grid partial row rollup](../grid-rollup/) for incremental row-sum recalculation across parent and child Models.

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'Basic: Array path updates & dirty tracking (useArrayState)' in the demo app (`npm run demo:en`) and try the following.

1. Click '(0, 1) +1' to see only row 0 reported in dirty.indices() with lengthChanged: false.
2. Click 'Append row' to see the new row index and lengthChanged: true.
3. Click 'Touch note' to confirm an unrelated state re-evaluation leaves dirty empty.
<!-- demo-guide:end -->

## Files

| File | Role |
| --- | --- |
| [basic-array-state.ts](./basic-array-state.ts) | `BasicArrayGrid` Model and `ArrayStatePort` publishing the grid alongside `dirty` metadata. |
| [basic-array-state-view.tsx](./basic-array-state-view.tsx) | `BasicArrayStateView` React component rendering the grid and `dirty` fields. |
| [basic-array-state.test.ts](./basic-array-state.test.ts) | Verifies initial `dirty`, `Object.is` row preservation, row append, and `dirty.isEmpty` on unrelated updates. |
| [basic-array-state-view.test.tsx](./basic-array-state-view.test.tsx) | Verifies cell increment, row append, and note update buttons in the rendered view. |

## Usage

```tsx
const gridModel = Behavon.createModel(BasicArrayGrid, undefined)
root.render(<BasicArrayStateView gridModel={gridModel} />)
// after unmounting the screen
gridModel.dispose()
```
