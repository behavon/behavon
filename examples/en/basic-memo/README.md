# Basic: Derived memoization (useMemo · useCallback)

Shows how `useMemo` and `useCallback` recompute derived references only when their dependencies (`catalog`, `query`) change, keeping previous references stable across unrelated state updates.

## Learning guide

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `basic-memo` · **Tier**: Basic · Single feature · **Topic**: State and derivation
- **When to read**: When recomputing derived data only on declared dependency changes while preserving reference identity
- **Keywords**: `#State & derivation`
<!-- catalog-meta:end -->

1. **Purpose** — Verify that when a Model re-evaluates due to unrelated state, `useMemo` returns the exact same reference (`Object.is`) so downstream `useEffect` hooks depending on that value do not re-run.
2. **APIs used** — [`useMemo`](../../../docs/en/api/useMemo.md) computes `matches` from `[catalog, query]`, and [`useCallback`](../../../docs/en/api/useCallback.md) stabilizes Signal handlers. The query lives in `useState`.
3. **Prerequisites** — Start with [`basic-state`](../basic-state/) to understand how state setters schedule Model re-evaluations.
4. **Run and observe** — The list recomputation count starts at `1`. Clicking **Change unrelated state** increments `Unrelated clicks` while keeping recomputations at `1`. Clicking **Filter 'ap'** or **Filter 'be'** changes `query`, producing a new `matches` array and incrementing recomputations.
5. **Try changing** — Replace `Behavon.useMemo(...)` with an inline `catalog.filter(...)` array in the Model body and observe how every click on **Change unrelated state** creates a new array reference and triggers `listRevisions`.
6. **Related examples** — Contrast with silent imperative storage in [`basic-mutable`](../basic-mutable/), then see derived list filtering in [`todo-list`](../todo-list/) and [`team-board`](../team-board/).

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'Basic: Derived memoization (useMemo · useCallback)' in the demo app (`npm run demo:en`) and try the following.

1. Click "Filter 'ap'": the list becomes apple, apricot and the list revision count increases once.
2. Click 'Change unrelated state' several times and verify the list revision count does not increase.
3. Click "Filter 'be'": only berry remains and the list revision count increases once more.
<!-- demo-guide:end -->

## Files

| File | Role |
| --- | --- |
| [basic-memo.ts](./basic-memo.ts) | `BasicMemo` Model and `BasicMemoPort` preserving derived list identity with `useMemo`. |
| [basic-memo-view.tsx](./basic-memo-view.tsx) | `BasicMemoScreen` React component displaying recomputation count, unrelated clicks, and matches. |
| [basic-memo.test.ts](./basic-memo.test.ts) | Asserts `Object.is` reference stability across unrelated state updates. |
| [basic-memo-view.test.tsx](./basic-memo-view.test.tsx) | Verifies DOM updates for filter changes vs unrelated clicks. |

## Usage

```tsx
const model = Behavon.createModel(BasicMemo, ["apple", "apricot", "berry"])
root.render(<BasicMemoScreen model={model} />)
// after unmounting the screen
model.dispose()
```
