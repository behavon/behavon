# Basic: Child Model observation (useModel)

A parent Model (`PriceCalculator`) observes a child Model (`TaxRate`) via `useModel`, sends input down, and reads the child's output to compute a total price.

## Learning guide

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `basic-model-hierarchy` · **Tier**: Basic · Single feature · **Topic**: Model composition and arrays
- **When to read**: When a parent Model needs to read child Model outputs reactively and update child inputs
- **Keywords**: `#Model assembly & wiring`
<!-- catalog-meta:end -->

1. **Purpose**: Learn how [`useModel`](../../../docs/en/api/useModel.md) links a parent and child Model — pushing input down with `setChildInput`, reacting automatically when the child's returned output changes, and disposing the observer before the observed target.
2. **APIs used**: [`createModel`](../../../docs/en/api/createModel.md), [`useModel`](../../../docs/en/api/useModel.md), [`useState`](../../../docs/en/api/useState.md), [`createPort`](../../../docs/en/api/createPort.md), [`useSignal`](../../../docs/en/api/useSignal.md), [`useExport`](../../../docs/en/api/useExport.md), [`useSnapshot`](../../../docs/en/api/useSnapshot.md).
3. **Prerequisites**: Start with [Counter](../counter/) to see how a single Model uses `useState`, `createPort`, and `useSnapshot` with React.
4. **Run and observe**: Click 'Base rate 20%' to push a new input from parent to child via `setChildRate(20)`, then click 'Surcharge +1%' on the child to watch its returned `effectiveRate` automatically re-evaluate the parent's `totalPrice`.
5. **Try changing**: Flip the disposal order inside `createPriceCalculator` (`taxRate.dispose()` before `calculator.dispose()`) in a test to see why Behavon reports an error when an observed child is disposed while its parent still observes it.
6. **Related examples**: [Grid partial row rollup](../grid-rollup/) for hierarchical row-sum aggregation with `useModel`, and [`basic-connect`](../basic-connect/) for peer-to-peer Signal/Slot wiring without parent-child observation.

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'Basic: Child Model observation (useModel)' in the demo app (`npm run demo:en`) and try the following.

1. Click 'Base price +50' to recompute the total from parent state.
2. Click 'Base rate 20%' so the parent updates the child's input via setChildRate.
3. Click 'Surcharge +1%' on the child to watch its output change propagate upward to the parent.
<!-- demo-guide:end -->

## Files

| File | Role |
| --- | --- |
| [basic-model-hierarchy.ts](./basic-model-hierarchy.ts) | Child `TaxRate`, parent `PriceCalculator`, and `createPriceCalculator` with safe disposal order. |
| [basic-model-hierarchy-view.tsx](./basic-model-hierarchy-view.tsx) | `BasicModelHierarchyView` React component subscribing to both parent and child snapshots. |
| [basic-model-hierarchy.test.ts](./basic-model-hierarchy.test.ts) | Verifies downward `setRate` updates and upward `bumpSurcharge` re-evaluation. |
| [basic-model-hierarchy-view.test.tsx](./basic-model-hierarchy-view.test.tsx) | Verifies rate, surcharge, and base price buttons in the rendered view. |

## Usage

```tsx
const pair = createPriceCalculator(10)
root.render(<BasicModelHierarchyView calculator={pair.calculator} taxRate={pair.taxRate} />)
// after unmounting the screen (parent first, child second)
pair.dispose()
```
